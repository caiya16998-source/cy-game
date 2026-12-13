import * as THREE from 'three';
import { QualityLevel, UniverseRealm } from '../types/game';

export interface DeepSpaceParticlesConfig {
  sunOriginPos: THREE.Vector3;
  sunRadius: number;
  entryBlackHolePos: THREE.Vector3;
  entryBlackHoleRadius: number;
  exitBlackHolePos: THREE.Vector3;
  exitBlackHoleRadius: number;
  wormholeDestPos: THREE.Vector3;
  wormholeRadius: number;
  supernovaDestPos: THREE.Vector3;
  supernovaRadius: number;
}

export interface DeepSpaceParticlesRig {
  group: THREE.Group;
  originGroup: THREE.Group;
  destinationGroup: THREE.Group;
  setStarGlowTexture: (tex: THREE.Texture) => void;
  setDistantGalaxyTexture: (tex: THREE.Texture) => void;
  setSunPosition: (pos: THREE.Vector3, radius: number) => void;
  setQuality: (quality: QualityLevel) => void;
  setAnimationsEnabled: (enabled: boolean) => void;
  update: (dt: number, elapsedTime: number, realm: UniverseRealm, camera: THREE.Camera) => void;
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
 * Unified deltaTime-driven cosmic particle & distant-galaxy silhouette system across Batches 1–3:
 *   1. Solar Prominence / Corona Embers rising & swirling around sun.glb (Realm A)
 *   2. Black Hole Relativistic Accretion Infall Particles spiraling into blackhole.glb (Realm A & B)
 *   3. Wormhole Spacetime Vortex Particles swirling into wormhole.glb (Realm B)
 *   4. Supernova Expanding Remnant Embers drifting around supernova.glb (Realm B)
 *   5. Deep-space galactic stardust parallax belts & ultra-far distant galaxy silhouettes (Realm A & B)
 */
export function createDeepSpaceParticles(
  config: DeepSpaceParticlesConfig,
  initialQuality: QualityLevel,
): DeepSpaceParticlesRig {
  const group = new THREE.Group();
  group.name = 'DeepSpaceUniverse_Particles';

  const originGroup = new THREE.Group();
  originGroup.name = 'DeepSpaceParticles_Origin';

  const destinationGroup = new THREE.Group();
  destinationGroup.name = 'DeepSpaceParticles_Destination';
  destinationGroup.visible = false;

  group.add(originGroup, destinationGroup);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const starGlowMats: THREE.PointsMaterial[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // =========================================================================
  // 1. SOLAR CORONA / PROMINENCE PLASMA EMBERS (Realm A around sun.glb)
  // =========================================================================
  const emberMax = 240;
  const emberPositions = new Float32Array(emberMax * 3);
  const emberColors = new Float32Array(emberMax * 3);
  const emberMeta: Array<{
    theta: number;
    sinPhi: number;
    cosPhi: number;
    phase: number;
    speed: number;
    reach: number;
    swirlSpeed: number;
  }> = [];

  const sunRand = mulberry32(4109);
  for (let i = 0; i < emberMax; i++) {
    const theta = sunRand() * Math.PI * 2;
    const phi = Math.acos(2 * sunRand() - 1);
    const sinPhi = Math.sin(phi);
    const cosPhi = Math.cos(phi);
    const phase = sunRand();
    const speed = 0.08 + sunRand() * 0.14;
    const reach = 0.42 + sunRand() * 1.12;
    const swirlSpeed = (sunRand() - 0.5) * 0.35;
    emberMeta.push({ theta, sinPhi, cosPhi, phase, speed, reach, swirlSpeed });

    const r = config.sunRadius * (1.03 + phase * reach);
    emberPositions[i * 3] = r * sinPhi * Math.cos(theta);
    emberPositions[i * 3 + 1] = r * cosPhi;
    emberPositions[i * 3 + 2] = r * sinPhi * Math.sin(theta);

    const hot = 1.0 - phase * 0.65;
    emberColors[i * 3] = 1.0;
    emberColors[i * 3 + 1] = 0.38 + hot * 0.48;
    emberColors[i * 3 + 2] = 0.08 + hot * 0.24;
  }

  const emberGeo = trackGeo(new THREE.BufferGeometry());
  emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPositions, 3));
  emberGeo.setAttribute('color', new THREE.BufferAttribute(emberColors, 3));

  const emberMat = trackMat(
    new THREE.PointsMaterial({
      size: 62,
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      fog: false,
    }),
  );
  starGlowMats.push(emberMat);

  const solarEmbers = new THREE.Points(emberGeo, emberMat);
  solarEmbers.name = 'Sun_CoronaEmbers';
  solarEmbers.position.copy(config.sunOriginPos);
  solarEmbers.frustumCulled = false;
  originGroup.add(solarEmbers);

  let currentSunRadius = config.sunRadius;

  // =========================================================================
  // 2. BLACK HOLE RELATIVISTIC ACCRETION INFALL PARTICLES (Realm A & Realm B)
  // =========================================================================
  interface VortexSystem {
    points: THREE.Points;
    geo: THREE.BufferGeometry;
    maxCount: number;
    radius: number;
    meta: Array<{
      ang: number;
      phase: number;
      infallSpeed: number;
      spinSpeed: number;
      yTilt: number;
    }>;
  }

  const createAccretionVortex = (
    name: string,
    center: THREE.Vector3,
    radius: number,
    maxCount: number,
    seed: number,
    colorInner: string,
    colorOuter: string,
    pointSize: number,
    parent: THREE.Group,
  ): VortexSystem => {
    const rand = mulberry32(seed);
    const pos = new Float32Array(maxCount * 3);
    const col = new Float32Array(maxCount * 3);
    const cIn = new THREE.Color(colorInner);
    const cOut = new THREE.Color(colorOuter);
    const cTmp = new THREE.Color();
    const meta: VortexSystem['meta'] = [];

    for (let i = 0; i < maxCount; i++) {
      const ang = rand() * Math.PI * 2;
      const phase = rand();
      const infallSpeed = 0.09 + rand() * 0.16;
      const spinSpeed = 0.35 + rand() * 0.65;
      const yTilt = (rand() - 0.5) * 0.28;
      meta.push({ ang, phase, infallSpeed, spinSpeed, yTilt });

      const r = radius * (1.28 + (1 - phase) * 2.55);
      pos[i * 3] = Math.cos(ang) * r;
      pos[i * 3 + 1] = yTilt * r * 0.32;
      pos[i * 3 + 2] = Math.sin(ang) * r;

      cTmp.copy(cOut).lerp(cIn, phase);
      col[i * 3] = cTmp.r;
      col[i * 3 + 1] = cTmp.g;
      col[i * 3 + 2] = cTmp.b;
    }

    const geo = trackGeo(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = trackMat(
      new THREE.PointsMaterial({
        size: pointSize,
        vertexColors: true,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        sizeAttenuation: true,
        fog: false,
      }),
    );
    starGlowMats.push(mat);

    const pts = new THREE.Points(geo, mat);
    pts.name = name;
    pts.position.copy(center);
    pts.rotation.set(0.14, 0.0, 0.08);
    pts.frustumCulled = false;
    parent.add(pts);

    return { points: pts, geo, maxCount, radius, meta };
  };

  const entryBhVortex = createAccretionVortex(
    'EntryBlackHole_AccretionParticles',
    config.entryBlackHolePos,
    config.entryBlackHoleRadius,
    220,
    5219,
    '#fff2cc',
    '#ff7a22',
    26,
    originGroup,
  );

  const exitBhVortex = createAccretionVortex(
    'ExitBlackHole_AccretionParticles',
    config.exitBlackHolePos,
    config.exitBlackHoleRadius,
    200,
    5381,
    '#e8f6ff',
    '#ff8833',
    26,
    destinationGroup,
  );

  const wormholeVortex = createAccretionVortex(
    'Wormhole_SpacetimeVortexParticles',
    config.wormholeDestPos,
    config.wormholeRadius * 0.65,
    180,
    5497,
    '#78e8ff',
    '#ff9933',
    54,
    destinationGroup,
  );
  wormholeVortex.points.rotation.set(Math.PI * 0.5, 0.35, 0.0);

  // =========================================================================
  // 3. SUPERNOVA EXPANDING REMNANT EMBERS (Realm B around supernova.glb)
  // =========================================================================
  const snMax = 200;
  const snPositions = new Float32Array(snMax * 3);
  const snColors = new Float32Array(snMax * 3);
  const snMeta: Array<{
    theta: number;
    sinPhi: number;
    cosPhi: number;
    phase: number;
    speed: number;
  }> = [];
  const snRand = mulberry32(6203);
  const snWarm = new THREE.Color('#ff8438');
  const snCyan = new THREE.Color('#66ccff');
  const snTmp = new THREE.Color();

  for (let i = 0; i < snMax; i++) {
    const theta = snRand() * Math.PI * 2;
    const phi = Math.acos(2 * snRand() - 1);
    const sinPhi = Math.sin(phi);
    const cosPhi = Math.cos(phi);
    const phase = snRand();
    const speed = 0.04 + snRand() * 0.07;
    snMeta.push({ theta, sinPhi, cosPhi, phase, speed });

    const r = config.supernovaRadius * (0.45 + phase * 1.45);
    snPositions[i * 3] = r * sinPhi * Math.cos(theta);
    snPositions[i * 3 + 1] = r * cosPhi;
    snPositions[i * 3 + 2] = r * sinPhi * Math.sin(theta);

    snTmp.copy(snWarm).lerp(snCyan, snRand() > 0.6 ? 0.85 : 0.15);
    snColors[i * 3] = snTmp.r;
    snColors[i * 3 + 1] = snTmp.g;
    snColors[i * 3 + 2] = snTmp.b;
  }

  const snGeo = trackGeo(new THREE.BufferGeometry());
  snGeo.setAttribute('position', new THREE.BufferAttribute(snPositions, 3));
  snGeo.setAttribute('color', new THREE.BufferAttribute(snColors, 3));
  const snMat = trackMat(
    new THREE.PointsMaterial({
      size: 86,
      vertexColors: true,
      transparent: true,
      opacity: 0.66,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      fog: false,
    }),
  );
  starGlowMats.push(snMat);

  const supernovaEmbers = new THREE.Points(snGeo, snMat);
  supernovaEmbers.name = 'Supernova_RemnantEmbers';
  supernovaEmbers.position.copy(config.supernovaDestPos);
  supernovaEmbers.frustumCulled = false;
  destinationGroup.add(supernovaEmbers);

  // =========================================================================
  // 4. GALACTIC STARDUST PARALLAX BELTS (Realm A & Realm B)
  // =========================================================================
  const buildGalacticDustBand = (
    count: number,
    seed: number,
    centerZ: number,
    tiltRad: number,
    tintHexA: string,
    tintHexB: string,
  ) => {
    const rand = mulberry32(seed);
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const cA = new THREE.Color(tintHexA);
    const cB = new THREE.Color(tintHexB);
    const cTmp = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const ang = rand() * Math.PI * 2;
      const rad = 6800 + Math.pow(rand(), 0.72) * 14500;
      const bandThickness = (rand() - 0.5) * (1600 + rand() * 2400);
      const x = Math.cos(ang) * rad;
      const z = Math.sin(ang) * rad + centerZ;
      const y = bandThickness + Math.sin(ang * 2.0) * 1400;

      const cosT = Math.cos(tiltRad);
      const sinT = Math.sin(tiltRad);
      pos[i * 3] = x * cosT - y * sinT;
      pos[i * 3 + 1] = x * sinT + y * cosT;
      pos[i * 3 + 2] = z;

      cTmp.copy(cA).lerp(cB, rand());
      const lum = 0.25 + Math.pow(rand(), 2.0) * 0.75;
      col[i * 3] = cTmp.r * lum;
      col[i * 3 + 1] = cTmp.g * lum;
      col[i * 3 + 2] = cTmp.b * lum;
    }

    const geo = trackGeo(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));

    const mat = trackMat(
      new THREE.PointsMaterial({
        size: 56,
        vertexColors: true,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        sizeAttenuation: true,
        fog: false,
      }),
    );
    starGlowMats.push(mat);

    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    return { points: pts, maxCount: count };
  };

  const originDustBand = buildGalacticDustBand(900, 7717, -4200, 0.42, '#7ab4ff', '#d6b4ff');
  originGroup.add(originDustBand.points);

  const destDustBand = buildGalacticDustBand(900, 8821, -3800, -0.36, '#62d4ff', '#b498ff');
  destinationGroup.add(destDustBand.points);

  // =========================================================================
  // 5. DISTANT GALAXY SILHOUETTE SPRITES (Tier 1 Ultra-Far Background)
  // =========================================================================
  const galaxySpriteMats: THREE.MeshBasicMaterial[] = [];
  const galaxySprites: Array<{ mesh: THREE.Mesh; baseRotZ: number; realm: 'origin' | 'destination' }> =
    [];
  const spritePlaneGeo = trackGeo(new THREE.PlaneGeometry(1, 1));

  const addDistantGalaxySprite = (
    parent: THREE.Group,
    realm: 'origin' | 'destination',
    pos: [number, number, number],
    size: number,
    tint: string,
    opacity: number,
    rotZ: number,
  ) => {
    const mat = trackMat(
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(tint),
        transparent: true,
        opacity,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        fog: false,
      }),
    );
    galaxySpriteMats.push(mat);
    const mesh = new THREE.Mesh(spritePlaneGeo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.scale.set(size, size * 0.62, 1);
    mesh.renderOrder = -7;
    mesh.visible = false;
    parent.add(mesh);
    galaxySprites.push({ mesh, baseRotZ: rotZ, realm });
  };

  addDistantGalaxySprite(originGroup, 'origin', [15200, 7800, -18200], 2400, '#ffd8a6', 0.42, 0.35);
  addDistantGalaxySprite(originGroup, 'origin', [-16400, -5600, -16200], 2100, '#96c6ff', 0.36, -0.52);
  addDistantGalaxySprite(originGroup, 'origin', [4200, 11400, -21400], 1900, '#d2b4ff', 0.32, 0.88);

  addDistantGalaxySprite(destinationGroup, 'destination', [-15800, 7200, -19600], 2500, '#9ad8ff', 0.44, -0.28);
  addDistantGalaxySprite(destinationGroup, 'destination', [14800, -6400, -18800], 2200, '#f8cca4', 0.36, 0.64);
  addDistantGalaxySprite(destinationGroup, 'destination', [-3400, -10400, -21200], 1850, '#c8a8ff', 0.32, 1.12);

  let animationsEnabled = true;
  let galaxyTextureLoaded = false;

  const setStarGlowTexture = (tex: THREE.Texture) => {
    for (const mat of starGlowMats) {
      mat.map = tex;
      mat.needsUpdate = true;
    }
  };

  const setDistantGalaxyTexture = (tex: THREE.Texture) => {
    galaxyTextureLoaded = true;
    for (const mat of galaxySpriteMats) {
      mat.map = tex;
      mat.needsUpdate = true;
    }
    for (const g of galaxySprites) {
      g.mesh.visible = true;
    }
  };

  const setSunPosition = (pos: THREE.Vector3, radius: number) => {
    solarEmbers.position.copy(pos);
    currentSunRadius = radius;
  };

  const setQuality = (quality: QualityLevel) => {
    const ratio = quality === 'high' ? 1.0 : quality === 'medium' ? 0.65 : 0.35;
    emberGeo.setDrawRange(0, Math.floor(emberMax * ratio));
    entryBhVortex.geo.setDrawRange(0, Math.floor(entryBhVortex.maxCount * ratio));
    exitBhVortex.geo.setDrawRange(0, Math.floor(exitBhVortex.maxCount * ratio));
    wormholeVortex.geo.setDrawRange(0, Math.floor(wormholeVortex.maxCount * ratio));
    snGeo.setDrawRange(0, Math.floor(snMax * ratio));
    originDustBand.points.geometry.setDrawRange(0, Math.floor(originDustBand.maxCount * ratio));
    destDustBand.points.geometry.setDrawRange(0, Math.floor(destDustBand.maxCount * ratio));
  };

  setQuality(initialQuality);

  const stepVortex = (v: VortexSystem, dt: number) => {
    const posAttr = v.geo.attributes.position as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const count = v.geo.drawRange.count === Infinity ? v.maxCount : v.geo.drawRange.count;
    for (let i = 0; i < count; i++) {
      const m = v.meta[i];
      m.phase = (m.phase + dt * m.infallSpeed) % 1.0;
      m.ang += dt * m.spinSpeed * (1.0 + m.phase * 1.8);
      const r = v.radius * (1.28 + (1.0 - m.phase) * 2.55);
      arr[i * 3] = Math.cos(m.ang) * r;
      arr[i * 3 + 1] = m.yTilt * r * 0.28;
      arr[i * 3 + 2] = Math.sin(m.ang) * r;
    }
    posAttr.needsUpdate = true;
  };

  const tmpQuat = new THREE.Quaternion();
  const zRollQuat = new THREE.Quaternion();
  const zAxis = new THREE.Vector3(0, 0, 1);

  const update = (
    dt: number,
    elapsedTime: number,
    realm: UniverseRealm,
    camera: THREE.Camera,
  ) => {
    const isOrigin = realm === 'origin';
    const isDest = realm === 'destination';
    originGroup.visible = isOrigin;
    destinationGroup.visible = isDest;

    if (!isOrigin && !isDest) return;

    if (animationsEnabled) {
      if (isOrigin) {
        const posAttr = emberGeo.attributes.position as THREE.BufferAttribute;
        const arr = posAttr.array as Float32Array;
        const count = emberGeo.drawRange.count === Infinity ? emberMax : emberGeo.drawRange.count;
        for (let i = 0; i < count; i++) {
          const m = emberMeta[i];
          m.phase = (m.phase + dt * m.speed) % 1.0;
          const theta = m.theta + elapsedTime * m.swirlSpeed;
          const r = currentSunRadius * (1.03 + m.phase * m.reach);
          const rSinP = r * m.sinPhi;
          arr[i * 3] = rSinP * Math.cos(theta);
          arr[i * 3 + 1] = r * m.cosPhi;
          arr[i * 3 + 2] = rSinP * Math.sin(theta);
        }
        posAttr.needsUpdate = true;

        stepVortex(entryBhVortex, dt);
        originDustBand.points.rotation.y += dt * 0.0018;
      } else if (isDest) {
        stepVortex(exitBhVortex, dt);
        stepVortex(wormholeVortex, dt);

        const snPosAttr = snGeo.attributes.position as THREE.BufferAttribute;
        const snArr = snPosAttr.array as Float32Array;
        const snCount = snGeo.drawRange.count === Infinity ? snMax : snGeo.drawRange.count;
        const snDrift = elapsedTime * 0.05;
        for (let i = 0; i < snCount; i++) {
          const m = snMeta[i];
          m.phase = (m.phase + dt * m.speed) % 1.0;
          const r = config.supernovaRadius * (0.45 + m.phase * 1.45);
          const rSinP = r * m.sinPhi;
          const ang = m.theta + snDrift;
          snArr[i * 3] = rSinP * Math.cos(ang);
          snArr[i * 3 + 1] = r * m.cosPhi;
          snArr[i * 3 + 2] = rSinP * Math.sin(ang);
        }
        snPosAttr.needsUpdate = true;

        destDustBand.points.rotation.y -= dt * 0.0016;
      }
    }

    if (galaxyTextureLoaded) {
      for (let i = 0; i < galaxySprites.length; i++) {
        const g = galaxySprites[i];
        if ((isOrigin && g.realm === 'origin') || (isDest && g.realm === 'destination')) {
          tmpQuat.copy(camera.quaternion);
          zRollQuat.setFromAxisAngle(zAxis, g.baseRotZ + (animationsEnabled ? elapsedTime * 0.004 : 0));
          g.mesh.quaternion.copy(tmpQuat).multiply(zRollQuat);
        }
      }
    }
  };

  const dispose = () => {
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
  };

  return {
    group,
    originGroup,
    destinationGroup,
    setStarGlowTexture,
    setDistantGalaxyTexture,
    setSunPosition,
    setQuality,
    setAnimationsEnabled: (enabled) => {
      animationsEnabled = enabled;
    },
    update,
    dispose,
  };
}
