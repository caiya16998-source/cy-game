import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import {
  ControlState,
  FlightTelemetry,
  GameMode,
  QualityLevel,
  UniverseRealm,
} from '../types/game';
import type { AlienDravokRig } from './alienDravokShip';
import type { AlienImperialArmadaRig } from './alienImperialArmada';
import type { ArkMothershipRig } from './arkMothership';
import {
  ARK_ESCORT_SHIP_COUNT,
  createArkEscortFleet,
  createArkSubShip,
  ArkEscortFleetRig,
  ArkSubShipRig,
} from './arkSubShip';
import type { CombatVfxRig } from './combatVfx';
import { createDeepSpaceUniverse, DeepSpaceUniverseRig } from './deepSpaceUniverse';
import {
  CombatSfxEvent,
  EncounterDialogueKey,
  EncounterManager,
  EncounterMusicCue,
} from './encounterManager';
import { FlightController } from './flightController';
import { MissionManager } from './missionManager';
import { createSpaceEnvironment, SpaceEnvironmentRig } from './spaceEnvironment';
import { createMothershipBlockTextures } from './textures';
import { UNIVERSE_CONFIG } from './universeConfig';

export interface SpaceEngineCallbacks {
  onTelemetry: (telemetry: FlightTelemetry) => void;
  onWebGLUnsupported: (reason: string) => void;
  onWrongDirectionChange?: (active: boolean) => void;
  onRedAnomalyStoryTrigger?: () => void;
  onMothershipArrived?: () => void;
  onEncounterDialogue?: (key: EncounterDialogueKey) => void;
  onCombatSfx?: (event: CombatSfxEvent) => void;
  onMusicCue?: (cue: EncounterMusicCue) => void;
}

function probeWebGL(): { supported: boolean; isSoftwareGl: boolean } {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) {
      return { supported: false, isSoftwareGl: true };
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    return { supported: true, isSoftwareGl };
  } catch {
    return { supported: false, isSoftwareGl: true };
  }
}

export class SpaceEngine {
  private readonly container: HTMLElement;
  private readonly callbacks: SpaceEngineCallbacks;

  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;

  private subShip!: ArkSubShipRig;
  private escortFleet: ArkEscortFleetRig | null = null;
  private mothership: ArkMothershipRig | null = null;
  private dravokShip: AlienDravokRig | null = null;
  private alienArmada: AlienImperialArmadaRig | null = null;
  private combatVfx: CombatVfxRig | null = null;
  private spaceEnv!: SpaceEnvironmentRig;
  private deepSpaceUniverse: DeepSpaceUniverseRig | null = null;
  private flight!: FlightController;
  private mission!: MissionManager;
  private encounter!: EncounterManager;

  private mothershipTextures: ReturnType<typeof createMothershipBlockTextures> | null = null;
  private maxAniso = 4;
  private destinationAssetsReady = false;
  private destinationBundlePromise: Promise<void> | null = null;
  private warmupTimerId: number | null = null;
  private initTimeMs = 0;

  private readonly originFogColor = new THREE.Color(UNIVERSE_CONFIG.originFogColor);
  private readonly stormFogColor = new THREE.Color(UNIVERSE_CONFIG.stormFogColor);
  private readonly destinationFogColor = new THREE.Color(UNIVERSE_CONFIG.destinationFogColor);
  private readonly _workingFogColor = new THREE.Color();
  private fogRef: THREE.FogExp2 | null = null;
  private lastSpacetimeIntensity = 0;
  private portalFlash = 0;

  private isSoftwareGl = false;
  private quality: QualityLevel = 'high';
  private mode: GameMode = 'menu';
  private paused = false;
  private pageHidden = false;
  private disposed = false;

  private frameId = 0;
  private lastTime = 0;
  private elapsedTime = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private currentFps = 60;
  private lastTelemetryEmit = 0;

  private readonly controls: ControlState = {
    throttleUp: false,
    throttleDown: false,
    yawLeft: false,
    yawRight: false,
    pitchUp: false,
    pitchDown: false,
    rollLeft: false,
    rollRight: false,
    boost: false,
    brake: false,
    joyX: 0,
    joyY: 0,
  };

  private resizeObserver: ResizeObserver | null = null;
  private handleResizeBound: () => void;
  private handleVisibilityBound: () => void;
  private handleContextLostBound: (e: Event) => void;
  private handleContextRestoredBound: () => void;

  constructor(container: HTMLElement, initialQuality: QualityLevel, callbacks: SpaceEngineCallbacks) {
    this.container = container;
    this.quality = initialQuality;
    this.callbacks = callbacks;

    this.handleResizeBound = this.handleResize.bind(this);
    this.handleVisibilityBound = this.handleVisibilityChange.bind(this);
    this.handleContextLostBound = (e: Event) => {
      e.preventDefault();
      this.stopLoop();
    };
    this.handleContextRestoredBound = () => {
      if (!this.disposed && !this.pageHidden) {
        this.lastTime = performance.now();
        this.startLoop();
      }
    };
  }

  public init(): boolean {
    const initStart = performance.now();
    const probe = probeWebGL();
    if (!probe.supported) {
      this.callbacks.onWebGLUnsupported(
        '当前浏览器或设备不支持 WebGL 3D 渲染，请启用硬件加速或更换现代浏览器。',
      );
      return false;
    }
    this.isSoftwareGl = probe.isSoftwareGl;

    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && this.quality !== 'low',
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = false;
    this.renderer.setSize(width, height);
    this.applyPixelRatio();

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#04070f');
    this.fogRef = new THREE.FogExp2(UNIVERSE_CONFIG.originFogColor, UNIVERSE_CONFIG.originFogDensity);
    this.scene.fog = this.fogRef;

    const roomEnv = new RoomEnvironment();
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.envRenderTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    this.scene.environment = this.envRenderTarget.texture;
    this.scene.environmentIntensity = 0.42;
    roomEnv.dispose();
    pmremGenerator.dispose();

    this.camera = new THREE.PerspectiveCamera(52, width / height, 0.35, UNIVERSE_CONFIG.cameraFar);

    this.maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());

    // Build Realm A ('origin') + Spacetime Transit immediately; Realm B builds lazily for instant startup
    this.spaceEnv = createSpaceEnvironment(this.maxAniso, this.quality);
    this.scene.add(this.spaceEnv.group);

    // Incrementally mount Deep Space 3D Universe (all 12 Batch 1/2/3 GLBs + cosmic nebula/star layers)
    // Seamlessly replaces legacy procedural twins only after each real .glb finishes loading
    this.deepSpaceUniverse = createDeepSpaceUniverse({
      maxAnisotropy: this.maxAniso,
      initialQuality: this.quality,
      onCelestialReady: (id) => {
        if (this.disposed) return;
        if (
          id === 'earth' ||
          id === 'sun' ||
          id === 'ringed_planet' ||
          id === 'blackhole' ||
          id === 'lava_planet' ||
          id === 'wormhole' ||
          id === 'supernova'
        ) {
          this.spaceEnv.setProceduralCelestialVisible(id, false);
        }
      },
    });
    this.scene.add(this.deepSpaceUniverse.group);

    this.subShip = createArkSubShip({ includePointLight: true, maxAnisotropy: this.maxAniso });
    this.scene.add(this.subShip.group);

    // Cinema 3-Point Deep Space Lighting Rig
    const sunDir = this.spaceEnv.sunDirection;
    const keyLight = new THREE.DirectionalLight('#e4efff', 2.85);
    keyLight.position.copy(sunDir).multiplyScalar(6000);
    this.scene.add(keyLight);

    const hemiFill = new THREE.HemisphereLight('#3b5a8a', '#0c101a', 0.64);
    this.scene.add(hemiFill);

    const rimLight = new THREE.DirectionalLight('#6b93cc', 1.08);
    rimLight.position.set(-sunDir.x * 4800, -sunDir.y * 1200 + 800, -sunDir.z * 4800);
    this.scene.add(rimLight);

    // Flight Controller & Mission Manager
    this.flight = new FlightController({
      earthCenter: this.spaceEnv.earthCenter,
      earthRadius: this.spaceEnv.earthRadius,
      asteroidCenter: this.spaceEnv.asteroidCenter,
      entryBlackHoleCenter: this.spaceEnv.entryBlackHoleCenter,
      entryBlackHoleRadius: this.spaceEnv.entryBlackHoleRadius,
      exitBlackHoleCenter: this.spaceEnv.exitBlackHoleCenter,
      exitBlackHoleRadius: this.spaceEnv.exitBlackHoleRadius,
      mothershipPosition: this.spaceEnv.mothershipPosition,
      mothershipStandoffRadius: UNIVERSE_CONFIG.mothership.standoffRadius,
      majorAsteroidColliders: this.spaceEnv.majorAsteroidColliders,
    });
    this.mission = new MissionManager();
    this.encounter = new EncounterManager({
      onStartDialogue: (key) => this.callbacks.onEncounterDialogue?.(key),
      onCombatSfx: (event) => this.callbacks.onCombatSfx?.(event),
      onMusicCue: (cue) => this.callbacks.onMusicCue?.(cue),
    });

    this.flight.update(0.016, this.mode, 'origin', this.controls, this.subShip.group, this.camera, 0);
    this.subShip.updateEngines(0.16, false, 0);

    if (!this.isSoftwareGl) {
      this.setupPostProcessing(width, height);
    }

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.initTimeMs = Math.round((performance.now() - initStart) * 10) / 10;

    // Read-only diagnostics & inspection bridge for automated verification
    if (typeof window !== 'undefined') {
      (window as unknown as Record<string, unknown>).__ARK_ENGINE_INSPECT__ = {
        getEscortShipCount: () => this.getEscortShipCount(),
        getEscortShipNames: () => {
          this.ensureDestinationAssets();
          return (
            this.escortFleet?.group.children
              .filter((c) => c.name.startsWith('ArkSisterShip_'))
              .map((c) => c.name) ?? []
          );
        },
        getRealmState: () => ({
          realm: this.mission.getRealm(),
          originVisible: this.spaceEnv.originRealmGroup.visible,
          destinationVisible: this.spaceEnv.destinationRealmGroup.visible,
          mothershipVisible: this.mothership?.group.visible ?? false,
          escortVisible: this.escortFleet?.group.visible ?? false,
          dravokVisible: this.dravokShip?.group.visible ?? false,
          destinationReady: this.destinationAssetsReady,
          playerModelLoaded: this.subShip.isModelLoaded(),
          escortModelLoaded: this.escortFleet?.isModelLoaded() ?? false,
          dravokModelLoaded: this.dravokShip?.isModelLoaded() ?? false,
          isPlayerDockedInBubble: this.escortFleet?.isPlayerDockedInBubble() ?? false,
          originCelestials: this.spaceEnv.getOriginCelestials().map((c) => c.id),
          deepSpaceCelestials: this.spaceEnv.getDeepSpaceCelestials().map((c) => c.id),
          encounter: this.encounter.buildStatus(),
        }),
        getArmadaStatus: () => ({
          totalShipCount: this.alienArmada?.getTotalShipCount() ?? 68,
          uniformScale: this.alienArmada?.getUniformScale() ?? 3.3,
          countsByClass: this.alienArmada?.getShipCountsByClass() ?? null,
          loadedModelClasses: this.alienArmada?.getLoadedModelClasses() ?? [],
          yellowBubblePosition: this.alienArmada?.yellowBubblePosition.toArray() ?? null,
          darkNebulaPosition: this.alienArmada?.darkNebulaPosition.toArray() ?? null,
          wormholePosition: this.alienArmada?.wormholePosition.toArray() ?? null,
          encounter: this.encounter.buildStatus(),
        }),
        jumpToYellowBubbleForInspection: async () => {
          await this.ensureDestinationAssetsAsync();
          this.mission.setRealmForInspection('destination');
          this.encounter.jumpToYellowBubbleForInspection(
            this.escortFleet,
            this.dravokShip,
            this.alienArmada,
          );
          const bp = UNIVERSE_CONFIG.dravokDestroyer.position;
          this.flight.setPoseForInspection(
            new THREE.Vector3(bp.x, bp.y, bp.z + 18),
            0,
            0,
            0,
          );
        },
        getPerfMetrics: () => ({
          initTimeMs: this.initTimeMs,
          drawCalls: this.renderer.info.render.calls,
          triangles: this.renderer.info.render.triangles,
          geometries: this.renderer.info.memory.geometries,
          textures: this.renderer.info.memory.textures,
          destinationReady: this.destinationAssetsReady,
        }),
        getDeepSpaceStatus: () => ({
          enabled: this.deepSpaceUniverse?.isModuleEnabled() ?? false,
          animationsEnabled: this.deepSpaceUniverse?.isAnimationsEnabled() ?? false,
          loadedCelestials: this.deepSpaceUniverse?.getLoadedCelestials() ?? [],
          mounted: this.deepSpaceUniverse?.getMountedSnapshots() ?? [],
          progress: this.deepSpaceUniverse?.getLoadProgress() ?? null,
          catalog: this.deepSpaceUniverse?.getCatalogStatus() ?? [],
        }),
        setDeepSpaceEnabled: (enabled: boolean) => {
          this.setDeepSpaceModuleEnabled(enabled);
        },
        getShipState: () => ({
          realm: this.mission.getRealm(),
          x: this.flight.shipPos.x,
          y: this.flight.shipPos.y,
          z: this.flight.shipPos.z,
          speed: this.flight.speed,
          flightLocked: this.flight.isFlightLocked(),
        }),
        teleport: (
          x: number,
          y: number,
          z: number,
          yawDeg = 0,
          pitchDeg = 0,
          speedVal = 0,
          targetRealm?: UniverseRealm,
        ) => {
          if (targetRealm === 'destination') {
            this.ensureDestinationAssets();
          }
          if (targetRealm) {
            this.mission.setRealmForInspection(targetRealm);
          }
          this.flight.setPoseForInspection(
            new THREE.Vector3(x, y, z),
            THREE.MathUtils.degToRad(yawDeg),
            THREE.MathUtils.degToRad(pitchDeg),
            speedVal,
          );
        },
      };
    }

    window.addEventListener('resize', this.handleResizeBound);
    window.addEventListener('orientationchange', this.handleResizeBound);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.handleResize();
      });
      this.resizeObserver.observe(this.container);
    }
    document.addEventListener('visibilitychange', this.handleVisibilityBound);
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLostBound);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestoredBound);

    this.lastTime = performance.now();
    this.startLoop();
    return true;
  }

  /**
   * Lazily loads the code-split Realm B bundle and builds Realm B assets
   * (Exit Black Hole, 6 Distant Deep-Space Celestials, Ark Mothership, 29 Sister Ark Sub-Ships,
   * Dravok Destroyer, 68-Ship Dark Nebula Imperial Armada, Combat VFX, and deferred Realm B GLBs)
   * either during background idle flight or immediately upon entering the Black Hole portal.
   */
  private ensureDestinationAssets(): void {
    void this.ensureDestinationAssetsAsync();
  }

  private ensureDestinationAssetsAsync(): Promise<void> {
    if (this.destinationAssetsReady || this.disposed) {
      return Promise.resolve();
    }
    if (this.destinationBundlePromise) {
      return this.destinationBundlePromise;
    }

    // Trigger deferred Realm B GLB celestials in parallel with the Realm B JS chunk
    void this.deepSpaceUniverse?.preloadDestinationCelestials();

    this.destinationBundlePromise = import('./destinationBundle')
      .then((bundle) => {
        if (this.disposed || this.destinationAssetsReady) return;
        this.destinationAssetsReady = true;

        this.spaceEnv.ensureDestinationRealmReady(bundle.createDeepSpaceCelestials);
        this.mothershipTextures = createMothershipBlockTextures(this.maxAniso);

        const visibleNow = this.mission.getRealm() === 'destination';

        this.mothership = bundle.createArkMothership(
          this.mothershipTextures,
          this.spaceEnv.mothershipPosition,
        );
        this.mothership.group.visible = visibleNow;
        this.scene.add(this.mothership.group);

        this.escortFleet = createArkEscortFleet(
          this.spaceEnv.mothershipPosition,
          UNIVERSE_CONFIG.dravokDestroyer.position,
          this.maxAniso,
        );
        this.escortFleet.group.visible = visibleNow;
        this.scene.add(this.escortFleet.group);

        this.dravokShip = bundle.createAlienDravokDestroyer(
          UNIVERSE_CONFIG.dravokDestroyer.position,
          this.spaceEnv.mothershipPosition,
          UNIVERSE_CONFIG.dravokDestroyer.scale,
          this.maxAniso,
        );
        this.dravokShip.group.visible = visibleNow;
        this.scene.add(this.dravokShip.group);

        this.alienArmada = bundle.createAlienImperialArmada(
          UNIVERSE_CONFIG.dravokDestroyer.position,
          UNIVERSE_CONFIG.alienDarkNebula.position,
          UNIVERSE_CONFIG.mothershipReturnBubble.position,
          this.spaceEnv.mothershipPosition,
          UNIVERSE_CONFIG.alienDarkNebula.radius,
          this.maxAniso,
        );
        this.alienArmada.group.visible = visibleNow;
        this.scene.add(this.alienArmada.group);

        this.combatVfx = bundle.createCombatVfx();
        this.combatVfx.group.visible = visibleNow;
        this.scene.add(this.combatVfx.group);
      })
      .catch(() => {
        this.destinationBundlePromise = null;
      });

    return this.destinationBundlePromise;
  }

  private scheduleDestinationWarmup() {
    if (this.destinationAssetsReady || this.warmupTimerId !== null) return;
    this.warmupTimerId = window.setTimeout(() => {
      this.warmupTimerId = null;
      if (this.disposed || this.destinationAssetsReady) return;
      const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void })
        .requestIdleCallback;
      if (typeof idle === 'function') {
        idle(() => this.ensureDestinationAssets(), { timeout: 2500 });
      } else {
        this.ensureDestinationAssets();
      }
    }, 3200);
  }

  private setupPostProcessing(width: number, height: number) {
    this.composer = new EffectComposer(this.renderer);
    const renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(renderPass);

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.floor(width * 0.5), Math.floor(height * 0.5)),
      0.26,
      0.32,
      0.88,
    );
    this.bloomPass.enabled = this.quality !== 'low';
    this.composer.addPass(this.bloomPass);

    const outputPass = new OutputPass();
    this.composer.addPass(outputPass);
  }

  private applyPixelRatio() {
    if (!this.renderer) return;
    if (this.isSoftwareGl) {
      this.renderer.setPixelRatio(1);
      return;
    }
    const cap = this.quality === 'high' ? 1.75 : this.quality === 'medium' ? 1.35 : 1.0;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
  }

  public getEscortShipCount(): number {
    return this.escortFleet?.shipCount ?? ARK_ESCORT_SHIP_COUNT;
  }

  public getDeepSpaceUniverse(): DeepSpaceUniverseRig | null {
    return this.deepSpaceUniverse;
  }

  public setDeepSpaceModuleEnabled(enabled: boolean) {
    if (!this.deepSpaceUniverse) return;
    this.deepSpaceUniverse.setModuleEnabled(enabled);
    const loaded = this.deepSpaceUniverse.getLoadedCelestials();
    for (const id of [
      'earth',
      'sun',
      'ringed_planet',
      'blackhole',
      'lava_planet',
      'wormhole',
      'supernova',
    ] as const) {
      if (loaded.includes(id)) {
        this.spaceEnv.setProceduralCelestialVisible(id, !enabled);
      }
    }
  }

  public setMode(nextMode: GameMode, startLocked = false) {
    this.mode = nextMode;
    this.paused = false;
    this.clearControls();
    this.mission.reset();
    this.encounter?.reset(this.escortFleet, this.dravokShip, this.combatVfx, this.alienArmada);
    this.lastSpacetimeIntensity = 0;
    this.portalFlash = 0;

    if (nextMode === 'menu') {
      this.flight.reset(true, false);
    } else {
      this.flight.reset(false, startLocked);
      this.scheduleDestinationWarmup();
    }
  }

  public notifyEncounterDialogueComplete(sequenceId: string) {
    this.encounter?.notifyDialogueComplete(
      sequenceId,
      this.flight.shipPos,
      this.flight.shipQuat,
      this.escortFleet,
      this.dravokShip,
      this.alienArmada,
    );
  }

  public firePlayerRedLaser(): boolean {
    return (
      this.encounter?.firePlayerRedLaser(
        this.flight.shipPos,
        this.flight.shipQuat,
        this.dravokShip,
        this.combatVfx,
      ) ?? false
    );
  }

  public firePlayerMissile(): boolean {
    return (
      this.encounter?.firePlayerMissile(
        this.flight.shipPos,
        this.flight.shipQuat,
        this.flight.shipForward,
        this.dravokShip,
        this.combatVfx,
      ) ?? false
    );
  }

  public setFlightLocked(locked: boolean) {
    this.flight?.setFlightLocked(locked);
    if (locked) {
      this.clearControls();
    }
  }

  public setPaused(paused: boolean) {
    this.paused = paused;
    if (!paused) {
      this.lastTime = performance.now();
    }
  }

  public resetShip() {
    this.clearControls();
    this.mission.reset();
    this.encounter?.reset(this.escortFleet, this.dravokShip, this.combatVfx, this.alienArmada);
    this.lastSpacetimeIntensity = 0;
    this.portalFlash = 0;
    this.flight.reset(this.mode === 'menu', false);
    this.callbacks.onWrongDirectionChange?.(false);
  }

  public setQuality(quality: QualityLevel) {
    this.quality = quality;
    this.applyPixelRatio();
    this.spaceEnv?.setQuality(quality);
    this.deepSpaceUniverse?.setQuality(quality);
    if (this.bloomPass) {
      this.bloomPass.enabled = quality !== 'low';
      this.bloomPass.strength = quality === 'high' ? 0.26 : 0.18;
    }
    this.handleResize();
  }

  public setControlPatch(patch: Partial<ControlState>) {
    Object.assign(this.controls, patch);
  }

  public clearControls() {
    this.controls.throttleUp = false;
    this.controls.throttleDown = false;
    this.controls.yawLeft = false;
    this.controls.yawRight = false;
    this.controls.pitchUp = false;
    this.controls.pitchDown = false;
    this.controls.rollLeft = false;
    this.controls.rollRight = false;
    this.controls.boost = false;
    this.controls.brake = false;
    this.controls.joyX = 0;
    this.controls.joyY = 0;
  }

  public resize() {
    this.handleResize();
  }

  private handleResize() {
    if (this.disposed || !this.renderer || !this.camera) return;
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    if (width <= 0 || height <= 0) return;

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.applyPixelRatio();

    if (this.composer) {
      this.composer.setSize(width, height);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(Math.floor(width * 0.5), Math.floor(height * 0.5));
    }
  }

  private handleVisibilityChange() {
    this.pageHidden = document.hidden;
    if (this.pageHidden) {
      this.clearControls();
      this.stopLoop();
    } else if (!this.disposed) {
      this.lastTime = performance.now();
      this.startLoop();
    }
  }

  private startLoop() {
    this.stopLoop();
    this.tick();
  }

  private stopLoop() {
    if (this.frameId) {
      cancelAnimationFrame(this.frameId);
      clearTimeout(this.frameId);
      this.frameId = 0;
    }
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed || this.pageHidden) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = window.setTimeout(cb, 90);
    }
  }

  private tick = () => {
    if (this.disposed || this.pageHidden) return;

    const now = performance.now();
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    this.fpsAccum += rawDt;
    this.fpsFrames += 1;
    if (this.fpsAccum >= 0.5) {
      this.currentFps = Math.min(144, this.fpsFrames / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    if (!this.paused) {
      this.elapsedTime += dt;

      const currentRealmBefore = this.mission.getRealm();
      const encPhaseBefore = this.encounter.getPhase();
      const dravokStillIntact =
        encPhaseBefore !== 'enemy_dying' &&
        encPhaseBefore !== 'ending_dialogue' &&
        encPhaseBefore !== 'yellow_bubble_wait' &&
        encPhaseBefore !== 'wormhole_align' &&
        encPhaseBefore !== 'wormhole_dialogue' &&
        encPhaseBefore !== 'armada_emergence' &&
        encPhaseBefore !== 'retreat_dialogue' &&
        encPhaseBefore !== 'retreat_bubble_wait' &&
        encPhaseBefore !== 'demo_ending' &&
        encPhaseBefore !== 'completed';

      let encounterStep: ReturnType<EncounterManager['update']>;

      if (this.mode !== 'menu' && this.encounter.isAutopilotActive()) {
        // Autopilot vanguard formation alignment, march, hailing standoff, and wormhole alignment
        encounterStep = this.encounter.update(
          dt,
          currentRealmBefore,
          this.flight.shipPos,
          this.flight.shipQuat,
          this.flight.shipForward,
          this.flight.speed,
          false,
          this.escortFleet,
          this.dravokShip,
          this.combatVfx,
          this.alienArmada,
        );
        if (encounterStep.autopilot.active) {
          this.flight.updateAutopilotPose(
            dt,
            encounterStep.autopilot.position,
            encounterStep.autopilot.quaternion,
            encounterStep.autopilot.speed,
            encounterStep.autopilot.throttle,
            this.subShip.group,
            this.camera,
          );
        } else {
          this.flight.update(
            dt,
            this.mode,
            currentRealmBefore,
            this.controls,
            this.subShip.group,
            this.camera,
            this.lastSpacetimeIntensity,
            dravokStillIntact,
          );
        }
      } else {
        this.flight.update(
          dt,
          this.mode,
          currentRealmBefore,
          this.controls,
          this.subShip.group,
          this.camera,
          this.lastSpacetimeIntensity,
          dravokStillIntact,
        );

        encounterStep = this.encounter.update(
          dt,
          currentRealmBefore,
          this.flight.shipPos,
          this.flight.shipQuat,
          this.flight.shipForward,
          this.flight.speed,
          this.mode === 'menu' || this.flight.isFlightLocked(),
          this.escortFleet,
          this.dravokShip,
          this.combatVfx,
          this.alienArmada,
        );
      }

      const suppressWrongWay = this.encounter.isEncounterActive();

      let missionResult = this.mission.update(
        dt,
        this.flight.shipPos,
        this.flight.shipQuat,
        this.flight.shipForward,
        this.flight.speed,
        this.mode === 'menu' || this.flight.isFlightLocked() || this.encounter.isAutopilotActive(),
        suppressWrongWay,
      );

      // Handle seamless Black Hole teleportation transitions immediately within the same frame!
      if (missionResult.events.enteredTransit) {
        this.flight.teleportToRealmSpawn('transit', this.subShip.group, this.camera);
        this.portalFlash = 1.0;
        // Finish warming Realm B cleanly behind the portal flash if not already built
        this.ensureDestinationAssets();
        missionResult = this.mission.update(
          0,
          this.flight.shipPos,
          this.flight.shipQuat,
          this.flight.shipForward,
          this.flight.speed,
          false,
          suppressWrongWay,
        );
      } else if (missionResult.events.emergedDestination) {
        this.ensureDestinationAssets();
        this.flight.teleportToRealmSpawn('destination', this.subShip.group, this.camera);
        this.portalFlash = 1.0;
        missionResult = this.mission.update(
          0,
          this.flight.shipPos,
          this.flight.shipQuat,
          this.flight.shipForward,
          this.flight.speed,
          false,
          suppressWrongWay,
        );
      }

      if (this.portalFlash > 0) {
        this.portalFlash = Math.max(0, this.portalFlash - dt * 1.45);
      }

      const activeRealm = missionResult.realm;
      this.lastSpacetimeIntensity = missionResult.spacetimeIntensity;

      // Dynamically shift deep-space fog color & density per realm + spacetime storm
      if (this.fogRef) {
        const baseColor =
          activeRealm === 'destination' ? this.destinationFogColor : this.originFogColor;
        const baseDensity =
          activeRealm === 'destination'
            ? UNIVERSE_CONFIG.destinationFogDensity
            : UNIVERSE_CONFIG.originFogDensity;
        this._workingFogColor
          .copy(baseColor)
          .lerp(this.stormFogColor, missionResult.spacetimeIntensity);
        this.fogRef.color.copy(this._workingFogColor);
        this.fogRef.density = THREE.MathUtils.lerp(
          baseDensity,
          UNIVERSE_CONFIG.stormFogDensity,
          missionResult.spacetimeIntensity,
        );
      }

      const encPhase = this.encounter.getPhase();
      // Gently elevate HDR bloom strength during the Dark Nebula 68-ship emergence for dramatic plumes & rim light
      if (this.bloomPass && this.quality !== 'low') {
        const baseBloom = this.quality === 'high' ? 0.26 : 0.18;
        const armadaBoost =
          encPhase === 'armada_emergence' || encPhase === 'retreat_dialogue'
            ? 0.11 * Math.max(0.25, encounterStep.status.armadaEmergenceProgress)
            : 0;
        const targetBloom = baseBloom + armadaBoost;
        this.bloomPass.strength += (targetBloom - this.bloomPass.strength) * Math.min(1, dt * 3.0);
      }

      const useCombatRedAfterburner =
        encPhase === 'formation_march' || encPhase === 'combat';
      this.subShip.updateEngines(
        this.flight.throttle,
        this.flight.boosting,
        this.elapsedTime,
        useCombatRedAfterburner,
      );

      // Strictly isolate Ark Mothership, 29 Sister Ark Sub-Ships, Dravok Destroyer & Combat VFX to Realm B ('destination')!
      const inDestination = activeRealm === 'destination';
      if (inDestination && !this.destinationAssetsReady) {
        this.ensureDestinationAssets();
      }
      if (this.mothership && this.escortFleet) {
        this.mothership.group.visible = inDestination;
        this.escortFleet.group.visible = inDestination;
        if (this.dravokShip) this.dravokShip.group.visible = inDestination;
        if (this.alienArmada) this.alienArmada.group.visible = inDestination;
        if (this.combatVfx) this.combatVfx.group.visible = inDestination;
        if (inDestination) {
          this.mothership.update(dt);
          this.escortFleet.update(this.elapsedTime, this.flight.shipPos);
          this.dravokShip?.update(this.elapsedTime, this.camera, this.flight.shipPos);
          this.alienArmada?.update(
            this.elapsedTime,
            this.camera,
            this.flight.shipPos,
            encounterStep.status.yellowInsideBubble ? 1 : 0,
            encounterStep.status.retreatInsideBubble ? 1 : 0,
          );
          this.combatVfx?.update(dt, this.elapsedTime, this.camera);
        }
      }

      const guidingToReturnBubble =
        activeRealm === 'destination' && encounterStep.status.retreatBubbleActive;
      const effectiveWaypointPos = guidingToReturnBubble
        ? UNIVERSE_CONFIG.mothershipReturnBubble.position
        : missionResult.activeWaypointPos;
      const hideWaypointRing = guidingToReturnBubble
        ? false
        : missionResult.navigation.routeCompleted || this.encounter.isEncounterActive();

      this.spaceEnv.update(
        dt,
        this.elapsedTime,
        activeRealm,
        this.flight.shipPos,
        this.flight.shipQuat,
        this.flight.speed,
        this.camera,
        missionResult.spacetimeIntensity,
        effectiveWaypointPos,
        hideWaypointRing,
        missionResult.redAnomaly.holdProgress,
        missionResult.redAnomaly.triggered,
      );

      this.deepSpaceUniverse?.update(dt, this.elapsedTime, activeRealm, this.camera);

      if (missionResult.events.wrongWayJustTriggered) {
        this.callbacks.onWrongDirectionChange?.(true);
      } else if (missionResult.events.wrongWayJustCleared) {
        this.callbacks.onWrongDirectionChange?.(false);
      }
      if (missionResult.events.redAnomalyJustTriggered) {
        this.callbacks.onRedAnomalyStoryTrigger?.();
      }
      if (missionResult.events.mothershipArrived) {
        this.callbacks.onMothershipArrived?.();
      }

      // Build and emit telemetry strictly at 15 Hz (avoids per-frame JS object allocation)
      if (now - this.lastTelemetryEmit >= 66) {
        this.lastTelemetryEmit = now;
        const telemetry = this.flight.buildTelemetry(
          this.currentFps,
          missionResult.navigation,
          missionResult.redAnomaly,
          encounterStep.status,
          this.portalFlash,
        );
        this.callbacks.onTelemetry(telemetry);
      }
    }

    if (this.isSoftwareGl || !this.composer || this.quality === 'low') {
      this.renderer.render(this.scene, this.camera);
    } else {
      this.composer.render();
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose() {
    this.disposed = true;
    this.stopLoop();
    if (this.warmupTimerId !== null) {
      window.clearTimeout(this.warmupTimerId);
      this.warmupTimerId = null;
    }

    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    window.removeEventListener('resize', this.handleResizeBound);
    window.removeEventListener('orientationchange', this.handleResizeBound);
    document.removeEventListener('visibilitychange', this.handleVisibilityBound);

    if (this.renderer?.domElement) {
      this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLostBound);
      this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestoredBound);
      if (this.renderer.domElement.parentNode === this.container) {
        this.container.removeChild(this.renderer.domElement);
      }
    }

    this.subShip?.dispose();
    this.escortFleet?.dispose();
    this.mothership?.dispose();
    this.dravokShip?.dispose();
    this.alienArmada?.dispose();
    this.combatVfx?.dispose();
    this.deepSpaceUniverse?.dispose();
    this.spaceEnv?.dispose();

    if (this.mothershipTextures) {
      this.mothershipTextures.map.dispose();
      this.mothershipTextures.bumpMap.dispose();
      this.mothershipTextures.roughnessMap.dispose();
    }

    this.envRenderTarget?.dispose();
    this.composer?.dispose();
    this.renderer?.dispose();
  }
}
