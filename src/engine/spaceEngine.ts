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
import { createArkMothership, ArkMothershipRig } from './arkMothership';
import {
  createArkEscortFleet,
  createArkSubShip,
  ArkEscortFleetRig,
  ArkSubShipRig,
} from './arkSubShip';
import { FlightController } from './flightController';
import { MissionManager } from './missionManager';
import { createSpaceEnvironment, SpaceEnvironmentRig } from './spaceEnvironment';
import { createHullArmorTextures, createMothershipBlockTextures } from './textures';
import { UNIVERSE_CONFIG } from './universeConfig';

export interface SpaceEngineCallbacks {
  onTelemetry: (telemetry: FlightTelemetry) => void;
  onWebGLUnsupported: (reason: string) => void;
  onWrongDirectionChange?: (active: boolean) => void;
  onRedAnomalyStoryTrigger?: () => void;
  onMothershipArrived?: () => void;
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
  private escortFleet!: ArkEscortFleetRig;
  private mothership!: ArkMothershipRig;
  private spaceEnv!: SpaceEnvironmentRig;
  private flight!: FlightController;
  private mission!: MissionManager;

  private hullTextures!: ReturnType<typeof createHullArmorTextures>;
  private mothershipTextures!: ReturnType<typeof createMothershipBlockTextures>;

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

    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.envRenderTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRenderTarget.texture;
    this.scene.environmentIntensity = 0.42;
    pmremGenerator.dispose();

    this.camera = new THREE.PerspectiveCamera(52, width / height, 0.35, UNIVERSE_CONFIG.cameraFar);

    const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.hullTextures = createHullArmorTextures(maxAniso);
    this.mothershipTextures = createMothershipBlockTextures(maxAniso);

    // Build two isolated spatial realms (Origin & Destination) + Spacetime Wormhole Transit
    this.spaceEnv = createSpaceEnvironment(maxAniso, this.quality);
    this.scene.add(this.spaceEnv.group);

    this.subShip = createArkSubShip(this.hullTextures);
    this.scene.add(this.subShip.group);

    // Ark Mothership & strictly 19 Sister Ark Sub-Ships exist EXCLUSIVELY in Realm B ('destination')!
    this.mothership = createArkMothership(this.mothershipTextures, this.spaceEnv.mothershipPosition);
    this.mothership.group.visible = false;
    this.scene.add(this.mothership.group);

    this.escortFleet = createArkEscortFleet(
      this.hullTextures,
      this.spaceEnv.mothershipPosition,
      this.spaceEnv.alienFleetDirection,
    );
    this.escortFleet.group.visible = false;
    this.scene.add(this.escortFleet.group);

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
      azurePlanetCenter: this.spaceEnv.azurePlanetCenter,
      azurePlanetRadius: this.spaceEnv.azurePlanetRadius,
      mothershipPosition: this.spaceEnv.mothershipPosition,
      mothershipStandoffRadius: UNIVERSE_CONFIG.mothership.standoffRadius,
      majorAsteroidColliders: this.spaceEnv.majorAsteroidColliders,
    });
    this.mission = new MissionManager();

    this.flight.update(0.016, this.mode, 'origin', this.controls, this.subShip.group, this.camera, 0);
    this.subShip.updateEngines(0.16, false, 0);

    if (!this.isSoftwareGl) {
      this.setupPostProcessing(width, height);
    }

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Read-only diagnostics & inspection bridge for automated verification
    if (typeof window !== 'undefined') {
      (window as unknown as Record<string, unknown>).__ARK_ENGINE_INSPECT__ = {
        getEscortShipCount: () => this.escortFleet.shipCount,
        getEscortShipNames: () =>
          this.escortFleet.group.children
            .filter((c) => c.name.startsWith('ArkSisterShip_'))
            .map((c) => c.name),
        getRealmState: () => ({
          realm: this.mission.getRealm(),
          originVisible: this.spaceEnv.originRealmGroup.visible,
          destinationVisible: this.spaceEnv.destinationRealmGroup.visible,
          mothershipVisible: this.mothership.group.visible,
          escortVisible: this.escortFleet.group.visible,
        }),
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
    document.addEventListener('visibilitychange', this.handleVisibilityBound);
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLostBound);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestoredBound);

    this.lastTime = performance.now();
    this.startLoop();
    return true;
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
    const cap = this.quality === 'high' ? 2.0 : this.quality === 'medium' ? 1.35 : 1.0;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
  }

  public getEscortShipCount(): number {
    return this.escortFleet?.shipCount ?? 0;
  }

  public setMode(nextMode: GameMode, startLocked = false) {
    this.mode = nextMode;
    this.paused = false;
    this.clearControls();
    this.mission.reset();
    this.lastSpacetimeIntensity = 0;
    this.portalFlash = 0;

    if (nextMode === 'menu') {
      this.flight.reset(true, false);
    } else {
      this.flight.reset(false, startLocked);
    }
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
    this.lastSpacetimeIntensity = 0;
    this.portalFlash = 0;
    this.flight.reset(this.mode === 'menu', false);
    this.callbacks.onWrongDirectionChange?.(false);
  }

  public setQuality(quality: QualityLevel) {
    this.quality = quality;
    this.applyPixelRatio();
    this.spaceEnv?.setQuality(quality);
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

      this.flight.update(
        dt,
        this.mode,
        currentRealmBefore,
        this.controls,
        this.subShip.group,
        this.camera,
        this.lastSpacetimeIntensity,
      );

      let missionResult = this.mission.update(
        dt,
        this.flight.shipPos,
        this.flight.shipQuat,
        this.flight.shipForward,
        this.flight.speed,
        this.mode === 'menu' || this.flight.isFlightLocked(),
      );

      // Handle seamless Black Hole teleportation transitions immediately within the same frame!
      if (missionResult.events.enteredTransit) {
        this.flight.teleportToRealmSpawn('transit', this.subShip.group, this.camera);
        this.portalFlash = 1.0;
        missionResult = this.mission.update(
          0,
          this.flight.shipPos,
          this.flight.shipQuat,
          this.flight.shipForward,
          this.flight.speed,
          false,
        );
      } else if (missionResult.events.emergedDestination) {
        this.flight.teleportToRealmSpawn('destination', this.subShip.group, this.camera);
        this.portalFlash = 1.0;
        missionResult = this.mission.update(
          0,
          this.flight.shipPos,
          this.flight.shipQuat,
          this.flight.shipForward,
          this.flight.speed,
          false,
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

      const telemetry = this.flight.buildTelemetry(
        this.currentFps,
        missionResult.navigation,
        missionResult.redAnomaly,
        this.portalFlash,
      );

      this.subShip.updateEngines(telemetry.throttle, telemetry.boosting, this.elapsedTime);

      // Strictly isolate Ark Mothership & 19 Sister Ark Sub-Ships to Post-Portal Realm ('destination')!
      const inDestination = activeRealm === 'destination';
      this.mothership.group.visible = inDestination;
      this.escortFleet.group.visible = inDestination;
      if (inDestination) {
        this.mothership.update(dt);
        this.escortFleet.update(this.elapsedTime, this.flight.shipPos);
      }

      this.spaceEnv.update(
        dt,
        this.elapsedTime,
        activeRealm,
        this.flight.shipPos,
        this.flight.shipQuat,
        this.flight.speed,
        this.camera,
        missionResult.spacetimeIntensity,
        missionResult.activeWaypointPos,
        missionResult.navigation.routeCompleted,
        missionResult.redAnomaly.holdProgress,
        missionResult.redAnomaly.triggered,
      );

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

      if (now - this.lastTelemetryEmit >= 66) {
        this.lastTelemetryEmit = now;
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

    window.removeEventListener('resize', this.handleResizeBound);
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
    this.spaceEnv?.dispose();

    if (this.hullTextures) {
      this.hullTextures.map.dispose();
      this.hullTextures.bumpMap.dispose();
      this.hullTextures.roughnessMap.dispose();
    }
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
