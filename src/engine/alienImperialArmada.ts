import * as THREE from 'three';
import {
  cloneShipWithUniqueMaterials,
  loadShipGlbAsset,
  MODEL_URLS,
} from './modelLoader';

export type AlienShipClassId =
  | 'veyra'
  | 'kharzun'
  | 'dravok'
  | 'xaltor'
  | 'vaelthar'
  | 'nzhar';

export interface AlienArmadaShipSlot {
  id: string;
  classId: AlienShipClassId;
  nameZh: string;
  layer: 1 | 2 | 3;
  classIndex: number;
  baseScale: number;
  /** Distance from the Yellow Bubble toward the distant Dark Nebula when settled in formation */
  finalDistFromBubble: number;
  /** Starting distance deep inside the Dark Nebula cloud veil */
  startDistFromBubble: number;
  lateralOffset: number;
  verticalOffset: number;
  tStart: number;
  tEnd: number;
  hoverPhase: number;
  plumeOffsetZ: number;
  plumeScale: number;
}

export interface AlienImperialArmadaRig {
  group: THREE.Group;
  yellowBubblePosition: THREE.Vector3;
  yellowBubbleRadius: number;
  returnBubblePosition: THREE.Vector3;
  returnBubbleRadius: number;
  /** Deep-space Dark Nebula emergence origin (also aliased as wormholePosition for compatibility) */
  darkNebulaPosition: THREE.Vector3;
  wormholePosition: THREE.Vector3;
  /** Target quaternion aligning Lu Mo's ship (local -Z) directly toward the distant Dark Nebula */
  wormholeAlignQuaternion: THREE.Quaternion;
  /** Direction vector from the Dark Nebula toward the Yellow Bubble (armada heading) */
  armadaForward: THREE.Vector3;
  /** Exact 68-ship roster metadata for inspection & verification */
  roster: readonly AlienArmadaShipSlot[];
  preloadModels: () => void;
  setYellowBubbleVisible: (visible: boolean) => void;
  setReturnBubbleVisible: (visible: boolean) => void;
  setWormholeVisible: (visible: boolean) => void;
  setArmadaActive: (active: boolean) => void;
  setEmergenceProgress: (progress: number) => void;
  getShipCountsByClass: () => Record<AlienShipClassId, number>;
  getTotalShipCount: () => number;
  getUniformScale: () => number;
  getLoadedModelClasses: () => AlienShipClassId[];
  reset: () => void;
  update: (
    elapsedTime: number,
    camera: THREE.Camera,
    playerPos?: THREE.Vector3,
    yellowDockedMix?: number,
    returnDockedMix?: number,
  ) => void;
  dispose: () => void;
}

/**
 * Doubled Imperial Armada roster (68 ships total):
 *   16 Veyra + 16 Kharzun + 16 Dravok + 16 Xal'Tor + 2 Vael'Thar + 2 N'Zhar = 68
 */
export const ALIEN_ARMADA_TOTAL_SHIPS = 68;
export const YELLOW_BUBBLE_RADIUS = 62;
export const RETURN_BUBBLE_RADIUS = 68;
/**
 * Exact 2x runtime scale relative to the previous 1.65x armada scale (3.30x)
 * without altering any original .glb model files or geometry parameters.
 */
export const ALIEN_ARMADA_UNIFORM_SCALE = 3.30;

/** Local engine nozzle clusters per ship class: [localX, localY, localZ, radiusScale, lengthScale] */
const CLASS_NOZZLE_CLUSTERS: Record<
  AlienShipClassId,
  readonly (readonly [number, number, number, number, number])[]
> = {
  veyra: [
    [-2.7, -0.1, 8.2, 0.95, 1.0],
    [2.7, -0.1, 8.2, 0.95, 1.0],
  ],
  kharzun: [
    [-6.0, -0.25, 19.2, 1.0, 1.05],
    [6.0, -0.25, 19.2, 1.0, 1.05],
  ],
  dravok: [
    [0.0, 0.2, 35.0, 1.15, 1.15],
    [-13.8, -1.1, 32.6, 0.85, 0.96],
    [13.8, -1.1, 32.6, 0.85, 0.96],
  ],
  xaltor: [
    [0.0, 0.6, 52.6, 1.2, 1.18],
    [-22.5, -1.8, 48.6, 0.9, 1.0],
    [22.5, -1.8, 48.6, 0.9, 1.0],
  ],
  vaelthar: [
    [0.0, 0.0, 95.5, 1.32, 1.25],
    [-44.0, -4.5, 87.0, 0.95, 1.05],
    [44.0, -4.5, 87.0, 0.95, 1.05],
  ],
  nzhar: [
    [0.0, 4.0, 260.0, 1.45, 1.3],
    [-86.0, -18.0, 242.0, 1.08, 1.12],
    [86.0, -18.0, 242.0, 1.08, 1.12],
    [-160.0, 20.0, 224.0, 0.92, 0.96],
    [160.0, 20.0, 224.0, 0.92, 0.96],
  ],
};

function createYellowSpatialBubble(
  name: string,
  position: THREE.Vector3,
  radius: number,
  aimQuat: THREE.Quaternion,
  longRangeBeacon = false,
): {
  group: THREE.Group;
  update: (
    elapsedTime: number,
    camera: THREE.Camera,
    playerPos: THREE.Vector3 | undefined,
    dockedMix: number,
  ) => void;
  dispose: () => void;
} {
  const group = new THREE.Group();
  group.name = name;
  group.position.copy(position);
  group.quaternion.copy(aimQuat);
  group.visible = false;

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // 1. Outer Translucent Golden-Amber Spatial Bubble (Fresnel rim + holographic scan bands)
  const outerGeo = trackGeo(new THREE.SphereGeometry(radius, 48, 36));
  const outerMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uDocked: { value: 0 },
      },
      vertexShader: `
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        varying vec3 vLocalDir;
        void main() {
          vLocalDir = normalize(position);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uDocked;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        varying vec3 vLocalDir;

        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float ndotv = abs(dot(N, V));
          float fresnel = pow(1.0 - ndotv, 2.05);

          float latScan = smoothstep(0.91, 0.995, abs(sin(vLocalDir.y * 16.0 - uTime * 1.25)));
          float lonScan = smoothstep(0.94, 0.998, abs(sin(atan(vLocalDir.x, vLocalDir.z) * 6.0 + uTime * 0.42)));
          float flowWave = 0.5 + 0.5 * sin(vLocalDir.z * 8.0 + vLocalDir.y * 5.0 - uTime * 1.75);
          float pulse = mix(0.84 + 0.16 * sin(uTime * 2.1), 1.08 + 0.08 * sin(uTime * 3.4), uDocked);

          vec3 deepAmber = vec3(0.92, 0.54, 0.06);
          vec3 radiantGold = vec3(1.0, 0.84, 0.24);
          vec3 solarWhite = vec3(1.0, 0.97, 0.76);

          vec3 col = mix(deepAmber, radiantGold, fresnel * 0.72 + flowWave * 0.28);
          col = mix(col, solarWhite, clamp(latScan * 0.62 + lonScan * 0.36 + uDocked * 0.30, 0.0, 1.0));

          float bodyAlpha = 0.085 + flowWave * 0.06 + latScan * 0.15 + lonScan * 0.065;
          float rimAlpha = fresnel * mix(0.50, 0.68, uDocked);
          float alpha = (bodyAlpha + rimAlpha) * pulse;

          gl_FragColor = vec4(col, clamp(alpha, 0.04, 0.74));
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    }),
  );
  const outerMesh = new THREE.Mesh(outerGeo, outerMat);
  outerMesh.renderOrder = 3;
  group.add(outerMesh);

  // 2. Inner Soft Volumetric Gold Mist Shell
  const innerGeo = trackGeo(new THREE.SphereGeometry(radius * 0.66, 32, 24));
  const innerMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uDocked: { value: 0 },
      },
      vertexShader: `
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uDocked;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float fresnel = pow(1.0 - abs(dot(N, V)), 1.75);
          float breath = 0.80 + 0.20 * sin(uTime * 1.65 + 0.9);
          vec3 col = mix(vec3(0.98, 0.68, 0.10), vec3(1.0, 0.93, 0.56), fresnel * 0.65 + uDocked * 0.35);
          float alpha = (0.055 + fresnel * 0.24) * breath * (1.0 + uDocked * 0.35);
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.42));
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    }),
  );
  const innerMesh = new THREE.Mesh(innerGeo, innerMat);
  innerMesh.renderOrder = 3;
  group.add(innerMesh);

  // 3. Dual Equatorial Holographic Alignment Rings + Forward Chevron
  const ringGeo = trackGeo(new THREE.RingGeometry(radius * 0.90, radius * 0.98, 64));
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ffd84d'),
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    }),
  );
  const alignRing = new THREE.Mesh(ringGeo, ringMat);
  alignRing.renderOrder = 4;
  group.add(alignRing);

  const outerHaloRingGeo = trackGeo(new THREE.RingGeometry(radius * 1.12, radius * 1.16, 64));
  outerHaloRingGeo.rotateX(-Math.PI / 2);
  const outerHaloRingMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color('#f59e0b'),
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    }),
  );
  const outerHaloRing = new THREE.Mesh(outerHaloRingGeo, outerHaloRingMat);
  outerHaloRing.rotation.z = 0.22;
  outerHaloRing.renderOrder = 4;
  group.add(outerHaloRing);

  const chevShape = new THREE.Shape();
  chevShape.moveTo(0, -radius * 0.36);
  chevShape.lineTo(radius * 0.26, 0);
  chevShape.lineTo(radius * 0.14, 0);
  chevShape.lineTo(0, -radius * 0.19);
  chevShape.lineTo(-radius * 0.14, 0);
  chevShape.lineTo(-radius * 0.26, 0);
  chevShape.closePath();
  const chevGeo = trackGeo(new THREE.ShapeGeometry(chevShape));
  chevGeo.rotateX(Math.PI / 2);
  const chevMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color('#fef08a'),
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    }),
  );
  const chevron = new THREE.Mesh(chevGeo, chevMat);
  chevron.position.set(0, -0.5, -radius * 0.54);
  chevron.renderOrder = 4;
  group.add(chevron);

  // 4. Distant Camera-Aligned Golden Beacon Flare (long-range size for mothership retreat visibility)
  const beaconSize = longRangeBeacon ? 440 : 250;
  const beaconGeo = trackGeo(new THREE.PlaneGeometry(beaconSize, beaconSize));
  const beaconMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uDistAlpha: { value: 0.7 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uDistAlpha;
        varying vec2 vUv;
        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float r = length(p);
          if (r > 1.0) discard;
          float core = exp(-r * r * 14.0);
          float halo = exp(-r * r * 3.2) * 0.42;
          float crossFlare = exp(-abs(p.y) * 17.0) * exp(-abs(p.x) * 2.2) * 0.48
                           + exp(-abs(p.x) * 17.0) * exp(-abs(p.y) * 2.2) * 0.34;
          float pulse = 0.84 + 0.16 * sin(uTime * 2.5);
          vec3 col = mix(vec3(1.0, 0.68, 0.12), vec3(1.0, 0.96, 0.72), clamp(core * 1.15, 0.0, 1.0));
          float alpha = (core * 0.68 + halo + crossFlare) * pulse * uDistAlpha;
          if (alpha < 0.008) discard;
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.82));
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    }),
  );
  const beaconMesh = new THREE.Mesh(beaconGeo, beaconMat);
  beaconMesh.renderOrder = 4;
  group.add(beaconMesh);

  const _invParentQuat = new THREE.Quaternion();

  const update = (
    elapsedTime: number,
    camera: THREE.Camera,
    playerPos: THREE.Vector3 | undefined,
    dockedMix: number,
  ) => {
    outerMat.uniforms.uTime.value = elapsedTime;
    outerMat.uniforms.uDocked.value = dockedMix;
    innerMat.uniforms.uTime.value = elapsedTime;
    innerMat.uniforms.uDocked.value = dockedMix;
    beaconMat.uniforms.uTime.value = elapsedTime;

    outerMesh.rotation.y = elapsedTime * 0.15;
    innerMesh.rotation.y = -elapsedTime * 0.19;
    alignRing.rotation.y = elapsedTime * 0.28;
    outerHaloRing.rotation.y = -elapsedTime * 0.22;

    const ringPulse = 0.80 + 0.20 * Math.sin(elapsedTime * 2.5);
    ringMat.opacity = THREE.MathUtils.lerp(0.44, 0.78, dockedMix) * ringPulse;
    outerHaloRingMat.opacity = THREE.MathUtils.lerp(0.28, 0.56, dockedMix) * ringPulse;
    chevMat.opacity = THREE.MathUtils.lerp(0.56, 0.90, dockedMix) * ringPulse;
    chevron.position.z = -radius * 0.54 - Math.sin(elapsedTime * 2.6) * 2.2;

    _invParentQuat.copy(group.quaternion).invert();
    beaconMesh.quaternion.copy(_invParentQuat).multiply(camera.quaternion);
    const dist = playerPos ? playerPos.distanceTo(position) : 600;
    const distAlpha = THREE.MathUtils.smoothstep(dist, radius * 1.4, radius * 6.5) * (longRangeBeacon ? 0.88 : 0.76);
    beaconMat.uniforms.uDistAlpha.value = distAlpha;
    beaconMesh.visible = distAlpha > 0.01;
  };

  const dispose = () => {
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
  };

  return { group, update, dispose };
}

/**
 * Builds a colossal, ominous Deep-Space Dark Nebula (幽暗星云) ~7,600 units ahead of Dravok's fall site:
 *   - Multi-layered dark obsidian-violet absorption dust clouds blocking background starlight
 *   - Ionized cold-indigo & ghostly cyan-silver rim filaments glowing from deep inside the storm front
 *   - Internal deep imperial nebula core aura that intensifies dramatically as the 68-ship armada parts the mist
 */
function createDeepSpaceDarkNebula(
  position: THREE.Vector3,
  faceDirection: THREE.Vector3,
  nebulaRadius: number,
): {
  group: THREE.Group;
  update: (elapsedTime: number, surgeIntensity: number, armadaProgress: number) => void;
  dispose: () => void;
} {
  const group = new THREE.Group();
  group.name = 'AlienImperial_DeepSpaceDarkNebula';
  group.position.copy(position);

  // Orient local +Z directly along faceDirection (toward Lu Mo / Yellow Bubble)
  const lookHelper = new THREE.Object3D();
  lookHelper.position.copy(position);
  lookHelper.lookAt(position.clone().add(faceDirection));
  group.quaternion.copy(lookHelper.quaternion);
  group.visible = false;

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const sharedPlane = trackGeo(new THREE.PlaneGeometry(1, 1));

  // Helper shader for layered dark absorption nebula clouds with backlit ionized ridges
  const makeDarkCloudLayer = (
    seed: number,
    darkHex: string,
    midHex: string,
    rimHex: string,
    baseAlpha: number,
    additive: boolean,
  ): THREE.ShaderMaterial =>
    trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uSurge: { value: 0.25 },
          uSeed: { value: seed },
          uBaseAlpha: { value: baseAlpha },
          uDarkCol: { value: new THREE.Color(darkHex) },
          uMidCol: { value: new THREE.Color(midHex) },
          uRimCol: { value: new THREE.Color(rimHex) },
        },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform float uSurge;
          uniform float uSeed;
          uniform float uBaseAlpha;
          uniform vec3 uDarkCol;
          uniform vec3 uMidCol;
          uniform vec3 uRimCol;
          varying vec2 vUv;

          float hash(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
          }

          float noise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
              mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
              u.y
            );
          }

          float fbm(vec2 p) {
            float v = 0.0;
            float a = 0.5;
            mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
            for (int i = 0; i < 5; i++) {
              v += a * noise(p);
              p = rot * p * 2.04 + vec2(9.2, 5.7);
              a *= 0.5;
            }
            return v;
          }

          void main() {
            vec2 c = (vUv - 0.5) * 2.0;
            // Slightly wider cosmic cloud silhouette
            vec2 ec = vec2(c.x * 0.86, c.y * 1.12);
            float radial = length(ec);
            if (radial > 1.0) discard;

            vec2 drift = vec2(uTime * 0.006, -uTime * 0.004) + vec2(uSeed * 4.31, uSeed * 2.17);
            float q1 = fbm(vUv * 2.8 + drift);
            float q2 = fbm(vUv * 5.2 - drift * 1.3 + vec2(q1 * 1.15, -q1 * 0.85));
            float ridge = 1.0 - abs(q2 * 2.0 - 1.0);
            ridge = pow(clamp(ridge, 0.0, 1.0), 2.4);

            float envelope = smoothstep(1.0, 0.12, radial);
            float cloudBody = smoothstep(0.20, 0.82, q1 * 0.68 + q2 * 0.42) * envelope;

            // Backlit ionization glow concentrated near core & filament ridges
            float coreProximity = exp(-radial * radial * 2.2);
            float ionize = clamp(ridge * (0.42 + uSurge * 0.65) + coreProximity * (0.18 + uSurge * 0.36), 0.0, 1.0);

            vec3 col = mix(uDarkCol, uMidCol, smoothstep(0.28, 0.78, q2));
            col = mix(col, uRimCol, ionize * 0.82);

            float alpha = cloudBody * uBaseAlpha * (0.86 + uSurge * 0.28);
            if (alpha < 0.005) discard;
            gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.94));
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        side: THREE.DoubleSide,
        fog: false,
      }),
    );

  interface NebulaLayerEntry {
    mesh: THREE.Mesh;
    mat: THREE.ShaderMaterial;
    baseX: number;
    baseY: number;
    baseZ: number;
    partX: number;
    rotSpeed: number;
    baseAlpha: number;
  }

  const layers: NebulaLayerEntry[] = [];
  // 10 multi-depth cloud strata: deep dark dust curtains + backlit violet/indigo ionized filaments
  const layerSpecs: Array<
    [number, number, number, number, number, string, string, string, number, boolean, number, number]
  > = [
    // [x, y, z, width, height, darkHex, midHex, rimHex, alpha, additive, partX, rotSpeed]
    [0, 260, -1450, nebulaRadius * 3.8, nebulaRadius * 2.7, '#03020a', '#0c061f', '#311068', 0.92, false, 0, 0.003],
    [-1150, 420, -950, nebulaRadius * 2.9, nebulaRadius * 2.2, '#04030c', '#13092b', '#4c1d95', 0.82, false, -260, -0.004],
    [1220, 160, -900, nebulaRadius * 2.9, nebulaRadius * 2.2, '#04030c', '#0e0b2a', '#3730a3', 0.82, false, 260, 0.004],
    [0, 120, -520, nebulaRadius * 3.1, nebulaRadius * 2.1, '#060412', '#1c0d3d', '#6d28d9', 0.56, true, 0, -0.005],
    [-820, -180, -340, nebulaRadius * 2.3, nebulaRadius * 1.8, '#050410', '#111636', '#2563eb', 0.44, true, -200, 0.006],
    [860, 420, -280, nebulaRadius * 2.4, nebulaRadius * 1.8, '#050410', '#1e1042', '#7c3aed', 0.46, true, 200, -0.005],
    [0, 320, 140, nebulaRadius * 2.7, nebulaRadius * 1.9, '#04030c', '#120829', '#4338ca', 0.68, false, 0, 0.003],
    [-1380, 180, 480, nebulaRadius * 2.1, nebulaRadius * 1.6, '#05040f', '#150c30', '#5b21b6', 0.58, false, -420, -0.004],
    [1380, 220, 520, nebulaRadius * 2.1, nebulaRadius * 1.6, '#05040f', '#0d1330', '#1d4ed8', 0.58, false, 420, 0.004],
    [0, 220, 820, nebulaRadius * 2.6, nebulaRadius * 1.6, '#040614', '#16113a', '#38bdf8', 0.28, true, 0, 0.004],
  ];

  layerSpecs.forEach(([x, y, z, w, h, darkHex, midHex, rimHex, alpha, additive, partX, rotSpeed], idx) => {
    const mat = makeDarkCloudLayer(idx * 1.73 + 0.9, darkHex, midHex, rimHex, alpha, additive);
    const mesh = new THREE.Mesh(sharedPlane, mat);
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, 1);
    mesh.renderOrder = additive ? 2 : 1;
    group.add(mesh);
    layers.push({
      mesh,
      mat,
      baseX: x,
      baseY: y,
      baseZ: z,
      partX,
      rotSpeed,
      baseAlpha: alpha,
    });
  });

  // Subtle volumetric deep nebula core ionization aura (backlighting silhouettes as the armada emerges)
  const coreAuraGeo = trackGeo(new THREE.PlaneGeometry(nebulaRadius * 2.9, nebulaRadius * 2.1));
  const coreAuraMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSurge: { value: 0.25 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uSurge;
        varying vec2 vUv;
        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float r = length(vec2(p.x * 0.82, p.y * 1.15));
          if (r > 1.0) discard;
          float breath = 0.88 + 0.12 * sin(uTime * 0.55);
          float glow = exp(-r * r * 3.1) * (0.28 + uSurge * 0.44) * breath;
          float inner = exp(-r * r * 9.5) * (0.22 + uSurge * 0.36);
          vec3 deepIndigo = vec3(0.22, 0.09, 0.58);
          vec3 coldCyan = vec3(0.28, 0.68, 0.98);
          vec3 col = mix(deepIndigo, coldCyan, clamp(inner * 1.4, 0.0, 1.0));
          float alpha = clamp(glow + inner * 0.6, 0.0, 0.72);
          if (alpha < 0.005) discard;
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    }),
  );
  const coreAuraMesh = new THREE.Mesh(coreAuraGeo, coreAuraMat);
  coreAuraMesh.position.set(0, 260, -680);
  coreAuraMesh.renderOrder = 1;
  group.add(coreAuraMesh);

  const update = (elapsedTime: number, surgeIntensity: number, armadaProgress: number) => {
    coreAuraMat.uniforms.uTime.value = elapsedTime;
    coreAuraMat.uniforms.uSurge.value = surgeIntensity;

    const partMix = THREE.MathUtils.smoothstep(armadaProgress, 0.42, 0.96);
    for (let i = 0; i < layers.length; i++) {
      const l = layers[i];
      l.mat.uniforms.uTime.value = elapsedTime;
      l.mat.uniforms.uSurge.value = surgeIntensity;
      // Foreground mist curtains gently part laterally as the twin N'Zhar Motherships push through
      l.mesh.position.x = l.baseX + l.partX * partMix;
      l.mesh.position.y = l.baseY + Math.sin(elapsedTime * 0.14 + i * 1.1) * 32;
      l.mesh.rotation.z = Math.sin(elapsedTime * 0.05 + i) * 0.04 + elapsedTime * l.rotSpeed * 0.25;
      // Gently clear the frontmost veil right when Layer 3 reaches full reveal
      if (l.baseZ > 0) {
        l.mat.uniforms.uBaseAlpha.value = l.baseAlpha * THREE.MathUtils.lerp(1.0, 0.56, partMix);
      }
    }
  };

  const dispose = () => {
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
  };

  return { group, update, dispose };
}

function createImperialPlumeMaterial(isWakeHalo = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCoreColor: { value: new THREE.Color(isWakeHalo ? '#7dd3fc' : '#e0f7ff') },
      uMidColor: { value: new THREE.Color(isWakeHalo ? '#4f46e5' : '#60a5fa') },
      uOuterColor: { value: new THREE.Color(isWakeHalo ? '#3b0764' : '#6d28d9') },
      uIntensity: { value: isWakeHalo ? 0.58 : 1.35 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uCoreColor;
      uniform vec3 uMidColor;
      uniform vec3 uOuterColor;
      uniform float uIntensity;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        float axial = clamp(vUv.y, 0.0, 1.0);
        float ndotv = abs(dot(normalize(vNormal), normalize(vViewPos)));
        float edgeSoft = pow(clamp(ndotv, 0.0, 1.0), ${isWakeHalo ? '1.15' : '1.35'});
        float ripple = 0.86 + 0.14 * sin(axial * 26.0 - uTime * 20.0);
        float nozzleHot = pow(axial, ${isWakeHalo ? '1.45' : '1.75'});
        float alpha = nozzleHot * edgeSoft * ripple * ${isWakeHalo ? '0.52' : '0.92'};
        vec3 col = mix(uOuterColor, uMidColor, smoothstep(0.15, 0.72, axial));
        col = mix(col, uCoreColor, pow(axial, 2.2) * (0.45 + 0.55 * edgeSoft));
        gl_FragColor = vec4(col * uIntensity, clamp(alpha, 0.0, 0.96));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  });
}

function createNebulaMistMaterial(seed: number, tintHex: string, edgeHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0.0 },
      uSeed: { value: seed },
      uTint: { value: new THREE.Color(tintHex) },
      uEdge: { value: new THREE.Color(edgeHex) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uOpacity;
      uniform float uSeed;
      uniform vec3 uTint;
      uniform vec3 uEdge;
      varying vec2 vUv;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = p * 2.05 + vec2(13.7, 7.3);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec2 centered = (vUv - 0.5) * 2.0;
        float radial = length(centered);
        if (radial > 1.0) discard;

        vec2 drift = vec2(uTime * 0.008, -uTime * 0.005) + vec2(uSeed * 3.1, uSeed * 1.7);
        float cloud = fbm(vUv * 3.4 + drift);
        float wisp = fbm(vUv * 6.4 - drift * 1.4);
        float mask = smoothstep(1.0, 0.14, radial);
        float density = smoothstep(0.22, 0.84, cloud * 0.72 + wisp * 0.38) * mask;

        vec3 col = mix(uTint, uEdge, smoothstep(0.35, 0.85, wisp) * 0.68);
        float alpha = density * uOpacity;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  });
}

/**
 * Builds the doubled 68-ship Deep-Space Imperial Alien Armada formation table across 3 Spatial Depth Layers
 * at 2x runtime scale (3.30x) emerging slowly out of the distant Dark Nebula (~7,600 units away),
 * choreographed to the 56-second musical arc of "The Iron Monolith":
 *   Layer 1 (64 ships):
 *     - 16× Veyra级·裂空战机          (frontmost twin-wave vanguard strike spearhead)
 *     - 16× Kharzun级·毁灭者护卫舰    (forward port & starboard heavy escort wings)
 *     - 16× Dravok级·黑曜石驱逐舰     (mid-tier obsidian heavy main battle wall)
 *     - 16× Xal'Tor级·裂隙攻城巡洋舰  (rear colossal siege cruiser crescent)
 *   Layer 2 (2 ships):
 *     - 2× Vael'Thar级·虚空王座旗舰   (twin armada command flagships dominating center)
 *   Layer 3 (2 ships):
 *     - 2× N'Zhar级·空寂王庭母舰      (twin monumental strategic star fortresses emerging from the dark nebula core)
 */
function buildArmadaRoster(nebulaDist: number): AlienArmadaShipSlot[] {
  const slots: AlienArmadaShipSlot[] = [];
  const deepNebulaStart = Math.max(6600, nebulaDist - 120);

  // 1. 16× Veyra级·裂空战机 — 2 staggered 8-ship vanguard spearhead waves
  // Hull @ 3.3x: 47.9W x 6.6H x 52.8L (generous >130u separation on every axis)
  const veyraOffsets: Array<[number, number, number]> = [
    [-160, 75, 1180],
    [160, 75, 1180],
    [-340, -45, 1265],
    [340, -45, 1265],
    [-530, 125, 1350],
    [530, 125, 1350],
    [-255, -155, 1415],
    [255, -155, 1415],
    [-710, -20, 1495],
    [710, -20, 1495],
    [-440, 215, 1560],
    [440, 215, 1560],
    [-865, 150, 1630],
    [865, 150, 1630],
    [-580, -235, 1690],
    [580, -235, 1690],
  ];
  veyraOffsets.forEach(([lat, vert, finalDist], i) => {
    const wave = Math.floor(i / 2);
    slots.push({
      id: `Veyra_${String(i + 1).padStart(2, '0')}`,
      classId: 'veyra',
      nameZh: 'Veyra级·裂空战机',
      layer: 1,
      classIndex: i,
      baseScale: ALIEN_ARMADA_UNIFORM_SCALE,
      finalDistFromBubble: finalDist,
      startDistFromBubble: deepNebulaStart - 900 + wave * 60,
      lateralOffset: lat,
      verticalOffset: vert,
      // Stir in deep nebula during sub-bass drone, pierce out right on the 16s percussion BOOM (~0.28)
      tStart: 0.03 + wave * 0.022,
      tEnd: 0.44 + wave * 0.024,
      hoverPhase: i * 0.61,
      plumeOffsetZ: 8.6,
      plumeScale: 1.55,
    });
  });

  // 2. 16× Kharzun级·毁灭者护卫舰 — 8 port + 8 starboard twin-wing escort screens
  // Hull @ 3.3x: 82.8W x 14.9H x 125.4L
  const kharzunOffsets: Array<[number, number, number]> = [
    // Port Wing (8)
    [-740, 115, 1820],
    [-980, -75, 1930],
    [-1210, 205, 2040],
    [-860, -245, 2110],
    [-1440, 25, 2195],
    [-1120, 320, 2265],
    [-1650, -165, 2340],
    [-1340, -345, 2410],
    // Starboard Wing (8)
    [740, 115, 1820],
    [980, -75, 1930],
    [1210, 205, 2040],
    [860, -245, 2110],
    [1440, 25, 2195],
    [1120, 320, 2265],
    [1650, -165, 2340],
    [1340, -345, 2410],
  ];
  kharzunOffsets.forEach(([lat, vert, finalDist], i) => {
    const rank = i % 8;
    slots.push({
      id: `Kharzun_${String(i + 1).padStart(2, '0')}`,
      classId: 'kharzun',
      nameZh: 'Kharzun级·毁灭者护卫舰',
      layer: 1,
      classIndex: i,
      baseScale: ALIEN_ARMADA_UNIFORM_SCALE,
      finalDistFromBubble: finalDist,
      startDistFromBubble: deepNebulaStart - 600 + rank * 55,
      lateralOffset: lat,
      verticalOffset: vert,
      tStart: 0.14 + rank * 0.022,
      tEnd: 0.56 + rank * 0.022,
      hoverPhase: 1.3 + i * 0.52,
      plumeOffsetZ: 19.6,
      plumeScale: 2.85,
    });
  });

  // 3. 16× Dravok级·黑曜石驱逐舰 — Tiered mid heavy main battle wall (strictly forward of Vael'Thar Z)
  // Hull @ 3.3x: 171.9W x 38.0H x 231.0L (dist 2520..3110 -> max back edge 3225 < Vael'Thar front edge 3336)
  const dravokOffsets: Array<[number, number, number]> = [
    [-460, 210, 2520],
    [460, 210, 2520],
    [-920, -175, 2610],
    [920, -175, 2610],
    [-1380, 290, 2705],
    [1380, 290, 2705],
    [-640, -345, 2785],
    [640, -345, 2785],
    [-1840, 65, 2875],
    [1840, 65, 2875],
    [-1150, 445, 2950],
    [1150, 445, 2950],
    [-1620, -395, 3030],
    [1620, -395, 3030],
    [-2120, -150, 3110],
    [2120, -150, 3110],
  ];
  dravokOffsets.forEach(([lat, vert, finalDist], i) => {
    const pair = Math.floor(i / 2);
    slots.push({
      id: `Dravok_${String(i + 1).padStart(2, '0')}`,
      classId: 'dravok',
      nameZh: 'Dravok级·黑曜石驱逐舰',
      layer: 1,
      classIndex: i,
      baseScale: ALIEN_ARMADA_UNIFORM_SCALE,
      finalDistFromBubble: finalDist,
      startDistFromBubble: deepNebulaStart - 360 + pair * 50,
      lateralOffset: lat,
      verticalOffset: vert,
      // Advance steadily on the heavy imperial war drums (16s..40s)
      tStart: 0.24 + pair * 0.026,
      tEnd: 0.66 + pair * 0.025,
      hoverPhase: 2.7 + i * 0.49,
      plumeOffsetZ: 35.5,
      plumeScale: 4.5,
    });
  });

  // 4. 16× Xal'Tor级·裂隙攻城巡洋舰 — Rear heavy siege crescent wall (strictly behind Vael'Thar & ahead of N'Zhar)
  // Hull @ 3.3x: 268.3W x 55.8H x 346.5L (dist 4260..4990 -> front 4086 > Vael'Thar back 3964; back 5164 < N'Zhar front 5322)
  const xaltorOffsets: Array<[number, number, number]> = [
    [-760, 460, 4260],
    [760, 460, 4260],
    [-1440, 145, 4370],
    [1440, 145, 4370],
    [-1080, -420, 4480],
    [1080, -420, 4480],
    [-2080, 340, 4585],
    [2080, 340, 4585],
    [-1760, -290, 4690],
    [1760, -290, 4690],
    [-2640, 40, 4795],
    [2640, 40, 4795],
    [-1360, 680, 4895],
    [1360, 680, 4895],
    [-2380, -560, 4990],
    [2380, -560, 4990],
  ];
  xaltorOffsets.forEach(([lat, vert, finalDist], i) => {
    const pair = Math.floor(i / 2);
    slots.push({
      id: `XalTor_${String(i + 1).padStart(2, '0')}`,
      classId: 'xaltor',
      nameZh: "Xal'Tor级·裂隙攻城巡洋舰",
      layer: 1,
      classIndex: i,
      baseScale: ALIEN_ARMADA_UNIFORM_SCALE,
      finalDistFromBubble: finalDist,
      startDistFromBubble: deepNebulaStart - 120 + pair * 40,
      lateralOffset: lat,
      verticalOffset: vert,
      tStart: 0.34 + pair * 0.026,
      tEnd: 0.76 + pair * 0.025,
      hoverPhase: 4.1 + i * 0.44,
      plumeOffsetZ: 53.0,
      plumeScale: 6.4,
    });
  });

  // 5. 2× Vael'Thar级·虚空王座旗舰 — Layer 2 Grand Twin Command Flagships (center dominance)
  // Hull @ 3.3x: 554.4W x 196.4H x 627.0L (lat ±620 -> 1240 center-to-center >> 554.4 width; dist 3650 -> 3336..3964)
  const vaeltharOffsets: Array<[number, number, number]> = [
    [-620, 230, 3650],
    [620, 230, 3650],
  ];
  vaeltharOffsets.forEach(([lat, vert, finalDist], i) => {
    slots.push({
      id: `VaelThar_Flagship_${String(i + 1).padStart(2, '0')}`,
      classId: 'vaelthar',
      nameZh: "Vael'Thar级·虚空王座旗舰",
      layer: 2,
      classIndex: i,
      baseScale: ALIEN_ARMADA_UNIFORM_SCALE,
      finalDistFromBubble: finalDist,
      startDistFromBubble: deepNebulaStart + 180,
      lateralOffset: lat,
      verticalOffset: vert,
      // Glide out majestically with the grand 32s brass & choir swell (~0.57)
      tStart: 0.44 + i * 0.025,
      tEnd: 0.89 + i * 0.025,
      hoverPhase: 0.35 + i * 1.45,
      plumeOffsetZ: 96.0,
      plumeScale: 10.8,
    });
  });

  // 6. 2× N'Zhar级·空寂王庭母舰 — Layer 3 Twin Colossal Strategic Star Fortresses parting the Dark Nebula core
  // Hull @ 3.3x: 1636.8W x 739.2H x 1716.0L (lat ±1420 -> 2840 center-to-center >> 1636.8 width; dist 6180 -> 5322..7038)
  const nzharOffsets: Array<[number, number, number]> = [
    [-1420, 680, 6180],
    [1420, 680, 6180],
  ];
  nzharOffsets.forEach(([lat, vert, finalDist], i) => {
    slots.push({
      id: `NZhar_Mothership_${String(i + 1).padStart(2, '0')}`,
      classId: 'nzhar',
      nameZh: "N'Zhar级·空寂王庭母舰",
      layer: 3,
      classIndex: i,
      baseScale: ALIEN_ARMADA_UNIFORM_SCALE,
      finalDistFromBubble: finalDist,
      startDistFromBubble: deepNebulaStart + 820,
      lateralOffset: lat,
      verticalOffset: vert,
      // Emerge slowly from silhouette through dark nebula mist, locking on the 56s climax impact (t = 1.00)
      tStart: 0.50 + i * 0.025,
      tEnd: 0.985 + i * 0.015,
      hoverPhase: 1.15 + i * 1.8,
      plumeOffsetZ: 262.0,
      plumeScale: 21.5,
    });
  });

  return slots;
}

/**
 * Builds the post-Dravok continuation set-piece inside Realm B ('destination'):
 *   1. Glowing Yellow Spatial Bubble #1 at Dravok's fall coordinates
 *   2. Colossal Deep-Space Dark Nebula (~7,600 units ahead) with volumetric dark clouds & ionized rims
 *   3. The 68-Ship Deep-Space Imperial Alien Armada at 2x scale (3.30x) slowly emerging in 3 depth layers
 *      with multi-nozzle glowing plasma plumes and enhanced dramatic rim/key imperial lighting
 *   4. Final Retreat Yellow Spatial Bubble #2 near the Ark Mothership (triggers "感谢试玩" ending)
 */
export function createAlienImperialArmada(
  yellowBubblePosition: THREE.Vector3,
  darkNebulaPosition: THREE.Vector3,
  returnBubblePosition: THREE.Vector3,
  mothershipCenter: THREE.Vector3,
  nebulaRadius = 3200,
  maxAnisotropy = 4,
): AlienImperialArmadaRig {
  const group = new THREE.Group();
  group.name = 'AlienImperialArmada_68_And_DarkNebula';

  const worldUp = new THREE.Vector3(0, 1, 0);
  const corridorVec = yellowBubblePosition.clone().sub(darkNebulaPosition);
  const nebulaDist = corridorVec.length();
  const armadaForward = corridorVec.clone().normalize(); // Dark Nebula -> Yellow Bubble
  const toNebulaDir = armadaForward.clone().negate();    // Yellow Bubble -> Dark Nebula

  const basisRight = new THREE.Vector3().crossVectors(armadaForward, worldUp).normalize();
  const basisUp = new THREE.Vector3().crossVectors(basisRight, armadaForward).normalize();

  // Quaternion for armada ships (local -Z faces armadaForward, i.e., toward Lu Mo)
  const lookHelper = new THREE.Object3D();
  lookHelper.position.set(0, 0, 0);
  lookHelper.up.copy(basisUp);
  lookHelper.lookAt(armadaForward.clone().negate());
  const armadaBaseQuat = lookHelper.quaternion.clone();

  // Quaternion for Lu Mo's ship when aligned toward the distant Dark Nebula (local -Z faces toNebulaDir)
  const playerRight = new THREE.Vector3().crossVectors(toNebulaDir, worldUp).normalize();
  const playerUp = new THREE.Vector3().crossVectors(playerRight, toNebulaDir).normalize();
  lookHelper.up.copy(playerUp);
  lookHelper.lookAt(toNebulaDir.clone().negate());
  const wormholeAlignQuaternion = lookHelper.quaternion.clone();

  // Quaternion for Return Yellow Bubble facing toward the Ark Mothership
  const toMothershipDir = mothershipCenter.clone().sub(returnBubblePosition).normalize();
  const retRight = new THREE.Vector3().crossVectors(toMothershipDir, worldUp).normalize();
  const retUp = new THREE.Vector3().crossVectors(retRight, toMothershipDir).normalize();
  lookHelper.up.copy(retUp);
  lookHelper.lookAt(toMothershipDir.clone().negate());
  const returnBubbleQuat = lookHelper.quaternion.clone();

  // 1. Yellow Spatial Bubble #1 at Dravok's fall location
  const yellowBubble = createYellowSpatialBubble(
    'DravokFall_YellowSpatialBubble',
    yellowBubblePosition,
    YELLOW_BUBBLE_RADIUS,
    wormholeAlignQuaternion,
    false,
  );
  group.add(yellowBubble.group);

  // 2. Final Retreat Yellow Spatial Bubble #2 near the Ark Mothership
  const returnBubble = createYellowSpatialBubble(
    'ArkMothership_ReturnYellowBubble',
    returnBubblePosition,
    RETURN_BUBBLE_RADIUS,
    returnBubbleQuat,
    true,
  );
  group.add(returnBubble.group);

  // 3. Colossal Deep-Space Dark Nebula ahead of Dravok's fall site
  const darkNebula = createDeepSpaceDarkNebula(
    darkNebulaPosition,
    armadaForward,
    nebulaRadius,
  );
  group.add(darkNebula.group);

  // 4. Armada container (hidden until post-yellow-bubble dialogue concludes)
  const armadaGroup = new THREE.Group();
  armadaGroup.name = 'AlienImperialArmada_68';
  armadaGroup.visible = false;
  group.add(armadaGroup);

  // 5. Dedicated Cinematic Imperial Lighting Rig (active only during armada reveal)
  //    Carves dramatic cold violet-indigo rim highlights & crisp ice-silver armor speculars!
  const armadaLightTarget = new THREE.Object3D();
  armadaLightTarget.position.copy(yellowBubblePosition).addScaledVector(toNebulaDir, 3200);
  armadaGroup.add(armadaLightTarget);

  const nebulaRimLight = new THREE.DirectionalLight('#8b5cf6', 0);
  nebulaRimLight.position
    .copy(darkNebulaPosition)
    .addScaledVector(basisUp, 1800)
    .addScaledVector(toNebulaDir, 1200);
  nebulaRimLight.target = armadaLightTarget;
  armadaGroup.add(nebulaRimLight);

  const imperialKeyLight = new THREE.DirectionalLight('#cbe8ff', 0);
  imperialKeyLight.position
    .copy(yellowBubblePosition)
    .addScaledVector(basisRight, 2600)
    .addScaledVector(basisUp, 2100)
    .addScaledVector(armadaForward, 1400);
  imperialKeyLight.target = armadaLightTarget;
  armadaGroup.add(imperialKeyLight);

  const nebulaCorePointLight = new THREE.PointLight('#7c3aed', 0, 14500, 1.05);
  nebulaCorePointLight.position
    .copy(darkNebulaPosition)
    .addScaledVector(armadaForward, 1400)
    .addScaledVector(basisUp, 420);
  armadaGroup.add(nebulaCorePointLight);

  const roster = buildArmadaRoster(nebulaDist);
  if (roster.length !== ALIEN_ARMADA_TOTAL_SHIPS) {
    throw new Error(`Expected strictly ${ALIEN_ARMADA_TOTAL_SHIPS} armada ships, built ${roster.length}`);
  }

  // Precompute exact multi-nozzle GPU instance slot ranges across all 68 ships
  const slotNozzleBaseIndex: number[] = [];
  let totalNozzleInstances = 0;
  for (let i = 0; i < roster.length; i++) {
    slotNozzleBaseIndex.push(totalNozzleInstances);
    totalNozzleInstances += CLASS_NOZZLE_CLUSTERS[roster[i].classId].length;
  }

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // Layer 2/3 Volumetric Dark Nebula Shroud Bank parting as the giant capital ships emerge
  interface MistLayerSpec {
    mesh: THREE.Mesh;
    mat: THREE.ShaderMaterial;
    baseDist: number;
    baseLat: number;
    baseVert: number;
    baseOpacity: number;
    partSpread: number;
  }
  const mistLayers: MistLayerSpec[] = [];
  const mistConfigs: Array<[number, number, number, number, number, string, string, number]> = [
    [4550, -950, 320, 3600, 0.52, '#070412', '#3b1d6e', -620],
    [4620, 950, 360, 3600, 0.52, '#070412', '#2e1a66', 620],
    [5180, 0, 420, 4500, 0.60, '#05030e', '#4c1d95', 0],
    [5680, -1350, 560, 4800, 0.56, '#080518', '#312e81', -480],
    [5740, 1350, 520, 4800, 0.56, '#080518', '#1e1b4b', 480],
    [6350, 0, 580, 5800, 0.68, '#04020b', '#3b0764', 0],
    [6950, 0, 540, 6600, 0.64, '#05030f', '#4338ca', 0],
  ];
  const sharedMistGeo = trackGeo(new THREE.PlaneGeometry(1, 1));
  mistConfigs.forEach(([dist, lat, vert, size, baseOpacity, tint, edge, partSpread], idx) => {
    const mat = trackMat(createNebulaMistMaterial(idx + 1.37, tint, edge));
    const mesh = new THREE.Mesh(sharedMistGeo, mat);
    mesh.scale.set(size, size * 0.72, 1);
    mesh.renderOrder = 2;
    armadaGroup.add(mesh);
    mistLayers.push({
      mesh,
      mat,
      baseDist: dist,
      baseLat: lat,
      baseVert: vert,
      baseOpacity,
      partSpread,
    });
  });

  // Dual-Layer GPU-Instanced Imperial Thruster Plumes (2 draw calls total for all ~180 nozzles across 68 ships!)
  // 1) Bright Electric-Cyan/Violet Plasma Core Cone
  const plumeCoreGeo = trackGeo(new THREE.ConeGeometry(1.35, 13.5, 12, 1, true));
  plumeCoreGeo.rotateX(-Math.PI / 2);
  plumeCoreGeo.translate(0, 0, 6.75);
  const plumeCoreMat = trackMat(createImperialPlumeMaterial(false));
  const plumeCoreInstanced = new THREE.InstancedMesh(plumeCoreGeo, plumeCoreMat, totalNozzleInstances);
  plumeCoreInstanced.name = 'AlienArmada_EnginePlumeCores';
  plumeCoreInstanced.frustumCulled = false;
  armadaGroup.add(plumeCoreInstanced);

  // 2) Long Volumetric Cold-Violet Ion Wake Cone (visible even from front-quarter / long range)
  const plumeWakeGeo = trackGeo(new THREE.ConeGeometry(2.65, 24.0, 12, 1, true));
  plumeWakeGeo.rotateX(-Math.PI / 2);
  plumeWakeGeo.translate(0, 0, 12.0);
  const plumeWakeMat = trackMat(createImperialPlumeMaterial(true));
  const plumeWakeInstanced = new THREE.InstancedMesh(plumeWakeGeo, plumeWakeMat, totalNozzleInstances);
  plumeWakeInstanced.name = 'AlienArmada_EnginePlumeWakes';
  plumeWakeInstanced.frustumCulled = false;
  armadaGroup.add(plumeWakeInstanced);

  const _zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < totalNozzleInstances; i++) {
    plumeCoreInstanced.setMatrixAt(i, _zeroMatrix);
    plumeWakeInstanced.setMatrixAt(i, _zeroMatrix);
  }
  plumeCoreInstanced.instanceMatrix.needsUpdate = true;
  plumeWakeInstanced.instanceMatrix.needsUpdate = true;

  const instancedBatchesByClass: Record<'veyra' | 'kharzun' | 'dravok' | 'xaltor', THREE.InstancedMesh[]> = {
    veyra: [],
    kharzun: [],
    dravok: [],
    xaltor: [],
  };

  // Dedicated twin pivots for Layer 2 (2× Vael'Thar Flagships) and Layer 3 (2× N'Zhar Motherships)
  interface HeroVesselRig {
    pivot: THREE.Group;
    hullMats: THREE.MeshStandardMaterial[];
    hullBaseColors: THREE.Color[];
    energyMats: THREE.MeshStandardMaterial[];
  }
  const flagshipRigs: HeroVesselRig[] = [0, 1].map((idx) => {
    const pivot = new THREE.Group();
    pivot.name = `AlienArmada_VaelThar_Flagship_0${idx + 1}`;
    pivot.visible = false;
    armadaGroup.add(pivot);
    return { pivot, hullMats: [], hullBaseColors: [], energyMats: [] };
  });

  const mothershipRigs: HeroVesselRig[] = [0, 1].map((idx) => {
    const pivot = new THREE.Group();
    pivot.name = `AlienArmada_NZhar_Mothership_0${idx + 1}`;
    pivot.visible = false;
    armadaGroup.add(pivot);
    return { pivot, hullMats: [], hullBaseColors: [], energyMats: [] };
  });

  const loadedClasses = new Set<AlienShipClassId>();
  let preloadStarted = false;
  let disposed = false;

  const CLASS_URLS: Record<AlienShipClassId, string> = {
    veyra: MODEL_URLS.veyraInterceptor,
    kharzun: MODEL_URLS.kharzunFrigate,
    dravok: MODEL_URLS.dravokDestroyer,
    xaltor: MODEL_URLS.xaltorSiegeCruiser,
    vaelthar: MODEL_URLS.vaeltharFlagship,
    nzhar: MODEL_URLS.nzharMothership,
  };

  const preloadModels = () => {
    if (preloadStarted || disposed) return;
    preloadStarted = true;

    const instancedClasses: Array<'veyra' | 'kharzun' | 'dravok' | 'xaltor'> = [
      'veyra',
      'kharzun',
      'dravok',
      'xaltor',
    ];
    for (const cls of instancedClasses) {
      loadShipGlbAsset(CLASS_URLS[cls], maxAnisotropy, true)
        .then((asset) => {
          if (disposed) return;
          for (const part of asset.parts) {
            const im = new THREE.InstancedMesh(part.geometry, part.material, 16);
            im.name = `AlienArmadaBatch_${cls}_${part.name}`;
            im.frustumCulled = false;
            for (let i = 0; i < 16; i++) {
              im.setMatrixAt(i, _zeroMatrix);
            }
            im.instanceMatrix.needsUpdate = true;
            armadaGroup.add(im);
            instancedBatchesByClass[cls].push(im);
          }
          loadedClasses.add(cls);
        })
        .catch(() => {
          // Safe no-op in headless verification environments
        });
    }

    loadShipGlbAsset(CLASS_URLS.vaelthar, maxAnisotropy, true)
      .then((asset) => {
        if (disposed) return;
        for (const rig of flagshipRigs) {
          const cloned = cloneShipWithUniqueMaterials(asset.template);
          materials.push(...cloned.materials);
          rig.energyMats = cloned.energyMaterials;
          const energySet = new Set<THREE.Material>(cloned.energyMaterials);
          rig.hullMats = [];
          rig.hullBaseColors = [];
          for (const m of cloned.materials) {
            if (m instanceof THREE.MeshStandardMaterial && !energySet.has(m)) {
              rig.hullMats.push(m);
              rig.hullBaseColors.push(m.color.clone());
            }
          }
          rig.pivot.add(cloned.root);
        }
        loadedClasses.add('vaelthar');
      })
      .catch(() => {});

    loadShipGlbAsset(CLASS_URLS.nzhar, maxAnisotropy, true)
      .then((asset) => {
        if (disposed) return;
        for (const rig of mothershipRigs) {
          const cloned = cloneShipWithUniqueMaterials(asset.template);
          materials.push(...cloned.materials);
          rig.energyMats = cloned.energyMaterials;
          const energySet = new Set<THREE.Material>(cloned.energyMaterials);
          rig.hullMats = [];
          rig.hullBaseColors = [];
          for (const m of cloned.materials) {
            if (m instanceof THREE.MeshStandardMaterial && !energySet.has(m)) {
              rig.hullMats.push(m);
              rig.hullBaseColors.push(m.color.clone());
            }
          }
          rig.pivot.add(cloned.root);
        }
        loadedClasses.add('nzhar');
      })
      .catch(() => {});
  };

  let armadaActive = false;
  let emergenceProgress = 0;

  // Reusable per-frame math objects (zero GC)
  const _pos = new THREE.Vector3();
  const _quat = new THREE.Quaternion();
  const _scaleVec = new THREE.Vector3();
  const _mat = new THREE.Matrix4();
  const _plumeLocal = new THREE.Matrix4();
  const _plumeScaleMat = new THREE.Matrix4();
  const _plumeMat = new THREE.Matrix4();
  const _hoverEuler = new THREE.Euler();
  const _hoverQuat = new THREE.Quaternion();
  const _silhouetteColor = new THREE.Color('#070612');

  const setYellowBubbleVisible = (visible: boolean) => {
    yellowBubble.group.visible = visible;
  };

  const setReturnBubbleVisible = (visible: boolean) => {
    returnBubble.group.visible = visible;
  };

  const setWormholeVisible = (visible: boolean) => {
    darkNebula.group.visible = visible;
  };

  const setArmadaActive = (active: boolean) => {
    armadaActive = active;
    armadaGroup.visible = active;
    if (active) {
      darkNebula.group.visible = true;
      preloadModels();
    } else {
      nebulaRimLight.intensity = 0;
      imperialKeyLight.intensity = 0;
      nebulaCorePointLight.intensity = 0;
    }
  };

  const setEmergenceProgress = (progress: number) => {
    emergenceProgress = THREE.MathUtils.clamp(progress, 0, 1);
  };

  const getShipCountsByClass = (): Record<AlienShipClassId, number> => {
    const counts: Record<AlienShipClassId, number> = {
      veyra: 0,
      kharzun: 0,
      dravok: 0,
      xaltor: 0,
      vaelthar: 0,
      nzhar: 0,
    };
    for (const slot of roster) {
      counts[slot.classId] += 1;
    }
    return counts;
  };

  const reset = () => {
    yellowBubble.group.visible = false;
    returnBubble.group.visible = false;
    darkNebula.group.visible = false;
    armadaActive = false;
    armadaGroup.visible = false;
    emergenceProgress = 0;
    nebulaRimLight.intensity = 0;
    imperialKeyLight.intensity = 0;
    nebulaCorePointLight.intensity = 0;
    flagshipRigs.forEach((r) => {
      r.pivot.visible = false;
    });
    mothershipRigs.forEach((r) => {
      r.pivot.visible = false;
    });
    for (let i = 0; i < totalNozzleInstances; i++) {
      plumeCoreInstanced.setMatrixAt(i, _zeroMatrix);
      plumeWakeInstanced.setMatrixAt(i, _zeroMatrix);
    }
    plumeCoreInstanced.instanceMatrix.needsUpdate = true;
    plumeWakeInstanced.instanceMatrix.needsUpdate = true;
    for (const cls of ['veyra', 'kharzun', 'dravok', 'xaltor'] as const) {
      for (const im of instancedBatchesByClass[cls]) {
        for (let i = 0; i < 16; i++) {
          im.setMatrixAt(i, _zeroMatrix);
        }
        im.instanceMatrix.needsUpdate = true;
      }
    }
  };

  const _flagshipProgress = [0, 0];
  const _mothershipProgress = [0, 0];

  const update = (
    elapsedTime: number,
    camera: THREE.Camera,
    playerPos?: THREE.Vector3,
    yellowDockedMix = 0,
    returnDockedMix = 0,
  ) => {
    if (yellowBubble.group.visible) {
      yellowBubble.update(elapsedTime, camera, playerPos, yellowDockedMix);
    }
    if (returnBubble.group.visible) {
      returnBubble.update(elapsedTime, camera, playerPos, returnDockedMix);
    }
    if (darkNebula.group.visible) {
      // Musical-sync ionization surge: rises at 16s BOOM (~0.28), peaks at 32s choir (~0.57) & 56s climax (~1.0)
      const boomPulse = Math.exp(-Math.pow((emergenceProgress - 0.285) * 14, 2)) * 0.45;
      const choirPulse = Math.exp(-Math.pow((emergenceProgress - 0.57) * 9, 2)) * 0.55;
      const climaxBuild = THREE.MathUtils.smoothstep(emergenceProgress, 0.72, 1.0) * 0.65;
      const surge = armadaActive
        ? THREE.MathUtils.clamp(0.28 + boomPulse + choirPulse + climaxBuild, 0.24, 1.25)
        : 0.22;
      darkNebula.update(elapsedTime, surge, armadaActive ? emergenceProgress : 0);
    }

    if (!armadaActive) return;

    plumeCoreMat.uniforms.uTime.value = elapsedTime;
    plumeWakeMat.uniforms.uTime.value = elapsedTime;

    // Modulate enhanced cinematic Imperial Lighting Rig across the 56-second reveal
    const lightRamp = THREE.MathUtils.smoothstep(emergenceProgress, 0.05, 0.82);
    const shimmer = 0.92 + 0.08 * Math.sin(elapsedTime * 1.15);
    nebulaRimLight.intensity = THREE.MathUtils.lerp(1.4, 3.85, lightRamp) * shimmer;
    imperialKeyLight.intensity = THREE.MathUtils.lerp(0.35, 2.55, THREE.MathUtils.smoothstep(emergenceProgress, 0.16, 0.92));
    nebulaCorePointLight.intensity = THREE.MathUtils.lerp(28, 72, lightRamp) * (0.9 + 0.1 * Math.sin(elapsedTime * 0.8));

    // Layer 3 N'Zhar Motherships collective progress for parting the foreground dark mist bank
    const nzharSlotA = roster[roster.length - 2];
    const nzharSlotB = roster[roster.length - 1];
    const nzharUA = THREE.MathUtils.clamp(
      (emergenceProgress - nzharSlotA.tStart) / Math.max(0.001, nzharSlotA.tEnd - nzharSlotA.tStart),
      0,
      1,
    );
    const nzharUB = THREE.MathUtils.clamp(
      (emergenceProgress - nzharSlotB.tStart) / Math.max(0.001, nzharSlotB.tEnd - nzharSlotB.tStart),
      0,
      1,
    );
    const nzharAvgU = (nzharUA + nzharUB) * 0.5;
    const nzharSmooth = nzharAvgU * nzharAvgU * (3 - 2 * nzharAvgU);

    // Update volumetric dark nebula mist bank parting around Layer 2 & Layer 3 giants
    const mistAppear = THREE.MathUtils.smoothstep(emergenceProgress, 0.12, 0.42);
    for (let i = 0; i < mistLayers.length; i++) {
      const m = mistLayers[i];
      m.mat.uniforms.uTime.value = elapsedTime;
      const frontFade =
        i < 3
          ? THREE.MathUtils.lerp(1.0, 0.36, nzharSmooth)
          : THREE.MathUtils.lerp(0.92, 0.68, nzharSmooth);
      m.mat.uniforms.uOpacity.value = m.baseOpacity * mistAppear * frontFade;

      const latShift = m.baseLat + m.partSpread * nzharSmooth;
      m.mesh.position
        .copy(yellowBubblePosition)
        .addScaledVector(toNebulaDir, m.baseDist)
        .addScaledVector(basisRight, latShift)
        .addScaledVector(basisUp, m.baseVert + Math.sin(elapsedTime * 0.12 + i) * 28);
      m.mesh.quaternion.copy(camera.quaternion);
      m.mesh.visible = mistAppear > 0.01;
    }

    let dirtyVeyra = false;
    let dirtyKharzun = false;
    let dirtyDravok = false;
    let dirtyXaltor = false;

    _flagshipProgress[0] = 0;
    _flagshipProgress[1] = 0;
    _mothershipProgress[0] = 0;
    _mothershipProgress[1] = 0;

    for (let i = 0; i < roster.length; i++) {
      const slot = roster[i];
      const rawU = (emergenceProgress - slot.tStart) / Math.max(0.001, slot.tEnd - slot.tStart);
      const nozzles = CLASS_NOZZLE_CLUSTERS[slot.classId];
      const baseNozzleIdx = slotNozzleBaseIndex[i];

      if (rawU <= 0) {
        for (let n = 0; n < nozzles.length; n++) {
          plumeCoreInstanced.setMatrixAt(baseNozzleIdx + n, _zeroMatrix);
          plumeWakeInstanced.setMatrixAt(baseNozzleIdx + n, _zeroMatrix);
        }
        if (slot.classId === 'vaelthar') {
          flagshipRigs[slot.classIndex].pivot.visible = false;
        } else if (slot.classId === 'nzhar') {
          mothershipRigs[slot.classIndex].pivot.visible = false;
        } else {
          const batches = instancedBatchesByClass[slot.classId];
          for (let b = 0; b < batches.length; b++) {
            batches[b].setMatrixAt(slot.classIndex, _zeroMatrix);
          }
        }
        continue;
      }

      const u = Math.min(1, rawU);
      if (slot.classId === 'vaelthar') _flagshipProgress[slot.classIndex] = u;
      if (slot.classId === 'nzhar') _mothershipProgress[slot.classIndex] = u;

      // Slower, weightier S-curve cruise out of the Dark Nebula (heavy momentum -> majestic deceleration)
      const easeDist = u * u * (3 - 2 * u) * 0.42 + (1 - Math.pow(1 - u, 2.15)) * 0.58;
      const spreadEase = THREE.MathUtils.smoothstep(u, 0.0, 0.85);
      // Ships already exist at monumental scale deep in the Dark Nebula (gradual emerge, no pop-in!)
      const emergeScale =
        slot.layer === 3
          ? THREE.MathUtils.lerp(0.76, 1.0, THREE.MathUtils.smoothstep(u, 0.0, 0.36))
          : slot.layer === 2
            ? THREE.MathUtils.lerp(0.62, 1.0, THREE.MathUtils.smoothstep(u, 0.0, 0.28))
            : THREE.MathUtils.lerp(0.32, 1.0, THREE.MathUtils.smoothstep(u, 0.0, 0.20));

      const distNow = THREE.MathUtils.lerp(slot.startDistFromBubble, slot.finalDistFromBubble, easeDist);
      // Ships already spread partially inside the vast Dark Nebula width as they advance
      const latFactor = THREE.MathUtils.lerp(0.52, 1.0, spreadEase);
      const vertFactor = THREE.MathUtils.lerp(0.58, 1.0, spreadEase);
      const latNow = slot.lateralOffset * latFactor;
      const vertNow = slot.verticalOffset * vertFactor;

      const settleMix = THREE.MathUtils.smoothstep(u, 0.78, 1.0);
      const hoverAmp = slot.layer === 3 ? 16.0 : slot.layer === 2 ? 10.0 : 5.5;
      const bobY =
        Math.sin(elapsedTime * (slot.layer === 1 ? 0.32 : 0.16) + slot.hoverPhase) *
        hoverAmp *
        settleMix;
      const swayX =
        Math.cos(elapsedTime * (slot.layer === 1 ? 0.21 : 0.11) + slot.hoverPhase) *
        (hoverAmp * 0.62) *
        settleMix;

      _pos
        .copy(yellowBubblePosition)
        .addScaledVector(toNebulaDir, distNow)
        .addScaledVector(basisRight, latNow + swayX)
        .addScaledVector(basisUp, vertNow + bobY);

      const bankTilt =
        (1 - spreadEase) * Math.sign(slot.lateralOffset || 1) * (slot.layer === 1 ? 0.09 : 0.025);
      _hoverEuler.set(
        Math.sin(elapsedTime * 0.15 + slot.hoverPhase) * 0.009 * settleMix,
        Math.cos(elapsedTime * 0.12 + slot.hoverPhase) * 0.011 * settleMix,
        bankTilt + Math.sin(elapsedTime * 0.18 + slot.hoverPhase) * 0.013 * settleMix,
      );
      _hoverQuat.setFromEuler(_hoverEuler);
      _quat.copy(armadaBaseQuat).multiply(_hoverQuat);

      const finalScale = slot.baseScale * emergeScale;
      _scaleVec.setScalar(finalScale);
      _mat.compose(_pos, _quat, _scaleVec);

      // Prominent glowing multi-nozzle engine plumes (strong burning drive while emerging, steady idle when settled)
      const thrustBoost = THREE.MathUtils.lerp(2.15, 0.92, settleMix);
      const flicker = 0.92 + 0.08 * Math.sin(elapsedTime * 9.5 + slot.hoverPhase * 3.1);
      for (let n = 0; n < nozzles.length; n++) {
        const [nx, ny, nz, rScale, lScale] = nozzles[n];
        const coreXY = slot.plumeScale * 0.44 * rScale;
        const coreZ = slot.plumeScale * 1.15 * lScale * thrustBoost * flicker;

        _plumeLocal.makeTranslation(nx, ny, nz);
        _plumeScaleMat.makeScale(coreXY, coreXY, coreZ);
        _plumeLocal.multiply(_plumeScaleMat);
        _plumeMat.multiplyMatrices(_mat, _plumeLocal);
        plumeCoreInstanced.setMatrixAt(baseNozzleIdx + n, _plumeMat);

        const wakeXY = slot.plumeScale * 0.64 * rScale;
        const wakeZ = slot.plumeScale * 1.48 * lScale * thrustBoost * flicker;
        _plumeLocal.makeTranslation(nx, ny, nz - 0.8);
        _plumeScaleMat.makeScale(wakeXY, wakeXY, wakeZ);
        _plumeLocal.multiply(_plumeScaleMat);
        _plumeMat.multiplyMatrices(_mat, _plumeLocal);
        plumeWakeInstanced.setMatrixAt(baseNozzleIdx + n, _plumeMat);
      }

      if (slot.classId === 'vaelthar') {
        const rig = flagshipRigs[slot.classIndex];
        rig.pivot.visible = true;
        rig.pivot.position.copy(_pos);
        rig.pivot.quaternion.copy(_quat);
        rig.pivot.scale.setScalar(finalScale);
      } else if (slot.classId === 'nzhar') {
        const rig = mothershipRigs[slot.classIndex];
        rig.pivot.visible = true;
        rig.pivot.position.copy(_pos);
        rig.pivot.quaternion.copy(_quat);
        rig.pivot.scale.setScalar(finalScale);
      } else {
        const batches = instancedBatchesByClass[slot.classId];
        for (let b = 0; b < batches.length; b++) {
          batches[b].setMatrixAt(slot.classIndex, _mat);
        }
        if (slot.classId === 'veyra') dirtyVeyra = true;
        else if (slot.classId === 'kharzun') dirtyKharzun = true;
        else if (slot.classId === 'dravok') dirtyDravok = true;
        else if (slot.classId === 'xaltor') dirtyXaltor = true;
      }
    }

    plumeCoreInstanced.instanceMatrix.needsUpdate = true;
    plumeWakeInstanced.instanceMatrix.needsUpdate = true;
    if (dirtyVeyra) instancedBatchesByClass.veyra.forEach((im) => { im.instanceMatrix.needsUpdate = true; });
    if (dirtyKharzun) instancedBatchesByClass.kharzun.forEach((im) => { im.instanceMatrix.needsUpdate = true; });
    if (dirtyDravok) instancedBatchesByClass.dravok.forEach((im) => { im.instanceMatrix.needsUpdate = true; });
    if (dirtyXaltor) instancedBatchesByClass.xaltor.forEach((im) => { im.instanceMatrix.needsUpdate = true; });

    // Silhouette-to-metallic reveal for Twin Vael'Thar Flagships
    for (let r = 0; r < flagshipRigs.length; r++) {
      const rig = flagshipRigs[r];
      const revealMix = THREE.MathUtils.smoothstep(_flagshipProgress[r], 0.08, 0.78);
      for (let i = 0; i < rig.hullMats.length; i++) {
        rig.hullMats[i].color.copy(_silhouetteColor).lerp(rig.hullBaseColors[i], revealMix);
        rig.hullMats[i].envMapIntensity = THREE.MathUtils.lerp(0.14, 1.15, revealMix);
      }
      const pulse = THREE.MathUtils.lerp(1.1, 2.05, revealMix) + 0.28 * Math.sin(elapsedTime * 1.35 + r);
      for (let i = 0; i < rig.energyMats.length; i++) {
        rig.energyMats[i].emissiveIntensity = pulse;
      }
    }

    // Dramatic dark-nebula silhouette-to-illuminated reveal for Twin N'Zhar Motherships
    for (let r = 0; r < mothershipRigs.length; r++) {
      const rig = mothershipRigs[r];
      const revealMix = THREE.MathUtils.smoothstep(_mothershipProgress[r], 0.14, 0.88);
      for (let i = 0; i < rig.hullMats.length; i++) {
        rig.hullMats[i].color.copy(_silhouetteColor).lerp(rig.hullBaseColors[i], revealMix);
        rig.hullMats[i].envMapIntensity = THREE.MathUtils.lerp(0.08, 1.18, revealMix);
      }
      const nzharGlow = THREE.MathUtils.lerp(0.85, 2.25, revealMix) + 0.26 * Math.sin(elapsedTime * 1.05 + r);
      for (let i = 0; i < rig.energyMats.length; i++) {
        rig.energyMats[i].emissiveIntensity = nzharGlow;
      }
    }
  };

  const dispose = () => {
    disposed = true;
    yellowBubble.dispose();
    returnBubble.dispose();
    darkNebula.dispose();
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
  };

  return {
    group,
    yellowBubblePosition: yellowBubblePosition.clone(),
    yellowBubbleRadius: YELLOW_BUBBLE_RADIUS,
    returnBubblePosition: returnBubblePosition.clone(),
    returnBubbleRadius: RETURN_BUBBLE_RADIUS,
    darkNebulaPosition: darkNebulaPosition.clone(),
    wormholePosition: darkNebulaPosition.clone(),
    wormholeAlignQuaternion,
    armadaForward,
    roster,
    preloadModels,
    setYellowBubbleVisible,
    setReturnBubbleVisible,
    setWormholeVisible,
    setArmadaActive,
    setEmergenceProgress,
    getShipCountsByClass,
    getTotalShipCount: () => roster.length,
    getUniformScale: () => ALIEN_ARMADA_UNIFORM_SCALE,
    getLoadedModelClasses: () => Array.from(loadedClasses),
    reset,
    update,
    dispose,
  };
}
