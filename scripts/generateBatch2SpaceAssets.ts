import fs from 'node:fs';
import path from 'node:path';
import {
  buildGlbBuffer,
  buildNormalMapFromHeight,
  createDualPolarJetGeometry,
  createPlanarDiscGeometry,
  createSculptedAsteroidGeometry,
  createUvSphereGeometry,
  encodeRgbaToPng,
  eulerToQuat,
  GlbNodeSpec,
} from './glbBuilder';

const ROOT = process.cwd();
const MODELS_DIR = path.join(ROOT, 'public', 'models');

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function hash3(x: number, y: number, z: number, seed: number): number {
  let h =
    Math.imul(x, 374761393) +
    Math.imul(y, 668265263) +
    Math.imul(z, 2147483647) +
    Math.imul(seed, 1597334677);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function noise3(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);

  const n000 = hash3(ix, iy, iz, seed);
  const n100 = hash3(ix + 1, iy, iz, seed);
  const n010 = hash3(ix, iy + 1, iz, seed);
  const n110 = hash3(ix + 1, iy + 1, iz, seed);
  const n001 = hash3(ix, iy, iz + 1, seed);
  const n101 = hash3(ix + 1, iy, iz + 1, seed);
  const n011 = hash3(ix, iy + 1, iz + 1, seed);
  const n111 = hash3(ix + 1, iy + 1, iz + 1, seed);

  return lerp(
    lerp(lerp(n000, n100, ux), lerp(n010, n110, ux), uy),
    lerp(lerp(n001, n101, ux), lerp(n011, n111, ux), uy),
    uz,
  );
}

function fbm3(x: number, y: number, z: number, octaves: number, seed: number): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    val += amp * noise3(x * freq, y * freq, z * freq, seed + i * 31);
    norm += amp;
    amp *= 0.5;
    freq *= 2.04;
  }
  return val / norm;
}

function ridged3(x: number, y: number, z: number, octaves: number, seed: number): number {
  let val = 0;
  let amp = 0.52;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(noise3(x * freq, y * freq, z * freq, seed + i * 47) * 2 - 1);
    val += amp * n * n;
    norm += amp;
    amp *= 0.48;
    freq *= 2.1;
  }
  return val / norm;
}

function sphereDir(u: number, v: number): [number, number, number] {
  const theta = u * Math.PI * 2;
  const phi = v * Math.PI;
  const sp = Math.sin(phi);
  return [sp * Math.cos(theta), Math.cos(phi), sp * Math.sin(theta)];
}

// =============================================================================
// 05. BLACK HOLE (blackhole.glb) — Event Horizon + Relativistic Accretion + Lensed Halo + Jets
// =============================================================================
function generateBlackHoleGlb(): Buffer {
  // High-contrast spiral accretion disk texture (512x512 RGBA)
  const dw = 512;
  const dh = 512;
  const diskRgba = new Uint8Array(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      const px = (x / dw - 0.5) * 2;
      const py = (y / dh - 0.5) * 2;
      const r = Math.hypot(px, py);
      const ang = Math.atan2(py, px);
      const idx = (y * dw + x) * 4;

      if (r < 0.28 || r > 0.99) {
        diskRgba[idx + 3] = 0;
        continue;
      }

      const t = clamp((r - 0.28) / 0.71, 0, 1);
      // Swirling relativistic plasma filaments
      const spiralAng = ang + Math.log(r + 0.15) * 6.4;
      const band1 = 0.5 + 0.5 * Math.sin(spiralAng * 3.0 + r * 14.0);
      const band2 = fbm3(Math.cos(spiralAng) * 3.6, Math.sin(spiralAng) * 3.6, r * 6.5, 4, 2111);
      const streaks = clamp(band1 * 0.42 + band2 * 0.68, 0, 1);

      const innerEdge = smoothstep(0.28, 0.34, r);
      const outerEdge = 1 - smoothstep(0.76, 0.99, r);
      const photonBoost = Math.exp(-Math.pow((t - 0.06) / 0.065, 2)) * 0.95;

      // Palette: incandescent white-gold inner ISCO -> fiery amber -> deep crimson outer dust
      let cr: number, cg: number, cb: number;
      if (t < 0.24) {
        const k = t / 0.24;
        cr = 255;
        cg = lerp(244, 178, k);
        cb = lerp(205, 62, k);
      } else if (t < 0.65) {
        const k = (t - 0.24) / 0.41;
        cr = lerp(255, 224, k);
        cg = lerp(178, 72, k);
        cb = lerp(62, 16, k);
      } else {
        const k = (t - 0.65) / 0.35;
        cr = lerp(224, 108, k);
        cg = lerp(72, 24, k);
        cb = lerp(16, 48, k);
      }

      const lum = 0.45 + streaks * 0.72 + photonBoost;
      diskRgba[idx] = Math.round(clamp(cr * lum, 0, 255));
      diskRgba[idx + 1] = Math.round(clamp(cg * lum, 0, 255));
      diskRgba[idx + 2] = Math.round(clamp(cb * lum, 0, 255));
      const alpha = clamp(innerEdge * outerEdge * (0.34 + streaks * 0.66 + photonBoost * 0.5), 0, 0.96);
      diskRgba[idx + 3] = Math.round(alpha * 255);
    }
  }
  const diskPng = encodeRgbaToPng(dw, dh, diskRgba);

  // Crisp golden-white photon ring lensing texture (256x256 RGBA)
  const pw = 256;
  const ph = 256;
  const photonRgba = new Uint8Array(pw * ph * 4);
  for (let y = 0; y < ph; y++) {
    for (let x = 0; x < pw; x++) {
      const px = (x / pw - 0.5) * 2;
      const py = (y / ph - 0.5) * 2;
      const r = Math.hypot(px, py);
      const idx = (y * pw + x) * 4;
      const ring = Math.exp(-Math.pow((r - 0.72) / 0.055, 2));
      const halo = Math.exp(-Math.pow((r - 0.74) / 0.16, 2)) * 0.38;
      const a = clamp(ring + halo, 0, 0.96);
      photonRgba[idx] = 255;
      photonRgba[idx + 1] = Math.round(lerp(182, 246, ring));
      photonRgba[idx + 2] = Math.round(lerp(96, 224, ring));
      photonRgba[idx + 3] = Math.round(a * 255);
    }
  }
  const photonPng = encodeRgbaToPng(pw, ph, photonRgba);

  // Relativistic polar plasma jet texture (128x256 RGBA)
  const jw = 128;
  const jh = 256;
  const jetRgba = new Uint8Array(jw * jh * 4);
  for (let y = 0; y < jh; y++) {
    const v = y / (jh - 1);
    for (let x = 0; x < jw; x++) {
      const u = x / (jw - 1);
      const idx = (y * jw + x) * 4;
      const streak = 0.5 + 0.5 * Math.sin(u * Math.PI * 14 + v * 10);
      const fadeIn = smoothstep(0.0, 0.14, v);
      const fadeOut = Math.pow(1 - v, 1.55);
      const a = clamp(fadeIn * fadeOut * (0.28 + 0.44 * streak), 0, 0.72);
      jetRgba[idx] = Math.round(lerp(130, 190, 1 - v));
      jetRgba[idx + 1] = Math.round(lerp(185, 232, 1 - v));
      jetRgba[idx + 2] = 255;
      jetRgba[idx + 3] = Math.round(a * 255);
    }
  }
  const jetPng = encodeRgbaToPng(jw, jh, jetRgba);

  const nodes: GlbNodeSpec[] = [
    {
      name: 'BlackHole_EventHorizon',
      geometry: createUvSphereGeometry(1.0, 48, 36),
      material: {
        name: 'EventHorizon_PureBlack',
        baseColorFactor: [0.004, 0.004, 0.008, 1.0],
        metallicFactor: 0.0,
        roughnessFactor: 1.0,
      },
    },
    {
      name: 'BlackHole_AccretionDisk_Main',
      geometry: createPlanarDiscGeometry(3.85, 84, 20, 0.055),
      material: {
        name: 'AccretionDisk_Relativistic',
        roughnessFactor: 0.85,
        metallicFactor: 0.0,
        alphaMode: 'BLEND',
        doubleSided: true,
        baseColorPng: diskPng,
        emissivePng: diskPng,
        emissiveFactor: [1.0, 0.84, 0.54],
        emissiveStrength: 1.38,
      },
      rotationQuat: eulerToQuat(0.14, 0.0, 0.08),
    },
    {
      name: 'BlackHole_AccretionDisk_Lensed',
      geometry: createPlanarDiscGeometry(2.45, 72, 14, 0.0),
      material: {
        name: 'AccretionDisk_EinsteinLensed',
        roughnessFactor: 0.85,
        metallicFactor: 0.0,
        alphaMode: 'BLEND',
        doubleSided: true,
        baseColorPng: diskPng,
        emissivePng: diskPng,
        emissiveFactor: [1.0, 0.78, 0.45],
        emissiveStrength: 1.28,
      },
      rotationQuat: eulerToQuat(Math.PI * 0.48, 0.12, 0.06),
    },
    {
      name: 'BlackHole_PhotonRing',
      geometry: createPlanarDiscGeometry(1.56, 72, 12, 0.0),
      material: {
        name: 'PhotonSphere_LensingRing',
        roughnessFactor: 0.8,
        metallicFactor: 0.0,
        alphaMode: 'BLEND',
        doubleSided: true,
        baseColorPng: photonPng,
        emissivePng: photonPng,
        emissiveFactor: [1.0, 0.92, 0.76],
        emissiveStrength: 1.45,
      },
      rotationQuat: eulerToQuat(Math.PI * 0.5, 0.0, 0.0),
    },
    {
      name: 'BlackHole_RelativisticJets',
      geometry: createDualPolarJetGeometry(0.16, 0.58, 3.6, 28),
      material: {
        name: 'RelativisticJets_Ionized',
        roughnessFactor: 0.9,
        metallicFactor: 0.0,
        alphaMode: 'BLEND',
        doubleSided: true,
        baseColorPng: jetPng,
        emissivePng: jetPng,
        emissiveFactor: [0.58, 0.82, 1.0],
        emissiveStrength: 1.25,
      },
    },
  ];

  return buildGlbBuffer('BlackHole_Root', nodes);
}

// =============================================================================
// 06. LAVA PLANET (lava_planet.glb) — Obsidian Basalt Crust + Molten Tectonic Fissures
// =============================================================================
function generateLavaPlanetGlb(): Buffer {
  const w = 1024;
  const h = 512;
  const albedo = new Uint8Array(w * h * 4);
  const mr = new Uint8Array(w * h * 4);
  const emissive = new Uint8Array(w * h * 4);
  const heights = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const [dx, dy, dz] = sphereDir(u, v);

      const wx = (fbm3(dx * 3.1, dy * 3.1, dz * 3.1, 3, 3001) - 0.5) * 0.85;
      const wy = (fbm3(dx * 3.1 + 4.2, dy * 3.1, dz * 3.1, 3, 3019) - 0.5) * 0.85;
      const wz = (fbm3(dx * 3.1, dy * 3.1 + 3.7, dz * 3.1, 3, 3037) - 0.5) * 0.85;

      // Primary tectonic fault rifts + fine magma spiderwebs
      const nMain = Math.abs(noise3((dx + wx) * 3.4, (dy + wy) * 3.4, (dz + wz) * 3.4, 3061) * 2 - 1);
      const mainRift = 1 - smoothstep(0.014, 0.145, nMain);

      const nSub = Math.abs(noise3((dx - wx * 0.7) * 6.8, (dy - wy * 0.7) * 6.8, (dz - wz * 0.7) * 6.8, 3083) * 2 - 1);
      const subRift = (1 - smoothstep(0.01, 0.105, nSub)) * 0.74;

      const microVeins = Math.pow(ridged3(dx * 10.5 + wx * 0.5, dy * 10.5, dz * 10.5, 4, 3109), 4.2) * 0.62;
      const lavaHeat = clamp(mainRift * 1.15 + subRift * 0.76 + microVeins, 0, 1);

      const rockDetail = fbm3(dx * 16, dy * 16, dz * 16, 4, 3137);
      const basaltRidge = ridged3(dx * 9, dy * 9, dz * 9, 3, 3163);

      // Dark obsidian/charcoal volcanic rock crust vs blazing orange-gold magma rivers
      const rockR = lerp(18, 56, rockDetail * 0.7 + basaltRidge * 0.3);
      const rockG = lerp(14, 42, rockDetail * 0.7 + basaltRidge * 0.3);
      const rockB = lerp(16, 44, rockDetail * 0.7 + basaltRidge * 0.3);

      let magR: number, magG: number, magB: number;
      if (lavaHeat < 0.45) {
        const t = lavaHeat / 0.45;
        magR = lerp(145, 255, t);
        magG = lerp(16, 88, t);
        magB = lerp(4, 10, t);
      } else if (lavaHeat < 0.8) {
        const t = (lavaHeat - 0.45) / 0.35;
        magR = 255;
        magG = lerp(88, 212, t);
        magB = lerp(10, 48, t);
      } else {
        const t = (lavaHeat - 0.8) / 0.2;
        magR = 255;
        magG = lerp(212, 248, t);
        magB = lerp(48, 185, t);
      }

      const mixLava = smoothstep(0.09, 0.36, lavaHeat);
      const idx = (y * w + x) * 4;
      albedo[idx] = Math.round(lerp(rockR, magR, mixLava));
      albedo[idx + 1] = Math.round(lerp(rockG, magG, mixLava));
      albedo[idx + 2] = Math.round(lerp(rockB, magB, mixLava));
      albedo[idx + 3] = 255;

      // Basalt crust is rough & matte (0.92), molten lava slightly smoother (0.45)
      const rough = lerp(0.92, 0.42, mixLava);
      const metal = lerp(0.12, 0.02, mixLava);
      mr[idx] = 0;
      mr[idx + 1] = Math.round(rough * 255);
      mr[idx + 2] = Math.round(metal * 255);
      mr[idx + 3] = 255;

      const emMask = smoothstep(0.08, 0.32, lavaHeat);
      emissive[idx] = Math.round(magR * emMask);
      emissive[idx + 1] = Math.round(magG * emMask);
      emissive[idx + 2] = Math.round(magB * emMask);
      emissive[idx + 3] = 255;

      // Height: raised craggy crust plates with deeply recessed magma rifts
      heights[y * w + x] = clamp(0.65 + basaltRidge * 0.35 - mixLava * 0.58, 0, 1);
    }
  }

  const normalRgba = buildNormalMapFromHeight(w, h, heights, 5.4, true);

  // Subtle ember-amber volcanic atmospheric haze shell
  const aw = 128;
  const ah = 64;
  const atmoRgba = new Uint8Array(aw * ah * 4);
  for (let i = 0; i < aw * ah; i++) {
    atmoRgba[i * 4] = 248;
    atmoRgba[i * 4 + 1] = 104;
    atmoRgba[i * 4 + 2] = 32;
    atmoRgba[i * 4 + 3] = 46;
  }

  const nodes: GlbNodeSpec[] = [
    {
      name: 'LavaPlanet_Crust',
      geometry: createUvSphereGeometry(1.0, 64, 48),
      material: {
        name: 'LavaPlanet_ObsidianMagma_PBR',
        metallicFactor: 1.0,
        roughnessFactor: 1.0,
        baseColorPng: encodeRgbaToPng(w, h, albedo),
        metallicRoughnessPng: encodeRgbaToPng(w, h, mr),
        normalPng: encodeRgbaToPng(w, h, normalRgba),
        normalScale: 1.05,
        emissivePng: encodeRgbaToPng(w, h, emissive),
        emissiveFactor: [1.0, 0.9, 0.72],
        emissiveStrength: 1.42,
      },
    },
    {
      name: 'LavaPlanet_AtmosphereHaze',
      geometry: createUvSphereGeometry(1.055, 44, 32),
      material: {
        name: 'LavaPlanet_EmberHaze',
        roughnessFactor: 0.85,
        metallicFactor: 0.0,
        alphaMode: 'BLEND',
        baseColorPng: encodeRgbaToPng(aw, ah, atmoRgba),
        emissiveFactor: [0.82, 0.24, 0.05],
      },
    },
  ];

  return buildGlbBuffer('LavaPlanet_Root', nodes);
}

// =============================================================================
// 07. ICE PLANET (ice_planet.glb) — Cryo Glaciers + Sapphire Ice Rifts + Frost Clouds
// =============================================================================
function generateIcePlanetGlb(): Buffer {
  const w = 1024;
  const h = 512;
  const albedo = new Uint8Array(w * h * 4);
  const mr = new Uint8Array(w * h * 4);
  const emissive = new Uint8Array(w * h * 4);
  const clouds = new Uint8Array(w * h * 4);
  const heights = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const [dx, dy, dz] = sphereDir(u, v);
      const lat = Math.abs(dy);

      const sheet = fbm3(dx * 3.8, dy * 3.8, dz * 3.8, 5, 4001);
      const ridges = ridged3(dx * 8.2, dy * 8.2, dz * 8.2, 4, 4027);
      const warp = (fbm3(dx * 4.1, dy * 4.1, dz * 4.1, 3, 4051) - 0.5) * 0.55;
      const riftVal = Math.abs(noise3((dx + warp) * 5.2, (dy + warp) * 5.2, (dz - warp) * 5.2, 4079) * 2 - 1);
      const canyon = 1 - smoothstep(0.012, 0.09, riftVal);

      // Frozen turquoise seas vs snow-white glacial highlands vs deep sapphire crevasses
      const isHighland = smoothstep(0.42, 0.62, sheet + lat * 0.14);
      let r = lerp(74, 212, isHighland);
      let g = lerp(146, 234, isHighland);
      let b = lerp(198, 250, isHighland);

      // Snow crest brightening
      const crest = smoothstep(0.62, 0.88, ridges) * isHighland;
      r = lerp(r, 242, crest * 0.7);
      g = lerp(g, 249, crest * 0.7);
      b = lerp(b, 255, crest * 0.7);

      // Deep luminous cryo-cyan ice fracture canyons (Europa/Enceladus style!)
      r = lerp(r, 34, canyon * 0.85);
      g = lerp(g, 162, canyon * 0.72);
      b = lerp(b, 232, canyon * 0.62);

      const idx = (y * w + x) * 4;
      albedo[idx] = Math.round(clamp(r, 0, 255));
      albedo[idx + 1] = Math.round(clamp(g, 0, 255));
      albedo[idx + 2] = Math.round(clamp(b, 0, 255));
      albedo[idx + 3] = 255;

      // Glassy frozen oceans have low specular roughness (0.24); snow plateaus are frost-matte (0.76)
      const rough = lerp(0.24, 0.76, isHighland);
      const metal = lerp(0.08, 0.02, isHighland);
      mr[idx] = 0;
      mr[idx + 1] = Math.round(rough * 255);
      mr[idx + 2] = Math.round(metal * 255);
      mr[idx + 3] = 255;

      // Faint cyan subsurface scattering glint inside deep cryo-fissures
      const glint = canyon * 0.35;
      emissive[idx] = Math.round(48 * glint);
      emissive[idx + 1] = Math.round(198 * glint);
      emissive[idx + 2] = Math.round(255 * glint);
      emissive[idx + 3] = 255;

      heights[y * w + x] = clamp(0.42 + isHighland * 0.34 + ridges * 0.24 - canyon * 0.45, 0, 1);

      // Swirling frost-crystal high-altitude clouds
      const cNoise = fbm3((dx + warp) * 5.0, dy * 6.4, (dz - warp) * 5.0, 4, 4129);
      const cAlpha = smoothstep(0.54, 0.8, cNoise) * 0.62;
      clouds[idx] = 224;
      clouds[idx + 1] = 244;
      clouds[idx + 2] = 255;
      clouds[idx + 3] = Math.round(cAlpha * 255);
    }
  }

  const normalRgba = buildNormalMapFromHeight(w, h, heights, 4.8, true);

  const nodes: GlbNodeSpec[] = [
    {
      name: 'IcePlanet_Surface',
      geometry: createUvSphereGeometry(1.0, 64, 48),
      material: {
        name: 'IcePlanet_Glacial_PBR',
        metallicFactor: 1.0,
        roughnessFactor: 1.0,
        baseColorPng: encodeRgbaToPng(w, h, albedo),
        metallicRoughnessPng: encodeRgbaToPng(w, h, mr),
        normalPng: encodeRgbaToPng(w, h, normalRgba),
        normalScale: 0.95,
        emissivePng: encodeRgbaToPng(w, h, emissive),
        emissiveFactor: [0.32, 0.72, 1.0],
      },
    },
    {
      name: 'IcePlanet_FrostClouds',
      geometry: createUvSphereGeometry(1.022, 48, 36),
      material: {
        name: 'IcePlanet_FrostAtmosphere',
        roughnessFactor: 0.75,
        metallicFactor: 0.0,
        alphaMode: 'BLEND',
        baseColorPng: encodeRgbaToPng(w, h, clouds),
      },
    },
  ];

  return buildGlbBuffer('IcePlanet_Root', nodes);
}

// =============================================================================
// 08. ASTEROID BELT (asteroid_belt.glb) — 7 Sculpted Craggy PBR Boulders + Dust Ribbon
// =============================================================================
function generateAsteroidBeltGlb(): Buffer {
  // Shared high-detail silicate/metallic-ore asteroid rock PBR texture (512x512)
  const w = 512;
  const h = 512;
  const albedo = new Uint8Array(w * h * 4);
  const mr = new Uint8Array(w * h * 4);
  const heights = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const [dx, dy, dz] = sphereDir(u, v);

      const n1 = fbm3(dx * 6.5, dy * 6.5, dz * 6.5, 5, 5003);
      const ridge = ridged3(dx * 12.0, dy * 12.0, dz * 12.0, 4, 5021);
      const oreVein = smoothstep(0.76, 0.92, ridged3(dx * 15, dy * 15, dz * 15, 3, 5059));

      const baseR = lerp(64, 146, n1 * 0.65 + ridge * 0.35);
      const baseG = lerp(60, 138, n1 * 0.65 + ridge * 0.35);
      const baseB = lerp(58, 132, n1 * 0.65 + ridge * 0.35);

      const idx = (y * w + x) * 4;
      albedo[idx] = Math.round(lerp(baseR, 198, oreVein * 0.65));
      albedo[idx + 1] = Math.round(lerp(baseG, 184, oreVein * 0.65));
      albedo[idx + 2] = Math.round(lerp(baseB, 162, oreVein * 0.65));
      albedo[idx + 3] = 255;

      // Craggy matte rock (roughness ~0.92) with glinting iron-nickel metallic ore veins (metalness ~0.65)
      mr[idx] = 0;
      mr[idx + 1] = Math.round(lerp(0.92, 0.38, oreVein) * 255);
      mr[idx + 2] = Math.round(lerp(0.12, 0.68, oreVein) * 255);
      mr[idx + 3] = 255;

      heights[y * w + x] = clamp(n1 * 0.55 + ridge * 0.45, 0, 1);
    }
  }

  const rockAlbedoPng = encodeRgbaToPng(w, h, albedo);
  const rockMrPng = encodeRgbaToPng(w, h, mr);
  const rockNormalPng = encodeRgbaToPng(w, h, buildNormalMapFromHeight(w, h, heights, 5.8, true));

  // Subtle translucent dust ribbon threading through the asteroid cluster
  const dw = 256;
  const dh = 256;
  const dustRgba = new Uint8Array(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      const px = (x / dw - 0.5) * 2;
      const py = (y / dh - 0.5) * 2;
      const r = Math.hypot(px, py);
      const idx = (y * dw + x) * 4;
      if (r < 0.35 || r > 0.98) {
        dustRgba[idx + 3] = 0;
        continue;
      }
      const n = fbm3(px * 4.2, py * 4.2, 2.3, 4, 5101);
      const band = smoothstep(0.35, 0.55, r) * (1 - smoothstep(0.75, 0.98, r));
      dustRgba[idx] = 165;
      dustRgba[idx + 1] = 154;
      dustRgba[idx + 2] = 148;
      dustRgba[idx + 3] = Math.round(clamp(band * (0.2 + n * 0.5) * 0.32, 0, 0.42) * 255);
    }
  }
  const dustPng = encodeRgbaToPng(dw, dh, dustRgba);

  const rockLayouts: Array<{
    name: string;
    seed: number;
    radius: number;
    pos: [number, number, number];
    rot: [number, number, number];
  }> = [
    { name: 'Asteroid_Hero_01', seed: 6101, radius: 0.72, pos: [0.0, 0.08, 0.0], rot: [0.3, 0.5, 0.2] },
    { name: 'Asteroid_Hero_02', seed: 6113, radius: 0.48, pos: [1.55, -0.26, 0.65], rot: [1.1, 0.4, 0.8] },
    { name: 'Asteroid_Hero_03', seed: 6131, radius: 0.54, pos: [-1.42, 0.34, -0.58], rot: [0.6, 1.4, 0.3] },
    { name: 'Asteroid_Hero_04', seed: 6143, radius: 0.38, pos: [0.85, 0.62, -1.28], rot: [0.2, 2.1, 1.1] },
    { name: 'Asteroid_Hero_05', seed: 6163, radius: 0.44, pos: [-0.92, -0.54, 1.18], rot: [1.5, 0.8, 0.4] },
    { name: 'Asteroid_Hero_06', seed: 6173, radius: 0.32, pos: [2.15, 0.44, -0.45], rot: [0.9, 1.7, 0.7] },
    { name: 'Asteroid_Hero_07', seed: 6197, radius: 0.36, pos: [-2.05, -0.18, 0.52], rot: [0.4, 0.3, 1.6] },
  ];

  const nodes: GlbNodeSpec[] = rockLayouts.map((cfg) => ({
    name: cfg.name,
    geometry: createSculptedAsteroidGeometry(cfg.seed, cfg.radius, 28, 20),
    material: {
      name: `${cfg.name}_RockPBR`,
      metallicFactor: 1.0,
      roughnessFactor: 1.0,
      baseColorPng: rockAlbedoPng,
      metallicRoughnessPng: rockMrPng,
      normalPng: rockNormalPng,
      normalScale: 1.15,
    },
    translation: cfg.pos,
    rotationQuat: eulerToQuat(cfg.rot[0], cfg.rot[1], cfg.rot[2]),
  }));

  nodes.push({
    name: 'AsteroidBelt_DustRibbon',
    geometry: createPlanarDiscGeometry(2.75, 56, 10, 0.0),
    material: {
      name: 'AsteroidBelt_DustHaze',
      roughnessFactor: 0.95,
      metallicFactor: 0.0,
      alphaMode: 'BLEND',
      doubleSided: true,
      baseColorPng: dustPng,
    },
    rotationQuat: eulerToQuat(0.18, 0.0, -0.12),
  });

  return buildGlbBuffer('AsteroidBelt_Root', nodes);
}

function main() {
  fs.mkdirSync(MODELS_DIR, { recursive: true });

  const jobs: Array<{ file: string; build: () => Buffer }> = [
    { file: 'blackhole.glb', build: generateBlackHoleGlb },
    { file: 'lava_planet.glb', build: generateLavaPlanetGlb },
    { file: 'ice_planet.glb', build: generateIcePlanetGlb },
    { file: 'asteroid_belt.glb', build: generateAsteroidBeltGlb },
  ];

  for (const job of jobs) {
    const outPath = path.join(MODELS_DIR, job.file);
    const buf = job.build();
    fs.writeFileSync(outPath, buf);
    console.log(`Generated ${outPath} (${(buf.length / 1024).toFixed(1)} KB)`);
  }
}

main();
