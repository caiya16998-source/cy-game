import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PBRTextureSet } from './textures';

export interface ArkSubShipRig {
  group: THREE.Group;
  updateEngines: (throttle: number, boosting: boolean, elapsedTime: number) => void;
  dispose: () => void;
}

export interface ArkSubShipOptions {
  includePointLight?: boolean;
}

export interface ArkEscortFleetRig {
  group: THREE.Group;
  shipCount: number;
  update: (elapsedTime: number, shipPosition?: THREE.Vector3) => void;
  dispose: () => void;
}

/** Strict fleet specification: 19 waiting sister Ark Sub-Ships (excluding the player's ship) */
export const ARK_ESCORT_SHIP_COUNT = 19;

interface HexStation {
  z: number;
  halfWidthTop: number;
  halfWidthMid: number;
  halfWidthBot: number;
  yTop: number;
  yMidUpper: number;
  yMidLower: number;
  yBot: number;
}

/**
 * Builds a custom lofted flattened-hexagonal / octagonal faceted armor BufferGeometry
 * with crisp per-face normals so light catches machined armor chamfers.
 */
function buildLoftedHexHull(stations: HexStation[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];

  const getRing = (s: HexStation): Array<[number, number, number]> => [
    [-s.halfWidthTop, s.yTop, s.z],
    [s.halfWidthTop, s.yTop, s.z],
    [s.halfWidthMid, s.yMidUpper, s.z],
    [s.halfWidthMid, s.yMidLower, s.z],
    [s.halfWidthBot, s.yBot, s.z],
    [-s.halfWidthBot, s.yBot, s.z],
    [-s.halfWidthMid, s.yMidLower, s.z],
    [-s.halfWidthMid, s.yMidUpper, s.z],
  ];

  const pushTri = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    uva: [number, number],
    uvb: [number, number],
    uvc: [number, number],
  ) => {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    uvs.push(uva[0], uva[1], uvb[0], uvb[1], uvc[0], uvc[1]);
  };

  const rings = stations.map(getRing);
  const segCount = 8;

  for (let i = 0; i < rings.length - 1; i++) {
    const r0 = rings[i];
    const r1 = rings[i + 1];
    const v0 = (stations[i].z + 10) / 19;
    const v1 = (stations[i + 1].z + 10) / 19;

    for (let j = 0; j < segCount; j++) {
      const next = (j + 1) % segCount;
      const u0 = j / segCount;
      const u1 = (j + 1) / segCount;

      const p00 = r0[j];
      const p01 = r0[next];
      const p10 = r1[j];
      const p11 = r1[next];

      pushTri(p00, p10, p11, [u0 * 2.2, v0 * 3.8], [u0 * 2.2, v1 * 3.8], [u1 * 2.2, v1 * 3.8]);
      pushTri(p00, p11, p01, [u0 * 2.2, v0 * 3.8], [u1 * 2.2, v1 * 3.8], [u1 * 2.2, v0 * 3.8]);
    }
  }

  // Front bow cap (-Z)
  const frontRing = rings[rings.length - 1];
  const fCenter: [number, number, number] = [
    0,
    (stations[stations.length - 1].yTop + stations[stations.length - 1].yBot) * 0.5,
    stations[stations.length - 1].z,
  ];
  for (let j = 0; j < segCount; j++) {
    const next = (j + 1) % segCount;
    pushTri(fCenter, frontRing[next], frontRing[j], [0.5, 0.5], [1, 0], [0, 0]);
  }

  // Rear engine bay bulkhead cap (+Z)
  const backRing = rings[0];
  const bCenter: [number, number, number] = [
    0,
    (stations[0].yTop + stations[0].yBot) * 0.5,
    stations[0].z,
  ];
  for (let j = 0; j < segCount; j++) {
    const next = (j + 1) % segCount;
    pushTri(bCenter, backRing[j], backRing[next], [0.5, 0.5], [0, 0], [1, 0]);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

function createBeveledPlate(
  points: Array<[number, number]>,
  depth: number,
  bevelSize = 0.055,
  bevelThickness = 0.055,
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) {
    shape.lineTo(points[i][0], points[i][1]);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize,
    bevelThickness,
  });
  geo.center();
  return geo;
}

function createExhaustPlumeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0.45 },
      uCoreColor: { value: new THREE.Color('#c8e4ff') },
      uOuterColor: { value: new THREE.Color('#1c4e96') },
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
      uniform float uIntensity;
      uniform vec3 uCoreColor;
      uniform vec3 uOuterColor;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;

      void main() {
        float axial = clamp(vUv.y, 0.0, 1.0);
        float fresnel = abs(dot(normalize(vNormal), normalize(vViewPos)));
        float edgeSoft = pow(fresnel, 1.5);
        float ripple = 0.91 + 0.09 * sin(axial * 20.0 - uTime * 26.0);
        float tailFade = pow(axial, 2.4);
        float alpha = tailFade * edgeSoft * uIntensity * ripple * 0.72;
        vec3 col = mix(uOuterColor, uCoreColor, pow(axial, 1.85) * edgeSoft);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * Builds the hero Ark Sub-ship (方舟子舰) faithfully matching the reference silhouette (`方舟_战舰版.png`):
 * - Heavy elongated matte dark-graphite monolithic hull (~19 units long) with flattened-hexagonal cross-section
 * - Key-silhouette bow: sloped upper prow overhang, deeply recessed mechanical notch, protruding lower ventral chin/key-teeth array
 * - Continuous armored dorsal spine with segmented carapace plates & longitudinal recessed flank conduit trenches
 * - Compact mid-ship stepped bridge conning tower flanked by massive angled shoulder armor buttresses
 * - Swollen octagonal heavy armored aft engine cowling housing 4 clearly separated recessed dark thruster nozzles
 * - Restrained deep blue-white volumetric thruster plumes (zero neon, zero glowing windows)
 */
export function createArkSubShip(
  armorTextures: PBRTextureSet,
  options: ArkSubShipOptions = {},
): ArkSubShipRig {
  const includePointLight = options.includePointLight ?? true;
  const group = new THREE.Group();
  group.name = 'ArkSubShip';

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

  // Primary matte dark-graphite armor (matches reference charcoal finish)
  const primaryArmorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#343943'),
      map: armorTextures.map,
      bumpMap: armorTextures.bumpMap,
      bumpScale: 0.055,
      roughnessMap: armorTextures.roughnessMap,
      roughness: 0.64,
      metalness: 0.66,
    }),
  );

  // Deep gunmetal recessed mechanical trench & interior superstructure
  const darkChassisMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#191c23'),
      map: armorTextures.map,
      bumpMap: armorTextures.bumpMap,
      bumpScale: 0.065,
      roughness: 0.78,
      metalness: 0.52,
    }),
  );

  // Satin chamfered steel-grey armor plates (catches crisp silhouette rim light along bevels)
  const trimArmorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#4a505e'),
      map: armorTextures.map,
      bumpMap: armorTextures.bumpMap,
      bumpScale: 0.03,
      roughness: 0.42,
      metalness: 0.80,
    }),
  );

  // Dark smoked obsidian command viewport slit (subtle specular, zero light emission)
  const viewportGlassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#090c12'),
      roughness: 0.14,
      metalness: 0.28,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    }),
  );

  // Dark carbon-ceramic thruster nozzle shroud
  const nozzleDarkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#13161c'),
      roughness: 0.50,
      metalness: 0.86,
    }),
  );

  // =========================================================================
  // 1. PRIMARY SCULPTED HEAVY MONOLITH HULL (Flattened Hexagonal Profile)
  // Oriented: Aft (+Z = +8.0) -> Bow (-Z = -9.4)
  // =========================================================================
  const coreHullStations: HexStation[] = [
    // Recessed aft engine bay interior bulkhead (+7.1)
    { z: 7.1, halfWidthTop: 1.48, halfWidthMid: 2.15, halfWidthBot: 1.44, yTop: 1.12, yMidUpper: 0.42, yMidLower: -0.46, yBot: -1.06 },
    // Heavy octagonal aft engine shroud bulge (+5.6)
    { z: 5.6, halfWidthTop: 1.62, halfWidthMid: 2.38, halfWidthBot: 1.58, yTop: 1.24, yMidUpper: 0.48, yMidLower: -0.52, yBot: -1.16 },
    // Aft waist taper (+3.6)
    { z: 3.6, halfWidthTop: 1.28, halfWidthMid: 1.76, halfWidthBot: 1.24, yTop: 1.04, yMidUpper: 0.36, yMidLower: -0.40, yBot: -0.92 },
    // Mid-ship heavy center core (+0.2)
    { z: 0.2, halfWidthTop: 1.32, halfWidthMid: 1.84, halfWidthBot: 1.26, yTop: 1.08, yMidUpper: 0.38, yMidLower: -0.44, yBot: -0.96 },
    // Forward battlecruiser shaft (-4.2)
    { z: -4.2, halfWidthTop: 1.24, halfWidthMid: 1.72, halfWidthBot: 1.18, yTop: 1.02, yMidUpper: 0.36, yMidLower: -0.38, yBot: -0.84 },
    // Forward key-prow upper chisel overhang (-8.2)
    { z: -8.2, halfWidthTop: 1.12, halfWidthMid: 1.58, halfWidthBot: 0.96, yTop: 0.96, yMidUpper: 0.34, yMidLower: -0.22, yBot: -0.46 },
    // Chiseled angled prow tip (-9.3)
    { z: -9.3, halfWidthTop: 0.72, halfWidthMid: 1.08, halfWidthBot: 0.62, yTop: 0.66, yMidUpper: 0.28, yMidLower: -0.04, yBot: -0.22 },
  ];

  const mainHull = new THREE.Mesh(trackGeo(buildLoftedHexHull(coreHullStations)), darkChassisMat);
  group.add(mainHull);

  // =========================================================================
  // 2. UPPER ARMORED CARAPACE & LONGITUDINAL DORSAL SPINE (中央纵向脊梁)
  // =========================================================================
  const dorsalCarapaceStations: HexStation[] = [
    { z: 6.4, halfWidthTop: 1.05, halfWidthMid: 1.66, halfWidthBot: 1.74, yTop: 1.36, yMidUpper: 1.02, yMidLower: 0.56, yBot: 0.42 },
    { z: 3.4, halfWidthTop: 0.96, halfWidthMid: 1.52, halfWidthBot: 1.58, yTop: 1.26, yMidUpper: 0.96, yMidLower: 0.48, yBot: 0.34 },
    { z: -0.4, halfWidthTop: 1.04, halfWidthMid: 1.62, halfWidthBot: 1.68, yTop: 1.30, yMidUpper: 0.98, yMidLower: 0.52, yBot: 0.38 },
    { z: -7.8, halfWidthTop: 0.98, halfWidthMid: 1.48, halfWidthBot: 1.54, yTop: 1.18, yMidUpper: 0.88, yMidLower: 0.44, yBot: 0.30 },
    { z: -9.15, halfWidthTop: 0.64, halfWidthMid: 0.98, halfWidthBot: 1.02, yTop: 0.78, yMidUpper: 0.56, yMidLower: 0.26, yBot: 0.18 },
  ];
  group.add(new THREE.Mesh(trackGeo(buildLoftedHexHull(dorsalCarapaceStations)), primaryArmorMat));

  // Raised central spine ridge running full length
  const spineRidgeStations: HexStation[] = [
    { z: 6.1, halfWidthTop: 0.38, halfWidthMid: 0.64, halfWidthBot: 0.72, yTop: 1.54, yMidUpper: 1.40, yMidLower: 1.28, yBot: 1.20 },
    { z: -0.2, halfWidthTop: 0.36, halfWidthMid: 0.62, halfWidthBot: 0.70, yTop: 1.48, yMidUpper: 1.35, yMidLower: 1.22, yBot: 1.14 },
    { z: -8.2, halfWidthTop: 0.32, halfWidthMid: 0.54, halfWidthBot: 0.60, yTop: 1.34, yMidUpper: 1.22, yMidLower: 1.12, yBot: 1.04 },
  ];
  group.add(new THREE.Mesh(trackGeo(buildLoftedHexHull(spineRidgeStations)), trimArmorMat));

  // Segmented dorsal armor seams / rib plates along spine
  const ribGeo = trackGeo(new THREE.BoxGeometry(1.42, 0.16, 0.28));
  for (const rz of [-7.2, -5.8, -4.4, -3.0, -1.7, 1.5, 2.9, 4.3, 5.4]) {
    const rib = new THREE.Mesh(ribGeo, darkChassisMat);
    rib.position.set(0, 1.36 + (rz > 0 ? 0.06 : 0), rz);
    group.add(rib);
  }

  // =========================================================================
  // 3. MID-SHIP STEPPED BRIDGE & MASSIVE ANGLED FLANK BUTTRESSES (阶梯式舰桥)
  // Matches the exact central stepped conning tower + sloping flank armor clamps
  // =========================================================================
  const bridgeGroup = new THREE.Group();

  // Tier 1: Heavy armored foundation deck at mid-ship (Z = -0.3)
  const bTier1Geo = trackGeo(
    createBeveledPlate(
      [
        [-1.12, -1.65],
        [1.12, -1.65],
        [0.98, 1.55],
        [-0.98, 1.55],
      ],
      0.42,
      0.06,
      0.06,
    ),
  );
  bTier1Geo.rotateX(Math.PI / 2);
  const bTier1 = new THREE.Mesh(bTier1Geo, primaryArmorMat);
  bTier1.position.set(0, 1.52, -0.35);
  bridgeGroup.add(bTier1);

  // Tier 2: Stepped upper superstructure block
  const bTier2Geo = trackGeo(
    createBeveledPlate(
      [
        [-0.78, -1.10],
        [0.78, -1.10],
        [0.66, 1.04],
        [-0.66, 1.04],
      ],
      0.38,
      0.055,
      0.05,
    ),
  );
  bTier2Geo.rotateX(Math.PI / 2);
  const bTier2 = new THREE.Mesh(bTier2Geo, trimArmorMat);
  bTier2.position.set(0, 1.88, -0.22);
  bridgeGroup.add(bTier2);

  // Tier 3: Armored command cupola crown
  const bTier3Geo = trackGeo(
    createBeveledPlate(
      [
        [-0.50, -0.66],
        [0.50, -0.66],
        [0.42, 0.62],
        [-0.42, 0.62],
      ],
      0.30,
      0.045,
      0.04,
    ),
  );
  bTier3Geo.rotateX(Math.PI / 2);
  const bTier3 = new THREE.Mesh(bTier3Geo, primaryArmorMat);
  bTier3.position.set(0, 2.18, -0.10);
  bridgeGroup.add(bTier3);

  // Narrow dark recessed command viewport slit (zero bright glow)
  const slit = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.76, 0.12, 0.22)), viewportGlassMat);
  slit.position.set(0, 2.16, -0.76);
  bridgeGroup.add(slit);

  // Subtle metallic dorsal sensor needles (matching the tiny sharp antennae in reference)
  const mastGeo = trackGeo(new THREE.CylinderGeometry(0.015, 0.032, 0.72, 6));
  const mainMast = new THREE.Mesh(mastGeo, trimArmorMat);
  mainMast.position.set(0, 2.62, -0.05);
  const bowMastL = new THREE.Mesh(mastGeo, trimArmorMat);
  bowMastL.scale.set(0.8, 0.65, 0.8);
  bowMastL.position.set(-0.42, 1.48, -8.05);
  const bowMastR = new THREE.Mesh(mastGeo, trimArmorMat);
  bowMastR.scale.set(0.8, 0.52, 0.8);
  bowMastR.position.set(0.42, 1.42, -7.65);
  const aftMast = new THREE.Mesh(mastGeo, trimArmorMat);
  aftMast.scale.set(0.85, 0.68, 0.85);
  aftMast.position.set(0, 1.72, 6.25);
  bridgeGroup.add(mainMast, bowMastL, bowMastR, aftMast);

  group.add(bridgeGroup);

  // =========================================================================
  // 4. HEAVY SIDE ARMOR BELTS, FLANK BUTTRESSES & RECESSED CONDUIT TRENCHES
  // =========================================================================
  const buildSideArmor = (side: -1 | 1) => {
    const sGroup = new THREE.Group();

    // Massive angled mid-ship shoulder buttress clamping down over the hull waist (iconic feature in reference!)
    const buttressGeo = trackGeo(
      createBeveledPlate(
        [
          [-1.35, -0.92],
          [1.65, -0.92],
          [1.22, 1.12],
          [-0.65, 1.18],
        ],
        0.58,
        0.07,
        0.06,
      ),
    );
    buttressGeo.rotateY(Math.PI / 2);
    const buttress = new THREE.Mesh(buttressGeo, primaryArmorMat);
    buttress.position.set(side * 1.98, 0.14, -0.35);
    buttress.rotation.z = side * -0.14;
    sGroup.add(buttress);

    // Secondary beveled cheek plate layered onto the mid-ship buttress
    const cheekGeo = trackGeo(
      createBeveledPlate(
        [
          [-0.95, -0.58],
          [0.95, -0.45],
          [0.72, 0.56],
          [-0.82, 0.62],
        ],
        0.26,
        0.04,
        0.04,
      ),
    );
    cheekGeo.rotateY(Math.PI / 2);
    const cheek = new THREE.Mesh(cheekGeo, trimArmorMat);
    cheek.position.set(side * 2.26, -0.14, -1.05);
    sGroup.add(cheek);

    // Heavy lower armored flank belt running from mid-ship forward to bow
    const fwdLowerBeltGeo = trackGeo(
      createBeveledPlate(
        [
          [-3.25, -0.48],
          [3.25, -0.42],
          [2.95, 0.34],
          [-3.10, 0.38],
        ],
        0.44,
        0.06,
        0.06,
      ),
    );
    fwdLowerBeltGeo.rotateY(Math.PI / 2);
    const fwdLowerBelt = new THREE.Mesh(fwdLowerBeltGeo, primaryArmorMat);
    fwdLowerBelt.position.set(side * 1.68, -0.62, -4.45);
    sGroup.add(fwdLowerBelt);

    // Heavy lower armored flank belt running from mid-ship aft toward engine cowling
    const aftLowerBeltGeo = trackGeo(
      createBeveledPlate(
        [
          [-2.35, -0.48],
          [2.55, -0.52],
          [2.35, 0.36],
          [-2.15, 0.32],
        ],
        0.46,
        0.06,
        0.06,
      ),
    );
    aftLowerBeltGeo.rotateY(Math.PI / 2);
    const aftLowerBelt = new THREE.Mesh(aftLowerBeltGeo, primaryArmorMat);
    aftLowerBelt.position.set(side * 1.72, -0.62, 3.15);
    sGroup.add(aftLowerBelt);

    // Recessed mechanical conduit pipes & horizontal radiator louvers inside the mid-flank trench
    const pipeGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 12.6, 8));
    pipeGeo.rotateX(Math.PI / 2);
    const pipeUpper = new THREE.Mesh(pipeGeo, trimArmorMat);
    pipeUpper.position.set(side * 1.74, 0.08, -0.6);
    const pipeLower = new THREE.Mesh(pipeGeo, darkChassisMat);
    pipeLower.position.set(side * 1.76, -0.18, -0.6);
    sGroup.add(pipeUpper, pipeLower);

    // Forward-flank heavy rectangular armor module box (matches reference forward side detail)
    const fwdPodGeo = trackGeo(new THREE.BoxGeometry(0.42, 0.44, 2.35));
    const fwdPod = new THREE.Mesh(fwdPodGeo, trimArmorMat);
    fwdPod.position.set(side * 1.78, 0.14, -5.65);
    sGroup.add(fwdPod);

    // Aft-flank stepped armor nacelle shoulder leading into the octagonal engine cowling
    const aftShoulderGeo = trackGeo(
      createBeveledPlate(
        [
          [-1.85, -0.65],
          [1.65, -0.58],
          [1.45, 0.72],
          [-1.55, 0.68],
        ],
        0.54,
        0.06,
        0.06,
      ),
    );
    aftShoulderGeo.rotateY(Math.PI / 2);
    const aftShoulder = new THREE.Mesh(aftShoulderGeo, primaryArmorMat);
    aftShoulder.position.set(side * 2.24, 0.04, 5.45);
    sGroup.add(aftShoulder);

    // Angled dorsal shoulder glacis armor above aft nacelle
    const aftGlacisGeo = trackGeo(new THREE.BoxGeometry(0.92, 0.22, 2.65));
    const aftGlacis = new THREE.Mesh(aftGlacisGeo, trimArmorMat);
    aftGlacis.position.set(side * 1.72, 1.02, 5.45);
    aftGlacis.rotation.z = side * -0.46;
    sGroup.add(aftGlacis);

    return sGroup;
  };

  group.add(buildSideArmor(-1));
  group.add(buildSideArmor(1));

  // =========================================================================
  // 5. BOW KEY-TEETH MECHANICAL ARMOR & PROTRUDING VENTRAL CHIN (舰首钥匙齿列)
  // =========================================================================
  const bowGroup = new THREE.Group();

  // Prominent protruding ventral armored chin block beneath the notched bow (iconic silhouette in reference!)
  const chinGeo = trackGeo(
    createBeveledPlate(
      [
        [-1.08, -1.65],
        [1.08, -1.65],
        [0.92, 1.45],
        [-0.92, 1.45],
      ],
      0.66,
      0.06,
      0.06,
    ),
  );
  chinGeo.rotateX(Math.PI / 2);
  const chinBlock = new THREE.Mesh(chinGeo, primaryArmorMat);
  chinBlock.position.set(0, -1.14, -7.25);
  bowGroup.add(chinBlock);

  // Stepped forward mechanical key-teeth notches along both sides of the bow blade
  const toothSpecs = [
    { z: -5.45, len: 0.78, ext: 0.42, y: -0.02, thick: 0.56 },
    { z: -6.58, len: 0.58, ext: 0.56, y: -0.06, thick: 0.50 },
    { z: -7.65, len: 0.84, ext: 0.48, y: -0.02, thick: 0.52 },
    { z: -8.62, len: 0.56, ext: 0.36, y: 0.16, thick: 0.38 },
  ];

  for (const side of [-1, 1] as const) {
    for (const spec of toothSpecs) {
      const toothGeo = trackGeo(
        createBeveledPlate(
          [
            [-spec.ext * 0.5, -spec.len * 0.5],
            [spec.ext * 0.5, -spec.len * 0.34],
            [spec.ext * 0.5, spec.len * 0.34],
            [-spec.ext * 0.5, spec.len * 0.5],
          ],
          spec.thick,
          0.04,
          0.04,
        ),
      );
      toothGeo.rotateX(Math.PI / 2);
      const tooth = new THREE.Mesh(toothGeo, trimArmorMat);
      tooth.position.set(side * (1.58 + spec.ext * 0.34), spec.y, spec.z);
      if (side === -1) tooth.scale.x = -1;
      bowGroup.add(tooth);
    }
  }

  // Ventral keel stepped armor blocks + tiny delicate downward sensor fins (like the reference underbelly)
  const keelMid = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.56, 0.46, 5.4)), darkChassisMat);
  keelMid.position.set(0, -1.04, -1.2);
  const keelAft = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.78, 0.54, 3.6)), primaryArmorMat);
  keelAft.position.set(0, -1.16, 4.95);
  bowGroup.add(keelMid, keelAft);

  const ventralAntennaGeo = trackGeo(new THREE.CylinderGeometry(0.012, 0.028, 0.82, 5));
  for (const [ax, az] of [
    [-0.45, -2.8],
    [0.45, -2.8],
    [0, 1.9],
    [-0.35, 3.6],
  ]) {
    const ant = new THREE.Mesh(ventralAntennaGeo, trimArmorMat);
    ant.position.set(ax, -1.48, az);
    ant.rotation.x = 0.24;
    bowGroup.add(ant);
  }

  group.add(bowGroup);

  // =========================================================================
  // 6. RECESSED OCTAGONAL AFT ENGINE BAY & 4 DISTINCT DARK THRUSTER NOZZLES
  // (内嵌式发动机舱 + 四组清晰可辨深色喷口 + 克制深蓝白推进尾流)
  // =========================================================================
  const engineBayGroup = new THREE.Group();

  // Overhanging upper & lower aft armored cowling shrouds (+6.7 to +8.05)
  const aftTopShroudGeo = trackGeo(
    createBeveledPlate(
      [
        [-1.88, -0.78],
        [1.88, -0.78],
        [1.56, 0.78],
        [-1.56, 0.78],
      ],
      0.28,
      0.05,
      0.05,
    ),
  );
  aftTopShroudGeo.rotateX(Math.PI / 2);
  const aftTopShroud = new THREE.Mesh(aftTopShroudGeo, primaryArmorMat);
  aftTopShroud.position.set(0, 1.24, 7.25);
  engineBayGroup.add(aftTopShroud);

  const aftBotShroud = new THREE.Mesh(aftTopShroudGeo, primaryArmorMat);
  aftBotShroud.position.set(0, -1.20, 7.22);
  engineBayGroup.add(aftBotShroud);

  // Heavy port/starboard octagonal cowling cheeks framing the recessed bay
  const aftCheekGeo = trackGeo(new THREE.BoxGeometry(0.38, 2.18, 1.52));
  const aftCheekL = new THREE.Mesh(aftCheekGeo, trimArmorMat);
  aftCheekL.position.set(-2.12, 0.02, 7.18);
  const aftCheekR = new THREE.Mesh(aftCheekGeo, trimArmorMat);
  aftCheekR.position.set(2.12, 0.02, 7.18);
  engineBayGroup.add(aftCheekL, aftCheekR);

  // Structural cruciform divider inside the recessed engine bay so all 4 thruster pods separate cleanly
  const divV = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 2.24, 1.12)), darkChassisMat);
  divV.position.set(0, 0.02, 7.12);
  const divH = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.08, 0.24, 1.12)), darkChassisMat);
  divH.position.set(0, 0.02, 7.12);
  engineBayGroup.add(divV, divH);

  // 4 clearly separated recessed dark thruster nozzle assemblies (2x2 array)
  const nozzleCoords: Array<[number, number, number]> = [
    [-1.02, 0.54, 7.18], // Upper-Left
    [1.02, 0.54, 7.18],  // Upper-Right
    [-1.02, -0.50, 7.18], // Lower-Left
    [1.02, -0.50, 7.18],  // Lower-Right
  ];

  const outerBellGeo = trackGeo(new THREE.CylinderGeometry(0.42, 0.50, 0.92, 8, 1, true));
  outerBellGeo.rotateX(Math.PI / 2);
  const innerRingGeo = trackGeo(new THREE.TorusGeometry(0.39, 0.06, 8, 8));
  const throatDiscGeo = trackGeo(new THREE.CircleGeometry(0.32, 12));
  const innerHotCoreGeo = trackGeo(new THREE.CircleGeometry(0.17, 12));
  const petalGeo = trackGeo(new THREE.BoxGeometry(0.15, 0.055, 0.48));

  const plumeOuterGeo = trackGeo(new THREE.ConeGeometry(0.38, 4.0, 14, 1, true));
  plumeOuterGeo.rotateX(-Math.PI / 2);
  plumeOuterGeo.translate(0, 0, 2.0);

  const plumeInnerGeo = trackGeo(new THREE.ConeGeometry(0.21, 2.5, 12, 1, true));
  plumeInnerGeo.rotateX(-Math.PI / 2);
  plumeInnerGeo.translate(0, 0, 1.25);

  const throatMat = trackMat(new THREE.MeshBasicMaterial({ color: new THREE.Color('#4a7ec7') }));
  const coreMat = trackMat(new THREE.MeshBasicMaterial({ color: new THREE.Color('#c8e4ff') }));

  const outerPlumeMat = trackMat(createExhaustPlumeMaterial());
  const innerPlumeMat = trackMat(createExhaustPlumeMaterial());
  innerPlumeMat.uniforms.uCoreColor.value.set('#eef7ff');
  innerPlumeMat.uniforms.uOuterColor.value.set('#6ca8f0');

  const plumeGroups: THREE.Group[] = [];

  for (const [nx, ny, nz] of nozzleCoords) {
    const pod = new THREE.Group();
    pod.position.set(nx, ny, nz);

    const bell = new THREE.Mesh(outerBellGeo, nozzleDarkMat);
    pod.add(bell);

    const rim = new THREE.Mesh(innerRingGeo, trimArmorMat);
    rim.position.z = 0.42;
    pod.add(rim);

    // 6 dark vectoring petals around each dark thruster rim
    for (let p = 0; p < 6; p++) {
      const ang = (p / 6) * Math.PI * 2;
      const petal = new THREE.Mesh(petalGeo, nozzleDarkMat);
      petal.position.set(Math.cos(ang) * 0.44, Math.sin(ang) * 0.44, 0.28);
      petal.rotation.z = ang + Math.PI / 2;
      pod.add(petal);
    }

    // Deeply recessed internal throat glow disc
    const throat = new THREE.Mesh(throatDiscGeo, throatMat);
    throat.position.z = 0.08;
    pod.add(throat);

    const core = new THREE.Mesh(innerHotCoreGeo, coreMat);
    core.position.z = 0.11;
    pod.add(core);

    // Restrained deep blue-white volumetric exhaust plume
    const plumeGroup = new THREE.Group();
    plumeGroup.position.z = 0.34;
    plumeGroup.add(
      new THREE.Mesh(plumeOuterGeo, outerPlumeMat),
      new THREE.Mesh(plumeInnerGeo, innerPlumeMat),
    );
    pod.add(plumeGroup);
    plumeGroups.push(plumeGroup);

    engineBayGroup.add(pod);
  }

  // Subtle short-range cold blue bounce light inside the recessed engine bay (hero ship only for GPU efficiency)
  let engineGlowLight: THREE.PointLight | null = null;
  if (includePointLight) {
    engineGlowLight = new THREE.PointLight('#4c82cc', 1.1, 8.0, 2.0);
    engineGlowLight.position.set(0, 0, 8.0);
    engineBayGroup.add(engineGlowLight);
  }

  group.add(engineBayGroup);

  const _throatIdle = new THREE.Color('#1d3557');
  const _throatActive = new THREE.Color('#66a0e6');
  const _throatBoost = new THREE.Color('#a4d2ff');
  const _coreIdle = new THREE.Color('#3b6296');
  const _coreActive = new THREE.Color('#d2ebff');
  const _coreBoost = new THREE.Color('#f4faff');

  const updateEngines = (throttle: number, boosting: boolean, elapsedTime: number) => {
    const t = THREE.MathUtils.clamp(throttle, 0, 1);
    const power = boosting ? Math.min(1.45, t + 0.55) : t;

    outerPlumeMat.uniforms.uTime.value = elapsedTime;
    innerPlumeMat.uniforms.uTime.value = elapsedTime * 1.15;

    const intensity = THREE.MathUtils.lerp(0.14, 0.80, Math.min(1, power));
    outerPlumeMat.uniforms.uIntensity.value = intensity;
    innerPlumeMat.uniforms.uIntensity.value = intensity * 1.05;

    const plumeLenZ = THREE.MathUtils.lerp(0.26, boosting ? 1.50 : 1.05, Math.min(1, power));
    const plumeScaleXY = THREE.MathUtils.lerp(0.76, boosting ? 1.06 : 0.96, Math.min(1, power));
    for (let i = 0; i < plumeGroups.length; i++) {
      plumeGroups[i].scale.set(plumeScaleXY, plumeScaleXY, plumeLenZ);
    }

    if (boosting) {
      throatMat.color.copy(_throatBoost);
      coreMat.color.copy(_coreBoost);
    } else {
      throatMat.color.copy(_throatIdle).lerp(_throatActive, t);
      coreMat.color.copy(_coreIdle).lerp(_coreActive, t);
    }

    if (engineGlowLight) {
      engineGlowLight.intensity = THREE.MathUtils.lerp(0.35, boosting ? 2.2 : 1.35, Math.min(1, power));
    }
  };

  const dispose = () => {
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
  };

  return { group, updateEngines, dispose };
}

/**
 * Stations STRICTLY 19 identical sister Ark Sub-Ships around the Ark Mothership
 * waiting for the player's arrival, arranged in a layered 3-tier spatial arc formation
 * (Lower Vanguard Arc: 7 + Mid Main Crescent: 7 + Upper Command Arc: 5 = 19 ships).
 *
 * - All 19 ships clone from a single master prototype (shared GPU geometries, textures & materials).
 * - Wide inter-ship spacing guarantees zero overlap and clear individual legibility from every angle.
 * - Gentle individualized zero-G hover bobbing & subtle attitude drift.
 */
export function createArkEscortFleet(
  armorTextures: PBRTextureSet,
  mothershipCenter: THREE.Vector3,
  enemyDirection: THREE.Vector3,
): ArkEscortFleetRig {
  const group = new THREE.Group();
  group.name = 'ArkEscortFleet_19';

  // Single master prototype: bake each mesh's transform into geometry grouped by material,
  // then render all 19 sister ships with ~9 GPU InstancedMeshes instead of 1,700+ draw calls!
  const prototype = createArkSubShip(armorTextures, { includePointLight: false });
  prototype.updateEngines(0.48, false, 0);
  prototype.group.updateMatrixWorld(true);

  const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
  prototype.group.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    if (!mat) return;
    const rawGeo = obj.geometry.index ? obj.geometry.toNonIndexed() : obj.geometry.clone();
    rawGeo.applyMatrix4(obj.matrixWorld);
    // Keep strictly position + normal + uv so mergeGeometries succeeds cleanly across every part
    for (const key of Object.keys(rawGeo.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv') {
        rawGeo.deleteAttribute(key);
      }
    }
    if (!rawGeo.attributes.normal) rawGeo.computeVertexNormals();
    if (!rawGeo.attributes.uv) {
      const count = rawGeo.attributes.position.count;
      rawGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    const list = byMaterial.get(mat);
    if (list) list.push(rawGeo);
    else byMaterial.set(mat, [rawGeo]);
  });

  const mergedGeos: THREE.BufferGeometry[] = [];
  const instancedBatches: THREE.InstancedMesh[] = [];

  for (const [mat, geos] of byMaterial.entries()) {
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    mergedGeos.push(merged);
    const im = new THREE.InstancedMesh(merged, mat, ARK_ESCORT_SHIP_COUNT);
    im.frustumCulled = false;
    group.add(im);
    instancedBatches.push(im);
  }

  // Approach-facing horizontal basis: 3-tier spatial arc around Mothership's +Z arrival flank
  const shipScale = 2.35;
  const tiers: Array<{ count: number; radius: number; yOffset: number; maxAngleDeg: number }> = [
    { count: 7, radius: 700, yOffset: -120, maxAngleDeg: 64 }, // Lower Vanguard Arc (7)
    { count: 7, radius: 795, yOffset: 24, maxAngleDeg: 70 },   // Mid Main Crescent (7)
    { count: 5, radius: 730, yOffset: 170, maxAngleDeg: 50 },  // Upper Command Arc (5)
  ]; // Strict total: 7 + 7 + 5 = 19 sister Ark Sub-Ships

  const ships: Array<{
    anchor: THREE.Object3D;
    basePos: THREE.Vector3;
    baseRotY: number;
    phase: number;
  }> = [];

  const focusForward = enemyDirection.clone().normalize();
  const lookTarget = new THREE.Vector3();
  let shipIndex = 0;

  for (const tier of tiers) {
    for (let i = 0; i < tier.count; i++) {
      const frac = tier.count > 1 ? i / (tier.count - 1) - 0.5 : 0;
      const angleRad = THREE.MathUtils.degToRad(frac * 2 * tier.maxAngleDeg);

      const x = mothershipCenter.x + Math.sin(angleRad) * tier.radius;
      const y = mothershipCenter.y + tier.yOffset + Math.cos(angleRad * 1.4) * 18;
      const z = mothershipCenter.z + Math.cos(angleRad) * tier.radius;

      const anchor = new THREE.Object3D();
      anchor.name = `ArkSisterShip_${String(shipIndex + 1).padStart(2, '0')}`;
      anchor.scale.setScalar(shipScale);

      const basePos = new THREE.Vector3(x, y, z);
      anchor.position.copy(basePos);
      lookTarget.copy(basePos).sub(focusForward);
      anchor.lookAt(lookTarget);
      anchor.updateMatrix();
      group.add(anchor);

      for (let b = 0; b < instancedBatches.length; b++) {
        instancedBatches[b].setMatrixAt(shipIndex, anchor.matrix);
      }

      ships.push({
        anchor,
        basePos,
        baseRotY: anchor.rotation.y,
        phase: shipIndex * 0.53,
      });
      shipIndex++;
    }
  }

  for (let b = 0; b < instancedBatches.length; b++) {
    instancedBatches[b].instanceMatrix.needsUpdate = true;
  }

  if (ships.length !== ARK_ESCORT_SHIP_COUNT) {
    throw new Error(`Expected strictly ${ARK_ESCORT_SHIP_COUNT} escort ships, built ${ships.length}`);
  }

  const update = (elapsedTime: number, shipPosition?: THREE.Vector3) => {
    // Skip GPU submission when far beyond visual horizon of the Mothership sector
    if (shipPosition && shipPosition.distanceTo(mothershipCenter) > 7600) {
      group.visible = false;
      return;
    }
    group.visible = true;

    const idlePulse = 0.48 + Math.sin(elapsedTime * 1.15) * 0.04;
    prototype.updateEngines(idlePulse, false, elapsedTime);

    for (let i = 0; i < ships.length; i++) {
      const s = ships[i];
      const bobY = Math.sin(elapsedTime * 0.45 + s.phase) * 2.1;
      const driftX = Math.cos(elapsedTime * 0.28 + s.phase) * 0.85;
      s.anchor.position.set(s.basePos.x + driftX, s.basePos.y + bobY, s.basePos.z);
      s.anchor.rotation.z = Math.sin(elapsedTime * 0.34 + s.phase) * 0.035;
      s.anchor.rotation.y = s.baseRotY + Math.cos(elapsedTime * 0.24 + s.phase) * 0.018;
      s.anchor.updateMatrix();

      for (let b = 0; b < instancedBatches.length; b++) {
        instancedBatches[b].setMatrixAt(i, s.anchor.matrix);
      }
    }

    for (let b = 0; b < instancedBatches.length; b++) {
      instancedBatches[b].instanceMatrix.needsUpdate = true;
    }
  };

  const dispose = () => {
    mergedGeos.forEach((g) => g.dispose());
    prototype.dispose();
  };

  return { group, shipCount: ships.length, update, dispose };
}
