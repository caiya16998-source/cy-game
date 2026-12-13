import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export interface LoadedModelPart {
  name: string;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}

export interface LoadedShipAsset {
  url: string;
  template: THREE.Group;
  parts: LoadedModelPart[];
}

const loader = new GLTFLoader();
const assetPromiseCache = new Map<string, Promise<LoadedShipAsset>>();

export const MODEL_URLS = {
  arkSubship: '/models/ark_subship.glb',
  veyraInterceptor: '/models/veyra_interceptor.glb',
  kharzunFrigate: '/models/kharzun_frigate.glb',
  dravokDestroyer: '/models/dravok_destroyer.glb',
  xaltorSiegeCruiser: '/models/xaltor_siege_cruiser.glb',
  vaeltharFlagship: '/models/vaelthar_flagship.glb',
  nzharMothership: '/models/nzhar_mothership.glb',
} as const;

function tuneLoadedTextures(mat: THREE.Material, maxAnisotropy: number): void {
  const std = mat as THREE.MeshStandardMaterial;
  if (std.map) {
    std.map.colorSpace = THREE.SRGBColorSpace;
    std.map.anisotropy = maxAnisotropy;
  }
  if (std.emissiveMap) {
    std.emissiveMap.colorSpace = THREE.SRGBColorSpace;
    std.emissiveMap.anisotropy = maxAnisotropy;
  }
  if (std.normalMap) std.normalMap.anisotropy = maxAnisotropy;
  if (std.roughnessMap) std.roughnessMap.anisotropy = maxAnisotropy;
  if (std.metalnessMap) std.metalnessMap.anisotropy = maxAnisotropy;
  if (std.aoMap) std.aoMap.anisotropy = maxAnisotropy;
}

function isIdentityMatrix(m: THREE.Matrix4): boolean {
  const e = m.elements;
  return (
    Math.abs(e[0] - 1) < 1e-6 &&
    Math.abs(e[5] - 1) < 1e-6 &&
    Math.abs(e[10] - 1) < 1e-6 &&
    Math.abs(e[15] - 1) < 1e-6 &&
    Math.abs(e[1]) < 1e-6 &&
    Math.abs(e[2]) < 1e-6 &&
    Math.abs(e[3]) < 1e-6 &&
    Math.abs(e[4]) < 1e-6 &&
    Math.abs(e[6]) < 1e-6 &&
    Math.abs(e[7]) < 1e-6 &&
    Math.abs(e[8]) < 1e-6 &&
    Math.abs(e[9]) < 1e-6 &&
    Math.abs(e[11]) < 1e-6 &&
    Math.abs(e[12]) < 1e-6 &&
    Math.abs(e[13]) < 1e-6 &&
    Math.abs(e[14]) < 1e-6
  );
}

function tuneLoadedScene(root: THREE.Group, maxAnisotropy: number, isAlien: boolean): void {
  root.updateMatrixWorld(true);

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.frustumCulled = false;

    const rawMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    if (rawMat) {
      tuneLoadedTextures(rawMat, maxAnisotropy);
      if (rawMat instanceof THREE.MeshStandardMaterial) {
        const isEnergy = /energy|emissive|engine/i.test(rawMat.name) || /energy|engine/i.test(obj.name);
        if (isEnergy) {
          rawMat.emissiveIntensity = isAlien ? 1.55 : 1.15;
          rawMat.envMapIntensity = 0.4;
        } else {
          rawMat.envMapIntensity = isAlien ? 0.85 : 0.78;
          // Ensure subtle self-lit hull panels remain readable in deep space shadow
          if (rawMat.emissiveMap && rawMat.emissive.r + rawMat.emissive.g + rawMat.emissive.b > 0.01) {
            rawMat.emissiveIntensity = isAlien ? 0.92 : 0.75;
          }
        }
        rawMat.needsUpdate = true;
      }
    }
  });
}

function buildInstancedParts(root: THREE.Group): LoadedModelPart[] {
  root.updateMatrixWorld(true);
  const parts: LoadedModelPart[] = [];

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const rawMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    if (!rawMat) return;

    // Reuse original geometry directly when node transform is identity (zero duplicate vertex RAM);
    // otherwise bake world transform into an instancing-ready BufferGeometry
    let instGeo: THREE.BufferGeometry;
    if (isIdentityMatrix(obj.matrixWorld)) {
      instGeo = obj.geometry;
      if (!instGeo.boundingSphere) instGeo.computeBoundingSphere();
    } else {
      instGeo = obj.geometry.clone();
      instGeo.applyMatrix4(obj.matrixWorld);
      instGeo.computeBoundingSphere();
    }

    parts.push({
      name: obj.name || 'Part',
      geometry: instGeo,
      material: rawMat,
    });
  });

  return parts;
}

/**
 * Loads and caches a GLB ship asset once per URL (deduplicating concurrent callers).
 * Returns the original template group (for hero cloning) and lazily builds baked mesh parts
 * on first `.parts` access (avoiding ~22 MB duplicate geometry RAM on hero-only capital ships).
 */
export function loadShipGlbAsset(
  url: string,
  maxAnisotropy: number,
  isAlien = false,
): Promise<LoadedShipAsset> {
  const existing = assetPromiseCache.get(url);
  if (existing) return existing;

  const promise = new Promise<LoadedShipAsset>((resolve, reject) => {
    if (typeof window === 'undefined' || typeof fetch === 'undefined') {
      reject(new Error('GLB loading requires a browser runtime'));
      return;
    }

    loader.load(
      url,
      (gltf) => {
        const template = gltf.scene;
        tuneLoadedScene(template, maxAnisotropy, isAlien);
        let cachedParts: LoadedModelPart[] | null = null;
        const asset: LoadedShipAsset = {
          url,
          template,
          get parts() {
            if (!cachedParts) {
              cachedParts = buildInstancedParts(template);
            }
            return cachedParts;
          },
        };
        resolve(asset);
      },
      undefined,
      (err) => {
        assetPromiseCache.delete(url);
        reject(err);
      },
    );
  });

  assetPromiseCache.set(url, promise);
  return promise;
}

/**
 * Deep-clones a loaded ship template with cloned materials so per-ship dynamic
 * properties (such as player engine emissive modulation) never mutate shared fleet materials.
 */
export function cloneShipWithUniqueMaterials(template: THREE.Group): {
  root: THREE.Group;
  materials: THREE.Material[];
  energyMaterials: THREE.MeshStandardMaterial[];
} {
  const root = template.clone(true);
  const materials: THREE.Material[] = [];
  const energyMaterials: THREE.MeshStandardMaterial[] = [];

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.frustumCulled = false;
    if (Array.isArray(obj.material)) {
      const clonedList = obj.material.map((m) => {
        const c = m.clone();
        materials.push(c);
        if (
          c instanceof THREE.MeshStandardMaterial &&
          (/energy|emissive|engine/i.test(c.name) || /energy|engine/i.test(obj.name))
        ) {
          energyMaterials.push(c);
        }
        return c;
      });
      obj.material = clonedList;
    } else if (obj.material) {
      const cloned = obj.material.clone();
      materials.push(cloned);
      if (
        cloned instanceof THREE.MeshStandardMaterial &&
        (/energy|emissive|engine/i.test(cloned.name) || /energy|engine/i.test(obj.name))
      ) {
        energyMaterials.push(cloned);
      }
      obj.material = cloned;
    }
  });

  return { root, materials, energyMaterials };
}
