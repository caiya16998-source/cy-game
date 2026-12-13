import * as THREE from 'three';
import { GLTFLoader, GLTF } from 'three/addons/loaders/GLTFLoader.js';

/**
 * All 12 core celestial asset identifiers defined by the Deep Space 3D Universe plan:
 * - Batch 1 (基础宇宙 — Ready): earth, sun, ringed_planet, spiral_galaxy (+ layered nebula & star textures)
 * - Batch 2 (特殊天体 — Ready): blackhole, lava_planet, ice_planet, asteroid_belt
 * - Batch 3 (高级宇宙奇观 — Ready): wormhole, supernova, alien_ring, dyson_sphere
 */
export type CelestialAssetId =
  | 'earth'
  | 'sun'
  | 'ringed_planet'
  | 'spiral_galaxy'
  | 'blackhole'
  | 'lava_planet'
  | 'ice_planet'
  | 'asteroid_belt'
  | 'wormhole'
  | 'supernova'
  | 'alien_ring'
  | 'dyson_sphere';

export type AssetBatch = 1 | 2 | 3;
export type AssetStatus = 'ready' | 'planned';
export type CosmicDepthTier = 1 | 2 | 3 | 4 | 5;

export interface CelestialAssetDescriptor {
  id: CelestialAssetId;
  nameZh: string;
  nameEn: string;
  url: string;
  batch: AssetBatch;
  status: AssetStatus;
  tier: CosmicDepthTier;
  defaultScale: number;
  emissiveIntensityCap?: number;
}

export const SPACE_ASSET_CATALOG: Record<CelestialAssetId, CelestialAssetDescriptor> = {
  // === 第一批：基础宇宙 (Batch 1 — Ready) ===
  earth: {
    id: 'earth',
    nameZh: '地球',
    nameEn: 'Earth',
    url: '/models/earth.glb',
    batch: 1,
    status: 'ready',
    tier: 4,
    defaultScale: 340,
  },
  sun: {
    id: 'sun',
    nameZh: '太阳',
    nameEn: 'Sun',
    url: '/models/sun.glb',
    batch: 1,
    status: 'ready',
    tier: 2,
    defaultScale: 640,
    emissiveIntensityCap: 1.42,
  },
  ringed_planet: {
    id: 'ringed_planet',
    nameZh: '环状行星',
    nameEn: 'Ringed Planet',
    url: '/models/ringed_planet.glb',
    batch: 1,
    status: 'ready',
    tier: 2,
    defaultScale: 520,
  },
  spiral_galaxy: {
    id: 'spiral_galaxy',
    nameZh: '螺旋星系',
    nameEn: 'Spiral Galaxy',
    url: '/models/spiral_galaxy.glb',
    batch: 1,
    status: 'ready',
    tier: 1,
    defaultScale: 2650,
    emissiveIntensityCap: 1.25,
  },

  // === 第二批：特殊天体 (Batch 2 — Ready) ===
  blackhole: {
    id: 'blackhole',
    nameZh: '黑洞',
    nameEn: 'Black Hole',
    url: '/models/blackhole.glb',
    batch: 2,
    status: 'ready',
    tier: 5,
    defaultScale: 310,
    emissiveIntensityCap: 1.42,
  },
  lava_planet: {
    id: 'lava_planet',
    nameZh: '熔岩星球',
    nameEn: 'Lava Planet',
    url: '/models/lava_planet.glb',
    batch: 2,
    status: 'ready',
    tier: 3,
    defaultScale: 480,
    emissiveIntensityCap: 1.38,
  },
  ice_planet: {
    id: 'ice_planet',
    nameZh: '冰封星球',
    nameEn: 'Ice Planet',
    url: '/models/ice_planet.glb',
    batch: 2,
    status: 'ready',
    tier: 3,
    defaultScale: 410,
    emissiveIntensityCap: 1.15,
  },
  asteroid_belt: {
    id: 'asteroid_belt',
    nameZh: '陨石带',
    nameEn: 'Asteroid Belt',
    url: '/models/asteroid_belt.glb',
    batch: 2,
    status: 'ready',
    tier: 4,
    defaultScale: 118,
  },

  // === 第三批：高级宇宙奇观 (Batch 3 — Ready) ===
  wormhole: {
    id: 'wormhole',
    nameZh: '虫洞',
    nameEn: 'Wormhole',
    url: '/models/wormhole.glb',
    batch: 3,
    status: 'ready',
    tier: 5,
    defaultScale: 580,
    emissiveIntensityCap: 1.4,
  },
  supernova: {
    id: 'supernova',
    nameZh: '超新星',
    nameEn: 'Supernova',
    url: '/models/supernova.glb',
    batch: 3,
    status: 'ready',
    tier: 2,
    defaultScale: 980,
    emissiveIntensityCap: 1.42,
  },
  alien_ring: {
    id: 'alien_ring',
    nameZh: '外星文明环形结构',
    nameEn: 'Alien Ring Megastructure',
    url: '/models/alien_ring.glb',
    batch: 3,
    status: 'ready',
    tier: 3,
    defaultScale: 520,
    emissiveIntensityCap: 1.35,
  },
  dyson_sphere: {
    id: 'dyson_sphere',
    nameZh: '戴森球',
    nameEn: 'Dyson Sphere',
    url: '/models/dyson_sphere.glb',
    batch: 3,
    status: 'ready',
    tier: 2,
    defaultScale: 720,
    emissiveIntensityCap: 1.42,
  },
};

export const SPACE_BACKGROUND_TEXTURES = {
  nebulaViolet: '/textures/nebula/deep_nebula_violet.png',
  nebulaCyan: '/textures/nebula/deep_nebula_cyan.png',
  nebulaGold: '/textures/nebula/deep_nebula_gold.png',
  starGlowSoft: '/textures/stars/star_glow_soft.png',
  distantGalaxy: '/textures/stars/distant_galaxy_silhouette.png',
} as const;

export type SpaceBackgroundTextureKey = keyof typeof SPACE_BACKGROUND_TEXTURES;

export interface SpaceAssetLoadProgress {
  loaded: number;
  total: number;
  ratio: number;
  currentId?: string;
  failed: string[];
  done: boolean;
}

export interface LoadedCelestialAsset {
  id: CelestialAssetId;
  scene: THREE.Group;
  descriptor: CelestialAssetDescriptor;
}

/**
 * Calibrates PBR textures, metallic RoomEnvironment reflections, and emissive budgets
 * on each loaded celestial GLB so UnrealBloomPass (threshold 0.88, strength 0.26) produces
 * crisp cinema contrast with zero full-frame overexposure.
 */
function calibrateCelestialScene(
  root: THREE.Object3D,
  descriptor: CelestialAssetDescriptor,
  maxAnisotropy: number,
): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;

    mesh.castShadow = false;
    mesh.receiveShadow = false;

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (!mat) continue;
      if (mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshPhysicalMaterial) {
        if (mat.map) {
          mat.map.colorSpace = THREE.SRGBColorSpace;
          mat.map.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
        }
        if (mat.emissiveMap) {
          mat.emissiveMap.colorSpace = THREE.SRGBColorSpace;
          mat.emissiveMap.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
        }
        if (mat.normalMap) {
          mat.normalMap.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
        }

        // Disable deep-space distance fog washout on distant cosmic wonders
        mat.fog = false;

        if (descriptor.emissiveIntensityCap !== undefined) {
          mat.emissiveIntensity = Math.min(
            mat.emissiveIntensity || 1.0,
            descriptor.emissiveIntensityCap,
          );
        }

        // Transparent atmospheric/coronal/ring/plume layers must not occlude stars behind them
        if (mat.transparent) {
          mat.depthWrite = false;
        }

        // Calibrate RoomEnvironment reflections per material class
        if (descriptor.id === 'alien_ring' || descriptor.id === 'dyson_sphere') {
          mat.envMapIntensity = mat.transparent ? 0.25 : 0.92;
        } else if (descriptor.id === 'ice_planet') {
          mat.envMapIntensity = mesh.name.includes('Clouds') ? 0.3 : 0.62;
        } else if (descriptor.id === 'asteroid_belt') {
          mat.envMapIntensity = 0.48;
        } else if (descriptor.id === 'earth') {
          mat.envMapIntensity = mesh.name.includes('Clouds') ? 0.3 : 0.45;
        } else if (descriptor.id === 'ringed_planet' || descriptor.id === 'lava_planet') {
          mat.envMapIntensity = 0.38;
        } else {
          mat.envMapIntensity = 0.2;
        }

        mat.needsUpdate = true;
      }
    }
  });
}

function cloneCelestialInstance(source: THREE.Group): THREE.Group {
  const clone = source.clone(true);
  clone.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map((m) => m.clone());
    } else if (mesh.material) {
      mesh.material = mesh.material.clone();
    }
  });
  return clone;
}

function disposeObjectMaterials(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      m?.dispose();
    }
  });
}

/**
 * Unified async loader & cache for all 12 Deep Space 3D Universe GLB models (Batch 1/2/3)
 * and high-resolution PNG cosmic background textures.
 */
export class SpaceAssetManager {
  private readonly gltfLoader = new GLTFLoader();
  private readonly textureLoader = new THREE.TextureLoader();

  private readonly gltfCache = new Map<CelestialAssetId, Promise<THREE.Group | null>>();
  private readonly loadedTemplates = new Map<CelestialAssetId, THREE.Group>();
  private readonly textureCache = new Map<SpaceBackgroundTextureKey, Promise<THREE.Texture | null>>();
  private readonly loadedTextures = new Map<SpaceBackgroundTextureKey, THREE.Texture>();
  private readonly failedIds = new Set<string>();

  private maxAnisotropy: number;
  private disposed = false;

  constructor(maxAnisotropy = 4) {
    this.maxAnisotropy = maxAnisotropy;
  }

  public getReadyBatchIds(batch?: AssetBatch): CelestialAssetId[] {
    return (Object.values(SPACE_ASSET_CATALOG) as CelestialAssetDescriptor[])
      .filter((d) => d.status === 'ready' && (batch === undefined || d.batch === batch))
      .map((d) => d.id);
  }

  public getCatalogSnapshot(): CelestialAssetDescriptor[] {
    return Object.values(SPACE_ASSET_CATALOG);
  }

  public isLoaded(id: CelestialAssetId): boolean {
    return this.loadedTemplates.has(id);
  }

  public getFailedIds(): string[] {
    return Array.from(this.failedIds);
  }

  /**
   * Loads a single celestial GLB (cached) and returns a ready-to-mount cloned Group.
   * Returns null gracefully if an asset fails network/parse validation.
   */
  public async loadCelestial(id: CelestialAssetId): Promise<LoadedCelestialAsset | null> {
    if (this.disposed) return null;
    const descriptor = SPACE_ASSET_CATALOG[id];
    if (!descriptor || descriptor.status !== 'ready') {
      return null;
    }

    let pending = this.gltfCache.get(id);
    if (!pending) {
      pending = new Promise<THREE.Group | null>((resolve) => {
        this.gltfLoader.load(
          descriptor.url,
          (gltf: GLTF) => {
            if (this.disposed) {
              resolve(null);
              return;
            }
            const root = gltf.scene;
            root.name = `CelestialGLB_${id}`;
            calibrateCelestialScene(root, descriptor, this.maxAnisotropy);
            this.loadedTemplates.set(id, root);
            resolve(root);
          },
          undefined,
          (err) => {
            this.failedIds.add(id);
            console.warn(`[DeepSpace3D] Failed to load ${descriptor.url}:`, err);
            resolve(null);
          },
        );
      });
      this.gltfCache.set(id, pending);
    }

    const template = await pending;
    if (!template || this.disposed) return null;

    return {
      id,
      scene: cloneCelestialInstance(template),
      descriptor,
    };
  }

  /**
   * Loads one of the layered cosmic background PNG textures (cached).
   */
  public async loadBackgroundTexture(
    key: SpaceBackgroundTextureKey,
  ): Promise<THREE.Texture | null> {
    if (this.disposed) return null;
    const url = SPACE_BACKGROUND_TEXTURES[key];

    let pending = this.textureCache.get(key);
    if (!pending) {
      pending = new Promise<THREE.Texture | null>((resolve) => {
        this.textureLoader.load(
          url,
          (tex) => {
            if (this.disposed) {
              tex.dispose();
              resolve(null);
              return;
            }
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.anisotropy = Math.min(8, Math.max(1, this.maxAnisotropy));
            tex.needsUpdate = true;
            this.loadedTextures.set(key, tex);
            resolve(tex);
          },
          undefined,
          (err) => {
            this.failedIds.add(key);
            console.warn(`[DeepSpace3D] Failed to load texture ${url}:`, err);
            resolve(null);
          },
        );
      });
      this.textureCache.set(key, pending);
    }

    return pending;
  }

  /**
   * Loads a specific list of celestial GLBs and background textures with bounded concurrency,
   * invoking per-asset ready callbacks immediately as each asset resolves (progressive mounting)
   * instead of blocking until the slowest asset completes.
   */
  public async loadAssetsProgressive(options: {
    modelIds?: CelestialAssetId[];
    textureKeys?: SpaceBackgroundTextureKey[];
    maxConcurrent?: number;
    onModelReady?: (asset: LoadedCelestialAsset) => void;
    onTextureReady?: (key: SpaceBackgroundTextureKey, texture: THREE.Texture) => void;
    onItemComplete?: (id: string) => void;
  }): Promise<{
    celestials: Map<CelestialAssetId, LoadedCelestialAsset>;
    textures: Map<SpaceBackgroundTextureKey, THREE.Texture>;
  }> {
    const modelIds = options.modelIds ?? [];
    const textureKeys = options.textureKeys ?? [];
    const maxConcurrent = Math.max(1, options.maxConcurrent ?? 3);

    const celestials = new Map<CelestialAssetId, LoadedCelestialAsset>();
    const textures = new Map<SpaceBackgroundTextureKey, THREE.Texture>();

    const queue: Array<() => Promise<void>> = [];

    for (const key of textureKeys) {
      queue.push(async () => {
        if (this.disposed) return;
        const tex = await this.loadBackgroundTexture(key);
        if (tex && !this.disposed) {
          textures.set(key, tex);
          options.onTextureReady?.(key, tex);
        }
        options.onItemComplete?.(key);
      });
    }

    for (const id of modelIds) {
      queue.push(async () => {
        if (this.disposed) return;
        const asset = await this.loadCelestial(id);
        if (asset && !this.disposed) {
          celestials.set(id, asset);
          options.onModelReady?.(asset);
        }
        options.onItemComplete?.(id);
      });
    }

    let cursor = 0;
    const workerCount = Math.min(maxConcurrent, queue.length);
    const workers: Array<Promise<void>> = [];
    for (let w = 0; w < workerCount; w++) {
      workers.push(
        (async () => {
          while (cursor < queue.length && !this.disposed) {
            const job = queue[cursor++];
            await job();
          }
        })(),
      );
    }

    await Promise.all(workers);
    return { celestials, textures };
  }

  /**
   * Preloads a specific batch (or all 3 batches when batch is omitted) along with
   * layered cosmic background textures, reporting structured progress.
   */
  public async preloadBatches(
    batches: AssetBatch[] = [1, 2, 3],
    onProgress?: (progress: SpaceAssetLoadProgress) => void,
    maxConcurrent = 4,
  ): Promise<{
    celestials: Map<CelestialAssetId, LoadedCelestialAsset>;
    textures: Map<SpaceBackgroundTextureKey, THREE.Texture>;
  }> {
    const modelIds = (Object.values(SPACE_ASSET_CATALOG) as CelestialAssetDescriptor[])
      .filter((d) => d.status === 'ready' && batches.includes(d.batch))
      .map((d) => d.id);
    const textureKeys = Object.keys(SPACE_BACKGROUND_TEXTURES) as SpaceBackgroundTextureKey[];
    const total = modelIds.length + textureKeys.length;
    let loaded = 0;

    const emit = (currentId?: string, done = false) => {
      onProgress?.({
        loaded,
        total,
        ratio: total > 0 ? loaded / total : 1,
        currentId,
        failed: this.getFailedIds(),
        done,
      });
    };

    emit(undefined, false);

    const result = await this.loadAssetsProgressive({
      modelIds,
      textureKeys,
      maxConcurrent,
      onItemComplete: (id) => {
        loaded += 1;
        emit(id, loaded >= total);
      },
    });

    emit(undefined, true);
    return result;
  }

  public async preloadBatch1(onProgress?: (progress: SpaceAssetLoadProgress) => void) {
    return this.preloadBatches([1], onProgress);
  }

  public async preloadAllBatches(onProgress?: (progress: SpaceAssetLoadProgress) => void) {
    return this.preloadBatches([1, 2, 3], onProgress);
  }

  /**
   * Releases all cached geometries, textures, and materials owned by the manager.
   */
  public dispose(): void {
    this.disposed = true;

    for (const template of this.loadedTemplates.values()) {
      template.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry?.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) {
          if (!mat) continue;
          const std = mat as THREE.MeshStandardMaterial;
          std.map?.dispose();
          std.normalMap?.dispose();
          std.roughnessMap?.dispose();
          std.metalnessMap?.dispose();
          std.emissiveMap?.dispose();
          mat.dispose();
        }
      });
    }

    for (const tex of this.loadedTextures.values()) {
      tex.dispose();
    }

    this.loadedTemplates.clear();
    this.loadedTextures.clear();
    this.gltfCache.clear();
    this.textureCache.clear();
  }
}

export { disposeObjectMaterials };
