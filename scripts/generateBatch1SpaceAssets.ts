import fs from 'node:fs';
import path from 'node:path';
import {
  buildGlbBuffer,
  buildNormalMapFromHeight,
  createPlanarDiscGeometry,
  createPlanetaryRingGeometry,
  createProminenceArchGeometry,
  createUvSphereGeometry,
  encodeRgbaToPng,
  eulerToQuat,
  GlbNodeSpec,
} from './glbBuilder';

// =============================================================================
// DETERMINISTIC 3D VALUE NOISE & FBM FOR SEAMLESS PLANETARY PBR MAPS
// =============================================================================
function hash3(ix: number, iy: number, iz: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(iz, 1274126177) + Math.imul(seed, 1597334677);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function noise3(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = smooth(x - ix);
  const fy = smooth(y - iy);
  const fz = smooth(z - iz);

  const c000 = hash3(ix, iy, iz, seed);
  const c100 = hash3(ix + 1, iy, iz, seed);
  const c010 = hash3(ix, iy + 1, iz, seed);
  const c110 = hash3(ix + 1, iy + 1, iz, seed);
  const c001 = hash3(ix, iy, iz + 1, seed);
  const c101 = hash3(ix + 1, iy, iz + 1, seed);
  const c011 = hash3(ix, iy + 1, iz + 1, seed);
  const c111 = hash3(ix + 1, iy + 1, iz + 1, seed);

  const x00 = c000 + (c100 - c000) * fx;
  const x10 = c010 + (c110 - c010) * fx;
  const x01 = c001 + (c101 - c001) * fx;
  const x11 = c011 + (c111 - c011) * fx;

  const y0 = x00 + (x10 - x00) * fy;
  const y1 = x01 + (x11 - x01) * fy;
  return y0 + (y1 - y0) * fz;
}

function fbm3(x: number, y: number, z: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += noise3(x * freq, y * freq, z * freq, seed + o * 31) * amp;
    norm += amp;
    amp *= 0.52;
    freq *= 2.04;
  }
  return sum / norm;
}

function ridged3(x: number, y: number, z: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    const n = 1.0 - Math.abs(noise3(x * freq, y * freq, z * freq, seed + o * 47) * 2 - 1);
    sum += n * n * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.1;
  }
  return sum / norm;
}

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

function sphereDir(u: number, v: number): [number, number, number] {
  const phi = v * Math.PI;
  const theta = u * Math.PI * 2;
  const sinPhi = Math.sin(phi);
  return [-Math.cos(theta) * sinPhi, Math.cos(phi), Math.sin(theta) * sinPhi];
}

// =============================================================================
// 01. EARTH (earth.glb) — Continents, Oceans, Clouds, Atmosphere (Independent)
// =============================================================================
function generateEarthGlb(): Buffer {
  const w = 1024;
  const h = 512;
  const albedo = new Uint8Array(w * h * 4);
  const mr = new Uint8Array(w * h * 4);
  const emissive = new Uint8Array(w * h * 4);
  const heights = new Float32Array(w * h);

  const clouds = new Uint8Array(w * h * 4);

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const [dx, dy, dz] = sphereDir(u, v);
      const lat = Math.abs(dy);

      // Domain-warped continental plates for realistic Earth landmass shapes
      const warpX = (fbm3(dx * 2.2, dy * 2.2, dz * 2.2, 3, 101) - 0.5) * 0.55;
      const warpY = (fbm3(dx * 2.2 + 5.1, dy * 2.2, dz * 2.2, 3, 109) - 0.5) * 0.55;
      const warpZ = (fbm3(dx * 2.2, dy * 2.2 + 7.3, dz * 2.2, 3, 127) - 0.5) * 0.55;

      const cont = fbm3((dx + warpX) * 2.35, (dy + warpY) * 2.35, (dz + warpZ) * 2.35, 6, 17);
      const ridge = ridged3(dx * 6.5, dy * 6.5, dz * 6.5, 4, 211);
      const detail = fbm3(dx * 14.0, dy * 14.0, dz * 14.0, 3, 307);
      const seaLevel = 0.505;
      const elev = cont + (ridge - 0.42) * 0.16;
      const polarIce = smoothstep(0.83, 0.94, lat + (detail - 0.5) * 0.11);

      const idx = (y * w + x) * 4;
      let r = 0, g = 0, b = 0;
      let roughness = 0.85;
      let metalness = 0.04;
      let er = 0, eg = 0, eb = 0;

      if (polarIce > 0.55) {
        // Polar ice caps
        r = lerp(214, 242, detail);
        g = lerp(226, 248, detail);
        b = lerp(238, 255, detail);
        roughness = 0.44;
        heights[y * w + x] = 0.58 + detail * 0.08;
      } else if (elev < seaLevel) {
        // Deep sapphire ocean + bright turquoise coastal continental shelves
        const depth = clamp((seaLevel - elev) / 0.24, 0, 1);
        const shelf = Math.pow(1 - depth, 3.2);
        r = lerp(9, 32, shelf);
        g = lerp(32, 114, shelf);
        b = lerp(84, 178, shelf);
        roughness = lerp(0.24, 0.34, detail);
        metalness = 0.08;
        heights[y * w + x] = 0.45;
      } else {
        // Land biomes: tropical forest, temperate emerald, golden desert, highland brown, alpine snow
        const landH = clamp((elev - seaLevel) / 0.34, 0, 1);
        const moisture = fbm3(dx * 3.8 + 11.0, dy * 3.8, dz * 3.8 - 4.0, 4, 419);
        const aridity = clamp((1 - moisture) * (1 - Math.abs(lat - 0.36) * 2.1), 0, 1);

        // Base green forest vs ochre-brown arid belt
        r = lerp(34, 168, aridity);
        g = lerp(94, 142, aridity);
        b = lerp(42, 92, aridity);

        // Subtle lush/boreal modulation
        r = lerp(r, 46, detail * 0.25);
        g = lerp(g, 112, moisture * 0.25);

        // Rocky mountain ranges & snow-capped peaks
        const mountain = smoothstep(0.42, 0.84, landH + ridge * 0.28);
        r = lerp(r, 118, mountain * 0.72);
        g = lerp(g, 108, mountain * 0.72);
        b = lerp(b, 98, mountain * 0.72);

        const snow = smoothstep(0.76, 0.94, landH + ridge * 0.22 + lat * 0.14);
        r = lerp(r, 236, snow);
        g = lerp(g, 240, snow);
        b = lerp(b, 246, snow);

        roughness = lerp(0.86, 0.62, snow);
        heights[y * w + x] = 0.5 + landH * 0.5;

        // Subtle coastal/lowland golden city lights
        if (landH < 0.28 && aridity < 0.55 && lat < 0.68) {
          const cityNoise = fbm3(dx * 26.0, dy * 26.0, dz * 26.0, 3, 557);
          const cityMask = smoothstep(0.67, 0.79, cityNoise);
          er = cityMask * 240;
          eg = cityMask * 185;
          eb = cityMask * 105;
        }
      }

      albedo[idx] = Math.round(clamp(r, 0, 255));
      albedo[idx + 1] = Math.round(clamp(g, 0, 255));
      albedo[idx + 2] = Math.round(clamp(b, 0, 255));
      albedo[idx + 3] = 255;

      // glTF MetallicRoughness: G = Roughness, B = Metallic
      mr[idx] = 255;
      mr[idx + 1] = Math.round(roughness * 255);
      mr[idx + 2] = Math.round(metalness * 255);
      mr[idx + 3] = 255;

      emissive[idx] = Math.round(er);
      emissive[idx + 1] = Math.round(eg);
      emissive[idx + 2] = Math.round(eb);
      emissive[idx + 3] = 255;

      // Independent swirling atmospheric cloud layer
      const swirl = (fbm3(dx * 3.1, dy * 3.1, dz * 3.1, 3, 701) - 0.5) * 0.75;
      const c1 = fbm3((dx + swirl) * 4.4, dy * 5.2, (dz - swirl) * 4.4, 5, 733);
      const c2 = fbm3(dx * 9.5 + swirl, dy * 9.5, dz * 9.5, 4, 769);
      const bandBoost = Math.exp(-Math.pow((lat - 0.12) * 5.0, 2)) * 0.08 + Math.exp(-Math.pow((lat - 0.58) * 5.5, 2)) * 0.1;
      const cloudAlpha = smoothstep(0.49, 0.77, c1 * 0.72 + c2 * 0.28 + bandBoost);
      clouds[idx] = 244;
      clouds[idx + 1] = 248;
      clouds[idx + 2] = 255;
      clouds[idx + 3] = Math.round(cloudAlpha * 232);
    }
  }

  const normalRgba = buildNormalMapFromHeight(w, h, heights, 5.2, true);

  // Subtle Rayleigh blue atmosphere shell texture (smooth translucent limb tint)
  const atmoW = 128;
  const atmoH = 64;
  const atmoRgba = new Uint8Array(atmoW * atmoH * 4);
  for (let i = 0; i < atmoW * atmoH; i++) {
    atmoRgba[i * 4] = 96;
    atmoRgba[i * 4 + 1] = 182;
    atmoRgba[i * 4 + 2] = 255;
    atmoRgba[i * 4 + 3] = 44;
  }

  const nodes: GlbNodeSpec[] = [
    {
      name: 'Earth_Surface',
      geometry: createUvSphereGeometry(1.0, 64, 48),
      material: {
        name: 'Earth_Surface_PBR',
        metallicFactor: 1.0,
        roughnessFactor: 1.0,
        baseColorPng: encodeRgbaToPng(w, h, albedo),
        metallicRoughnessPng: encodeRgbaToPng(w, h, mr),
        normalPng: encodeRgbaToPng(w, h, normalRgba),
        normalScale: 0.9,
        emissivePng: encodeRgbaToPng(w, h, emissive),
        emissiveFactor: [0.22, 0.2, 0.16],
      },
    },
    {
      name: 'Earth_Clouds',
      geometry: createUvSphereGeometry(1.016, 56, 40),
      material: {
        name: 'Earth_Clouds_PBR',
        roughnessFactor: 0.92,
        metallicFactor: 0.0,
        alphaMode: 'BLEND',
        baseColorPng: encodeRgbaToPng(w, h, clouds),
      },
    },
    {
      name: 'Earth_Atmosphere',
      geometry: createUvSphereGeometry(1.044, 48, 32),
      material: {
        name: 'Earth_Atmosphere_Rim',
        roughnessFactor: 0.65,
        metallicFactor: 0.0,
        alphaMode: 'BLEND',
        baseColorPng: encodeRgbaToPng(atmoW, atmoH, atmoRgba),
        emissiveFactor: [0.16, 0.44, 0.92],
      },
    },
  ];

  return buildGlbBuffer('Earth_Root', nodes);
}

// =============================================================================
// 02. SUN (sun.glb) — Independent Boiling Plasma Star + Corona + Flare Loops
// =============================================================================
function generateSunGlb(): Buffer {
  const w = 1024;
  const h = 512;
  const albedo = new Uint8Array(w * h * 4);
  const emissive = new Uint8Array(w * h * 4);
  const heights = new Float32Array(w * h);

  const chromo = new Uint8Array(w * h * 4);

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const [dx, dy, dz] = sphereDir(u, v);

      // Multi-scale turbulent solar plasma granulation + dark magnetic sunspots + bright faculae
      const warp = (fbm3(dx * 4.5, dy * 4.5, dz * 4.5, 3, 911) - 0.5) * 0.42;
      const gran = ridged3((dx + warp) * 9.5, (dy + warp) * 9.5, (dz - warp) * 9.5, 5, 929);
      const fine = fbm3(dx * 22.0, dy * 22.0, dz * 22.0, 3, 947);
      const activeRegion = fbm3(dx * 3.4, dy * 3.4, dz * 3.4, 4, 971);
      const sunspot = smoothstep(0.71, 0.82, activeRegion);
      const heat = clamp(gran * 0.68 + fine * 0.32 - sunspot * 0.55, 0, 1);

      // Palette: deep burnt umbra -> fiery orange -> luminous amber-gold -> incandescent white-gold
      let r: number, g: number, b: number;
      if (heat < 0.35) {
        const t = heat / 0.35;
        r = lerp(115, 224, t);
        g = lerp(28, 86, t);
        b = lerp(6, 12, t);
      } else if (heat < 0.75) {
        const t = (heat - 0.35) / 0.4;
        r = lerp(224, 255, t);
        g = lerp(86, 186, t);
        b = lerp(12, 42, t);
      } else {
        const t = (heat - 0.75) / 0.25;
        r = 255;
        g = lerp(186, 246, t);
        b = lerp(42, 182, t);
      }

      const idx = (y * w + x) * 4;
      albedo[idx] = Math.round(r);
      albedo[idx + 1] = Math.round(g);
      albedo[idx + 2] = Math.round(b);
      albedo[idx + 3] = 255;

      emissive[idx] = Math.round(r);
      emissive[idx + 1] = Math.round(g);
      emissive[idx + 2] = Math.round(b);
      emissive[idx + 3] = 255;
      heights[y * w + x] = heat;

      // Flowing outer chromosphere plasma veil
      const plasma = ridged3(dx * 7.2 + 3.1, dy * 7.2, dz * 7.2 - 2.2, 4, 991);
      const cAlpha = smoothstep(0.36, 0.78, plasma) * 0.58;
      chromo[idx] = 255;
      chromo[idx + 1] = Math.round(lerp(130, 225, plasma));
      chromo[idx + 2] = Math.round(lerp(24, 92, plasma));
      chromo[idx + 3] = Math.round(cAlpha * 255);
    }
  }

  const normalRgba = buildNormalMapFromHeight(w, h, heights, 3.8, true);

  // Radial coronal streamer & solar flare flame texture (512x512 RGBA)
  const cw = 512;
  const ch = 512;
  const coronaRgba = new Uint8Array(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const px = (x / cw - 0.5) * 2;
      const py = (y / ch - 0.5) * 2;
      const r = Math.hypot(px, py);
      const ang = Math.atan2(py, px);
      const idx = (y * cw + x) * 4;

      if (r < 0.34 || r > 0.99) {
        coronaRgba[idx + 3] = 0;
        continue;
      }

      const radialT = clamp((r - 0.36) / 0.62, 0, 1);
      const rayNoise =
        0.5 +
        0.3 * Math.sin(ang * 11.0 + Math.sin(r * 8.0)) +
        0.2 * Math.cos(ang * 23.0 - r * 5.0);
      const fbmRay = fbm3(Math.cos(ang) * 3.2, Math.sin(ang) * 3.2, r * 4.5, 4, 1021);
      const flame = clamp(rayNoise * 0.5 + fbmRay * 0.5, 0, 1);
      const innerFade = smoothstep(0.35, 0.44, r);
      const outerFade = Math.pow(1 - radialT, 2.15) * (0.45 + flame * 0.75);
      const alpha = clamp(innerFade * outerFade * 0.85, 0, 0.88);

      coronaRgba[idx] = 255;
      coronaRgba[idx + 1] = Math.round(lerp(220, 92, radialT));
      coronaRgba[idx + 2] = Math.round(lerp(120, 16, radialT));
      coronaRgba[idx + 3] = Math.round(alpha * 255);
    }
  }
  const coronaPng = encodeRgbaToPng(cw, ch, coronaRgba);

  // Sculpted fiery prominence arch texture
  const archW = 256;
  const archH = 64;
  const archRgba = new Uint8Array(archW * archH * 4);
  for (let y = 0; y < archH; y++) {
    for (let x = 0; x < archW; x++) {
      const u = x / archW;
      const v = y / archH;
      const n = fbm3(u * 12, v * 5, 1.3, 3, 1087);
      const edge = Math.sin(u * Math.PI);
      const idx = (y * archW + x) * 4;
      archRgba[idx] = 255;
      archRgba[idx + 1] = Math.round(lerp(95, 210, n));
      archRgba[idx + 2] = Math.round(lerp(18, 72, n));
      archRgba[idx + 3] = Math.round(clamp(edge * (0.45 + n * 0.55), 0, 0.92) * 255);
    }
  }
  const archPng = encodeRgbaToPng(archW, archH, archRgba);

  const nodes: GlbNodeSpec[] = [
    {
      name: 'Sun_Photosphere',
      geometry: createUvSphereGeometry(1.0, 64, 48),
      material: {
        name: 'Sun_Photosphere_Emissive',
        roughnessFactor: 0.92,
        metallicFactor: 0.0,
        baseColorPng: encodeRgbaToPng(w, h, albedo),
        normalPng: encodeRgbaToPng(w, h, normalRgba),
        normalScale: 0.65,
        emissivePng: encodeRgbaToPng(w, h, emissive),
        emissiveFactor: [1.0, 0.92, 0.78],
        emissiveStrength: 1.45,
      },
    },
    {
      name: 'Sun_Chromosphere',
      geometry: createUvSphereGeometry(1.032, 48, 36),
      material: {
        name: 'Sun_Chromosphere_Plasma',
        roughnessFactor: 0.8,
        metallicFactor: 0.0,
        alphaMode: 'BLEND',
        baseColorPng: encodeRgbaToPng(w, h, chromo),
        emissivePng: encodeRgbaToPng(w, h, chromo),
        emissiveFactor: [1.0, 0.68, 0.25],
        emissiveStrength: 1.35,
      },
    },
    {
      name: 'Sun_Corona_A',
      geometry: createPlanarDiscGeometry(2.25, 64, 14, 0.04),
      material: {
        name: 'Sun_Corona_Flare',
        roughnessFactor: 0.9,
        metallicFactor: 0.0,
        alphaMode: 'BLEND',
        doubleSided: true,
        baseColorPng: coronaPng,
        emissivePng: coronaPng,
        emissiveFactor: [1.0, 0.76, 0.34],
        emissiveStrength: 1.3,
      },
      rotationQuat: eulerToQuat(Math.PI * 0.42, 0.2, 0.1),
    },
    {
      name: 'Sun_Corona_B',
      geometry: createPlanarDiscGeometry(2.1, 64, 14, -0.04),
      material: {
        name: 'Sun_Corona_Flare_Cross',
        roughnessFactor: 0.9,
        metallicFactor: 0.0,
        alphaMode: 'BLEND',
        doubleSided: true,
        baseColorPng: coronaPng,
        emissivePng: coronaPng,
        emissiveFactor: [1.0, 0.64, 0.24],
        emissiveStrength: 1.25,
      },
      rotationQuat: eulerToQuat(-Math.PI * 0.36, 1.1, 0.45),
    },
    {
      name: 'Sun_Prominence_1',
      geometry: createProminenceArchGeometry(1.0, 0.34, 0.75, 0.042),
      material: {
        name: 'Sun_Prominence_Plasma',
        roughnessFactor: 0.8,
        metallicFactor: 0.0,
        alphaMode: 'BLEND',
        baseColorPng: archPng,
        emissivePng: archPng,
        emissiveFactor: [1.0, 0.56, 0.16],
        emissiveStrength: 1.4,
      },
      rotationQuat: eulerToQuat(0.3, 0.5, 0.2),
    },
    {
      name: 'Sun_Prominence_2',
      geometry: createProminenceArchGeometry(1.0, 0.28, 0.68, 0.036),
      material: {
        name: 'Sun_Prominence_Plasma_2',
        roughnessFactor: 0.8,
        metallicFactor: 0.0,
        alphaMode: 'BLEND',
        baseColorPng: archPng,
        emissivePng: archPng,
        emissiveFactor: [1.0, 0.62, 0.2],
        emissiveStrength: 1.35,
      },
      rotationQuat: eulerToQuat(-0.85, 2.3, 1.1),
    },
  ];

  return buildGlbBuffer('Sun_Root', nodes);
}

// =============================================================================
// 04. RINGED PLANET (ringed_planet.glb) — Banded Gas Giant + Tilted Multi-Band Rings
// =============================================================================
function generateRingedPlanetGlb(): Buffer {
  const w = 1024;
  const h = 512;
  const albedo = new Uint8Array(w * h * 4);
  const mr = new Uint8Array(w * h * 4);
  const heights = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const [dx, dy, dz] = sphereDir(u, v);

      // Zonal jet stream turbulence + subtle shear vortices
      const shear = (fbm3(dx * 5.2, dy * 14.0, dz * 5.2, 4, 1201) - 0.5) * 0.075;
      const eddy = fbm3(dx * 10.5, dy * 22.0, dz * 10.5, 4, 1237);
      const bandCoord = dy + shear;

      // Rich creamy-gold / ochre / pale-cyan Saturnian cloud strata
      const b1 = 0.5 + 0.5 * Math.sin(bandCoord * 24.0);
      const b2 = 0.5 + 0.5 * Math.cos(bandCoord * 52.0 + 0.8);
      const b3 = 0.5 + 0.5 * Math.sin(bandCoord * 11.0 - 0.5);
      const polar = smoothstep(0.76, 0.96, Math.abs(dy));

      let r = lerp(178, 232, b1 * 0.6 + b2 * 0.4);
      let g = lerp(148, 206, b1 * 0.55 + b3 * 0.45);
      let b = lerp(108, 166, b2 * 0.5 + b3 * 0.5);

      // Subtle warm amber equatorial belt
      const eqBelt = Math.exp(-Math.pow((bandCoord + 0.14) * 7.5, 2));
      r = lerp(r, 204, eqBelt * 0.58);
      g = lerp(g, 136, eqBelt * 0.58);
      b = lerp(b, 82, eqBelt * 0.58);

      // Anticyclonic oval storm eye
      const stormDist = Math.hypot((u - 0.34) * 3.8, (dy + 0.24) * 8.5);
      const stormMask = smoothstep(0.42, 0.06, stormDist);
      r = lerp(r, 238, stormMask * 0.62);
      g = lerp(g, 184, stormMask * 0.62);
      b = lerp(b, 134, stormMask * 0.62);

      // Cool slate-teal polar hood
      r = lerp(r, 118, polar * 0.72);
      g = lerp(g, 146, polar * 0.72);
      b = lerp(b, 164, polar * 0.72);

      // Fine cloud turbulence modulation
      const cloudFine = (eddy - 0.5) * 26;
      const idx = (y * w + x) * 4;
      albedo[idx] = Math.round(clamp(r + cloudFine, 0, 255));
      albedo[idx + 1] = Math.round(clamp(g + cloudFine * 0.9, 0, 255));
      albedo[idx + 2] = Math.round(clamp(b + cloudFine * 0.8, 0, 255));
      albedo[idx + 3] = 255;

      mr[idx] = 255;
      mr[idx + 1] = Math.round(lerp(0.62, 0.78, eddy) * 255);
      mr[idx + 2] = 10;
      mr[idx + 3] = 255;

      heights[y * w + x] = b1 * 0.4 + eddy * 0.6;
    }
  }

  const normalRgba = buildNormalMapFromHeight(w, h, heights, 2.2, true);

  // Multi-band translucent planetary rings texture (1024x128: u = radial 0..1, v = azimuthal)
  const rw = 1024;
  const rh = 128;
  const ringRgba = new Uint8Array(rw * rh * 4);
  for (let y = 0; y < rh; y++) {
    const v = y / rh;
    const ang = v * Math.PI * 2;
    for (let x = 0; x < rw; x++) {
      const u = x / (rw - 1);
      // Fine concentric ringlets + Cassini Division (0.61..0.67) + Encke Gap (0.87..0.885)
      const ringlets =
        0.5 +
        0.24 * Math.sin(u * 190.0) +
        0.16 * Math.cos(u * 420.0 + 0.5) +
        0.1 * Math.sin(u * 820.0);
      const grain = fbm3(u * 65.0, Math.cos(ang) * 4.0, Math.sin(ang) * 4.0, 3, 1307);

      let density = 0;
      if (u < 0.16) {
        // C-Ring: sheer translucent inner gauze
        density = smoothstep(0.01, 0.07, u) * (0.22 + ringlets * 0.14);
      } else if (u < 0.61) {
        // B-Ring: dense luminous golden-ivory ice bands
        density = 0.64 + ringlets * 0.28 + grain * 0.08;
      } else if (u < 0.675) {
        // Cassini Division: crisp dark gap
        density = 0.04 + ringlets * 0.03;
      } else {
        // A-Ring with Encke gap
        const outerFade = 1 - smoothstep(0.92, 1.0, u);
        const encke = 1 - (smoothstep(0.865, 0.872, u) * (1 - smoothstep(0.882, 0.889, u))) * 0.88;
        density = (0.46 + ringlets * 0.24) * outerFade * encke;
      }

      const warmth = clamp(0.78 - u * 0.38 + ringlets * 0.22, 0, 1);
      const idx = (y * rw + x) * 4;
      ringRgba[idx] = Math.round(lerp(186, 240, warmth));
      ringRgba[idx + 1] = Math.round(lerp(194, 218, warmth));
      ringRgba[idx + 2] = Math.round(lerp(206, 174, warmth));
      ringRgba[idx + 3] = Math.round(clamp(density, 0, 0.94) * 255);
    }
  }

  const nodes: GlbNodeSpec[] = [
    {
      name: 'RingedPlanet_Body',
      geometry: createUvSphereGeometry(1.0, 64, 48, 0.92),
      material: {
        name: 'RingedPlanet_Body_PBR',
        metallicFactor: 1.0,
        roughnessFactor: 1.0,
        baseColorPng: encodeRgbaToPng(w, h, albedo),
        metallicRoughnessPng: encodeRgbaToPng(w, h, mr),
        normalPng: encodeRgbaToPng(w, h, normalRgba),
        normalScale: 0.45,
      },
    },
    {
      name: 'RingedPlanet_Rings',
      geometry: createPlanetaryRingGeometry(1.32, 2.52, 96, 4),
      material: {
        name: 'RingedPlanet_Rings_PBR',
        roughnessFactor: 0.72,
        metallicFactor: 0.05,
        alphaMode: 'BLEND',
        doubleSided: true,
        baseColorPng: encodeRgbaToPng(rw, rh, ringRgba),
      },
      rotationQuat: eulerToQuat(0.38, 0, -0.22),
    },
  ];

  return buildGlbBuffer('RingedPlanet_Root', nodes);
}

// =============================================================================
// 12. SPIRAL GALAXY (spiral_galaxy.glb) — Luminous Core + 4 Logarithmic Spiral Arms
// =============================================================================
function generateSpiralGalaxyGlb(): Buffer {
  const size = 1024;
  const discRgba = new Uint8Array(size * size * 4);
  const discEmissive = new Uint8Array(size * size * 4);
  const haloRgba = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = (x / size - 0.5) * 2;
      const py = (y / size - 0.5) * 2;
      const r = Math.hypot(px, py);
      const idx = (y * size + x) * 4;

      if (r >= 0.995) {
        discRgba[idx + 3] = 0;
        haloRgba[idx + 3] = 0;
        continue;
      }

      const ang = Math.atan2(py, px);
      const radialFalloff = Math.exp(-r * 2.55) * (1 - smoothstep(0.74, 0.99, r));

      // Bright white-gold galactic bulge & subtle central bar
      const barCoord = Math.hypot(px * 1.1, py * 2.1);
      const bulge = Math.exp(-r * r * 32.0) * 1.15 + Math.exp(-barCoord * barCoord * 18.0) * 0.42;

      // 2 primary grand-design spiral arms + 2 secondary interleaved arms
      const spiralTwist = Math.log(r + 0.055) * 3.85;
      const armPrimary = Math.pow(0.5 + 0.5 * Math.cos(2.0 * (ang - spiralTwist)), 3.2);
      const armSecondary = Math.pow(0.5 + 0.5 * Math.cos(2.0 * (ang - spiralTwist + Math.PI * 0.52)), 4.4) * 0.62;
      const arms = clamp(armPrimary + armSecondary, 0, 1);

      const cloudNoise = fbm3(px * 6.5, py * 6.5, 2.1, 5, 1511);
      const dustNoise = fbm3(px * 11.0 + 4.0, py * 11.0, 5.2, 4, 1553);
      const starKnots = smoothstep(0.68, 0.88, fbm3(px * 28.0, py * 28.0, 8.7, 3, 1597));
      const h2Pink = smoothstep(0.66, 0.84, fbm3(px * 14.0 - 3.0, py * 14.0 + 2.0, 1.4, 3, 1621)) * arms;

      const armDensity = (0.14 + arms * (0.45 + cloudNoise * 0.65)) * radialFalloff;
      // Subtle dark interstellar dust lane carving inner arm edges
      const dustCarve = 1.0 - smoothstep(0.58, 0.84, dustNoise) * 0.34 * (1 - bulge);

      const intensity = clamp(bulge + armDensity * dustCarve + starKnots * arms * radialFalloff * 0.7, 0, 1.35);

      // Color gradient: incandescent white-gold core -> pale gold inner -> sapphire-blue & violet outer arms
      const outerMix = smoothstep(0.14, 0.68, r);
      let cr = lerp(255, 110, outerMix);
      let cg = lerp(236, 162, outerMix);
      let cb = lerp(196, 255, outerMix);

      // Violet-magenta H-II star-forming nebulae along outer spiral arms
      cr = lerp(cr, 196, h2Pink * 0.45 * outerMix);
      cg = lerp(cg, 118, h2Pink * 0.45 * outerMix);
      cb = lerp(cb, 248, h2Pink * 0.45 * outerMix);

      // Bright blue-white star cluster knots
      cr = lerp(cr, 232, starKnots * 0.55);
      cg = lerp(cg, 242, starKnots * 0.55);
      cb = lerp(cb, 255, starKnots * 0.55);

      const alpha = clamp(bulge * 0.95 + armDensity * 1.15 + starKnots * arms * radialFalloff * 0.5, 0, 0.96);

      discRgba[idx] = Math.round(clamp(cr, 0, 255));
      discRgba[idx + 1] = Math.round(clamp(cg, 0, 255));
      discRgba[idx + 2] = Math.round(clamp(cb, 0, 255));
      discRgba[idx + 3] = Math.round(alpha * 255);

      const eScale = clamp(intensity * 0.88, 0, 1);
      discEmissive[idx] = Math.round(clamp(cr * eScale, 0, 255));
      discEmissive[idx + 1] = Math.round(clamp(cg * eScale, 0, 255));
      discEmissive[idx + 2] = Math.round(clamp(cb * eScale, 0, 255));
      discEmissive[idx + 3] = 255;

      // Soft outer blue-violet 3D halo disc
      const haloAlpha = Math.exp(-r * 3.1) * (1 - smoothstep(0.68, 0.98, r)) * (0.28 + cloudNoise * 0.25);
      haloRgba[idx] = Math.round(lerp(245, 128, outerMix));
      haloRgba[idx + 1] = Math.round(lerp(228, 146, outerMix));
      haloRgba[idx + 2] = Math.round(lerp(210, 242, outerMix));
      haloRgba[idx + 3] = Math.round(clamp(haloAlpha, 0, 0.48) * 255);
    }
  }

  const coreTexRgba = new Uint8Array(64 * 64 * 4);
  for (let i = 0; i < 64 * 64; i++) {
    coreTexRgba[i * 4] = 255;
    coreTexRgba[i * 4 + 1] = 242;
    coreTexRgba[i * 4 + 2] = 214;
    coreTexRgba[i * 4 + 3] = 215;
  }

  const nodes: GlbNodeSpec[] = [
    {
      name: 'Galaxy_Core',
      geometry: createUvSphereGeometry(0.28, 32, 24, 0.42),
      material: {
        name: 'Galaxy_Core_Emissive',
        roughnessFactor: 0.7,
        metallicFactor: 0.0,
        alphaMode: 'BLEND',
        baseColorPng: encodeRgbaToPng(64, 64, coreTexRgba),
        emissiveFactor: [1.0, 0.94, 0.82],
        emissiveStrength: 1.35,
      },
    },
    {
      name: 'Galaxy_Arms_Main',
      geometry: createPlanarDiscGeometry(2.35, 72, 18, 0.07),
      material: {
        name: 'Galaxy_Arms_PBR',
        roughnessFactor: 0.85,
        metallicFactor: 0.0,
        alphaMode: 'BLEND',
        doubleSided: true,
        baseColorPng: encodeRgbaToPng(size, size, discRgba),
        emissivePng: encodeRgbaToPng(size, size, discEmissive),
        emissiveFactor: [0.95, 0.95, 1.0],
        emissiveStrength: 1.25,
      },
    },
    {
      name: 'Galaxy_Arms_Halo',
      geometry: createPlanarDiscGeometry(2.45, 56, 12, -0.09),
      material: {
        name: 'Galaxy_Halo_PBR',
        roughnessFactor: 0.9,
        metallicFactor: 0.0,
        alphaMode: 'BLEND',
        doubleSided: true,
        baseColorPng: encodeRgbaToPng(size, size, haloRgba),
        emissiveFactor: [0.42, 0.52, 0.88],
      },
      rotationQuat: eulerToQuat(0.11, 0.65, -0.08),
    },
  ];

  return buildGlbBuffer('SpiralGalaxy_Root', nodes);
}

// =============================================================================
// COSMIC BACKGROUND TEXTURES (public/textures/nebula/ & public/textures/stars/)
// =============================================================================
function generateNebulaPng(
  size: number,
  seed: number,
  colInner: [number, number, number],
  colOuter: [number, number, number],
): Buffer {
  const rgba = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = (x / size - 0.5) * 2;
      const py = (y / size - 0.5) * 2;
      const r = Math.hypot(px, py);
      const idx = (y * size + x) * 4;
      if (r >= 1.0) {
        rgba[idx + 3] = 0;
        continue;
      }

      const warpX = (fbm3(px * 2.4, py * 2.4, 1.2, 3, seed) - 0.5) * 0.65;
      const warpY = (fbm3(px * 2.4 + 4.1, py * 2.4, 2.7, 3, seed + 17) - 0.5) * 0.65;
      const cloud = fbm3((px + warpX) * 3.4, (py + warpY) * 3.4, 0.5, 5, seed + 53);
      const filament = ridged3((px - warpX) * 4.2, (py + warpY) * 4.2, 1.8, 4, seed + 97);
      const falloff = Math.pow(1 - r, 1.85);
      const alpha = clamp((cloud * 0.65 + filament * 0.45 - 0.16) * falloff * 1.15, 0, 0.85);

      const mixT = clamp(r * 0.65 + (1 - filament) * 0.35, 0, 1);
      rgba[idx] = Math.round(lerp(colInner[0], colOuter[0], mixT));
      rgba[idx + 1] = Math.round(lerp(colInner[1], colOuter[1], mixT));
      rgba[idx + 2] = Math.round(lerp(colInner[2], colOuter[2], mixT));
      rgba[idx + 3] = Math.round(alpha * 255);
    }
  }
  return encodeRgbaToPng(size, size, rgba);
}

function generateStarSpritePng(size: number): Buffer {
  const rgba = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = (x / size - 0.5) * 2;
      const py = (y / size - 0.5) * 2;
      const r = Math.hypot(px, py);
      const idx = (y * size + x) * 4;
      if (r >= 1.0) {
        rgba[idx + 3] = 0;
        continue;
      }
      const core = Math.exp(-r * r * 18.0);
      const halo = Math.exp(-r * r * 4.5) * 0.38;
      const spikeX = Math.exp(-Math.abs(py) * 24.0) * Math.exp(-Math.abs(px) * 3.2) * 0.42;
      const spikeY = Math.exp(-Math.abs(px) * 24.0) * Math.exp(-Math.abs(py) * 3.2) * 0.42;
      const a = clamp(core + halo + spikeX + spikeY, 0, 1);
      rgba[idx] = 242;
      rgba[idx + 1] = 248;
      rgba[idx + 2] = 255;
      rgba[idx + 3] = Math.round(a * 255);
    }
  }
  return encodeRgbaToPng(size, size, rgba);
}

function generateDistantGalaxySilhouettePng(size: number): Buffer {
  const rgba = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = (x / size - 0.5) * 2;
      const py = (y / size - 0.5) * 2;
      // Tilted elliptical distant galaxy silhouette
      const ex = px * 0.85 + py * 0.35;
      const ey = (-px * 0.35 + py * 0.85) * 2.4;
      const r = Math.hypot(ex, ey);
      const idx = (y * size + x) * 4;
      if (r >= 1.0) {
        rgba[idx + 3] = 0;
        continue;
      }
      const ang = Math.atan2(ey, ex);
      const arm = 0.72 + 0.28 * Math.cos(2 * (ang - Math.log(r + 0.08) * 2.5));
      const core = Math.exp(-r * r * 18.0);
      const disc = Math.exp(-r * 3.2) * arm * 0.65;
      const a = clamp(core + disc, 0, 0.92);
      rgba[idx] = Math.round(lerp(245, 148, clamp(r, 0, 1)));
      rgba[idx + 1] = Math.round(lerp(236, 178, clamp(r, 0, 1)));
      rgba[idx + 2] = Math.round(lerp(220, 248, clamp(r, 0, 1)));
      rgba[idx + 3] = Math.round(a * 255);
    }
  }
  return encodeRgbaToPng(size, size, rgba);
}

// =============================================================================
// RUN BATCH 1 ASSET GENERATION
// =============================================================================
const rootDir = process.cwd();
const modelsDir = path.join(rootDir, 'public', 'models');
const nebulaDir = path.join(rootDir, 'public', 'textures', 'nebula');
const starsDir = path.join(rootDir, 'public', 'textures', 'stars');

fs.mkdirSync(modelsDir, { recursive: true });
fs.mkdirSync(nebulaDir, { recursive: true });
fs.mkdirSync(starsDir, { recursive: true });

const modelTasks: Array<[string, () => Buffer]> = [
  ['earth.glb', generateEarthGlb],
  ['sun.glb', generateSunGlb],
  ['ringed_planet.glb', generateRingedPlanetGlb],
  ['spiral_galaxy.glb', generateSpiralGalaxyGlb],
];

for (const [fileName, buildFn] of modelTasks) {
  const buf = buildFn();
  const outPath = path.join(modelsDir, fileName);
  fs.writeFileSync(outPath, buf);
  console.log(`Generated ${outPath} (${(buf.length / 1024).toFixed(1)} KB)`);
}

const textureTasks: Array<[string, Buffer]> = [
  [path.join(nebulaDir, 'deep_nebula_violet.png'), generateNebulaPng(512, 2101, [142, 108, 224], [38, 52, 128])],
  [path.join(nebulaDir, 'deep_nebula_cyan.png'), generateNebulaPng(512, 2207, [84, 186, 238], [26, 58, 122])],
  [path.join(nebulaDir, 'deep_nebula_gold.png'), generateNebulaPng(512, 2311, [222, 168, 112], [68, 72, 134])],
  [path.join(starsDir, 'star_glow_soft.png'), generateStarSpritePng(128)],
  [path.join(starsDir, 'distant_galaxy_silhouette.png'), generateDistantGalaxySilhouettePng(256)],
];

for (const [outPath, png] of textureTasks) {
  fs.writeFileSync(outPath, png);
  console.log(`Generated ${outPath} (${(png.length / 1024).toFixed(1)} KB)`);
}
