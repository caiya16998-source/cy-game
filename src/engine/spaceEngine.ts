import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ControlState, FlightTelemetry, GameMode, QualityLevel } from '../types/game';
import { createArkMothership, ArkMothershipRig } from './arkMothership';
import { createArkEscortFleet, createArkSubShip, ArkEscortFleetRig, ArkSubShipRig } from './arkSubShip';
import { FlightController } from './flightController';
import { createSpaceEnvironment, SpaceEnvironmentRig } from './spaceEnvironment';
import { createHullArmorTextures, createMothershipBlockTextures } from './textures';

export interface SpaceEngineCallbacks {
  onTelemetry: (telemetry: FlightTelemetry) => void;
  onWebGLUnsupported: (reason: string) => void;
}

/**
 * Checks whether WebGL2 / WebGL1 is supported and probes whether the GPU is a software rasterizer.
 */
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

  private hullTextures!: ReturnType<typeof createHullArmorTextures>;
  private mothershipTextures!: ReturnType<typeof createMothershipBlockTextures>;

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
      this.callbacks.onWebGLUnsupported('当前浏览器或设备不支持 WebGL 3D 渲染，请启用硬件加速或更换现代浏览器。');
      return false;
    }
    this.isSoftwareGl = probe.isSoftwareGl;

    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;

    // 1. Modern ACESFilmic WebGLRenderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && this.quality !== 'low',
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = false; // Deep space uses analytical planet-ring shadow + directional PBR shading
    this.renderer.setSize(width, height);
    this.applyPixelRatio();

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.container.appendChild(this.renderer.domElement);

    // 2. Scene & Atmospheric Deep Space Fog
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#04070f');
    this.scene.fog = new THREE.FogExp2('#050914', 0.000095);

    // Studio RoomEnvironment reflection map for authentic dark matte titanium bevel reflections
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.envRenderTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRenderTarget.texture;
    this.scene.environmentIntensity = 0.42;
    pmremGenerator.dispose();

    // 3. PerspectiveCamera (wide far plane for massive cosmic landmarks)
    this.camera = new THREE.PerspectiveCamera(52, width / height, 0.35, 22000);

    // 4. Procedural PBR Textures
    const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.hullTextures = createHullArmorTextures(maxAniso);
    this.mothershipTextures = createMothershipBlockTextures(maxAniso);

    // 5. Build Universe, Hero Sub-Ship & Colossal Ark Mothership
    this.spaceEnv = createSpaceEnvironment(maxAniso, this.quality);
    this.scene.add(this.spaceEnv.group);

    this.subShip = createArkSubShip(this.hullTextures);
    this.scene.add(this.subShip.group);

    this.mothership = createArkMothership(this.mothershipTextures, this.spaceEnv.mothershipPosition);
    this.scene.add(this.mothership.group);

    // 7 sister Ark Sub-Ships stationed near the Ark Mothership, bows facing the distant Alien Hostile Fleet
    this.escortFleet = createArkEscortFleet(
      this.hullTextures,
      this.spaceEnv.mothershipPosition,
      this.spaceEnv.alienFleetDirection,
    );
    this.scene.add(this.escortFleet.group);

    // 6. Cinema 3-Point Deep Space Lighting Rig
    const sunDir = this.spaceEnv.sunDirection;
    const keyLight = new THREE.DirectionalLight('#e4efff', 2.85);
    keyLight.position.copy(sunDir).multiplyScalar(3000);
    this.scene.add(keyLight);

    // Cool interstellar nebula hemisphere fill (keeps dark graphite armor legible without washing out shadows)
    const hemiFill = new THREE.HemisphereLight('#3b5a8a', '#0c101a', 0.62);
    this.scene.add(hemiFill);

    // Crisp cinema backlight rim separating dark matte hull & colossal black Mothership from deep void
    const rimLight = new THREE.DirectionalLight('#6b93cc', 1.05);
    rimLight.position.set(-sunDir.x * 2400, -sunDir.y * 800 + 600, -sunDir.z * 2400);
    this.scene.add(rimLight);

    // 7. Flight Controller & Camera
    this.flight = new FlightController({
      earthCenter: this.spaceEnv.earthCenter,
      earthRadius: this.spaceEnv.earthRadius,
      planetCenter: this.spaceEnv.planetCenter,
      planetRadius: this.spaceEnv.planetRadius,
      asteroidCenter: this.spaceEnv.asteroidCenter,
      blackHoleCenter: this.spaceEnv.blackHoleCenter,
      blackHoleRadius: this.spaceEnv.blackHoleRadius,
      mothershipPosition: this.spaceEnv.mothershipPosition,
    });

    // Position ship & camera immediately for first-frame render
    this.flight.update(0.016, this.mode, this.controls, this.subShip.group, this.camera, 60);
    this.subShip.updateEngines(0.16, false, 0);

    // 8. Restrained Cinema Post-Processing (GPU only — bypassed on software WebGL or low quality)
    if (!this.isSoftwareGl) {
      this.setupPostProcessing(width, height);
    }

    // Pre-compile shaders on hardware GPUs so first motion frame never hitches
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Listeners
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

    // Strictly restrained cinema Bloom: high threshold (0.88) & gentle strength (0.26)
    // Prevents any cheap neon glow while giving bright star cores & subtle engine throats soft halation
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.floor(width * 0.5), Math.floor(height * 0.5)),
      0.26, // strength (restrained)
      0.32, // radius
      0.88, // threshold (only brightest highlights bloom)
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

  public setMode(nextMode: GameMode) {
    const prevMode = this.mode;
    this.mode = nextMode;

    if (nextMode === 'menu') {
      this.paused = false;
      this.flight.reset(true);
    } else if (nextMode === 'cruise') {
      this.paused = false;
      this.flight.startCruiseFromBeginning();
    } else if (nextMode === 'free') {
      this.paused = false;
      if (prevMode === 'menu') {
        this.flight.reset(false);
      } else {
        this.flight.syncFreeFlightFromCurrentPose();
      }
    }
  }

  public setPaused(paused: boolean) {
    this.paused = paused;
    if (!paused) {
      this.lastTime = performance.now();
    }
  }

  public resetShip() {
    if (this.mode === 'cruise') {
      this.flight.startCruiseFromBeginning();
    } else {
      this.flight.reset(this.mode === 'menu');
    }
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

  /**
   * Software-WebGL GPU-sync pacing helper (prevents main-thread starvation on SwiftShader/llvmpipe).
   */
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

    // Track smoothed FPS
    this.fpsAccum += rawDt;
    this.fpsFrames += 1;
    if (this.fpsAccum >= 0.5) {
      this.currentFps = Math.min(144, this.fpsFrames / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    if (!this.paused) {
      this.elapsedTime += dt;

      const telemetry = this.flight.update(
        dt,
        this.mode,
        this.controls,
        this.subShip.group,
        this.camera,
        this.currentFps,
      );

      this.subShip.updateEngines(telemetry.throttle, telemetry.boosting, this.elapsedTime);
      this.escortFleet.update(this.elapsedTime);
      this.mothership.update(dt);
      this.spaceEnv.update(dt, this.elapsedTime, this.flight.shipPos, this.camera);

      // Throttle React HUD telemetry updates to ~15Hz so React never contends with 60fps WebGL
      if (now - this.lastTelemetryEmit >= 66) {
        this.lastTelemetryEmit = now;
        this.callbacks.onTelemetry(telemetry);
      }
    }

    // Render frame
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
