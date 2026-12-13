import fs from 'node:fs';
import path from 'node:path';
import {
  buildGlbBuffer,
  buildNormalMapFromHeight,
  createBeveledRingBandGeometry,
  createDisplacedShellGeometry,
  createDysonLatticeGeometry,
  createPlanarDiscGeometry,
  createRingPylonsGeometry,
  createUvSphereGeometry,
  createWormholeFunnelGeometry,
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
// 09. WORMHOLE (wormhole.glb) — Einstein-Rosen Throat + Blazing Aperture Ring + Core
// =============================================================================
function generateWormholeGlb(): Buffer {
  // Fiery amber-gold aperture ring texture (512x512 RGBA)
  const aw = 512;
  const ah = 512;
  const ringRgba = new Uint8Array(aw * ah * 4);
  for (let y = 0; y < ah; y++) {
    for (let x = 0; x < aw; x++) {
      const px = (x / aw - 0.5) * 2;
      const py = (y / ah - 0.5) * 2;
      const r = Math.hypot(px, py);
      const ang = Math.atan2(py, px);
      const idx = (y * aw + x) * 4;
      if (r < 0.46 || r > 0.99) {
        ringRgba[idx + 3] = 0;
        continue;
      }

      const wisp = fbm3(Math.cos(ang) * 3.8, Math.sin(ang) * 3.8, r * 6.0, 4, 7001);
      const sharp = Math.exp(-Math.pow((r - 0.66) / 0.045, 2));
      const corona = Math.exp(-Math.pow((r - 0.72) / (0.12 + wisp * 0.07), 2)) * (0.45 + 0.55 * wisp);
      const alpha = clamp(sharp * 0.95 + corona * 0.72, 0, 0.96);

      const cr = 255;
      const cg = lerp(108, 242, clamp(sharp * 0.85 + wisp * 0.25, 0, 1));
      const cb = lerp(18, 152, clamp(sharp * 0.75, 0, 1));
      ringRgba[idx] = Math.round(cr);
      ringRgba[idx + 1] = Math.round(cg);
      ringRgba[idx + 2] = Math.round(cb);
      ringRgba[idx + 3] = Math.round(alpha * 255);
    }
  }
  const ringPng = encodeRgbaToPng(aw, ah, ringRgba);

  // Spiraling electric cyan-indigo spacetime funnel texture (512x512 RGBA)
  const fw = 512;
  const fh = 512;
  const funnelRgba = new Uint8Array(fw * fh * 4);
  for (let y = 0; y < fh; y++) {
    const t = y / (fh - 1); // 0 = front amber rim, 1 = deep cyan-white throat
    for (let x = 0; x < fw; x++) {
      const u = x / (fw - 1);
      const ang = u * Math.PI * 2;
      const twist = ang + t * 11.5;
      const ribs = 0.5 + 0.5 * Math.sin(twist * 4.0 + Math.sin(t * 16.0));
      const swirl = fbm3(Math.cos(twist) * 3.2, Math.sin(twist) * 3.2, t * 7.5, 4, 7043);
      const starMote = Math.pow(noise3(Math.cos(ang) * 18, Math.sin(ang) * 18, t * 24, 7079), 9.0);

      // Warm amber lip -> deep cobalt vortex -> luminous icy cyan throat core
      const lipWarm = Math.exp(-t * 8.0);
      const throatBright = Math.pow(t, 1.8);

      let cr = lerp(24, 158, throatBright) + lipWarm * 220 + starMote * 180;
      let cg = lerp(96, 232, throatBright) + lipWarm * 110 + ribs * 42 + starMote * 200;
      let cb = lerp(195, 255, throatBright) + swirl * 48 + starMote * 220;

      const idx = (y * fw + x) * 4;
      funnelRgba[idx] = Math.round(clamp(cr, 0, 255));
      funnelRgba[idx + 1] = Math.round(clamp(cg, 0, 255));
      funnelRgba[idx + 2] = Math.round(clamp(cb, 0, 255));
      const alpha = clamp(0.72 + swirl * 0.24 + lipWarm * 0.25, 0.35, 0.96);
      funnelRgba[idx + 3] = Math.round(alpha * 255);
    }
  }
  const funnelPng = encodeRgbaToPng(fw, fh, funnelRgba);

  const nodes: GlbNodeSpec[] = [
    {
      name: 'Wormhole_ThroatFunnel',
      geometry: createWormholeFunnelGeometry(1.0, 0.24, 2.5, 56, 28),
      material: {
        name: 'Wormhole_SpacetimeFunnel',
        roughnessFactor: 0.75,
        metallicFactor: 0.0,
        alphaMode: 'BLEND',
        doubleSided: true,
        baseColorPng: funnelPng,
        emissivePng: funnelPng,
        emissiveFactor: [0.76, 0.92, 1.0],
        emissiveStrength: 1.32,
      },
    },
    {
      name: 'Wormhole_OuterRing',
      geometry: createPlanarDiscGeometry(1.54, 68, 16, 0.0),
      material: {
        name: 'Wormhole_ApertureRing',
        roughnessFactor: 0.85,
        metallicFactor: 0.0,
        alphaMode: 'BLEND',
        doubleSided: true,
        baseColorPng: ringPng,
        emissivePng: ringPng,
        emissiveFactor: [1.0, 0.74, 0.34],
        emissiveStrength: 1.44,
      },
      rotationQuat: eulerToQuat(Math.PI * 0.5, 0.0, 0.0),
    },
    {
      name: 'Wormhole_EventCore',
      geometry: createUvSphereGeometry(0.24, 24, 18),
      material: {
        name: 'Wormhole_ThroatCore',
        baseColorFactor: [0.82, 0.96, 1.0, 1.0],
        roughnessFactor: 0.4,
        metallicFactor: 0.0,
        emissiveFactor: [0.72, 0.94, 1.0],
        emissiveStrength: 1.45,
      },
      translation: [0.3, -0.14, -2.42],
    },
  ];

  return buildGlbBuffer('Wormhole_Root', nodes);
}

// =============================================================================
// 10. SUPERNOVA (supernova.glb) — Remnant Core + Displaced Shockwave Shell + Plumes + Rays
// =============================================================================
function generateSupernovaGlb(): Buffer {
  // Irregular filamentary fiery crimson-orange-gold shockwave shell texture (512x256 RGBA)
  const sw = 512;
  const sh = 256;
  const shellRgba = new Uint8Array(sw * sh * 4);
  for (let y = 0; y < sh; y++) {
    const v = (y + 0.5) / sh;
    for (let x = 0; x < sw; x++) {
      const u = (x + 0.5) / sw;
      const [dx, dy, dz] = sphereDir(u, v);

      const fil = ridged3(dx * 5.8, dy * 5.8, dz * 5.8, 4, 8009);
      const cloud = fbm3(dx * 3.6 + 2.1, dy * 3.6, dz * 3.6 - 1.4, 4, 8039);
      const knot = clamp(fil * 0.65 + cloud * 0.45, 0, 1);

      // Leave translucent gaps between blazing filament webs so inner pulsar core shines out
      const alpha = smoothstep(0.36, 0.82, knot) * 0.78;
      const cr = lerp(192, 255, smoothstep(0.32, 0.72, knot));
      const cg = lerp(34, 198, smoothstep(0.45, 0.9, knot));
      const cb = lerp(18, 96, smoothstep(0.68, 0.96, knot));

      const idx = (y * sw + x) * 4;
      shellRgba[idx] = Math.round(cr);
      shellRgba[idx + 1] = Math.round(cg);
      shellRgba[idx + 2] = Math.round(cb);
      shellRgba[idx + 3] = Math.round(alpha * 255);
    }
  }
  const shellPng = encodeRgbaToPng(sw, sh, shellRgba);

  // Volumetric cyan-blue & orange ionized supernova plume texture (512x512 RGBA)
  const pw = 512;
  const ph = 512;
  const plumeRgba = new Uint8Array(pw * ph * 4);
  for (let y = 0; y < ph; y++) {
    for (let x = 0; x < pw; x++) {
      const px = (x / pw - 0.5) * 2;
      const py = (y / ph - 0.5) * 2;
      const r = Math.hypot(px, py);
      const ang = Math.atan2(py, px);
      const idx = (y * pw + x) * 4;
      if (r > 0.98) {
        plumeRgba[idx + 3] = 0;
        continue;
      }

      const n = fbm3(px * 3.4, py * 3.4, 1.5, 4, 8111);
      const shockRing = Math.exp(-Math.pow((r - 0.52) / (0.14 + n * 0.08), 2));
      // Bipolar electric blue ionized jet wings
      const bipolar = Math.pow(Math.abs(Math.cos(ang - 0.58)), 3.2) * Math.exp(-r * 1.45);
      const edgeFade = 1 - smoothstep(0.74, 0.98, r);

      const cr = lerp(64, 255, clamp(shockRing * 1.1, 0, 1));
      const cg = lerp(152, 138, clamp(shockRing * 0.85, 0, 1)) + bipolar * 55;
      const cb = lerp(255, 48, clamp(shockRing * 0.92, 0, 1)) + bipolar * 60;

      const alpha = clamp((shockRing * 0.72 + bipolar * 0.65) * (0.45 + 0.55 * n) * edgeFade, 0, 0.88);
      plumeRgba[idx] = Math.round(clamp(cr, 0, 255));
      plumeRgba[idx + 1] = Math.round(clamp(cg, 0, 255));
      plumeRgba[idx + 2] = Math.round(clamp(cb, 0, 255));
      plumeRgba[idx + 3] = Math.round(alpha * 255);
    }
  }
  const plumePng = encodeRgbaToPng(pw, ph, plumeRgba);

  // Radial starburst diffraction rays (256x256 RGBA)
  const rw = 256;
  const rh = 256;
  const rayRgba = new Uint8Array(rw * rh * 4);
  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      const px = (x / rw - 0.5) * 2;
      const py = (y / rh - 0.5) * 2;
      const r = Math.hypot(px, py);
      const ang = Math.atan2(py, px);
      const idx = (y * rw + x) * 4;
      if (r > 0.98) {
        rayRgba[idx + 3] = 0;
        continue;
      }
      const spikes = Math.pow(0.5 + 0.5 * Math.cos(ang * 8.0), 8.0) * 0.7 + Math.pow(0.5 + 0.5 * Math.cos(ang * 4.0 + 0.78), 10.0) * 0.9;
      const falloff = Math.exp(-r * 3.4);
      const a = clamp((falloff * 0.85 + spikes * Math.exp(-r * 2.1) * 0.75) * (1 - smoothstep(0.75, 0.98, r)), 0, 0.94);
      rayRgba[idx] = 255;
      rayRgba[idx + 1] = Math.round(lerp(215, 250, falloff));
      rayRgba[idx + 2] = Math.round(lerp(185, 255, falloff));
      rayRgba[idx + 3] = Math.round(a * 255);
    }
  }
  const rayPng = encodeRgbaToPng(rw, rh, rayRgba);

  const nodes: GlbNodeSpec[] = [
    {
      name: 'Supernova_Core',
      geometry: createUvSphereGeometry(0.24, 32, 24),
      material: {
        name: 'Supernova_RemnantCore',
        baseColorFactor: [0.95, 0.98, 1.0, 1.0],
        roughnessFactor: 0.3,
        metallicFactor: 0.0,
        emissiveFactor: [0.96, 0.92, 1.0],
        emissiveStrength: 1.48,
      },
    },
    {
      name: 'Supernova_Shockwave_Main',
      geometry: createDisplacedShellGeometry(1.0, 0.16, 4.2, 44, 32),
      material: {
        name: 'Supernova_ShockwaveFilaments',
        roughnessFactor: 0.88,
        metallicFactor: 0.0,
        alphaMode: 'BLEND',
        doubleSided: true,
        baseColorPng: shellPng,
        emissivePng: shellPng,
        emissiveFactor: [1.0, 0.72, 0.38],
        emissiveStrength: 1.36,
      },
    },
    {
      name: 'Supernova_Plume_A',
      geometry: createPlanarDiscGeometry(1.85, 56, 12, 0.06),
      material: {
        name: 'Supernova_IonizedPlume',
        roughnessFactor: 0.9,
        metallicFactor: 0.0,
        alphaMode: 'BLEND',
        doubleSided: true,
        baseColorPng: plumePng,
        emissivePng: plumePng,
        emissiveFactor: [0.92, 0.84, 1.0],
        emissiveStrength: 1.28,
      },
      rotationQuat: eulerToQuat(Math.PI * 0.44, 0.25, 0.15),
    },
    {
      name: 'Supernova_Plume_B',
      geometry: createPlanarDiscGeometry(1.75, 56, 12, -0.06),
      material: {
        name: 'Supernova_IonizedPlumeCross',
        roughnessFactor: 0.9,
        metallicFactor: 0.0,
        alphaMode: 'BLEND',
        doubleSided: true,
        baseColorPng: plumePng,
        emissivePng: plumePng,
        emissiveFactor: [0.85, 0.88, 1.0],
        emissiveStrength: 1.24,
      },
      rotationQuat: eulerToQuat(-Math.PI * 0.38, 1.15, 0.42),
    },
    {
      name: 'Supernova_Rays',
      geometry: createPlanarDiscGeometry(1.35, 36, 6, 0.0),
      material: {
        name: 'Supernova_StarburstRays',
        roughnessFactor: 0.8,
        metallicFactor: 0.0,
        alphaMode: 'BLEND',
        doubleSided: true,
        baseColorPng: rayPng,
        emissivePng: rayPng,
        emissiveFactor: [1.0, 0.94, 0.86],
        emissiveStrength: 1.4,
      },
      rotationQuat: eulerToQuat(Math.PI * 0.5, 0.0, 0.0),
    },
  ];

  return buildGlbBuffer('Supernova_Root', nodes);
}

// =============================================================================
// Shared Sci-Fi Megastructure Hull PBR Panel Generator (for Alien Ring & Dyson Sphere)
// =============================================================================
function generateSciFiHullPbrSet(
  accentRgb: [number, number, number],
  hullRgb: [number, number, number],
  seed: number,
): { albedoPng: Buffer; mrPng: Buffer; normalPng: Buffer; emissivePng: Buffer } {
  const w = 512;
  const h = 256;
  const albedo = new Uint8Array(w * h * 4);
  const mr = new Uint8Array(w * h * 4);
  const emissive = new Uint8Array(w * h * 4);
  const heights = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;

      // Architectural sci-fi panel plating grid + chamfered seams
      const gx = (u * 16) % 1;
      const gy = (v * 8) % 1;
      const seamX = Math.min(gx, 1 - gx);
      const seamY = Math.min(gy, 1 - gy);
      const isSeam = seamX < 0.035 || seamY < 0.045;

      const cellIdX = Math.floor(u * 16);
      const cellIdY = Math.floor(v * 8);
      const panelTone = 0.82 + hash3(cellIdX, cellIdY, 1, seed) * 0.32;
      const microBrush = 0.94 + noise3(u * 48, v * 12, 1.0, seed + 17) * 0.12;

      // Glowing energy conduit channels running along center & edge rails
      const conduitCenter = Math.abs(v - 0.5) < 0.045 && gx > 0.08 && gx < 0.92;
      const conduitEdge = (Math.abs(v - 0.18) < 0.02 || Math.abs(v - 0.82) < 0.02) && gx > 0.15 && gx < 0.85;
      const isGlow = conduitCenter || conduitEdge;

      const idx = (y * w + x) * 4;
      const shade = (isSeam ? 0.42 : panelTone) * microBrush;

      albedo[idx] = Math.round(clamp(isGlow ? accentRgb[0] : hullRgb[0] * shade, 0, 255));
      albedo[idx + 1] = Math.round(clamp(isGlow ? accentRgb[1] : hullRgb[1] * shade, 0, 255));
      albedo[idx + 2] = Math.round(clamp(isGlow ? accentRgb[2] : hullRgb[2] * shade, 0, 255));
      albedo[idx + 3] = 255;

      // High metallic titanium-alloy hull (0.82), crisp specular contrast along seams
      mr[idx] = 0;
      mr[idx + 1] = Math.round((isSeam ? 0.68 : isGlow ? 0.25 : 0.34) * 255);
      mr[idx + 2] = Math.round((isGlow ? 0.15 : 0.84) * 255);
      mr[idx + 3] = 255;

      emissive[idx] = isGlow ? accentRgb[0] : 0;
      emissive[idx + 1] = isGlow ? accentRgb[1] : 0;
      emissive[idx + 2] = isGlow ? accentRgb[2] : 0;
      emissive[idx + 3] = 255;

      heights[y * w + x] = isSeam ? 0.25 : isGlow ? 0.45 : 0.62 + (panelTone - 0.82) * 0.5;
    }
  }

  return {
    albedoPng: encodeRgbaToPng(w, h, albedo),
    mrPng: encodeRgbaToPng(w, h, mr),
    normalPng: encodeRgbaToPng(w, h, buildNormalMapFromHeight(w, h, heights, 4.2, true)),
    emissivePng: encodeRgbaToPng(w, h, emissive),
  };
}

// =============================================================================
// 11. ALIEN RING (alien_ring.glb) — Ancient Sci-Fi Megastructure Halo Ring
// =============================================================================
function generateAlienRingGlb(): Buffer {
  const hull = generateSciFiHullPbrSet([76, 232, 255], [116, 134, 158], 9001);
  const innerTrack = generateSciFiHullPbrSet([255, 198, 92], [86, 102, 124], 9049);

  // Translucent cyan energy containment veil inside the ring aperture (256x256 RGBA)
  const ew = 256;
  const eh = 256;
  const fieldRgba = new Uint8Array(ew * eh * 4);
  for (let y = 0; y < eh; y++) {
    for (let x = 0; x < ew; x++) {
      const px = (x / ew - 0.5) * 2;
      const py = (y / eh - 0.5) * 2;
      const r = Math.hypot(px, py);
      const ang = Math.atan2(py, px);
      const idx = (y * ew + x) * 4;
      if (r > 0.96) {
        fieldRgba[idx + 3] = 0;
        continue;
      }
      const hexWave = 0.5 + 0.5 * Math.sin(r * 24.0) * Math.cos(ang * 12.0);
      const rimGlow = Math.pow(r, 2.4);
      const a = clamp((rimGlow * 0.42 + hexWave * 0.14) * (1 - smoothstep(0.88, 0.96, r)), 0, 0.52);
      fieldRgba[idx] = 68;
      fieldRgba[idx + 1] = 216;
      fieldRgba[idx + 2] = 255;
      fieldRgba[idx + 3] = Math.round(a * 255);
    }
  }
  const fieldPng = encodeRgbaToPng(ew, eh, fieldRgba);

  const nodes: GlbNodeSpec[] = [
    {
      name: 'AlienRing_PrimaryHull',
      geometry: createBeveledRingBandGeometry(1.0, 0.14, 0.11, 84),
      material: {
        name: 'AlienRing_TitaniumHull_PBR',
        metallicFactor: 1.0,
        roughnessFactor: 1.0,
        baseColorPng: hull.albedoPng,
        metallicRoughnessPng: hull.mrPng,
        normalPng: hull.normalPng,
        normalScale: 0.95,
        emissivePng: hull.emissivePng,
        emissiveFactor: [0.78, 0.95, 1.0],
        emissiveStrength: 1.38,
      },
    },
    {
      name: 'AlienRing_InnerTrack',
      geometry: createBeveledRingBandGeometry(0.82, 0.048, 0.062, 72),
      material: {
        name: 'AlienRing_ConduitTrack_PBR',
        metallicFactor: 1.0,
        roughnessFactor: 1.0,
        baseColorPng: innerTrack.albedoPng,
        metallicRoughnessPng: innerTrack.mrPng,
        normalPng: innerTrack.normalPng,
        normalScale: 0.85,
        emissivePng: innerTrack.emissivePng,
        emissiveFactor: [1.0, 0.86, 0.56],
        emissiveStrength: 1.34,
      },
    },
    {
      name: 'AlienRing_Pylons',
      geometry: createRingPylonsGeometry(1.1, 8, 0.32, 0.24, 0.082),
      material: {
        name: 'AlienRing_AnchorPylons_PBR',
        metallicFactor: 1.0,
        roughnessFactor: 1.0,
        baseColorPng: hull.albedoPng,
        metallicRoughnessPng: hull.mrPng,
        normalPng: hull.normalPng,
        normalScale: 0.95,
        emissivePng: hull.emissivePng,
        emissiveFactor: [0.7, 0.94, 1.0],
        emissiveStrength: 1.32,
      },
    },
    {
      name: 'AlienRing_EnergyField',
      geometry: createPlanarDiscGeometry(0.79, 48, 8, 0.0),
      material: {
        name: 'AlienRing_ApertureField',
        roughnessFactor: 0.4,
        metallicFactor: 0.0,
        alphaMode: 'BLEND',
        doubleSided: true,
        baseColorPng: fieldPng,
        emissivePng: fieldPng,
        emissiveFactor: [0.46, 0.88, 1.0],
        emissiveStrength: 1.18,
      },
    },
  ];

  return buildGlbBuffer('AlienRing_Root', nodes);
}

// =============================================================================
// 12. DYSON SPHERE (dyson_sphere.glb) — Captive Star + Geodesic Cage + 3 Gyro Rings
// =============================================================================
function generateDysonSphereGlb(): Buffer {
  // Captive caged star boiling golden-white plasma texture (512x256)
  const sw = 512;
  const sh = 256;
  const starRgba = new Uint8Array(sw * sh * 4);
  for (let y = 0; y < sh; y++) {
    const v = (y + 0.5) / sh;
    for (let x = 0; x < sw; x++) {
      const u = (x + 0.5) / sw;
      const [dx, dy, dz] = sphereDir(u, v);
      const gran = ridged3(dx * 8.5, dy * 8.5, dz * 8.5, 4, 9403);
      const fine = fbm3(dx * 16, dy * 16, dz * 16, 3, 9421);
      const heat = clamp(gran * 0.65 + fine * 0.35, 0, 1);

      const idx = (y * sw + x) * 4;
      starRgba[idx] = 255;
      starRgba[idx + 1] = Math.round(lerp(178, 248, heat));
      starRgba[idx + 2] = Math.round(lerp(82, 224, heat));
      starRgba[idx + 3] = 255;
    }
  }
  const starPng = encodeRgbaToPng(sw, sh, starRgba);

  const goldAlloy = generateSciFiHullPbrSet([255, 198, 76], [122, 114, 98], 9511);
  const cyanAlloy = generateSciFiHullPbrSet([78, 224, 255], [96, 112, 134], 9587);

  const nodes: GlbNodeSpec[] = [
    {
      name: 'Dyson_CaptiveStar',
      geometry: createUvSphereGeometry(0.54, 48, 36),
      material: {
        name: 'Dyson_StarCore_Emissive',
        roughnessFactor: 0.8,
        metallicFactor: 0.0,
        baseColorPng: starPng,
        emissivePng: starPng,
        emissiveFactor: [1.0, 0.94, 0.8],
        emissiveStrength: 1.46,
      },
    },
    {
      name: 'Dyson_InnerLattice',
      geometry: createDysonLatticeGeometry(0.84, 8, [-0.52, 0.0, 0.52], 0.044),
      material: {
        name: 'Dyson_CollectorLattice_PBR',
        metallicFactor: 1.0,
        roughnessFactor: 1.0,
        baseColorPng: goldAlloy.albedoPng,
        metallicRoughnessPng: goldAlloy.mrPng,
        normalPng: goldAlloy.normalPng,
        normalScale: 0.9,
        emissivePng: goldAlloy.emissivePng,
        emissiveFactor: [1.0, 0.82, 0.42],
        emissiveStrength: 1.32,
      },
    },
    {
      name: 'Dyson_OuterRing_A',
      geometry: createBeveledRingBandGeometry(1.12, 0.088, 0.068, 76),
      material: {
        name: 'Dyson_GyroRing_Gold_PBR',
        metallicFactor: 1.0,
        roughnessFactor: 1.0,
        baseColorPng: goldAlloy.albedoPng,
        metallicRoughnessPng: goldAlloy.mrPng,
        normalPng: goldAlloy.normalPng,
        normalScale: 0.9,
        emissivePng: goldAlloy.emissivePng,
        emissiveFactor: [1.0, 0.84, 0.48],
        emissiveStrength: 1.34,
      },
      rotationQuat: eulerToQuat(0.32, 0.0, 0.24),
    },
    {
      name: 'Dyson_OuterRing_B',
      geometry: createBeveledRingBandGeometry(1.26, 0.072, 0.056, 76),
      material: {
        name: 'Dyson_GyroRing_Cyan_PBR',
        metallicFactor: 1.0,
        roughnessFactor: 1.0,
        baseColorPng: cyanAlloy.albedoPng,
        metallicRoughnessPng: cyanAlloy.mrPng,
        normalPng: cyanAlloy.normalPng,
        normalScale: 0.9,
        emissivePng: cyanAlloy.emissivePng,
        emissiveFactor: [0.64, 0.92, 1.0],
        emissiveStrength: 1.34,
      },
      rotationQuat: eulerToQuat(-0.78, 0.45, -0.36),
    },
    {
      name: 'Dyson_OuterRing_C',
      geometry: createBeveledRingBandGeometry(1.4, 0.062, 0.048, 76),
      material: {
        name: 'Dyson_GyroRing_Outer_PBR',
        metallicFactor: 1.0,
        roughnessFactor: 1.0,
        baseColorPng: goldAlloy.albedoPng,
        metallicRoughnessPng: goldAlloy.mrPng,
        normalPng: goldAlloy.normalPng,
        normalScale: 0.9,
        emissivePng: goldAlloy.emissivePng,
        emissiveFactor: [1.0, 0.82, 0.46],
        emissiveStrength: 1.3,
      },
      rotationQuat: eulerToQuat(1.22, -0.58, 0.44),
    },
  ];

  return buildGlbBuffer('DysonSphere_Root', nodes);
}

function main() {
  fs.mkdirSync(MODELS_DIR, { recursive: true });

  const jobs: Array<{ file: string; build: () => Buffer }> = [
    { file: 'wormhole.glb', build: generateWormholeGlb },
    { file: 'supernova.glb', build: generateSupernovaGlb },
    { file: 'alien_ring.glb', build: generateAlienRingGlb },
    { file: 'dyson_sphere.glb', build: generateDysonSphereGlb },
  ];

  for (const job of jobs) {
    const outPath = path.join(MODELS_DIR, job.file);
    const buf = job.build();
    fs.writeFileSync(outPath, buf);
    console.log(`Generated ${outPath} (${(buf.length / 1024).toFixed(1)} KB)`);
  }
}

main();
