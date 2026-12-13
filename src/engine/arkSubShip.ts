import * as THREE from 'three';
import {
  cloneShipWithUniqueMaterials,
  loadShipGlbAsset,
  MODEL_URLS,
} from './modelLoader';
import { UNIVERSE_CONFIG } from './universeConfig';

export interface ArkSubShipRig {
  group: THREE.Group;
  isModelLoaded: () => boolean;
  updateEngines: (
    throttle: number,
    boosting: boolean,
    elapsedTime: number,
    redAfterburner?: boolean,
  ) => void;
  dispose: () => void;
}

export interface ArkSubShipOptions {
  includePointLight?: boolean;
  maxAnisotropy?: number;
}

export type FriendlyShipCombatState =
  | 'alive'
  | 'targeted'
  | 'trapped_lightning'
  | 'pulled_blackhole'
  | 'destroyed';

export type FriendlyCombatRole = 'fire_support' | 'dogfighter';

export interface FriendlyShipPose {
  index: number;
  role: FriendlyCombatRole;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  forward: THREE.Vector3;
  state: FriendlyShipCombatState;
}

export interface ArkEscortFleetRig {
  group: THREE.Group;
  shipCount: number;
  dockingSlotPosition: THREE.Vector3;
  dockingBubbleRadius: number;
  fleetForward: THREE.Vector3;
  fleetQuaternion: THREE.Quaternion;
  isPlayerDockedInBubble: () => boolean;
  isModelLoaded: () => boolean;
  setBubbleVisible: (visible: boolean) => void;
  setFormationAdvance: (advanceDistance: number, marchThrustRatio?: number) => void;
  setCombatManeuverActive: (active: boolean) => void;
  getPlayerSlotWorldPosition: (advanceDistance: number, out: THREE.Vector3) => THREE.Vector3;
  getAliveFriendlyIndices: () => number[];
  getFriendlyCombatRole: (index: number) => FriendlyCombatRole;
  getFriendlyWorldPosition: (index: number, out: THREE.Vector3) => THREE.Vector3;
  getFriendlyPose: (index: number, outPos: THREE.Vector3, outQuat: THREE.Quaternion, outFwd: THREE.Vector3) => boolean;
  getFriendlyShipState: (index: number) => FriendlyShipCombatState;
  setFriendlyShipState: (
    index: number,
    state: FriendlyShipCombatState,
    pullTarget?: THREE.Vector3,
    pullProgress?: number,
  ) => void;
  resetFleet: () => void;
  update: (elapsedTime: number, shipPosition?: THREE.Vector3) => void;
  dispose: () => void;
}

/** Strict fleet specification: 29 orderly standby sister Ark Sub-Ships (+ 1 reserved slot for Lu Mo = 30 total) */
export const ARK_ESCORT_SHIP_COUNT = 29;

function createExhaustPlumeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0.45 },
      uCoreColor: { value: new THREE.Color('#c8e8ff') },
      uOuterColor: { value: new THREE.Color('#1d56a8') },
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
        float tailFade = pow(axial, 2.35);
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
 * Builds the player's hero Ark Sub-Ship (07 ARK-01 BASTION 方舟子舰)
 * directly from `/models/ark_subship.glb`, paired with dynamic volumetric
 * blue-white thruster plumes aligned to the model's 3 aft thruster nozzles.
 */
export function createArkSubShip(options: ArkSubShipOptions = {}): ArkSubShipRig {
  const includePointLight = options.includePointLight ?? true;
  const maxAnisotropy = options.maxAnisotropy ?? 4;

  const group = new THREE.Group();
  group.name = 'ArkSubShip_Hero';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  let energyMaterials: THREE.MeshStandardMaterial[] = [];
  let loaded = false;
  let disposed = false;

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // Minimal dark-silhouette temporary proxy shown only during the brief ms while local GLB parses
  const proxyGeo = new THREE.BoxGeometry(3.6, 2.2, 16.5);
  const proxyMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#272e3a'),
    roughness: 0.65,
    metalness: 0.65,
  });
  const proxyMesh = new THREE.Mesh(proxyGeo, proxyMat);
  group.add(proxyMesh);

  // 3 Volumetric Thruster Plumes matched to exact ark_subship.glb aft nozzle clusters (z ≈ +9.35)
  const nozzleCoords: Array<[number, number, number, number]> = [
    [-1.10, -0.75, 9.32, 1.0], // Port main thruster
    [0.00, -0.75, 9.36, 0.72], // Center auxiliary thruster
    [1.10, -0.75, 9.32, 1.0],  // Starboard main thruster
  ];

  const plumeOuterGeo = trackGeo(new THREE.ConeGeometry(0.42, 4.4, 14, 1, true));
  plumeOuterGeo.rotateX(-Math.PI / 2);
  plumeOuterGeo.translate(0, 0, 2.2);

  const plumeInnerGeo = trackGeo(new THREE.ConeGeometry(0.22, 2.8, 12, 1, true));
  plumeInnerGeo.rotateX(-Math.PI / 2);
  plumeInnerGeo.translate(0, 0, 1.4);

  const outerPlumeMat = trackMat(createExhaustPlumeMaterial());
  const innerPlumeMat = trackMat(createExhaustPlumeMaterial());
  innerPlumeMat.uniforms.uCoreColor.value.set('#eef8ff');
  innerPlumeMat.uniforms.uOuterColor.value.set('#6cb2ff');

  const plumeGroups: Array<{ grp: THREE.Group; widthMult: number }> = [];
  for (const [nx, ny, nz, widthMult] of nozzleCoords) {
    const pg = new THREE.Group();
    pg.position.set(nx, ny, nz);
    pg.add(
      new THREE.Mesh(plumeOuterGeo, outerPlumeMat),
      new THREE.Mesh(plumeInnerGeo, innerPlumeMat),
    );
    group.add(pg);
    plumeGroups.push({ grp: pg, widthMult });
  }

  let engineGlowLight: THREE.PointLight | null = null;
  if (includePointLight) {
    engineGlowLight = new THREE.PointLight('#4c8ae0', 1.1, 9.5, 2.0);
    engineGlowLight.position.set(0, -0.65, 10.1);
    group.add(engineGlowLight);
  }

  // Load actual /models/ark_subship.glb model
  loadShipGlbAsset(MODEL_URLS.arkSubship, maxAnisotropy, false)
    .then((asset) => {
      if (disposed) return;
      const cloned = cloneShipWithUniqueMaterials(asset.template);
      materials.push(...cloned.materials);
      energyMaterials = cloned.energyMaterials;
      group.add(cloned.root);

      // Remove & free the brief loading proxy immediately
      group.remove(proxyMesh);
      proxyGeo.dispose();
      proxyMat.dispose();
      loaded = true;
    })
    .catch(() => {
      // Keep minimal proxy safely in non-browser verification environments
    });

  const _blueCore = new THREE.Color('#c8e8ff');
  const _blueOuter = new THREE.Color('#1d56a8');
  const _blueInnerCore = new THREE.Color('#eef8ff');
  const _blueInnerOuter = new THREE.Color('#6cb2ff');
  const _redCore = new THREE.Color('#ffd6c2');
  const _redOuter = new THREE.Color('#e11d48');
  const _redInnerCore = new THREE.Color('#fff1eb');
  const _redInnerOuter = new THREE.Color('#ff3b30');
  const _blueLight = new THREE.Color('#4c8ae0');
  const _redLight = new THREE.Color('#ff3b30');
  let redBlend = 0;

  const updateEngines = (
    throttle: number,
    boosting: boolean,
    elapsedTime: number,
    redAfterburner = false,
  ) => {
    const t = THREE.MathUtils.clamp(throttle, 0, 1);
    const power = boosting ? Math.min(1.45, t + 0.55) : t;

    const targetRed = redAfterburner && t > 0.16 ? Math.min(1, (t - 0.12) * 2.2) : 0;
    redBlend += (targetRed - redBlend) * 0.14;

    outerPlumeMat.uniforms.uCoreColor.value.copy(_blueCore).lerp(_redCore, redBlend);
    outerPlumeMat.uniforms.uOuterColor.value.copy(_blueOuter).lerp(_redOuter, redBlend);
    innerPlumeMat.uniforms.uCoreColor.value.copy(_blueInnerCore).lerp(_redInnerCore, redBlend);
    innerPlumeMat.uniforms.uOuterColor.value.copy(_blueInnerOuter).lerp(_redInnerOuter, redBlend);

    outerPlumeMat.uniforms.uTime.value = elapsedTime;
    innerPlumeMat.uniforms.uTime.value = elapsedTime * 1.15;

    const intensity = THREE.MathUtils.lerp(0.14, redBlend > 0.3 ? 1.05 : 0.82, Math.min(1, power));
    outerPlumeMat.uniforms.uIntensity.value = intensity;
    innerPlumeMat.uniforms.uIntensity.value = intensity * 1.12;

    const plumeLenZ = THREE.MathUtils.lerp(
      0.28,
      boosting ? 1.85 : redBlend > 0.3 ? 1.48 : 1.05,
      Math.min(1, power),
    );
    const plumeScaleXY = THREE.MathUtils.lerp(0.74, boosting ? 1.14 : 0.98, Math.min(1, power));
    for (let i = 0; i < plumeGroups.length; i++) {
      const p = plumeGroups[i];
      p.grp.scale.set(plumeScaleXY * p.widthMult, plumeScaleXY * p.widthMult, plumeLenZ);
    }

    // Modulate GLB blue-white energy conduits & engine throats smoothly with thrust
    const energyGlow = THREE.MathUtils.lerp(0.85, boosting ? 2.15 : 1.48, Math.min(1, power));
    for (let i = 0; i < energyMaterials.length; i++) {
      energyMaterials[i].emissiveIntensity = energyGlow;
    }

    if (engineGlowLight) {
      engineGlowLight.color.copy(_blueLight).lerp(_redLight, redBlend);
      engineGlowLight.intensity = THREE.MathUtils.lerp(0.35, boosting ? 2.5 : 1.5, Math.min(1, power));
    }
  };

  const dispose = () => {
    disposed = true;
    if (!loaded) {
      proxyGeo.dispose();
      proxyMat.dispose();
    }
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
  };

  return {
    group,
    isModelLoaded: () => loaded,
    updateEngines,
    dispose,
  };
}

/**
 * Builds the Blue Spatial Bubble (蓝色空间气泡) guiding Protagonist Lu Mo
 * to park inside the reserved front-center vanguard slot of the 30-ship Ark fleet.
 */
function createBlueDockingBubble(
  position: THREE.Vector3,
  radius: number,
  fleetQuat: THREE.Quaternion,
): {
  group: THREE.Group;
  update: (elapsedTime: number, dockedMix: number) => void;
  dispose: () => void;
} {
  const group = new THREE.Group();
  group.name = 'PlayerDockingSlot_BlueSpatialBubble';
  group.position.copy(position);
  group.quaternion.copy(fleetQuat);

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

  // 1. Outer Translucent Electric-Sapphire Spatial Bubble (Fresnel rim + holographic scan bands)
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
          float fresnel = pow(1.0 - ndotv, 2.15);

          // Crisp holographic latitude + meridian scan lines gliding smoothly over the spatial bubble
          float latScan = smoothstep(0.92, 0.995, abs(sin(vLocalDir.y * 16.0 - uTime * 1.15)));
          float lonScan = smoothstep(0.95, 0.998, abs(sin(atan(vLocalDir.x, vLocalDir.z) * 6.0 + uTime * 0.35)));
          float flowWave = 0.5 + 0.5 * sin(vLocalDir.z * 9.0 + vLocalDir.y * 5.0 - uTime * 1.6);

          float pulse = mix(0.80 + 0.20 * sin(uTime * 1.85), 1.05 + 0.08 * sin(uTime * 3.1), uDocked);

          vec3 deepBlue = vec3(0.08, 0.38, 0.92);
          vec3 skyCyan = vec3(0.26, 0.78, 1.0);
          vec3 iceWhite = vec3(0.76, 0.96, 1.0);

          vec3 col = mix(deepBlue, skyCyan, fresnel * 0.75 + flowWave * 0.25);
          col = mix(col, iceWhite, clamp(latScan * 0.65 + lonScan * 0.35 + uDocked * 0.28, 0.0, 1.0));

          float bodyAlpha = 0.075 + flowWave * 0.055 + latScan * 0.14 + lonScan * 0.06;
          float rimAlpha = fresnel * mix(0.46, 0.64, uDocked);
          float alpha = (bodyAlpha + rimAlpha) * pulse;

          gl_FragColor = vec4(col, clamp(alpha, 0.03, 0.68));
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

  // 2. Inner Soft Volumetric Mist Shell (gives tangible 3D spatial bubble depth)
  const innerGeo = trackGeo(new THREE.SphereGeometry(radius * 0.68, 32, 24));
  const innerMat = trackMat(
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
          float fresnel = pow(1.0 - ndotv, 1.75);
          float breath = 0.78 + 0.22 * sin(uTime * 1.45 + 1.2);
          vec3 col = mix(vec3(0.10, 0.52, 0.98), vec3(0.58, 0.92, 1.0), fresnel * 0.7 + uDocked * 0.3);
          float alpha = (0.045 + fresnel * 0.20) * breath * (1.0 + uDocked * 0.35);
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.36));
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

  // 3. Holographic Equatorial Alignment Ring + Forward Heading Chevron (points along local -Z toward Veyra!)
  const ringGeo = trackGeo(new THREE.RingGeometry(radius * 0.90, radius * 0.97, 64));
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color('#64d2ff'),
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    }),
  );
  const alignRing = new THREE.Mesh(ringGeo, ringMat);
  alignRing.renderOrder = 4;
  group.add(alignRing);

  // Sleek forward alignment chevron floating at bow edge (-Z) showing fleet heading
  const chevShape = new THREE.Shape();
  chevShape.moveTo(0, -radius * 0.34);
  chevShape.lineTo(radius * 0.26, 0);
  chevShape.lineTo(radius * 0.14, 0);
  chevShape.lineTo(0, -radius * 0.18);
  chevShape.lineTo(-radius * 0.14, 0);
  chevShape.lineTo(-radius * 0.26, 0);
  chevShape.closePath();
  const chevGeo = trackGeo(new THREE.ShapeGeometry(chevShape));
  chevGeo.rotateX(Math.PI / 2); // Maps shape -Y to local -Z (forward heading!)
  const chevMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color('#9be7ff'),
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    }),
  );
  const chevron = new THREE.Mesh(chevGeo, chevMat);
  chevron.position.set(0, -0.4, -radius * 0.52);
  chevron.renderOrder = 4;
  group.add(chevron);

  const update = (elapsedTime: number, dockedMix: number) => {
    outerMat.uniforms.uTime.value = elapsedTime;
    outerMat.uniforms.uDocked.value = dockedMix;
    innerMat.uniforms.uTime.value = elapsedTime;
    innerMat.uniforms.uDocked.value = dockedMix;

    outerMesh.rotation.y = elapsedTime * 0.12;
    innerMesh.rotation.y = -elapsedTime * 0.16;
    alignRing.rotation.y = elapsedTime * 0.25;

    const ringPulse = 0.78 + 0.22 * Math.sin(elapsedTime * 2.3);
    ringMat.opacity = THREE.MathUtils.lerp(0.38, 0.72, dockedMix) * ringPulse;
    chevMat.opacity = THREE.MathUtils.lerp(0.52, 0.85, dockedMix) * ringPulse;
    chevron.position.z = -radius * 0.52 - Math.sin(elapsedTime * 2.4) * 1.4;
  };

  const dispose = () => {
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
  };

  return { group, update, dispose };
}

/**
 * Stations STRICTLY 29 identical sister Ark Sub-Ships (`ark_subship.glb`) in an
 * orderly 3-deck symmetrical military standby formation beside the Ark Mothership,
 * leaving 1 prime front-center vanguard slot reserved for Protagonist Lu Mo
 * (guided by a glowing Blue Spatial Bubble), completing a full 30-ship formation.
 *
 * Formation Grid (30 total slots = 29 sister ships + 1 reserved player slot):
 *   - Main Center Deck (deck =  0): 2 ranks × 5 columns = 10 slots -> (rank +0.5, col 0) RESERVED for Lu Mo, 9 occupied
 *   - Upper Deck       (deck = +1): 2 ranks × 5 columns = 10 occupied
 *   - Lower Deck       (deck = -1): 2 ranks × 5 columns = 10 occupied
 *   - Total occupied sister Ark Sub-Ships: 9 + 10 + 10 = 29
 *
 * Every ship faces directly toward the distant alien Dravok Obsidian Destroyer (`targetPosition`).
 */
export function createArkEscortFleet(
  mothershipCenter: THREE.Vector3,
  targetPosition: THREE.Vector3,
  maxAnisotropy = 4,
): ArkEscortFleetRig {
  const group = new THREE.Group();
  group.name = 'ArkEscortFleet_29';

  const cfg = UNIVERSE_CONFIG.mothership;

  // Orthonormal fleet basis aimed directly at the distant alien Dravok Destroyer
  const fleetForward = targetPosition.clone().sub(mothershipCenter).normalize();
  const worldUp = new THREE.Vector3(0, 1, 0);
  const fleetRight = new THREE.Vector3().crossVectors(fleetForward, worldUp).normalize();
  const fleetUp = new THREE.Vector3().crossVectors(fleetRight, fleetForward).normalize();

  // Compute exact orientation quaternion whose local -Z aligns with fleetForward and local +Y with fleetUp
  const lookHelper = new THREE.Object3D();
  lookHelper.position.set(0, 0, 0);
  lookHelper.up.copy(fleetUp);
  lookHelper.lookAt(fleetForward.clone().negate());
  const fleetQuat = lookHelper.quaternion.clone();

  const formationCenter = mothershipCenter
    .clone()
    .addScaledVector(fleetForward, cfg.formationForwardOffset);

  const shipScale = 1.0; // Exact 1:1 true scale match with Lu Mo's Ark Sub-Ship (19 units long)

  interface SlotCoord {
    deck: number;
    rank: number;
    col: number;
    reservedForPlayer: boolean;
  }

  const slots: SlotCoord[] = [];
  // Symmetrical 3 decks × 2 ranks × 5 columns = 30 total grid slots
  // (Front-center slot [deck=0, rank=+0.5, col=0] reserved for Lu Mo's ship -> 29 sister ships)
  for (const deck of [0, 1, -1]) {
    for (const rank of [0.5, -0.5]) {
      for (const col of [-2, -1, 0, 1, 2]) {
        slots.push({
          deck,
          rank,
          col,
          reservedForPlayer: deck === 0 && rank === 0.5 && col === 0,
        });
      }
    }
  }

  interface DogfightProfile {
    role: FriendlyCombatRole;
    orbitRadiusA: number;
    orbitRadiusB: number;
    vertAmp: number;
    angularSpeed: number;
    phaseOffset: number;
    inclination: number;
    azimuth: number;
    direction: number;
    jinkFreq: number;
    jinkAmp: number;
    rollPeriod: number;
    rollPhase: number;
  }

  const TRAIL_SAMPLES = 16;

  const ships: Array<{
    anchor: THREE.Object3D;
    basePos: THREE.Vector3;
    phase: number;
    state: FriendlyShipCombatState;
    profile: DogfightProfile;
    capturedPos: THREE.Vector3;
    pullTarget: THREE.Vector3;
    pullProgress: number;
    lastPos: THREE.Vector3;
    lastVel: THREE.Vector3;
    trailHistory: THREE.Vector3[];
    trailInitialized: boolean;
  }> = [];

  let dockingSlotPosition = cfg.playerDockingSlotPos.clone();
  let shipIndex = 0;

  // Strictly 5 rear-rank anchor ships stay stationary as fire support (firing blue lasers & missiles);
  // the remaining 24 ships break formation into high-speed 3D ace dogfighting maneuvers!
  const FIRE_SUPPORT_SLOT_KEYS = new Set([
    '0:-0.5:-2',
    '0:-0.5:0',
    '0:-0.5:2',
    '1:-0.5:-1',
    '-1:-0.5:1',
  ]);

  let dogfighterIdx = 0;

  for (const slot of slots) {
    const pos = formationCenter
      .clone()
      .addScaledVector(fleetForward, slot.rank * cfg.formationRankSpacing)
      .addScaledVector(fleetRight, slot.col * cfg.formationColSpacing)
      .addScaledVector(fleetUp, slot.deck * cfg.formationDeckSpacing);

    if (slot.reservedForPlayer) {
      dockingSlotPosition = pos;
      continue;
    }

    const slotKey = `${slot.deck}:${slot.rank}:${slot.col}`;
    const role: FriendlyCombatRole = FIRE_SUPPORT_SLOT_KEYS.has(slotKey)
      ? 'fire_support'
      : 'dogfighter';

    // Distribute all 24 dogfighters across distinct inclined 3D shells around Dravok (zero collisions!)
    const df = role === 'dogfighter' ? dogfighterIdx++ : 0;
    const shell = df % 3; // inner, mid, outer ace attack rings
    const ringSlot = Math.floor(df / 3);
    const orbitRadiusA = 205 + shell * 82 + (df % 5) * 14;
    const orbitRadiusB = 165 + ((shell + 1) % 3) * 76 + (df % 4) * 16;
    const profile: DogfightProfile = {
      role,
      orbitRadiusA,
      orbitRadiusB,
      vertAmp: 62 + (df % 4) * 34,
      angularSpeed: (0.48 + (df % 5) * 0.085) * (shell === 0 ? 1.18 : shell === 1 ? 1.0 : 0.88),
      phaseOffset: (ringSlot / 8) * Math.PI * 2 + shell * 0.72,
      inclination: ((df % 6) - 2.5) * 0.34,
      azimuth: (df * 2.39996) % (Math.PI * 2), // golden angle spread around full 3D sphere
      direction: df % 2 === 0 ? 1 : -1,
      jinkFreq: 1.45 + (df % 4) * 0.38,
      jinkAmp: 16 + (df % 3) * 9,
      rollPeriod: 5.2 + (df % 5) * 1.15,
      rollPhase: df * 0.87,
    };

    const anchor = new THREE.Object3D();
    anchor.name = `ArkSisterShip_${String(shipIndex + 1).padStart(2, '0')}`;
    anchor.position.copy(pos);
    anchor.quaternion.copy(fleetQuat);
    anchor.scale.setScalar(shipScale);
    anchor.updateMatrix();
    group.add(anchor);

    const trailHistory: THREE.Vector3[] = [];
    for (let k = 0; k < TRAIL_SAMPLES; k++) {
      trailHistory.push(pos.clone());
    }

    ships.push({
      anchor,
      basePos: pos,
      phase: shipIndex * 0.41,
      state: 'alive',
      profile,
      capturedPos: pos.clone(),
      pullTarget: pos.clone(),
      pullProgress: 0,
      lastPos: pos.clone(),
      lastVel: fleetForward.clone().multiplyScalar(10),
      trailHistory,
      trailInitialized: false,
    });
    shipIndex++;
  }

  if (ships.length !== ARK_ESCORT_SHIP_COUNT) {
    throw new Error(`Expected strictly ${ARK_ESCORT_SHIP_COUNT} escort ships, built ${ships.length}`);
  }

  // Build the glowing Blue Spatial Bubble marking Lu Mo's reserved parking position
  const blueBubble = createBlueDockingBubble(
    dockingSlotPosition,
    cfg.dockingBubbleRadius,
    fleetQuat,
  );
  group.add(blueBubble.group);

  // 1. Standby / Stationary Blue Thruster Plumes (1 draw call for stationary ships)
  const standbyPlumeGeo = new THREE.ConeGeometry(0.48, 3.0, 10, 1, true);
  standbyPlumeGeo.rotateX(-Math.PI / 2);
  standbyPlumeGeo.translate(0, -0.75, 10.8);
  const standbyPlumeMat = createExhaustPlumeMaterial();
  standbyPlumeMat.uniforms.uIntensity.value = 0.34;
  const plumeInstanced = new THREE.InstancedMesh(
    standbyPlumeGeo,
    standbyPlumeMat,
    ARK_ESCORT_SHIP_COUNT,
  );
  plumeInstanced.frustumCulled = false;

  // 2. High-Speed Fiery Red Afterburner Thruster Plumes (1 draw call for all flying/dogfighting ships!)
  const redAfterburnerGeo = new THREE.ConeGeometry(1.05, 13.5, 12, 1, true);
  redAfterburnerGeo.rotateX(-Math.PI / 2);
  redAfterburnerGeo.translate(0, -0.75, 16.0);
  const redAfterburnerMat = createExhaustPlumeMaterial();
  redAfterburnerMat.uniforms.uCoreColor.value.set('#ffe4cc');
  redAfterburnerMat.uniforms.uOuterColor.value.set('#ff1e38');
  redAfterburnerMat.uniforms.uIntensity.value = 1.05;
  const redPlumeInstanced = new THREE.InstancedMesh(
    redAfterburnerGeo,
    redAfterburnerMat,
    ARK_ESCORT_SHIP_COUNT,
  );
  redPlumeInstanced.frustumCulled = false;

  // 3. Dynamic 3D Red Plasma Ribbon Trails (1 draw call total for all 29 ships!)
  const segmentsPerShip = TRAIL_SAMPLES - 1;
  const vertsPerShip = segmentsPerShip * 6; // 2 triangles per ribbon quad
  const totalTrailVerts = ARK_ESCORT_SHIP_COUNT * vertsPerShip;
  const trailPositions = new Float32Array(totalTrailVerts * 3);
  const trailColors = new Float32Array(totalTrailVerts * 3);
  const trailGeo = new THREE.BufferGeometry();
  const trailPosAttr = new THREE.BufferAttribute(trailPositions, 3);
  trailPosAttr.setUsage(THREE.DynamicDrawUsage);
  const trailColAttr = new THREE.BufferAttribute(trailColors, 3);
  trailColAttr.setUsage(THREE.DynamicDrawUsage);
  trailGeo.setAttribute('position', trailPosAttr);
  trailGeo.setAttribute('color', trailColAttr);
  const trailMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  });
  const redTrailMesh = new THREE.Mesh(trailGeo, trailMat);
  redTrailMesh.frustumCulled = false;
  redTrailMesh.visible = false;
  group.add(redTrailMesh);

  const _zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < ships.length; i++) {
    plumeInstanced.setMatrixAt(i, ships[i].anchor.matrix);
    redPlumeInstanced.setMatrixAt(i, _zeroMatrix);
  }
  plumeInstanced.instanceMatrix.needsUpdate = true;
  redPlumeInstanced.instanceMatrix.needsUpdate = true;
  group.add(plumeInstanced, redPlumeInstanced);

  const instancedHullBatches: THREE.InstancedMesh[] = [];
  let loaded = false;
  let disposed = false;

  // Load cached /models/ark_subship.glb once and render all 29 sister ships in 2 GPU InstancedMesh batches!
  loadShipGlbAsset(MODEL_URLS.arkSubship, maxAnisotropy, false)
    .then((asset) => {
      if (disposed) return;
      for (const part of asset.parts) {
        const im = new THREE.InstancedMesh(part.geometry, part.material, ARK_ESCORT_SHIP_COUNT);
        im.name = `ArkEscortBatch_${part.name}`;
        im.frustumCulled = false;
        for (let i = 0; i < ships.length; i++) {
          im.setMatrixAt(i, ships[i].anchor.matrix);
        }
        im.instanceMatrix.needsUpdate = true;
        group.add(im);
        instancedHullBatches.push(im);
      }
      loaded = true;
    })
    .catch(() => {
      // Safe no-op in non-browser verification environments
    });

  let playerInsideBubble = false;
  let dockedSmooth = 0;
  let formationAdvance = 0;
  let marchThrustRatio = 0;
  let combatManeuverActive = false;
  let combatManeuverElapsed = 0;
  let lastElapsedTime = 0;
  let trailSampleAccum = 0;

  const _hoverEuler = new THREE.Euler();
  const _hoverQuat = new THREE.Quaternion();
  const _shipWorldPos = new THREE.Vector3();
  const _orbitPos = new THREE.Vector3();
  const _orbitPosNext = new THREE.Vector3();
  const _orbitVel = new THREE.Vector3();
  const _orbitVelNext = new THREE.Vector3();
  const _orbitAccel = new THREE.Vector3();
  const _basisForward = new THREE.Vector3();
  const _basisRight = new THREE.Vector3();
  const _basisUp = new THREE.Vector3();
  const _bankQuat = new THREE.Quaternion();
  const _rollAxis = new THREE.Vector3(0, 0, 1);
  const _rotMat = new THREE.Matrix4();
  const _dogfightQuat = new THREE.Quaternion();
  const _plumeScaleMat = new THREE.Matrix4();
  const _plumeFinalMat = new THREE.Matrix4();
  const _trailTangent = new THREE.Vector3();
  const _trailSide = new THREE.Vector3();
  const _trailNozzle = new THREE.Vector3();

  // Compute smooth 3D ace dogfight position around Dravok Destroyer at time `t`
  const evalDogfightPoint = (p: DogfightProfile, t: number, out: THREE.Vector3) => {
    const theta = p.phaseOffset + t * p.angularSpeed * p.direction;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    // Elliptical attack loop + figure-8 vertical dive/climb + high-G evasive jink
    const localX = cosT * p.orbitRadiusA + Math.sin(theta * 2.0 + p.rollPhase) * p.jinkAmp;
    const localZ = sinT * p.orbitRadiusB + Math.cos(t * p.jinkFreq + p.phaseOffset) * (p.jinkAmp * 0.75);
    const localY =
      Math.sin(theta * 1.5 + p.rollPhase) * p.vertAmp +
      Math.cos(t * p.jinkFreq * 0.8 + p.phaseOffset) * 14;

    // Tilt orbit plane by inclination and rotate around Y by azimuth
    const cosI = Math.cos(p.inclination);
    const sinI = Math.sin(p.inclination);
    const tiltedY = localY * cosI - localZ * sinI;
    const tiltedZ = localY * sinI + localZ * cosI;

    const cosA = Math.cos(p.azimuth);
    const sinA = Math.sin(p.azimuth);
    const wx = localX * cosA - tiltedZ * sinA;
    const wz = localX * sinA + tiltedZ * cosA;

    out.set(targetPosition.x + wx, targetPosition.y + tiltedY, targetPosition.z + wz);

    // Guarantee safe clearance outside Dravok's hull (radius >= 145)
    const dx = out.x - targetPosition.x;
    const dy = out.y - targetPosition.y;
    const dz = out.z - targetPosition.z;
    const dSq = dx * dx + dy * dy + dz * dz;
    const minR = 148;
    if (dSq < minR * minR && dSq > 0.001) {
      const inv = minR / Math.sqrt(dSq);
      out.set(targetPosition.x + dx * inv, targetPosition.y + dy * inv, targetPosition.z + dz * inv);
    }
  };

  const zeroTrailForShip = (shipIdx: number) => {
    const baseVert = shipIdx * vertsPerShip * 3;
    for (let k = 0; k < vertsPerShip * 3; k++) {
      trailPositions[baseVert + k] = 0;
      trailColors[baseVert + k] = 0;
    }
  };

  const writeRibbonTrail = (shipIdx: number, history: THREE.Vector3[], intensity: number) => {
    const baseVert = shipIdx * vertsPerShip * 3;
    let ptr = baseVert;
    for (let seg = 0; seg < segmentsPerShip; seg++) {
      const p0 = history[seg];
      const p1 = history[seg + 1];
      const frac0 = 1 - seg / segmentsPerShip;
      const frac1 = 1 - (seg + 1) / segmentsPerShip;

      _trailTangent.subVectors(p0, p1);
      if (_trailTangent.lengthSq() < 0.0001) {
        _trailTangent.copy(fleetForward);
      } else {
        _trailTangent.normalize();
      }
      _trailSide.crossVectors(_trailTangent, worldUp);
      if (_trailSide.lengthSq() < 0.001) {
        _trailSide.set(1, 0, 0);
      } else {
        _trailSide.normalize();
      }

      const w0 = 1.65 * frac0 * intensity;
      const w1 = 1.65 * frac1 * intensity;

      const r0 = 1.0 * frac0 * intensity;
      const g0 = 0.24 * frac0 * frac0 * intensity;
      const b0 = 0.14 * frac0 * frac0 * intensity;

      const r1 = 1.0 * frac1 * intensity;
      const g1 = 0.24 * frac1 * frac1 * intensity;
      const b1 = 0.14 * frac1 * frac1 * intensity;

      // Quad corners: a(p0-s), b(p0+s), c(p1-s), d(p1+s)
      const ax = p0.x - _trailSide.x * w0;
      const ay = p0.y - _trailSide.y * w0;
      const az = p0.z - _trailSide.z * w0;

      const bx = p0.x + _trailSide.x * w0;
      const by = p0.y + _trailSide.y * w0;
      const bz = p0.z + _trailSide.z * w0;

      const cx = p1.x - _trailSide.x * w1;
      const cy = p1.y - _trailSide.y * w1;
      const cz = p1.z - _trailSide.z * w1;

      const dx = p1.x + _trailSide.x * w1;
      const dy = p1.y + _trailSide.y * w1;
      const dz = p1.z + _trailSide.z * w1;

      // Triangle 1: a, b, c
      trailPositions[ptr] = ax; trailPositions[ptr + 1] = ay; trailPositions[ptr + 2] = az;
      trailColors[ptr] = r0; trailColors[ptr + 1] = g0; trailColors[ptr + 2] = b0;
      ptr += 3;
      trailPositions[ptr] = bx; trailPositions[ptr + 1] = by; trailPositions[ptr + 2] = bz;
      trailColors[ptr] = r0; trailColors[ptr + 1] = g0; trailColors[ptr + 2] = b0;
      ptr += 3;
      trailPositions[ptr] = cx; trailPositions[ptr + 1] = cy; trailPositions[ptr + 2] = cz;
      trailColors[ptr] = r1; trailColors[ptr + 1] = g1; trailColors[ptr + 2] = b1;
      ptr += 3;

      // Triangle 2: b, d, c
      trailPositions[ptr] = bx; trailPositions[ptr + 1] = by; trailPositions[ptr + 2] = bz;
      trailColors[ptr] = r0; trailColors[ptr + 1] = g0; trailColors[ptr + 2] = b0;
      ptr += 3;
      trailPositions[ptr] = dx; trailPositions[ptr + 1] = dy; trailPositions[ptr + 2] = dz;
      trailColors[ptr] = r1; trailColors[ptr + 1] = g1; trailColors[ptr + 2] = b1;
      ptr += 3;
      trailPositions[ptr] = cx; trailPositions[ptr + 1] = cy; trailPositions[ptr + 2] = cz;
      trailColors[ptr] = r1; trailColors[ptr + 1] = g1; trailColors[ptr + 2] = b1;
      ptr += 3;
    }
  };

  const setBubbleVisible = (visible: boolean) => {
    blueBubble.group.visible = visible;
  };

  const setFormationAdvance = (advanceDistance: number, thrustRatio = 0) => {
    formationAdvance = advanceDistance;
    marchThrustRatio = THREE.MathUtils.clamp(thrustRatio, 0, 1);
  };

  const setCombatManeuverActive = (active: boolean) => {
    if (active && !combatManeuverActive) {
      combatManeuverElapsed = 0;
      for (let i = 0; i < ships.length; i++) {
        ships[i].trailInitialized = false;
      }
    }
    combatManeuverActive = active;
  };

  const getPlayerSlotWorldPosition = (advanceDistance: number, out: THREE.Vector3): THREE.Vector3 => {
    return out.copy(dockingSlotPosition).addScaledVector(fleetForward, advanceDistance);
  };

  const getAliveFriendlyIndices = (): number[] => {
    const alive: number[] = [];
    for (let i = 0; i < ships.length; i++) {
      if (ships[i].state === 'alive') {
        alive.push(i);
      }
    }
    return alive;
  };

  const getFriendlyCombatRole = (index: number): FriendlyCombatRole => {
    return ships[index]?.profile.role ?? 'dogfighter';
  };

  const getFriendlyWorldPosition = (index: number, out: THREE.Vector3): THREE.Vector3 => {
    const s = ships[index];
    if (!s) return out.set(0, 0, 0);
    return out.copy(s.anchor.position);
  };

  const getFriendlyPose = (
    index: number,
    outPos: THREE.Vector3,
    outQuat: THREE.Quaternion,
    outFwd: THREE.Vector3,
  ): boolean => {
    const s = ships[index];
    if (!s || s.state === 'destroyed') return false;
    outPos.copy(s.anchor.position);
    outQuat.copy(s.anchor.quaternion);
    outFwd.set(0, 0, -1).applyQuaternion(outQuat).normalize();
    return true;
  };

  const getFriendlyShipState = (index: number): FriendlyShipCombatState => {
    return ships[index]?.state ?? 'destroyed';
  };

  const setFriendlyShipState = (
    index: number,
    state: FriendlyShipCombatState,
    pullTarget?: THREE.Vector3,
    pullProgress?: number,
  ) => {
    const s = ships[index];
    if (!s) return;
    // Capture exact live 3D dogfighting position when trapped by lightning or first grabbed by micro black hole
    if (
      (state === 'trapped_lightning' && s.state !== 'trapped_lightning') ||
      (state === 'pulled_blackhole' && s.state !== 'pulled_blackhole')
    ) {
      s.capturedPos.copy(s.anchor.position);
    }
    s.state = state;
    if (pullTarget) {
      s.pullTarget.copy(pullTarget);
    }
    if (typeof pullProgress === 'number') {
      s.pullProgress = THREE.MathUtils.clamp(pullProgress, 0, 1);
    }
    if (state === 'destroyed') {
      zeroTrailForShip(index);
    }
  };

  const resetFleet = () => {
    formationAdvance = 0;
    marchThrustRatio = 0;
    combatManeuverActive = false;
    combatManeuverElapsed = 0;
    blueBubble.group.visible = true;
    redTrailMesh.visible = false;
    for (let i = 0; i < ships.length; i++) {
      const s = ships[i];
      s.state = 'alive';
      s.pullProgress = 0;
      s.capturedPos.copy(s.basePos);
      s.lastPos.copy(s.basePos);
      s.trailInitialized = false;
      zeroTrailForShip(i);
      s.anchor.position.copy(s.basePos);
      s.anchor.quaternion.copy(fleetQuat);
      s.anchor.scale.setScalar(shipScale);
      s.anchor.updateMatrix();
      plumeInstanced.setMatrixAt(i, s.anchor.matrix);
      redPlumeInstanced.setMatrixAt(i, _zeroMatrix);
      for (let b = 0; b < instancedHullBatches.length; b++) {
        instancedHullBatches[b].setMatrixAt(i, s.anchor.matrix);
      }
    }
    plumeInstanced.instanceMatrix.needsUpdate = true;
    redPlumeInstanced.instanceMatrix.needsUpdate = true;
    trailPosAttr.needsUpdate = true;
    trailColAttr.needsUpdate = true;
    for (let b = 0; b < instancedHullBatches.length; b++) {
      instancedHullBatches[b].instanceMatrix.needsUpdate = true;
    }
  };

  const update = (elapsedTime: number, shipPosition?: THREE.Vector3) => {
    const dt = lastElapsedTime > 0 ? Math.min(0.05, Math.max(0.001, elapsedTime - lastElapsedTime)) : 0.016;
    lastElapsedTime = elapsedTime;

    if (shipPosition && shipPosition.distanceTo(mothershipCenter) > 14500) {
      group.visible = false;
      playerInsideBubble = false;
      return;
    }
    group.visible = true;

    if (combatManeuverActive) {
      combatManeuverElapsed += dt;
    }

    standbyPlumeMat.uniforms.uTime.value = elapsedTime;
    const basePlume = 0.30 + 0.06 * Math.sin(elapsedTime * 1.4);
    standbyPlumeMat.uniforms.uIntensity.value = THREE.MathUtils.lerp(basePlume, 0.72, marchThrustRatio);

    redAfterburnerMat.uniforms.uTime.value = elapsedTime * 1.45;
    redAfterburnerMat.uniforms.uIntensity.value = 0.96 + 0.14 * Math.sin(elapsedTime * 22);

    // Check whether Lu Mo's ship has entered the Blue Spatial Bubble parking slot
    playerInsideBubble =
      blueBubble.group.visible && shipPosition
        ? shipPosition.distanceTo(dockingSlotPosition) <= cfg.dockingBubbleRadius
        : false;
    const targetDocked = playerInsideBubble ? 1.0 : 0.0;
    dockedSmooth += (targetDocked - dockedSmooth) * 0.08;
    if (blueBubble.group.visible) {
      blueBubble.update(elapsedTime, dockedSmooth);
    }

    const advX = fleetForward.x * formationAdvance;
    const advY = fleetForward.y * formationAdvance;
    const advZ = fleetForward.z * formationAdvance;

    trailSampleAccum += dt;
    const pushTrailNow = trailSampleAccum >= 0.032;
    if (pushTrailNow) {
      trailSampleAccum = 0;
    }

    const COMBAT_ACCEL_DURATION = 4.6;
    const evalBlendedCombatPos = (
      baseX: number,
      baseY: number,
      baseZ: number,
      p: DogfightProfile,
      localT: number,
      out: THREE.Vector3,
    ) => {
      if (localT <= 0) {
        out.set(baseX, baseY, baseZ);
        return;
      }
      // Smooth slow-to-fast integrated phase clock: velocity starts at 0 and accelerates smoothly to 1.0x
      const uAccel = Math.min(1, localT / COMBAT_ACCEL_DURATION);
      const phaseT =
        localT <= COMBAT_ACCEL_DURATION
          ? (COMBAT_ACCEL_DURATION / 2.85) * Math.pow(uAccel, 2.85)
          : COMBAT_ACCEL_DURATION / 2.85 + (localT - COMBAT_ACCEL_DURATION);

      // Slow-start cubic ease-in breakout from formation into attack orbit (zero initial jerk)
      const breakoutU = Math.min(1, localT / 4.4);
      const breakoutBlend = breakoutU * breakoutU * (3 - 2 * breakoutU) * Math.pow(breakoutU, 0.55);

      evalDogfightPoint(p, phaseT, out);
      out.set(
        THREE.MathUtils.lerp(baseX, out.x, breakoutBlend),
        THREE.MathUtils.lerp(baseY, out.y, breakoutBlend),
        THREE.MathUtils.lerp(baseZ, out.z, breakoutBlend),
      );
    };

    let anyRedTrailVisible = false;

    // Update all 29 sister Ark sub-ships according to role (5 stationary fire support vs 24 ace dogfighters)
    for (let i = 0; i < ships.length; i++) {
      const s = ships[i];

      if (s.state === 'destroyed') {
        s.anchor.scale.setScalar(0);
        s.anchor.updateMatrix();
        plumeInstanced.setMatrixAt(i, _zeroMatrix);
        redPlumeInstanced.setMatrixAt(i, _zeroMatrix);
        zeroTrailForShip(i);
        for (let b = 0; b < instancedHullBatches.length; b++) {
          instancedHullBatches[b].setMatrixAt(i, _zeroMatrix);
        }
        continue;
      }

      let useRedAfterburner = false;
      let redPlumeLenScale = 1.0;

      if (s.state === 'trapped_lightning') {
        // Frozen at exact captured 3D position with violent electric tremor
        const jitterX = Math.sin(elapsedTime * 54 + s.phase) * 0.85;
        const jitterY = Math.cos(elapsedTime * 61 + s.phase) * 0.85;
        const jitterZ = Math.sin(elapsedTime * 47 + s.phase) * 0.65;
        s.anchor.position.set(
          s.capturedPos.x + jitterX,
          s.capturedPos.y + jitterY,
          s.capturedPos.z + jitterZ,
        );
        _hoverEuler.set(
          Math.sin(elapsedTime * 43 + s.phase) * 0.11,
          Math.cos(elapsedTime * 39 + s.phase) * 0.11,
          Math.sin(elapsedTime * 51 + s.phase) * 0.16,
        );
        _hoverQuat.setFromEuler(_hoverEuler);
        s.anchor.quaternion.copy(fleetQuat).multiply(_hoverQuat);
        s.anchor.scale.setScalar(shipScale);
        s.anchor.updateMatrix();
        zeroTrailForShip(i);
      } else if (s.state === 'pulled_blackhole') {
        // Pulled & spiraled from exact live combat position into micro black hole until swallowed
        const p = s.pullProgress;
        const ease = p * p;
        const spiralAngle = p * Math.PI * 5.2;
        const spiralRadius = (1 - p) * 7.5;
        s.anchor.position.lerpVectors(s.capturedPos, s.pullTarget, ease);
        s.anchor.position.x += Math.cos(spiralAngle) * spiralRadius;
        s.anchor.position.y += Math.sin(spiralAngle) * spiralRadius;

        _hoverEuler.set(p * 4.5, p * 6.8, p * 8.2);
        _hoverQuat.setFromEuler(_hoverEuler);
        s.anchor.quaternion.copy(fleetQuat).multiply(_hoverQuat);
        const shrink = Math.max(0.03, (1 - p * 0.96) * shipScale);
        s.anchor.scale.setScalar(shrink);
        s.anchor.updateMatrix();
        zeroTrailForShip(i);
      } else if (combatManeuverActive && s.profile.role === 'dogfighter') {
        // SLOW-TO-FAST ENGINE SPOOL-UP -> HIGH-SPEED 3D ACE DOGFIGHT MANEUVERS WITH RED TRAILS
        const p = s.profile;
        const launchDelay = (i % 6) * 0.08;
        const localT = Math.max(0, combatManeuverElapsed - launchDelay);
        const accelRatio = THREE.MathUtils.smoothstep(localT, 0, COMBAT_ACCEL_DURATION);
        const eps = 0.04;

        const formX = s.basePos.x + advX;
        const formY = s.basePos.y + advY;
        const formZ = s.basePos.z + advZ;

        evalBlendedCombatPos(formX, formY, formZ, p, localT, _orbitPos);
        evalBlendedCombatPos(formX, formY, formZ, p, localT + eps, _orbitPosNext);
        evalBlendedCombatPos(formX, formY, formZ, p, localT + eps * 2, _orbitVelNext);

        _orbitVel.subVectors(_orbitPosNext, _orbitPos).divideScalar(eps);
        _orbitVelNext.sub(_orbitPosNext).divideScalar(eps);
        _orbitAccel.subVectors(_orbitVelNext, _orbitVel).divideScalar(eps);

        s.anchor.position.copy(_orbitPos);

        // Velocity-aligned heading smoothly transitioning from formation heading as speed rises from 0
        const speedMag = _orbitVel.length();
        const headingBlend = THREE.MathUtils.smoothstep(speedMag, 6.0, 48.0);
        if (speedMag > 1.5) {
          _basisForward.copy(_orbitVel).divideScalar(speedMag);
        } else {
          _basisForward.copy(fleetForward);
        }

        // Compute ship right/up with lateral-G banking scaling up with velocity
        _basisRight.crossVectors(_basisForward, worldUp);
        if (_basisRight.lengthSq() < 0.001) {
          _basisRight.copy(fleetRight);
        } else {
          _basisRight.normalize();
        }
        _basisUp.crossVectors(_basisRight, _basisForward).normalize();

        const lateralG = _orbitAccel.dot(_basisRight);
        let bankAngle = THREE.MathUtils.clamp(-lateralG * 0.011, -1.15, 1.15) * accelRatio;

        // Periodic crisp 360° ace barrel roll maneuver once accelerated past launch ramp
        if (localT > COMBAT_ACCEL_DURATION * 0.72) {
          const cycle = (localT + p.rollPhase) % p.rollPeriod;
          if (cycle < 1.15) {
            const rU = cycle / 1.15;
            const rSmooth = rU * rU * (3 - 2 * rU);
            bankAngle += rSmooth * Math.PI * 2 * p.direction;
          }
        }

        // Build orthonormal rotation matrix (local -Z = forward, +X = right, +Y = up)
        _rotMat.makeBasis(
          _basisRight,
          _basisUp,
          _orbitVelNext.copy(_basisForward).negate(),
        );
        _dogfightQuat.setFromRotationMatrix(_rotMat);
        _bankQuat.setFromAxisAngle(_rollAxis, bankAngle);
        _dogfightQuat.multiply(_bankQuat);

        s.anchor.quaternion.copy(fleetQuat).slerp(_dogfightQuat, headingBlend);
        s.anchor.scale.setScalar(shipScale);
        s.anchor.updateMatrix();
        s.lastPos.copy(s.anchor.position);

        // Ignite crimson afterburners smoothly as speed ramps from slow to full ace velocity
        const trailPower = THREE.MathUtils.smoothstep(speedMag, 12.0, 125.0);
        if (trailPower > 0.04) {
          useRedAfterburner = true;
          redPlumeLenScale = THREE.MathUtils.lerp(0.26, 1.65, THREE.MathUtils.clamp(speedMag / 165, 0, 1));
        }

        // Update 3D red ribbon flight trail behind aft thruster nozzle
        _trailNozzle.set(0, -0.75, 10.2).applyQuaternion(s.anchor.quaternion).add(s.anchor.position);
        if (!s.trailInitialized) {
          for (let k = 0; k < TRAIL_SAMPLES; k++) {
            s.trailHistory[k].copy(_trailNozzle);
          }
          s.trailInitialized = true;
        } else if (pushTrailNow) {
          for (let k = TRAIL_SAMPLES - 1; k > 0; k--) {
            s.trailHistory[k].copy(s.trailHistory[k - 1]);
          }
          s.trailHistory[0].copy(_trailNozzle);
        } else {
          s.trailHistory[0].copy(_trailNozzle);
        }

        if (trailPower > 0.03) {
          writeRibbonTrail(i, s.trailHistory, trailPower);
          anyRedTrailVisible = true;
        } else {
          zeroTrailForShip(i);
        }
      } else {
        // Stationary fire-support ships during combat, OR all 29 ships during standby / formation march
        const bobAmp = marchThrustRatio > 0.05 ? 0.22 : 0.78;
        const bobY = Math.sin(elapsedTime * 0.42 + s.phase) * bobAmp;
        s.anchor.position.set(s.basePos.x + advX, s.basePos.y + advY + bobY, s.basePos.z + advZ);

        const eulerAmp = marchThrustRatio > 0.05 ? 0.3 : 1.0;
        _hoverEuler.set(
          Math.sin(elapsedTime * 0.25 + s.phase) * 0.008 * eulerAmp,
          Math.cos(elapsedTime * 0.21 + s.phase) * 0.010 * eulerAmp,
          Math.sin(elapsedTime * 0.33 + s.phase) * 0.014 * eulerAmp,
        );
        _hoverQuat.setFromEuler(_hoverEuler);
        s.anchor.quaternion.copy(fleetQuat).multiply(_hoverQuat);
        s.anchor.scale.setScalar(shipScale);
        s.anchor.updateMatrix();
        s.lastPos.copy(s.anchor.position);

        // During high-speed vanguard march, show red afterburner plumes too!
        if (marchThrustRatio > 0.12) {
          useRedAfterburner = true;
          redPlumeLenScale = 0.55 + marchThrustRatio * 0.95;
          _trailNozzle.set(0, -0.75, 10.2).applyQuaternion(s.anchor.quaternion).add(s.anchor.position);
          if (!s.trailInitialized) {
            for (let k = 0; k < TRAIL_SAMPLES; k++) {
              s.trailHistory[k].copy(_trailNozzle);
            }
            s.trailInitialized = true;
          } else if (pushTrailNow) {
            for (let k = TRAIL_SAMPLES - 1; k > 0; k--) {
              s.trailHistory[k].copy(s.trailHistory[k - 1]);
            }
            s.trailHistory[0].copy(_trailNozzle);
          } else {
            s.trailHistory[0].copy(_trailNozzle);
          }
          writeRibbonTrail(i, s.trailHistory, marchThrustRatio * 0.75);
          anyRedTrailVisible = true;
        } else {
          s.trailInitialized = false;
          zeroTrailForShip(i);
        }
      }

      if (useRedAfterburner) {
        plumeInstanced.setMatrixAt(i, _zeroMatrix);
        _plumeScaleMat.makeScale(1.0, 1.0, redPlumeLenScale);
        _plumeFinalMat.multiplyMatrices(s.anchor.matrix, _plumeScaleMat);
        redPlumeInstanced.setMatrixAt(i, _plumeFinalMat);
      } else {
        redPlumeInstanced.setMatrixAt(i, _zeroMatrix);
        plumeInstanced.setMatrixAt(i, s.anchor.matrix);
      }

      for (let b = 0; b < instancedHullBatches.length; b++) {
        instancedHullBatches[b].setMatrixAt(i, s.anchor.matrix);
      }
    }

    plumeInstanced.instanceMatrix.needsUpdate = true;
    redPlumeInstanced.instanceMatrix.needsUpdate = true;
    redTrailMesh.visible = anyRedTrailVisible;
    if (anyRedTrailVisible) {
      trailPosAttr.needsUpdate = true;
      trailColAttr.needsUpdate = true;
    }
    for (let b = 0; b < instancedHullBatches.length; b++) {
      instancedHullBatches[b].instanceMatrix.needsUpdate = true;
    }
  };

  const dispose = () => {
    disposed = true;
    blueBubble.dispose();
    standbyPlumeGeo.dispose();
    standbyPlumeMat.dispose();
    redAfterburnerGeo.dispose();
    redAfterburnerMat.dispose();
    trailGeo.dispose();
    trailMat.dispose();
    // Shared GLB geometries/materials remain cached in modelLoader for instant re-entry
  };

  return {
    group,
    shipCount: ships.length,
    dockingSlotPosition: dockingSlotPosition.clone(),
    dockingBubbleRadius: cfg.dockingBubbleRadius,
    fleetForward: fleetForward.clone(),
    fleetQuaternion: fleetQuat.clone(),
    isPlayerDockedInBubble: () => playerInsideBubble,
    isModelLoaded: () => loaded,
    setBubbleVisible,
    setFormationAdvance,
    setCombatManeuverActive,
    getPlayerSlotWorldPosition,
    getAliveFriendlyIndices,
    getFriendlyCombatRole,
    getFriendlyWorldPosition,
    getFriendlyPose,
    getFriendlyShipState,
    setFriendlyShipState,
    resetFleet,
    update,
    dispose,
  };
}
