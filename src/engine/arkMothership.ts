import * as THREE from 'three';
import { PBRTextureSet } from './textures';

export interface ArkMothershipRig {
  group: THREE.Group;
  centerPosition: THREE.Vector3;
  update: (dt: number) => void;
  dispose: () => void;
}

/**
 * Generates a crisp, tight-beveled monolith cube matching the exact reference silhouette:
 * clean monumental planar faces with sharp subtle edge bevels that catch cold starlight.
 */
function createMonolithCubeGeometry(size: number, bevel: number): THREE.BufferGeometry {
  const half = size * 0.5 - bevel;
  const shape = new THREE.Shape();
  shape.moveTo(-half, -half);
  shape.lineTo(half, -half);
  shape.lineTo(half, half);
  shape.lineTo(-half, half);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: size - bevel * 2,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: bevel,
    bevelThickness: bevel,
  });
  geo.center();

  // Map each face cleanly onto [0, 1] UVs so the dense 1024x1024 mechanical armor texture reads crisply
  const uvAttr = geo.attributes.uv;
  if (uvAttr) {
    const scale = 1 / size;
    for (let i = 0; i < uvAttr.count; i++) {
      uvAttr.setXY(i, uvAttr.getX(i) * scale + 0.5, uvAttr.getY(i) * scale + 0.5);
    }
    uvAttr.needsUpdate = true;
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the Ark Mothership (方舟母舰) matching the exact reference silhouette:
 * - Strictly 27 colossal flush-fitted matte dark-slate mechanical cubes forming a crisp 3D Cross:
 *   Center (1) + 5 (+Y) + 5 (-Y) + 4 (+X) + 4 (-X) + 4 (+Z) + 4 (-Z) = 27 cubes.
 * - Tight seam lines between cubes (flush monumental cross — zero protruding collars, zero lights, zero decals).
 * - Massive cosmic scale (~1,280 units tall vs the 19-unit sub-ship).
 */
export function createArkMothership(
  blockTextures: PBRTextureSet,
  position: THREE.Vector3,
): ArkMothershipRig {
  const group = new THREE.Group();
  group.name = 'ArkMothership';
  group.position.copy(position);

  // Monumental angled orientation so all 6 arms of the 3D cross read clearly on approach
  const rotator = new THREE.Group();
  rotator.rotation.set(0.16, -0.52, 0.08);
  group.add(rotator);

  const cubeSize = 114;
  const pitch = 115.6; // Crisp 1.6-unit dark mechanical seam line between flush-aligned cubes

  // Exact 27 coordinates matching the reference:
  // 1 center + 5 upper (+Y) + 5 lower (-Y) + 4 (+X) + 4 (-X) + 4 (+Z) + 4 (-Z) = 27 cubes
  const coords: Array<[number, number, number]> = [[0, 0, 0]];
  for (let i = 1; i <= 5; i++) coords.push([0, i, 0]);
  for (let i = 1; i <= 5; i++) coords.push([0, -i, 0]);
  for (let i = 1; i <= 4; i++) coords.push([i, 0, 0]);
  for (let i = 1; i <= 4; i++) coords.push([-i, 0, 0]);
  for (let i = 1; i <= 4; i++) coords.push([0, 0, i]);
  for (let i = 1; i <= 4; i++) coords.push([0, 0, -i]);

  // Matte dark slate-black metallic monolith material (zero emissives, cold starlight reflections only)
  const monolithMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#242b38'),
    map: blockTextures.map,
    bumpMap: blockTextures.bumpMap,
    bumpScale: 3.2,
    roughnessMap: blockTextures.roughnessMap,
    roughness: 0.68,
    metalness: 0.64,
    envMapIntensity: 0.55,
  });

  // Subtle dark seam frame line between adjacent cubes
  const seamCoreMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#090b10'),
    roughness: 0.9,
    metalness: 0.35,
  });

  const cubeGeo = createMonolithCubeGeometry(cubeSize, 1.4);
  const cubesMesh = new THREE.InstancedMesh(cubeGeo, monolithMat, coords.length);
  cubesMesh.frustumCulled = false;

  // Inner dark shadow core along each arm axis so seam gaps read as deep dark mechanical joints
  const axisGeoY = new THREE.BoxGeometry(cubeSize * 0.94, pitch * 10.6, cubeSize * 0.94);
  const axisGeoX = new THREE.BoxGeometry(pitch * 8.6, cubeSize * 0.94, cubeSize * 0.94);
  const axisGeoZ = new THREE.BoxGeometry(cubeSize * 0.94, cubeSize * 0.94, pitch * 8.6);
  const axisY = new THREE.Mesh(axisGeoY, seamCoreMat);
  const axisX = new THREE.Mesh(axisGeoX, seamCoreMat);
  const axisZ = new THREE.Mesh(axisGeoZ, seamCoreMat);

  const dummy = new THREE.Object3D();
  const baseColor = new THREE.Color();

  for (let i = 0; i < coords.length; i++) {
    const [gx, gy, gz] = coords[i];
    dummy.position.set(gx * pitch, gy * pitch, gz * pitch);
    // Deterministic 90-degree face orientation variety so the dense mechanical panels look unique per cube
    dummy.rotation.set(
      ((i * 3) % 4) * (Math.PI / 2),
      ((i * 5) % 4) * (Math.PI / 2),
      ((i * 7) % 4) * (Math.PI / 2),
    );
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    cubesMesh.setMatrixAt(i, dummy.matrix);

    const shade = 0.88 + ((i * 13) % 9) * 0.024;
    baseColor.setRGB(shade, shade * 1.03, shade * 1.09);
    cubesMesh.setColorAt(i, baseColor);
  }

  cubesMesh.instanceMatrix.needsUpdate = true;
  if (cubesMesh.instanceColor) cubesMesh.instanceColor.needsUpdate = true;
  cubesMesh.computeBoundingSphere();

  rotator.add(cubesMesh, axisY, axisX, axisZ);

  // Slow, ominous cosmic rotation
  const update = (dt: number) => {
    rotator.rotation.y += dt * 0.022;
    rotator.rotation.x += dt * 0.004;
  };

  const dispose = () => {
    cubeGeo.dispose();
    axisGeoY.dispose();
    axisGeoX.dispose();
    axisGeoZ.dispose();
    monolithMat.dispose();
    seamCoreMat.dispose();
  };

  return {
    group,
    centerPosition: position.clone(),
    update,
    dispose,
  };
}
