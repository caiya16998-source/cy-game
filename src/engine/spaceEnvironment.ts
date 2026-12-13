import * as THREE from 'three';
import { QualityLevel, UniverseRealm } from '../types/game';
import { createBlackHoleBody, createEarthBody } from './celestialBodies';
import type {
  createDeepSpaceCelestials as CreateDeepSpaceCelestialsFn,
  DeepSpaceCelestialEntry,
  DeepSpaceCelestialsRig,
} from './deepSpaceCelestials';
import { createNavigationGuides } from './navigationGuides';
import { createOriginSpaceCelestials, OriginCelestialEntry } from './originSpaceCelestials';
import { createRedAnomalyZone } from './redAnomalyZone';
import { createSpacetimeStorm } from './spacetimeStorm';
import {
  createAsteroidTextures,
  createNebulaCloudTexture,
  createStarSpriteTexture,
} from './textures';
import {
  createDestinationRouteCurve,
  createOriginRouteCurve,
  UNIVERSE_CONFIG,
} from './universeConfig';

export interface AsteroidCollider {
  position: THREE.Vector3;
  radius: number;
}

export interface SpaceEnvironmentRig {
  group: THREE.Group;
  originRealmGroup: THREE.Group;
  destinationRealmGroup: THREE.Group;
  earthCenter: THREE.Vector3;
  earthRadius: number;
  asteroidCenter: THREE.Vector3;
  entryBlackHoleCenter: THREE.Vector3;
  entryBlackHoleRadius: number;
  exitBlackHoleCenter: THREE.Vector3;
  exitBlackHoleRadius: number;
  mothershipPosition: THREE.Vector3;
  redAnomalyCenter: THREE.Vector3;
  redAnomalyRadius: number;
  escortFacingDirection: THREE.Vector3;
  sunDirection: THREE.Vector3;
  majorAsteroidColliders: AsteroidCollider[];
  getOriginCelestials: () => OriginCelestialEntry[];
  getDeepSpaceCelestials: () => DeepSpaceCelestialEntry[];
  setProceduralCelestialVisible: (
    id: 'earth' | 'sun' | 'ringed_planet' | 'blackhole' | 'lava_planet' | 'wormhole' | 'supernova',
    visible: boolean,
  ) => void;
  ensureDestinationRealmReady: (
    createDeepSpaceCelestialsFn?: typeof CreateDeepSpaceCelestialsFn,
  ) => void;
  isDestinationReady: () => boolean;
  setQuality: (quality: QualityLevel) => void;
  update: (
    dt: number,
    elapsedTime: number,
    realm: UniverseRealm,
    shipPosition: THREE.Vector3,
    shipQuat: THREE.Quaternion,
    shipSpeed: number,
    camera: THREE.Camera,
    spacetimeIntensity: number,
    activeWaypointPos: THREE.Vector3,
    routeCompleted: boolean,
    redAnomalyHoldProgress: number,
    redAnomalyTriggered: boolean,
  ) => void;
  dispose: () => void;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates an organic, faceted craggy 3D asteroid BufferGeometry with ridges,
 * asymmetric boulders, and subtle impact concavities.
 */
function createCraggyAsteroidGeometry(seed: number, detail = 2): THREE.BufferGeometry {
  const rand = mulberry32(seed);
  const geo = new THREE.IcosahedronGeometry(1.0, detail);
  const pos = geo.attributes.position;

  const sx = 0.72 + rand() * 0.65;
  const sy = 0.58 + rand() * 0.55;
  const sz = 0.75 + rand() * 0.65;

  const waves = Array.from({ length: 4 }, () => ({
    dx: (rand() - 0.5) * 3.8,
    dy: (rand() - 0.5) * 3.8,
    dz: (rand() - 0.5) * 3.8,
    phase: rand() * Math.PI * 2,
    amp: 0.08 + rand() * 0.14,
  }));

  const craters = Array.from({ length: 3 }, () => {
    const v = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
    return { dir: v, radius: 0.35 + rand() * 0.3, depth: 0.12 + rand() * 0.14 };
  });

  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();

    let disp = 1.0;
    for (const w of waves) {
      const s = Math.sin(v.x * w.dx + v.y * w.dy + v.z * w.dz + w.phase);
      disp += (1.0 - Math.abs(s) * 1.45) * w.amp;
    }

    for (const c of craters) {
      const dot = v.dot(c.dir);
      if (dot > 1 - c.radius) {
        const u = (dot - (1 - c.radius)) / c.radius;
        const bowl = Math.sin(u * Math.PI) * c.depth;
        disp -= bowl * 0.9;
      }
    }

    disp = THREE.MathUtils.clamp(disp, 0.55, 1.38);
    pos.setXYZ(i, v.x * disp * sx, v.y * disp * sy, v.z * disp * sz);
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds TWO STRICTLY ISOLATED 3D SPATIAL REALMS separated by the Black Hole Spacetime Wormhole:
 *
 *   - Realm A ('origin' — 进入黑洞前的空间):
 *       High-Definition Earth + Distant Solar-System Celestials (彗星/岩石卫星/环状行星/气态巨行星/太阳)
 *       + Vast 3D Asteroid Belt (+ Mysterious Red Anomaly Sphere) + Entry Black Hole
 *
 *   - Wormhole Transit ('transit' — 黑洞时空穿梭与宇宙雷暴通道):
 *       Pure twisting spacetime tunnel, stretched stars, 3-layer branching lightning & energy rays
 *
 *   - Realm B ('destination' — 黑洞传送后的独立空间):
 *       Exit Black Hole + Distant Deep-Space Celestials (星云/恒星/超新星/中子星/虫洞/熔岩星球) + Ark Mothership + 19 Sister Ark Sub-Ships
 */
export function createSpaceEnvironment(
  maxAnisotropy: number,
  initialQuality: QualityLevel,
): SpaceEnvironmentRig {
  const group = new THREE.Group();
  group.name = 'SpaceEnvironment';

  const originRealmGroup = new THREE.Group();
  originRealmGroup.name = 'OriginRealm_PreBlackHole';

  const destinationRealmGroup = new THREE.Group();
  destinationRealmGroup.name = 'DestinationRealm_PostBlackHole';
  destinationRealmGroup.visible = false;

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };

  const earthCenter = UNIVERSE_CONFIG.earth.center.clone();
  const earthRadius = UNIVERSE_CONFIG.earth.radius;
  const asteroidCenter = UNIVERSE_CONFIG.asteroidBelt.center.clone();
  const entryBlackHoleCenter = UNIVERSE_CONFIG.entryBlackHole.center.clone();
  const entryBlackHoleRadius = UNIVERSE_CONFIG.entryBlackHole.eventHorizonRadius;
  const exitBlackHoleCenter = UNIVERSE_CONFIG.exitBlackHole.center.clone();
  const exitBlackHoleRadius = UNIVERSE_CONFIG.exitBlackHole.eventHorizonRadius;
  const mothershipPosition = UNIVERSE_CONFIG.mothership.position.clone();
  const redAnomalyCenter = UNIVERSE_CONFIG.redAnomaly.center.clone();
  const redAnomalyRadius = UNIVERSE_CONFIG.redAnomaly.radius;
  const sunDirection = UNIVERSE_CONFIG.sunDirection.clone();
  const escortFacingDirection = UNIVERSE_CONFIG.mothership.escortFacingDirection.clone().normalize();

  // =========================================================================
  // REALM A ('origin'): HD Earth, 5 Distant Solar-System Celestials,
  // Entry Black Hole, Red Anomaly Sphere
  // =========================================================================
  const earthRig = createEarthBody(earthCenter, earthRadius, sunDirection, maxAnisotropy);
  const entryBlackHoleRig = createBlackHoleBody(entryBlackHoleCenter, entryBlackHoleRadius);
  const redAnomalyRig = createRedAnomalyZone(redAnomalyCenter, redAnomalyRadius);
  const originCelestialsRig = createOriginSpaceCelestials(
    UNIVERSE_CONFIG.originDistantCelestials,
    new THREE.Vector3(0, 0, -2400),
  );
  originRealmGroup.add(
    earthRig.group,
    entryBlackHoleRig.group,
    redAnomalyRig.group,
    originCelestialsRig.group,
  );

  // =========================================================================
  // REALM B ('destination'): Lazily initialized on demand or during idle flight
  // so startup stays ultra-fast while post-portal celestials compile seamlessly.
  // =========================================================================
  let destinationBuilt = false;
  let exitBlackHoleRig: ReturnType<typeof createBlackHoleBody> | null = null;
  let deepSpaceCelestialsRig: DeepSpaceCelestialsRig | null = null;
  let currentQuality: QualityLevel = initialQuality;
  const hiddenProceduralIds = new Set<string>();

  // =========================================================================
  // WORMHOLE TRANSIT & REALM-SWITCHED NAVIGATION GUIDES
  // =========================================================================
  const spacetimeStormRig = createSpacetimeStorm(initialQuality);
  const navGuidesRig = createNavigationGuides(
    createOriginRouteCurve(),
    createDestinationRouteCurve(),
  );

  group.add(
    originRealmGroup,
    destinationRealmGroup,
    spacetimeStormRig.group,
    navGuidesRig.group,
  );

  // =========================================================================
  // 1. DEEP COSMIC SKY DOME (Distinct cosmic hue between Realm A, Transit & Realm B)
  // =========================================================================
  const skyDomeGeo = trackGeo(new THREE.SphereGeometry(UNIVERSE_CONFIG.skyDomeRadius, 34, 24));
  const skyDomeMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        uSunDir: { value: sunDirection.clone() },
        uStormIntensity: { value: 0 },
        uDestMix: { value: 0 },
        uTime: { value: 0 },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uSunDir;
        uniform float uStormIntensity;
        uniform float uDestMix;
        uniform float uTime;
        varying vec3 vDir;

        void main() {
          vec3 d = normalize(vDir);
          if (uStormIntensity > 0.01) {
            float swirl = uStormIntensity * 0.30 * sin(d.z * 6.0 - uTime * 1.45);
            float c = cos(swirl);
            float s = sin(swirl);
            d.xy = vec2(d.x * c - d.y * s, d.x * s + d.y * c);
          }

          vec3 originVoid = vec3(0.009, 0.014, 0.028);
          vec3 destVoid = vec3(0.007, 0.017, 0.036);
          vec3 baseVoid = mix(originVoid, destVoid, uDestMix);
          vec3 voidCol = mix(baseVoid, vec3(0.026, 0.015, 0.062), uStormIntensity * 0.78);

          // Rotate Galactic plane orientation cleanly between Realm A and Realm B
          float planeOrigin = abs(d.y * 0.80 - d.x * 0.56 - 0.04);
          float planeDest = abs(d.y * 0.62 + d.x * 0.76 + 0.08);
          float planeDist = mix(planeOrigin, planeDest, uDestMix);

          float bandWide = exp(-pow(planeDist * 3.1, 1.7));
          float bandCore = exp(-pow(planeDist * 8.2, 1.9));
          float dustNoise =
            0.5 +
            0.28 * sin(d.x * 19.0 + d.y * 13.0 + d.z * 9.0 + uDestMix * 3.1) *
              cos(d.y * 17.0 - d.z * 14.0) +
            0.22 * sin(d.x * 37.0 - d.z * 29.0);
          float dustLane = smoothstep(0.28, 0.82, dustNoise);

          vec3 nebulaOrigin = mix(vec3(0.032, 0.056, 0.112), vec3(0.072, 0.050, 0.128), clamp(d.z * 0.5 + 0.5, 0.0, 1.0));
          vec3 nebulaDest = mix(vec3(0.026, 0.076, 0.148), vec3(0.058, 0.098, 0.175), clamp(d.z * 0.5 + 0.5, 0.0, 1.0));
          vec3 nebulaTint = mix(mix(nebulaOrigin, nebulaDest, uDestMix), vec3(0.085, 0.056, 0.155), uStormIntensity * 0.55);

          vec3 milkyCore = mix(vec3(0.145, 0.176, 0.248), vec3(0.135, 0.205, 0.285), uDestMix) * bandCore * dustLane * 0.58;
          float sunHalo = pow(max(dot(d, uSunDir), 0.0), 18.0) * 0.13;
          vec3 col = voidCol + nebulaTint * bandWide * 0.68 + milkyCore + vec3(0.55, 0.72, 0.96) * sunHalo;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
      side: THREE.BackSide,
      depthWrite: false,
    }),
  );
  const skyDome = new THREE.Mesh(skyDomeGeo, skyDomeMat);
  skyDome.frustumCulled = false;
  skyDome.renderOrder = -10;
  group.add(skyDome);

  // =========================================================================
  // 2. INDEPENDENT STARFIELDS FOR REALM A ('origin') & REALM B ('destination')
  // =========================================================================
  const starTex = trackTex(createStarSpriteTexture());

  const createStarLayer = (
    maxCount: number,
    spreadX: number,
    spreadY: number,
    zMin: number,
    zMax: number,
    baseSize: number,
    seed: number,
    opacity: number,
    sphericalShell?: { minR: number; maxR: number; centerZ: number },
  ) => {
    const rand = mulberry32(seed);
    const positions = new Float32Array(maxCount * 3);
    const colors = new Float32Array(maxCount * 3);

    const palette = [
      new THREE.Color('#dceaff'),
      new THREE.Color('#f4f8ff'),
      new THREE.Color('#8ec0f8'),
      new THREE.Color('#c2d3eb'),
      new THREE.Color('#b6a8e8'),
      new THREE.Color('#e6dfd5'),
    ];

    for (let i = 0; i < maxCount; i++) {
      if (sphericalShell) {
        const theta = rand() * Math.PI * 2;
        const phi = Math.acos(2 * rand() - 1);
        const r =
          sphericalShell.minR +
          Math.pow(rand(), 0.75) * (sphericalShell.maxR - sphericalShell.minR);
        positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
        positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
        positions[i * 3 + 2] = r * Math.cos(phi) + sphericalShell.centerZ;
      } else {
        positions[i * 3] = (rand() - 0.5) * spreadX;
        positions[i * 3 + 1] = (rand() - 0.5) * spreadY;
        positions[i * 3 + 2] = zMin + rand() * (zMax - zMin);
      }

      const c = palette[Math.floor(rand() * palette.length)];
      const brightness = 0.28 + Math.pow(rand(), 2.2) * 0.72;
      colors[i * 3] = c.r * brightness;
      colors[i * 3 + 1] = c.g * brightness;
      colors[i * 3 + 2] = c.b * brightness;
    }

    const geo = trackGeo(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const mat = trackMat(
      new THREE.PointsMaterial({
        size: baseSize,
        map: starTex,
        vertexColors: true,
        transparent: true,
        opacity,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        sizeAttenuation: true,
      }),
    );

    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    return { points: pts, maxCount };
  };

  // Realm A starfield (Earth -> Asteroid Belt -> Entry Black Hole)
  const originFarStars = createStarLayer(3600, 0, 0, 0, 0, 44, 1009, 0.92, {
    minR: 11500,
    maxR: 22500,
    centerZ: -4000,
  });
  const originMidStars = createStarLayer(2200, 11000, 6200, -11000, 2400, 15, 2027, 0.86);
  const originNearStars = createStarLayer(1100, 4600, 2600, -9200, 1200, 7.2, 3319, 0.76);
  originRealmGroup.add(originFarStars.points, originMidStars.points, originNearStars.points);

  const allStarLayers: Array<{ points: THREE.Points; maxCount: number }> = [
    originFarStars,
    originMidStars,
    originNearStars,
  ];

  // Local wrapping cosmic micro-dust motes around the player's ship
  const dustCount = 480;
  const dustBoxSize = 260;
  const dustHalf = dustBoxSize * 0.5;
  const dustPositions = new Float32Array(dustCount * 3);
  const dustColors = new Float32Array(dustCount * 3);
  const dustRand = mulberry32(4409);
  for (let i = 0; i < dustCount; i++) {
    dustPositions[i * 3] = (dustRand() - 0.5) * dustBoxSize;
    dustPositions[i * 3 + 1] = (dustRand() - 0.5) * dustBoxSize;
    dustPositions[i * 3 + 2] = (dustRand() - 0.5) * dustBoxSize;
    const b = 0.35 + dustRand() * 0.48;
    dustColors[i * 3] = 0.68 * b;
    dustColors[i * 3 + 1] = 0.80 * b;
    dustColors[i * 3 + 2] = 0.98 * b;
  }
  const dustGeo = trackGeo(new THREE.BufferGeometry());
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  dustGeo.setAttribute('color', new THREE.BufferAttribute(dustColors, 3));
  const dustMat = trackMat(
    new THREE.PointsMaterial({
      size: 1.4,
      map: starTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.54,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    }),
  );
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  dustPoints.frustumCulled = false;
  group.add(dustPoints);

  // =========================================================================
  // 3. SEPARATE VOLUMETRIC NEBULA VEILS FOR REALM A & REALM B
  // =========================================================================
  const nebulaTex0 = trackTex(createNebulaCloudTexture(0));
  const nebulaTex1 = trackTex(createNebulaCloudTexture(1));
  const nebulaTex2 = trackTex(createNebulaCloudTexture(2));
  const nebulaTextures = [nebulaTex0, nebulaTex1, nebulaTex2];
  const cloudPlaneGeo = trackGeo(new THREE.PlaneGeometry(1, 1));

  const nebulaSprites: Array<{
    mesh: THREE.Mesh;
    realm: 'origin' | 'destination';
    baseRotZ: number;
    rotSpeed: number;
  }> = [];

  const nebRand = mulberry32(6131);

  // Realm A Nebula (26 clouds across Earth -> Asteroid Belt -> Entry Black Hole)
  for (let i = 0; i < 26; i++) {
    const z = -400 - nebRand() * 8800;
    const ang = nebRand() * Math.PI * 2;
    const rad = 520 + nebRand() * 2350;
    const texIdx = (i % 3) as 0 | 1 | 2;
    const tint =
      z < -5600
        ? texIdx === 1
          ? '#6d50a6'
          : '#425cb0'
        : texIdx === 0
          ? '#4a7ec7'
          : texIdx === 1
            ? '#5c689c'
            : '#78a2d4';
    const mat = trackMat(
      new THREE.MeshBasicMaterial({
        map: nebulaTextures[texIdx],
        color: new THREE.Color(tint),
        transparent: true,
        opacity: 0.042 + nebRand() * 0.062,
        depthWrite: false,
        blending: THREE.NormalBlending,
        side: THREE.DoubleSide,
      }),
    );
    const mesh = new THREE.Mesh(cloudPlaneGeo, mat);
    mesh.position.set(Math.cos(ang) * rad, Math.sin(ang) * rad * 0.56, z);
    const sc = 1050 + nebRand() * 1550;
    mesh.scale.set(sc, sc * (0.72 + nebRand() * 0.44), 1);
    const baseRotZ = nebRand() * Math.PI * 2;
    mesh.rotation.set((nebRand() - 0.5) * 0.6, (nebRand() - 0.5) * 0.8, baseRotZ);
    mesh.renderOrder = -3;
    originRealmGroup.add(mesh);
    nebulaSprites.push({
      mesh,
      realm: 'origin',
      baseRotZ,
      rotSpeed: (nebRand() - 0.5) * 0.01,
    });
  }

  // Lazily populates Realm B Exit Black Hole, 6 distant deep-space celestials, starfield & subtle mist
  const ensureDestinationRealmReady = (
    createDeepSpaceCelestialsFn?: typeof CreateDeepSpaceCelestialsFn,
  ) => {
    if (destinationBuilt) {
      if (!deepSpaceCelestialsRig && createDeepSpaceCelestialsFn) {
        deepSpaceCelestialsRig = createDeepSpaceCelestialsFn(
          UNIVERSE_CONFIG.deepSpaceCelestials,
          mothershipPosition,
          sunDirection,
        );
        destinationRealmGroup.add(deepSpaceCelestialsRig.group);
        if (hiddenProceduralIds.has('lava_planet')) {
          deepSpaceCelestialsRig.setCelestialVisible('lava_planet', false);
        }
        if (hiddenProceduralIds.has('wormhole')) {
          deepSpaceCelestialsRig.setCelestialVisible('wormhole', false);
        }
        if (hiddenProceduralIds.has('supernova')) {
          deepSpaceCelestialsRig.setCelestialVisible('supernova', false);
        }
      }
      return;
    }
    destinationBuilt = true;

    exitBlackHoleRig = createBlackHoleBody(exitBlackHoleCenter, exitBlackHoleRadius);
    destinationRealmGroup.add(exitBlackHoleRig.group);
    if (createDeepSpaceCelestialsFn) {
      deepSpaceCelestialsRig = createDeepSpaceCelestialsFn(
        UNIVERSE_CONFIG.deepSpaceCelestials,
        mothershipPosition,
        sunDirection,
      );
      destinationRealmGroup.add(deepSpaceCelestialsRig.group);
    }

    const destFarStars = createStarLayer(3600, 0, 0, 0, 0, 44, 5113, 0.94, {
      minR: 11500,
      maxR: 22500,
      centerZ: -2500,
    });
    const destMidStars = createStarLayer(2200, 11000, 6200, -9800, 3200, 15, 6229, 0.88);
    const destNearStars = createStarLayer(1100, 4600, 2600, -8200, 2000, 7.2, 7417, 0.78);
    destinationRealmGroup.add(destFarStars.points, destMidStars.points, destNearStars.points);
    allStarLayers.push(destFarStars, destMidStars, destNearStars);

    const destNebRand = mulberry32(8429);
    for (let i = 0; i < 20; i++) {
      const isBehindMothership = i < 8;
      const x = isBehindMothership
        ? mothershipPosition.x + (destNebRand() - 0.5) * 3800
        : (destNebRand() - 0.5) * 7200;
      const y = isBehindMothership
        ? mothershipPosition.y + (destNebRand() - 0.5) * 2400
        : (destNebRand() - 0.5) * 3400;
      const z = isBehindMothership
        ? mothershipPosition.z - 1200 - destNebRand() * 2400
        : 1200 - destNebRand() * 8800;
      const texIdx = (i % 3) as 0 | 1 | 2;
      const tint = texIdx === 0 ? '#3976c8' : texIdx === 1 ? '#586ca8' : '#84b8e6';
      const mat = trackMat(
        new THREE.MeshBasicMaterial({
          map: nebulaTextures[texIdx],
          color: new THREE.Color(tint),
          transparent: true,
          opacity: isBehindMothership ? 0.08 + destNebRand() * 0.06 : 0.045 + destNebRand() * 0.065,
          depthWrite: false,
          blending: THREE.NormalBlending,
          side: THREE.DoubleSide,
        }),
      );
      const mesh = new THREE.Mesh(cloudPlaneGeo, mat);
      mesh.position.set(x, y, z);
      const sc = isBehindMothership ? 2000 + destNebRand() * 2400 : 1200 + destNebRand() * 1700;
      mesh.scale.set(sc, sc * (0.72 + destNebRand() * 0.44), 1);
      const baseRotZ = destNebRand() * Math.PI * 2;
      mesh.rotation.set((destNebRand() - 0.5) * 0.6, (destNebRand() - 0.5) * 0.8, baseRotZ);
      mesh.renderOrder = -3;
      destinationRealmGroup.add(mesh);
      nebulaSprites.push({
        mesh,
        realm: 'destination',
        baseRotZ,
        rotSpeed: (destNebRand() - 0.5) * 0.01,
      });
    }

    // Apply any GLB replacements that finished loading before Realm B lazily initialized
    if (hiddenProceduralIds.has('blackhole')) {
      exitBlackHoleRig.group.visible = false;
    }
    if (deepSpaceCelestialsRig) {
      if (hiddenProceduralIds.has('lava_planet')) {
        deepSpaceCelestialsRig.setCelestialVisible('lava_planet', false);
      }
      if (hiddenProceduralIds.has('wormhole')) {
        deepSpaceCelestialsRig.setCelestialVisible('wormhole', false);
      }
      if (hiddenProceduralIds.has('supernova')) {
        deepSpaceCelestialsRig.setCelestialVisible('supernova', false);
      }
    }

    setQuality(currentQuality);
  };

  // =========================================================================
  // 4. VAST 3D ASTEROID OCEAN (660 Sculpted Boulders — EXCLUSIVELY IN REALM A)
  // =========================================================================
  const asteroidTextures = createAsteroidTextures(maxAnisotropy);
  trackTex(asteroidTextures.map);
  trackTex(asteroidTextures.bumpMap);

  const asteroidMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#6a7280'),
      map: asteroidTextures.map,
      bumpMap: asteroidTextures.bumpMap,
      bumpScale: 0.48,
      roughness: 0.92,
      metalness: 0.14,
      envMapIntensity: 0.24,
    }),
  );

  const rockGeos = [
    trackGeo(createCraggyAsteroidGeometry(901, 2)),
    trackGeo(createCraggyAsteroidGeometry(902, 2)),
    trackGeo(createCraggyAsteroidGeometry(903, 2)),
  ];

  const maxPerBatch = 220; // 660 sculpted asteroids on High quality
  interface AsteroidState {
    basePos: THREE.Vector3;
    pos: THREE.Vector3;
    rot: THREE.Euler;
    rotVel: THREE.Vector3;
    driftAmp: THREE.Vector3;
    driftFreq: number;
    driftPhase: number;
    scale: number;
  }

  const asteroidBatches: Array<{
    mesh: THREE.InstancedMesh;
    states: AsteroidState[];
  }> = [];

  const majorAsteroidColliders: AsteroidCollider[] = [];
  const astCfg = UNIVERSE_CONFIG.asteroidBelt;
  const redExcl = UNIVERSE_CONFIG.redAnomaly.asteroidExclusionRadius;
  const astRand = mulberry32(9973);
  const dummy = new THREE.Object3D();
  const tintColor = new THREE.Color();

  for (let b = 0; b < 3; b++) {
    const mesh = new THREE.InstancedMesh(rockGeos[b], asteroidMat, maxPerBatch);
    mesh.frustumCulled = false;
    const states: AsteroidState[] = [];

    for (let i = 0; i < maxPerBatch; i++) {
      const z = astCfg.zStart + astRand() * (astCfg.zEnd - astCfg.zStart);
      const tBelt = (z - astCfg.zStart) / (astCfg.zEnd - astCfg.zStart);
      const spreadScale = 0.72 + 0.35 * Math.sin(tBelt * Math.PI);
      let x = astCfg.center.x + (astRand() - 0.5) * astCfg.width * spreadScale;
      let y = astCfg.center.y + (astRand() - 0.5) * astCfg.height * spreadScale;

      const laneX = THREE.MathUtils.lerp(65, -115, tBelt) + Math.sin(tBelt * Math.PI * 2.3) * 140;
      const laneY = THREE.MathUtils.lerp(18, -8, tBelt) + Math.cos(tBelt * Math.PI * 1.8) * 55;
      const dxLane = x - laneX;
      const dyLane = y - laneY;
      const distLane = Math.hypot(dxLane, dyLane);
      if (distLane < astCfg.laneSafeRadius) {
        const pushAngle = Math.atan2(dyLane || 1, dxLane || 1);
        const pushR = astCfg.laneSafeRadius + 16 + astRand() * 145;
        x = laneX + Math.cos(pushAngle) * pushR;
        y = laneY + Math.sin(pushAngle) * pushR * 0.72;
      }

      const distRed = Math.hypot(
        x - redAnomalyCenter.x,
        y - redAnomalyCenter.y,
        z - redAnomalyCenter.z,
      );
      if (distRed < redExcl) {
        x += (x >= redAnomalyCenter.x ? 1 : -1) * redExcl;
      }

      const scale = 4.2 + Math.pow(astRand(), 2.3) * 58;
      const canDrift = i % 3 === 0;
      const basePos = new THREE.Vector3(x, y, z);
      const state: AsteroidState = {
        basePos,
        pos: basePos.clone(),
        rot: new THREE.Euler(
          astRand() * Math.PI * 2,
          astRand() * Math.PI * 2,
          astRand() * Math.PI * 2,
        ),
        rotVel: new THREE.Vector3(
          (astRand() - 0.5) * 0.16,
          (astRand() - 0.5) * 0.18,
          (astRand() - 0.5) * 0.14,
        ),
        driftAmp: canDrift
          ? new THREE.Vector3(
              (astRand() - 0.5) * 26,
              (astRand() - 0.5) * 18,
              (astRand() - 0.5) * 20,
            )
          : new THREE.Vector3(0, 0, 0),
        driftFreq: 0.14 + astRand() * 0.24,
        driftPhase: astRand() * Math.PI * 2,
        scale,
      };
      states.push(state);

      if (scale >= 18) {
        majorAsteroidColliders.push({
          position: state.pos,
          radius: scale * 1.18,
        });
      }

      dummy.position.copy(state.pos);
      dummy.rotation.copy(state.rot);
      dummy.scale.setScalar(state.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);

      const shade = 0.62 + astRand() * 0.48;
      tintColor.setRGB(shade, shade * 1.02, shade * 1.08);
      mesh.setColorAt(i, tintColor);
    }

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    originRealmGroup.add(mesh);
    asteroidBatches.push({ mesh, states });
  }

  // Quality scaling controller
  const setQuality = (quality: QualityLevel) => {
    currentQuality = quality;
    const starRatio = quality === 'high' ? 1.0 : quality === 'medium' ? 0.68 : 0.4;
    for (const layer of allStarLayers) {
      layer.points.geometry.setDrawRange(0, Math.floor(layer.maxCount * starRatio));
    }
    dustPoints.geometry.setDrawRange(0, Math.floor(dustCount * starRatio));

    const astRatio = quality === 'high' ? 1.0 : quality === 'medium' ? 0.65 : 0.38;
    for (const batch of asteroidBatches) {
      batch.mesh.count = Math.floor(maxPerBatch * astRatio);
    }

    for (let i = 0; i < nebulaSprites.length; i++) {
      const sprite = nebulaSprites[i];
      if (quality === 'high') {
        sprite.mesh.visible = true;
      } else if (quality === 'medium') {
        sprite.mesh.visible = i % 3 !== 2;
      } else {
        sprite.mesh.visible = i % 2 === 0;
      }
    }

    spacetimeStormRig.setQuality(quality);
  };

  setQuality(initialQuality);

  let frameCounter = 0;

  // Per-frame realm-isolated cosmic motion
  const update = (
    dt: number,
    elapsedTime: number,
    realm: UniverseRealm,
    shipPosition: THREE.Vector3,
    shipQuat: THREE.Quaternion,
    shipSpeed: number,
    camera: THREE.Camera,
    spacetimeIntensity: number,
    activeWaypointPos: THREE.Vector3,
    routeCompleted: boolean,
    redAnomalyHoldProgress: number,
    redAnomalyTriggered: boolean,
  ) => {
    frameCounter++;
    const isOrigin = realm === 'origin';
    const isDestination = realm === 'destination';

    if (isDestination && !destinationBuilt) {
      ensureDestinationRealmReady();
    }

    originRealmGroup.visible = isOrigin;
    destinationRealmGroup.visible = isDestination;

    // Sky dome follows ship & shifts palette cleanly per realm
    skyDome.position.copy(shipPosition);
    skyDomeMat.uniforms.uStormIntensity.value = spacetimeIntensity;
    skyDomeMat.uniforms.uDestMix.value = isDestination ? 1.0 : 0.0;
    skyDomeMat.uniforms.uTime.value = elapsedTime;

    if (isOrigin) {
      if (earthRig.group.visible) {
        earthRig.update(dt);
      }
      if (entryBlackHoleRig.group.visible) {
        entryBlackHoleRig.update(dt, elapsedTime, camera);
      }
      redAnomalyRig.update(elapsedTime, redAnomalyHoldProgress, redAnomalyTriggered);
      originCelestialsRig.update(dt, elapsedTime, camera);

      // Distance-gated 3D asteroid updates: skip far-out-of-range matrix uploads & throttle when stationary at Earth
      const shipZ = shipPosition.z;
      const stationaryFarFromBelt = shipSpeed < 0.2 && shipZ > -850;
      if (!stationaryFarFromBelt || frameCounter % 3 === 0) {
        const effDt = stationaryFarFromBelt ? dt * 3 : dt;
        for (let b = 0; b < asteroidBatches.length; b++) {
          const batch = asteroidBatches[b];
          const count = batch.mesh.count;
          let batchDirty = false;
          for (let i = 0; i < count; i++) {
            const st = batch.states[i];
            if (Math.abs(st.basePos.z - shipZ) > 3900) continue;

            st.rot.x += st.rotVel.x * effDt;
            st.rot.y += st.rotVel.y * effDt;
            st.rot.z += st.rotVel.z * effDt;

            if (st.driftAmp.x !== 0 || st.driftAmp.y !== 0) {
              const wave = Math.sin(elapsedTime * st.driftFreq + st.driftPhase);
              st.pos.set(
                st.basePos.x + st.driftAmp.x * wave,
                st.basePos.y +
                  st.driftAmp.y * Math.cos(elapsedTime * st.driftFreq * 0.8 + st.driftPhase),
                st.basePos.z + st.driftAmp.z * wave * 0.6,
              );
            }

            dummy.position.copy(st.pos);
            dummy.rotation.copy(st.rot);
            dummy.scale.setScalar(st.scale);
            dummy.updateMatrix();
            batch.mesh.setMatrixAt(i, dummy.matrix);
            batchDirty = true;
          }
          if (batchDirty) {
            batch.mesh.instanceMatrix.needsUpdate = true;
          }
        }
      }
    } else if (isDestination) {
      if (exitBlackHoleRig && exitBlackHoleRig.group.visible) {
        exitBlackHoleRig.update(dt, elapsedTime, camera);
      }
      deepSpaceCelestialsRig?.update(dt, elapsedTime, camera);
    }

    spacetimeStormRig.update(dt, elapsedTime, shipPosition, shipQuat, shipSpeed, spacetimeIntensity);
    navGuidesRig.update(elapsedTime, realm, shipPosition, camera, activeWaypointPos, routeCompleted);

    // Subtle rotation on visible realm's nebula veils
    for (let i = 0; i < nebulaSprites.length; i++) {
      const n = nebulaSprites[i];
      if (n.mesh.visible && ((isOrigin && n.realm === 'origin') || (isDestination && n.realm === 'destination'))) {
        n.mesh.rotation.z = n.baseRotZ + elapsedTime * n.rotSpeed;
      }
    }

    // Wrap local cosmic micro-dust around the ship (only upload GPU buffer when a particle wraps)
    const posAttr = dustGeo.attributes.position as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const sx = shipPosition.x;
    const sy = shipPosition.y;
    const sz = shipPosition.z;
    let dustDirty = false;
    for (let i = 0; i < dustCount; i++) {
      const i3 = i * 3;
      const dx = arr[i3] - sx;
      const dy = arr[i3 + 1] - sy;
      const dz = arr[i3 + 2] - sz;

      if (dx > dustHalf) {
        arr[i3] -= dustBoxSize;
        dustDirty = true;
      } else if (dx < -dustHalf) {
        arr[i3] += dustBoxSize;
        dustDirty = true;
      }

      if (dy > dustHalf) {
        arr[i3 + 1] -= dustBoxSize;
        dustDirty = true;
      } else if (dy < -dustHalf) {
        arr[i3 + 1] += dustBoxSize;
        dustDirty = true;
      }

      if (dz > dustHalf) {
        arr[i3 + 2] -= dustBoxSize;
        dustDirty = true;
      } else if (dz < -dustHalf) {
        arr[i3 + 2] += dustBoxSize;
        dustDirty = true;
      }
    }
    if (dustDirty) {
      posAttr.needsUpdate = true;
    }
  };

  const dispose = () => {
    earthRig.dispose();
    entryBlackHoleRig.dispose();
    originCelestialsRig.dispose();
    exitBlackHoleRig?.dispose();
    deepSpaceCelestialsRig?.dispose();
    redAnomalyRig.dispose();
    spacetimeStormRig.dispose();
    navGuidesRig.dispose();
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
    textures.forEach((t) => t.dispose());
  };

  const setProceduralCelestialVisible = (
    id: 'earth' | 'sun' | 'ringed_planet' | 'blackhole' | 'lava_planet' | 'wormhole' | 'supernova',
    visible: boolean,
  ) => {
    if (visible) {
      hiddenProceduralIds.delete(id);
    } else {
      hiddenProceduralIds.add(id);
    }

    if (id === 'earth') {
      earthRig.group.visible = visible;
    } else if (id === 'sun') {
      originCelestialsRig.setCelestialVisible('sun', visible);
    } else if (id === 'ringed_planet') {
      originCelestialsRig.setCelestialVisible('ringed_planet', visible);
    } else if (id === 'blackhole') {
      entryBlackHoleRig.group.visible = visible;
      if (exitBlackHoleRig) exitBlackHoleRig.group.visible = visible;
    } else if (id === 'lava_planet' || id === 'wormhole' || id === 'supernova') {
      deepSpaceCelestialsRig?.setCelestialVisible(id, visible);
    }
  };

  return {
    group,
    originRealmGroup,
    destinationRealmGroup,
    earthCenter,
    earthRadius,
    asteroidCenter,
    entryBlackHoleCenter,
    entryBlackHoleRadius,
    exitBlackHoleCenter,
    exitBlackHoleRadius,
    mothershipPosition,
    redAnomalyCenter,
    redAnomalyRadius,
    escortFacingDirection,
    sunDirection,
    majorAsteroidColliders,
    getOriginCelestials: () => originCelestialsRig.entries,
    getDeepSpaceCelestials: () => deepSpaceCelestialsRig?.entries ?? [],
    setProceduralCelestialVisible,
    ensureDestinationRealmReady,
    isDestinationReady: () => destinationBuilt,
    setQuality,
    update,
    dispose,
  };
}
