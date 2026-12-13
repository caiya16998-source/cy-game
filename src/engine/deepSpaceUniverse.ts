import * as THREE from 'three';
import { QualityLevel, UniverseRealm } from '../types/game';
import {
  bindAlienRingGlbAnimation,
  bindAsteroidBeltGlbAnimation,
  bindBlackHoleGlbAnimation,
  bindDysonSphereGlbAnimation,
  bindEarthGlbAnimation,
  bindIcePlanetGlbAnimation,
  bindLavaPlanetGlbAnimation,
  bindRingedPlanetGlbAnimation,
  bindSpiralGalaxyGlbAnimation,
  bindSunGlbAnimation,
  bindSupernovaGlbAnimation,
  bindWormholeGlbAnimation,
  SpaceAnimationController,
} from '../hooks/useSpaceAnimation';
import {
  CelestialAssetDescriptor,
  CelestialAssetId,
  disposeObjectMaterials,
  SpaceAssetLoadProgress,
  SpaceAssetManager,
  SpaceBackgroundTextureKey,
} from '../utils/loadSpaceAssets';
import { createDeepSpaceParticles, DeepSpaceParticlesRig } from './deepSpaceParticles';
import { UNIVERSE_CONFIG } from './universeConfig';

export interface DeepSpaceUniverseOptions {
  maxAnisotropy: number;
  initialQuality: QualityLevel;
  /** Invoked whenever one of the 12 GLB celestials finishes loading and mounts in the scene */
  onCelestialReady?: (id: CelestialAssetId) => void;
  /** Invoked on async asset loading progress updates */
  onLoadProgress?: (progress: SpaceAssetLoadProgress) => void;
}

export interface DeepSpaceCelestialTransformSnapshot {
  id: CelestialAssetId;
  instanceKey: string;
  realm: 'origin' | 'destination';
  tier: 1 | 2 | 3 | 4 | 5;
  visible: boolean;
  position: [number, number, number];
  scale: number;
}

export interface DeepSpaceUniverseRig {
  group: THREE.Group;
  tier1UltraFar: THREE.Group;
  tier2Far: THREE.Group;
  tier3Mid: THREE.Group;
  tier4Near: THREE.Group;
  tier5Special: THREE.Group;
  setModuleEnabled: (enabled: boolean) => void;
  isModuleEnabled: () => boolean;
  setAnimationsEnabled: (enabled: boolean) => void;
  isAnimationsEnabled: () => boolean;
  setCelestialVisible: (id: CelestialAssetId, visible: boolean) => void;
  setCelestialPosition: (id: CelestialAssetId, position: THREE.Vector3) => void;
  setCelestialScale: (id: CelestialAssetId, scale: number) => void;
  setCelestialRotation: (id: CelestialAssetId, rotation: THREE.Euler) => void;
  getLoadedCelestials: () => CelestialAssetId[];
  getMountedSnapshots: () => DeepSpaceCelestialTransformSnapshot[];
  getCatalogStatus: () => CelestialAssetDescriptor[];
  getLoadProgress: () => SpaceAssetLoadProgress;
  /** Loads Realm B-only GLBs (lava_planet, wormhole, supernova, dyson_sphere) & mounts Realm B instances on demand */
  preloadDestinationCelestials: () => Promise<void>;
  setQuality: (quality: QualityLevel) => void;
  update: (
    dt: number,
    elapsedTime: number,
    realm: UniverseRealm,
    camera: THREE.Camera,
  ) => void;
  dispose: () => void;
}

interface MountedCelestialInstance {
  id: CelestialAssetId;
  instanceKey: string;
  realm: 'origin' | 'destination';
  tier: 1 | 2 | 3 | 4 | 5;
  holder: THREE.Group;
  userVisible: boolean;
}

/**
 * Deep Space 3D Universe — Complete 12-Celestial Asset Suite (Batches 1, 2 & 3).
 *
 * Incrementally mounts all 12 independent GLB celestials + layered cosmic background textures
 * inside SpaceEngine's existing Three.js scene (zero duplicate WebGLRenderer, Camera, Bloom, or rAF loop):
 *   - Tier 1 (极远景): spiral_galaxy.glb (Realm A & B) + layered nebula PNGs + distant galaxy silhouettes
 *   - Tier 2 (远景主天体): sun.glb, ringed_planet.glb (Realm A); supernova.glb, dyson_sphere.glb (Realm B)
 *   - Tier 3 (中景探索区): ice_planet.glb, alien_ring.glb (Realm A); lava_planet.glb, ice_planet.glb (Realm B)
 *   - Tier 4 (近景航行区): earth.glb, asteroid_belt.glb hero formations (Realm A)
 *   - Tier 5 (特殊事件区): blackhole.glb (Realm A Entry & Realm B Exit); wormhole.glb (Realm B)
 */
export function createDeepSpaceUniverse(options: DeepSpaceUniverseOptions): DeepSpaceUniverseRig {
  const group = new THREE.Group();
  group.name = 'DeepSpace3DUniverse_Root';

  const tier1UltraFar = new THREE.Group();
  tier1UltraFar.name = 'DeepSpace_Tier1_UltraFar';
  const tier2Far = new THREE.Group();
  tier2Far.name = 'DeepSpace_Tier2_Far';
  const tier3Mid = new THREE.Group();
  tier3Mid.name = 'DeepSpace_Tier3_Mid';
  const tier4Near = new THREE.Group();
  tier4Near.name = 'DeepSpace_Tier4_Near';
  const tier5Special = new THREE.Group();
  tier5Special.name = 'DeepSpace_Tier5_Special';

  group.add(tier1UltraFar, tier2Far, tier3Mid, tier4Near, tier5Special);

  const assetManager = new SpaceAssetManager(options.maxAnisotropy);
  const animController = new SpaceAnimationController();
  const particlesRig: DeepSpaceParticlesRig = createDeepSpaceParticles(
    {
      sunOriginPos: UNIVERSE_CONFIG.originDistantCelestials.sun.position,
      sunRadius: UNIVERSE_CONFIG.originDistantCelestials.sun.radius,
      entryBlackHolePos: UNIVERSE_CONFIG.entryBlackHole.center,
      entryBlackHoleRadius: UNIVERSE_CONFIG.entryBlackHole.eventHorizonRadius,
      exitBlackHolePos: UNIVERSE_CONFIG.exitBlackHole.center,
      exitBlackHoleRadius: UNIVERSE_CONFIG.exitBlackHole.eventHorizonRadius,
      wormholeDestPos: UNIVERSE_CONFIG.deepSpaceCelestials.wormhole.position,
      wormholeRadius: UNIVERSE_CONFIG.deepSpaceCelestials.wormhole.apertureRadius,
      supernovaDestPos: UNIVERSE_CONFIG.deepSpaceCelestials.supernova.position,
      supernovaRadius: UNIVERSE_CONFIG.deepSpaceCelestials.supernova.radius,
    },
    options.initialQuality,
  );
  tier1UltraFar.add(particlesRig.group);

  const extraGeometries: THREE.BufferGeometry[] = [];
  const extraMaterials: THREE.Material[] = [];
  const mountedInstances: MountedCelestialInstance[] = [];
  const loadedSet = new Set<CelestialAssetId>();
  const nebulaBackdropLayers: Array<{
    mesh: THREE.Mesh;
    realm: 'origin' | 'destination';
    baseRotZ: number;
    driftSpeed: number;
  }> = [];

  let moduleEnabled = true;
  let disposed = false;
  let lastProgress: SpaceAssetLoadProgress = {
    loaded: 0,
    total: 17, // 12 GLBs + 5 cosmic background PNGs
    ratio: 0,
    failed: [],
    done: false,
  };

  // =========================================================================
  // 1. LAYERED DEEP-SPACE NEBULA BACKDROP PLANES (Tier 1 Ultra-Far)
  // =========================================================================
  const nebulaPlaneGeo = new THREE.PlaneGeometry(1, 1);
  extraGeometries.push(nebulaPlaneGeo);

  const nebulaSpecs: Array<{
    realm: 'origin' | 'destination';
    texKey: SpaceBackgroundTextureKey;
    pos: [number, number, number];
    scale: [number, number];
    rot: [number, number, number];
    opacity: number;
    driftSpeed: number;
  }> = [
    {
      realm: 'origin',
      texKey: 'nebulaViolet',
      pos: [-11200, 6200, -21800],
      scale: [17500, 12800],
      rot: [0.08, 0.24, 0.35],
      opacity: 0.34,
      driftSpeed: 0.0022,
    },
    {
      realm: 'origin',
      texKey: 'nebulaCyan',
      pos: [12400, -4800, -22600],
      scale: [16800, 11800],
      rot: [-0.06, -0.22, -0.44],
      opacity: 0.28,
      driftSpeed: -0.0018,
    },
    {
      realm: 'origin',
      texKey: 'nebulaGold',
      pos: [3800, 7400, -23800],
      scale: [15200, 10800],
      rot: [0.12, -0.1, 0.18],
      opacity: 0.22,
      driftSpeed: 0.0014,
    },
    {
      realm: 'destination',
      texKey: 'nebulaCyan',
      pos: [-12600, 6400, -23200],
      scale: [18200, 13200],
      rot: [0.06, 0.26, -0.28],
      opacity: 0.34,
      driftSpeed: 0.002,
    },
    {
      realm: 'destination',
      texKey: 'nebulaViolet',
      pos: [11800, 5200, -22400],
      scale: [17400, 12400],
      rot: [-0.05, -0.24, 0.42],
      opacity: 0.32,
      driftSpeed: -0.0019,
    },
    {
      realm: 'destination',
      texKey: 'nebulaGold',
      pos: [-2400, -7600, -24200],
      scale: [15600, 11200],
      rot: [-0.14, 0.08, 0.65],
      opacity: 0.24,
      driftSpeed: 0.0015,
    },
  ];

  const nebulaMatByKey = new Map<SpaceBackgroundTextureKey, THREE.MeshBasicMaterial[]>();
  for (const spec of nebulaSpecs) {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ffffff'),
      transparent: true,
      opacity: spec.opacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });
    extraMaterials.push(mat);
    const list = nebulaMatByKey.get(spec.texKey) ?? [];
    list.push(mat);
    nebulaMatByKey.set(spec.texKey, list);

    const mesh = new THREE.Mesh(nebulaPlaneGeo, mat);
    mesh.name = `DeepSpaceNebula_${spec.realm}_${spec.texKey}`;
    mesh.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
    mesh.scale.set(spec.scale[0], spec.scale[1], 1);
    mesh.rotation.set(spec.rot[0], spec.rot[1], spec.rot[2]);
    mesh.renderOrder = -8;
    mesh.visible = false;
    tier1UltraFar.add(mesh);

    nebulaBackdropLayers.push({
      mesh,
      realm: spec.realm,
      baseRotZ: spec.rot[2],
      driftSpeed: spec.driftSpeed,
    });
  }

  // =========================================================================
  // 2. SHADER ACCENTS (Earth Atmosphere, Sun Corona Halo, Ice Frost Rim)
  // =========================================================================
  const createFresnelHalo = (
    name: string,
    radius: number,
    innerRgb: [number, number, number],
    outerRgb: [number, number, number],
    power: number,
    maxAlpha: number,
    useSunDaySide: boolean,
  ): THREE.Mesh => {
    const geo = new THREE.SphereGeometry(radius, 40, 28);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uSunDir: { value: UNIVERSE_CONFIG.sunDirection.clone() },
        uInner: { value: new THREE.Color(innerRgb[0], innerRgb[1], innerRgb[2]) },
        uOuter: { value: new THREE.Color(outerRgb[0], outerRgb[1], outerRgb[2]) },
        uPower: { value: power },
        uMaxAlpha: { value: maxAlpha },
        uDayMod: { value: useSunDaySide ? 1.0 : 0.0 },
      },
      vertexShader: `
        varying vec3 vNormalW;
        varying vec3 vPosW;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vPosW = wp.xyz;
          vNormalW = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uSunDir;
        uniform vec3 uInner;
        uniform vec3 uOuter;
        uniform float uPower;
        uniform float uMaxAlpha;
        uniform float uDayMod;
        varying vec3 vNormalW;
        varying vec3 vPosW;
        void main() {
          vec3 N = normalize(vNormalW);
          vec3 V = normalize(cameraPosition - vPosW);
          float rim = pow(1.0 - max(dot(N, V), 0.0), uPower);
          float daySide = mix(1.0, 0.28 + 0.72 * smoothstep(-0.32, 0.52, dot(N, normalize(uSunDir))), uDayMod);
          vec3 col = mix(uInner, uOuter, rim);
          float alpha = clamp(rim * daySide * uMaxAlpha, 0.0, uMaxAlpha);
          gl_FragColor = vec4(col * 0.88, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    extraGeometries.push(geo);
    extraMaterials.push(mat);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    return mesh;
  };

  // =========================================================================
  // 3. ASYNC MOUNTING OF ALL 12 GLB CELESTIALS (Batches 1, 2 & 3)
  // =========================================================================
  const registerMounted = (
    id: CelestialAssetId,
    instanceKey: string,
    realm: 'origin' | 'destination',
    tier: 1 | 2 | 3 | 4 | 5,
    parentTier: THREE.Group,
    holder: THREE.Group,
  ) => {
    parentTier.add(holder);
    mountedInstances.push({
      id,
      instanceKey,
      realm,
      tier,
      holder,
      userVisible: true,
    });
  };

  const markReady = (id: CelestialAssetId) => {
    loadedSet.add(id);
    options.onCelestialReady?.(id);
  };

  const mountedKeys = new Set<string>();
  let progressLoaded = 0;
  const progressTotal = 17; // 12 GLBs + 5 cosmic background PNGs
  let destinationPreloadPromise: Promise<void> | null = null;

  const emitProgress = (currentId?: string) => {
    lastProgress = {
      loaded: Math.min(progressTotal, progressLoaded),
      total: progressTotal,
      ratio: Math.min(1, progressLoaded / progressTotal),
      currentId,
      failed: assetManager.getFailedIds(),
      done: progressLoaded >= progressTotal,
    };
    options.onLoadProgress?.(lastProgress);
  };

  const bindBackgroundTexture = (key: SpaceBackgroundTextureKey, tex: THREE.Texture) => {
    if (key === 'starGlowSoft') {
      particlesRig.setStarGlowTexture(tex);
    } else if (key === 'distantGalaxy') {
      particlesRig.setDistantGalaxyTexture(tex);
    } else {
      const mats = nebulaMatByKey.get(key);
      if (mats) {
        for (const m of mats) {
          m.map = tex;
          m.needsUpdate = true;
        }
      }
    }
  };

  const mountOriginCelestial = async (id: CelestialAssetId, scene: THREE.Group) => {
    if (disposed) return;

    if (id === 'earth' && !mountedKeys.has('earth_origin')) {
      mountedKeys.add('earth_origin');
      const holder = new THREE.Group();
      holder.name = 'DeepSpaceMount_Earth_GLB';
      holder.position.copy(UNIVERSE_CONFIG.earth.center);
      holder.scale.setScalar(UNIVERSE_CONFIG.earth.radius);
      holder.rotation.set(0.08, -0.62, THREE.MathUtils.degToRad(23.4));
      holder.add(scene);
      holder.add(
        createFresnelHalo('Earth_FresnelAtmosphere', 1.055, [0.16, 0.48, 0.96], [0.54, 0.84, 1.0], 3.1, 0.78, true),
      );
      registerMounted('earth', 'earth_origin', 'origin', 4, tier4Near, holder);
      bindEarthGlbAnimation(animController, 'earth_origin', scene);
      animController.setHandleRealm('earth_origin', 'origin');
      markReady('earth');
      return;
    }

    if (id === 'sun' && !mountedKeys.has('sun_origin')) {
      mountedKeys.add('sun_origin');
      const holder = new THREE.Group();
      holder.name = 'DeepSpaceMount_Sun_GLB';
      holder.position.copy(UNIVERSE_CONFIG.originDistantCelestials.sun.position);
      holder.scale.setScalar(UNIVERSE_CONFIG.originDistantCelestials.sun.radius);
      holder.add(scene);
      const coronaHalo = createFresnelHalo(
        'Sun_VolumetricCoronaHalo',
        1.26,
        [1.0, 0.42, 0.06],
        [1.0, 0.88, 0.44],
        2.6,
        0.74,
        false,
      );
      holder.add(coronaHalo);
      registerMounted('sun', 'sun_origin', 'origin', 2, tier2Far, holder);
      bindSunGlbAnimation(animController, 'sun_origin', scene, coronaHalo);
      animController.setHandleRealm('sun_origin', 'origin');
      particlesRig.setSunPosition(
        UNIVERSE_CONFIG.originDistantCelestials.sun.position,
        UNIVERSE_CONFIG.originDistantCelestials.sun.radius,
      );
      markReady('sun');
      return;
    }

    if (id === 'ringed_planet' && !mountedKeys.has('ringed_planet_origin')) {
      mountedKeys.add('ringed_planet_origin');
      const holder = new THREE.Group();
      holder.name = 'DeepSpaceMount_RingedPlanet_GLB';
      holder.position.copy(UNIVERSE_CONFIG.originDistantCelestials.ringedPlanet.position);
      holder.scale.setScalar(UNIVERSE_CONFIG.originDistantCelestials.ringedPlanet.radius);
      holder.rotation.set(0.42, -0.32, -0.24);
      holder.add(scene);
      registerMounted('ringed_planet', 'ringed_planet_origin', 'origin', 2, tier2Far, holder);
      bindRingedPlanetGlbAnimation(animController, 'ringed_planet_origin', scene);
      animController.setHandleRealm('ringed_planet_origin', 'origin');
      markReady('ringed_planet');
      return;
    }

    if (id === 'spiral_galaxy' && !mountedKeys.has('spiral_galaxy_origin')) {
      mountedKeys.add('spiral_galaxy_origin');
      const holderA = new THREE.Group();
      holderA.name = 'DeepSpaceMount_SpiralGalaxy_Origin';
      holderA.position.set(-13400, 7600, -19800);
      holderA.scale.setScalar(2650);
      holderA.rotation.set(0.74, 0.36, -0.38);
      holderA.add(scene);
      registerMounted('spiral_galaxy', 'spiral_galaxy_origin', 'origin', 1, tier1UltraFar, holderA);
      bindSpiralGalaxyGlbAnimation(animController, 'spiral_galaxy_origin', scene);
      animController.setHandleRealm('spiral_galaxy_origin', 'origin');
      markReady('spiral_galaxy');
      return;
    }

    if (id === 'blackhole' && !mountedKeys.has('blackhole_origin')) {
      mountedKeys.add('blackhole_origin');
      const holderA = new THREE.Group();
      holderA.name = 'DeepSpaceMount_BlackHole_Origin';
      holderA.position.copy(UNIVERSE_CONFIG.entryBlackHole.center);
      holderA.scale.setScalar(UNIVERSE_CONFIG.entryBlackHole.eventHorizonRadius);
      holderA.rotation.set(0.18, -0.22, 0.14);
      holderA.add(scene);
      registerMounted('blackhole', 'blackhole_origin', 'origin', 5, tier5Special, holderA);
      bindBlackHoleGlbAnimation(animController, 'blackhole_origin', scene);
      animController.setHandleRealm('blackhole_origin', 'origin');
      markReady('blackhole');
      return;
    }

    if (id === 'ice_planet' && !mountedKeys.has('ice_planet_origin')) {
      mountedKeys.add('ice_planet_origin');
      const holderA = new THREE.Group();
      holderA.name = 'DeepSpaceMount_IcePlanet_Origin';
      holderA.position.set(-4400, 1850, -7600);
      holderA.scale.setScalar(410);
      holderA.rotation.set(0.14, 0.45, -0.28);
      holderA.add(scene);
      holderA.add(
        createFresnelHalo('IcePlanet_Origin_FrostRim', 1.055, [0.22, 0.72, 1.0], [0.76, 0.95, 1.0], 3.2, 0.72, true),
      );
      registerMounted('ice_planet', 'ice_planet_origin', 'origin', 3, tier3Mid, holderA);
      bindIcePlanetGlbAnimation(animController, 'ice_planet_origin', scene);
      animController.setHandleRealm('ice_planet_origin', 'origin');
      markReady('ice_planet');
      return;
    }

    if (id === 'asteroid_belt' && !mountedKeys.has('asteroid_belt_cluster_a')) {
      const clusterSpecs: Array<{
        key: string;
        pos: [number, number, number];
        scale: number;
        rot: [number, number, number];
      }> = [
        { key: 'asteroid_belt_cluster_a', pos: [-980, 310, -2680], scale: 115, rot: [0.18, 0.4, -0.14] },
        { key: 'asteroid_belt_cluster_b', pos: [1040, -240, -4180], scale: 125, rot: [-0.22, 1.2, 0.26] },
        { key: 'asteroid_belt_cluster_c', pos: [-760, -290, -4650], scale: 105, rot: [0.28, -0.75, 0.18] },
      ];

      for (let i = 0; i < clusterSpecs.length; i++) {
        const spec = clusterSpecs[i];
        mountedKeys.add(spec.key);
        const clusterScene = i === 0 ? scene : (await assetManager.loadCelestial('asteroid_belt'))?.scene;
        if (!clusterScene || disposed) continue;
        const holder = new THREE.Group();
        holder.name = `DeepSpaceMount_${spec.key}`;
        holder.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
        holder.scale.setScalar(spec.scale);
        holder.rotation.set(spec.rot[0], spec.rot[1], spec.rot[2]);
        holder.add(clusterScene);
        registerMounted('asteroid_belt', spec.key, 'origin', 4, tier4Near, holder);
        bindAsteroidBeltGlbAnimation(animController, spec.key, clusterScene);
        animController.setHandleRealm(spec.key, 'origin');
      }
      markReady('asteroid_belt');
      return;
    }

    if (id === 'alien_ring' && !mountedKeys.has('alien_ring_origin')) {
      mountedKeys.add('alien_ring_origin');
      const holder = new THREE.Group();
      holder.name = 'DeepSpaceMount_AlienRing_Origin';
      holder.position.set(3800, 1450, -5400);
      holder.scale.setScalar(520);
      holder.rotation.set(0.64, -0.48, 0.36);
      holder.add(scene);
      registerMounted('alien_ring', 'alien_ring_origin', 'origin', 3, tier3Mid, holder);
      bindAlienRingGlbAnimation(animController, 'alien_ring_origin', scene);
      animController.setHandleRealm('alien_ring_origin', 'origin');
      markReady('alien_ring');
    }
  };

  const mountDestinationCelestial = (id: CelestialAssetId, scene: THREE.Group) => {
    if (disposed) return;

    if (id === 'spiral_galaxy' && !mountedKeys.has('spiral_galaxy_destination')) {
      mountedKeys.add('spiral_galaxy_destination');
      const holderB = new THREE.Group();
      holderB.name = 'DeepSpaceMount_SpiralGalaxy_Destination';
      holderB.position.set(13800, 7600, -21600);
      holderB.scale.setScalar(2950);
      holderB.rotation.set(0.68, -0.44, 0.32);
      holderB.visible = false;
      holderB.add(scene);
      registerMounted('spiral_galaxy', 'spiral_galaxy_destination', 'destination', 1, tier1UltraFar, holderB);
      bindSpiralGalaxyGlbAnimation(animController, 'spiral_galaxy_destination', scene);
      animController.setHandleRealm('spiral_galaxy_destination', 'destination');
      return;
    }

    if (id === 'blackhole' && !mountedKeys.has('blackhole_destination')) {
      mountedKeys.add('blackhole_destination');
      const holderB = new THREE.Group();
      holderB.name = 'DeepSpaceMount_BlackHole_Destination';
      holderB.position.copy(UNIVERSE_CONFIG.exitBlackHole.center);
      holderB.scale.setScalar(UNIVERSE_CONFIG.exitBlackHole.eventHorizonRadius);
      holderB.rotation.set(-0.16, 0.28, -0.12);
      holderB.visible = false;
      holderB.add(scene);
      registerMounted('blackhole', 'blackhole_destination', 'destination', 5, tier5Special, holderB);
      bindBlackHoleGlbAnimation(animController, 'blackhole_destination', scene);
      animController.setHandleRealm('blackhole_destination', 'destination');
      return;
    }

    if (id === 'ice_planet' && !mountedKeys.has('ice_planet_destination')) {
      mountedKeys.add('ice_planet_destination');
      const holderB = new THREE.Group();
      holderB.name = 'DeepSpaceMount_IcePlanet_Destination';
      holderB.position.set(-7600, -2600, -11200);
      holderB.scale.setScalar(390);
      holderB.rotation.set(-0.12, -0.58, 0.24);
      holderB.visible = false;
      holderB.add(scene);
      holderB.add(
        createFresnelHalo('IcePlanet_Dest_FrostRim', 1.055, [0.24, 0.74, 1.0], [0.78, 0.96, 1.0], 3.2, 0.7, true),
      );
      registerMounted('ice_planet', 'ice_planet_destination', 'destination', 3, tier3Mid, holderB);
      bindIcePlanetGlbAnimation(animController, 'ice_planet_destination', scene);
      animController.setHandleRealm('ice_planet_destination', 'destination');
      return;
    }

    if (id === 'lava_planet' && !mountedKeys.has('lava_planet_destination')) {
      mountedKeys.add('lava_planet_destination');
      const holder = new THREE.Group();
      holder.name = 'DeepSpaceMount_LavaPlanet_Destination';
      holder.position.copy(UNIVERSE_CONFIG.deepSpaceCelestials.lavaPlanet.position);
      holder.scale.setScalar(UNIVERSE_CONFIG.deepSpaceCelestials.lavaPlanet.radius * 1.08);
      holder.rotation.set(0.18, 0.85, -0.22);
      holder.visible = false;
      holder.add(scene);
      holder.add(
        createFresnelHalo('LavaPlanet_EmberRim', 1.07, [0.92, 0.24, 0.04], [1.0, 0.68, 0.18], 3.0, 0.72, false),
      );
      registerMounted('lava_planet', 'lava_planet_destination', 'destination', 3, tier3Mid, holder);
      bindLavaPlanetGlbAnimation(animController, 'lava_planet_destination', scene);
      animController.setHandleRealm('lava_planet_destination', 'destination');
      markReady('lava_planet');
      return;
    }

    if (id === 'wormhole' && !mountedKeys.has('wormhole_destination')) {
      mountedKeys.add('wormhole_destination');
      const holder = new THREE.Group();
      holder.name = 'DeepSpaceMount_Wormhole_Destination';
      holder.position.copy(UNIVERSE_CONFIG.deepSpaceCelestials.wormhole.position);
      holder.scale.setScalar(UNIVERSE_CONFIG.deepSpaceCelestials.wormhole.apertureRadius * 1.04);
      holder.lookAt(UNIVERSE_CONFIG.mothership.position);
      holder.visible = false;
      holder.add(scene);
      registerMounted('wormhole', 'wormhole_destination', 'destination', 5, tier5Special, holder);
      bindWormholeGlbAnimation(animController, 'wormhole_destination', scene);
      animController.setHandleRealm('wormhole_destination', 'destination');
      markReady('wormhole');
      return;
    }

    if (id === 'supernova' && !mountedKeys.has('supernova_destination')) {
      mountedKeys.add('supernova_destination');
      const holder = new THREE.Group();
      holder.name = 'DeepSpaceMount_Supernova_Destination';
      holder.position.copy(UNIVERSE_CONFIG.deepSpaceCelestials.supernova.position);
      holder.scale.setScalar(UNIVERSE_CONFIG.deepSpaceCelestials.supernova.radius);
      holder.rotation.set(0.24, -0.35, 0.16);
      holder.visible = false;
      holder.add(scene);
      registerMounted('supernova', 'supernova_destination', 'destination', 2, tier2Far, holder);
      bindSupernovaGlbAnimation(animController, 'supernova_destination', scene);
      animController.setHandleRealm('supernova_destination', 'destination');
      markReady('supernova');
      return;
    }

    if (id === 'dyson_sphere' && !mountedKeys.has('dyson_sphere_destination')) {
      mountedKeys.add('dyson_sphere_destination');
      const holder = new THREE.Group();
      holder.name = 'DeepSpaceMount_DysonSphere_Destination';
      holder.position.set(9600, 5400, -13400);
      holder.scale.setScalar(720);
      holder.rotation.set(0.26, -0.42, 0.18);
      holder.visible = false;
      holder.add(scene);
      holder.add(
        createFresnelHalo('Dyson_StarAura', 0.72, [1.0, 0.68, 0.18], [1.0, 0.94, 0.68], 2.5, 0.62, false),
      );
      registerMounted('dyson_sphere', 'dyson_sphere_destination', 'destination', 2, tier2Far, holder);
      bindDysonSphereGlbAnimation(animController, 'dyson_sphere_destination', scene);
      animController.setHandleRealm('dyson_sphere_destination', 'destination');
      markReady('dyson_sphere');
    }
  };

  /**
   * Stage 1 & Stage 2 (Realm A Startup):
   * - Stage 1 loads critical Earth GLB + core star/nebula textures first (mounts Earth immediately!)
   * - Stage 2 progressively loads remaining 7 Realm A GLBs & 3 textures with concurrency = 3
   * - Stage 3 (Realm B-only 4 GLBs = 5.47 MB) is deferred until preloadDestinationCelestials()
   */
  const bootstrapOriginStage = async () => {
    emitProgress(undefined);

    // Stage 1: Immediate Title / First-Frame Priority (Earth + core star/nebula glow)
    await assetManager.loadAssetsProgressive({
      modelIds: ['earth'],
      textureKeys: ['starGlowSoft', 'nebulaViolet'],
      maxConcurrent: 3,
      onTextureReady: (key, tex) => bindBackgroundTexture(key, tex),
      onModelReady: (asset) => {
        void mountOriginCelestial(asset.id, asset.scene);
      },
      onItemComplete: (id) => {
        progressLoaded += 1;
        emitProgress(id);
      },
    });
    if (disposed) return;

    // Stage 2: Remaining Realm A Celestials & Background Textures (bounded concurrency = 3)
    await assetManager.loadAssetsProgressive({
      modelIds: [
        'sun',
        'ringed_planet',
        'blackhole',
        'spiral_galaxy',
        'ice_planet',
        'asteroid_belt',
        'alien_ring',
      ],
      textureKeys: ['nebulaCyan', 'nebulaGold', 'distantGalaxy'],
      maxConcurrent: 3,
      onTextureReady: (key, tex) => bindBackgroundTexture(key, tex),
      onModelReady: (asset) => {
        void mountOriginCelestial(asset.id, asset.scene);
      },
      onItemComplete: (id) => {
        progressLoaded += 1;
        emitProgress(id);
      },
    });
  };

  /**
   * Stage 3 (Deferred Realm B Celestials):
   * Loads lava_planet, wormhole, supernova, dyson_sphere (5.47 MB deferred off initial page load)
   * and mounts Realm B instances of spiral_galaxy, blackhole, and ice_planet from template cache.
   */
  const preloadDestinationCelestials = (): Promise<void> => {
    if (destinationPreloadPromise) return destinationPreloadPromise;
    destinationPreloadPromise = (async () => {
      if (disposed) return;

      // Mount Realm B clones of shared templates (already cached or deduplicated in-flight)
      for (const sharedId of ['blackhole', 'spiral_galaxy', 'ice_planet'] as const) {
        const asset = await assetManager.loadCelestial(sharedId);
        if (asset && !disposed) {
          mountDestinationCelestial(sharedId, asset.scene);
        }
      }
      if (disposed) return;

      // Progressively load Realm B-only GLBs with concurrency = 3
      await assetManager.loadAssetsProgressive({
        modelIds: ['wormhole', 'lava_planet', 'supernova', 'dyson_sphere'],
        maxConcurrent: 3,
        onModelReady: (asset) => {
          mountDestinationCelestial(asset.id, asset.scene);
        },
        onItemComplete: (id) => {
          progressLoaded += 1;
          emitProgress(id);
        },
      });
    })();
    return destinationPreloadPromise;
  };

  void bootstrapOriginStage();

  // =========================================================================
  // 4. PUBLIC API & PER-FRAME UPDATE
  // =========================================================================
  const setModuleEnabled = (enabled: boolean) => {
    moduleEnabled = enabled;
    group.visible = enabled;
  };

  const setAnimationsEnabled = (enabled: boolean) => {
    animController.setGlobalEnabled(enabled);
    particlesRig.setAnimationsEnabled(enabled);
  };

  const setCelestialVisible = (id: CelestialAssetId, visible: boolean) => {
    for (const inst of mountedInstances) {
      if (inst.id === id) {
        inst.userVisible = visible;
        inst.holder.visible = visible;
      }
    }
  };

  const setCelestialPosition = (id: CelestialAssetId, position: THREE.Vector3) => {
    for (const inst of mountedInstances) {
      if (inst.id === id) {
        inst.holder.position.copy(position);
        if (id === 'sun') {
          particlesRig.setSunPosition(position, inst.holder.scale.x);
        }
      }
    }
  };

  const setCelestialScale = (id: CelestialAssetId, scale: number) => {
    const safeScale = Math.max(1, scale);
    for (const inst of mountedInstances) {
      if (inst.id === id) {
        inst.holder.scale.setScalar(safeScale);
        if (id === 'sun') {
          particlesRig.setSunPosition(inst.holder.position, safeScale);
        }
      }
    }
  };

  const setCelestialRotation = (id: CelestialAssetId, rotation: THREE.Euler) => {
    for (const inst of mountedInstances) {
      if (inst.id === id) {
        inst.holder.rotation.copy(rotation);
      }
    }
  };

  const setQuality = (quality: QualityLevel) => {
    particlesRig.setQuality(quality);
    for (let i = 0; i < nebulaBackdropLayers.length; i++) {
      const layer = nebulaBackdropLayers[i];
      const mat = layer.mesh.material as THREE.MeshBasicMaterial;
      const baseAlpha = nebulaSpecs[i]?.opacity ?? 0.28;
      mat.opacity = quality === 'high' ? baseAlpha : quality === 'medium' ? baseAlpha * 0.78 : baseAlpha * 0.5;
    }
  };

  const update = (
    dt: number,
    elapsedTime: number,
    realm: UniverseRealm,
    camera: THREE.Camera,
  ) => {
    if (!moduleEnabled || disposed) return;

    const isOrigin = realm === 'origin';
    const isDest = realm === 'destination';
    const showSpace = isOrigin || isDest;

    group.visible = showSpace;
    if (!showSpace) return;

    if (isDest && !destinationPreloadPromise) {
      void preloadDestinationCelestials();
    }

    for (let i = 0; i < mountedInstances.length; i++) {
      const inst = mountedInstances[i];
      inst.holder.visible =
        inst.userVisible &&
        ((isOrigin && inst.realm === 'origin') || (isDest && inst.realm === 'destination'));
    }

    for (let i = 0; i < nebulaBackdropLayers.length; i++) {
      const layer = nebulaBackdropLayers[i];
      const mat = layer.mesh.material as THREE.MeshBasicMaterial;
      const active =
        mat.map !== null &&
        ((isOrigin && layer.realm === 'origin') || (isDest && layer.realm === 'destination'));
      layer.mesh.visible = active;
      if (active && animController.isGlobalEnabled()) {
        layer.mesh.rotation.z = layer.baseRotZ + elapsedTime * layer.driftSpeed;
      }
    }

    animController.update(dt, elapsedTime, realm);
    particlesRig.update(dt, elapsedTime, realm, camera);
  };

  const dispose = () => {
    disposed = true;
    animController.clear();
    particlesRig.dispose();

    for (const inst of mountedInstances) {
      disposeObjectMaterials(inst.holder);
    }
    mountedInstances.length = 0;

    extraGeometries.forEach((g) => g.dispose());
    extraMaterials.forEach((m) => m.dispose());
    assetManager.dispose();
  };

  return {
    group,
    tier1UltraFar,
    tier2Far,
    tier3Mid,
    tier4Near,
    tier5Special,
    setModuleEnabled,
    isModuleEnabled: () => moduleEnabled,
    setAnimationsEnabled,
    isAnimationsEnabled: () => animController.isGlobalEnabled(),
    setCelestialVisible,
    setCelestialPosition,
    setCelestialScale,
    setCelestialRotation,
    getLoadedCelestials: () => Array.from(loadedSet),
    getMountedSnapshots: () =>
      mountedInstances.map((inst) => ({
        id: inst.id,
        instanceKey: inst.instanceKey,
        realm: inst.realm,
        tier: inst.tier,
        visible: inst.holder.visible,
        position: [inst.holder.position.x, inst.holder.position.y, inst.holder.position.z],
        scale: inst.holder.scale.x,
      })),
    getCatalogStatus: () => assetManager.getCatalogSnapshot(),
    getLoadProgress: () => lastProgress,
    preloadDestinationCelestials,
    setQuality,
    update,
    dispose,
  };
}
