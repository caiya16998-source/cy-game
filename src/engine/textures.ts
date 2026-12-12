import * as THREE from 'three';

export interface PBRTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

// Deterministic pseudo-random generator for reproducible procedural surfaces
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

// Smooth 2D value noise + fBM for organic clouds, planets, and weathering
function createNoise2D(seed: number) {
  const rand = mulberry32(seed);
  const size = 64;
  const grid = new Float32Array(size * size);
  for (let i = 0; i < grid.length; i++) {
    grid[i] = rand();
  }

  const sample = (x: number, y: number): number => {
    const xi = ((Math.floor(x) % size) + size) % size;
    const yi = ((Math.floor(y) % size) + size) % size;
    const x1 = (xi + 1) % size;
    const y1 = (yi + 1) % size;
    const fx = x - Math.floor(x);
    const fy = y - Math.floor(y);
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);

    const a = grid[yi * size + xi];
    const b = grid[yi * size + x1];
    const c = grid[y1 * size + xi];
    const d = grid[y1 * size + x1];

    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };

  const fbm = (x: number, y: number, octaves = 5): number => {
    let val = 0;
    let amp = 0.5;
    let freq = 1;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      val += sample(x * freq, y * freq) * amp;
      norm += amp;
      amp *= 0.5;
      freq *= 2.02;
    }
    return val / norm;
  };

  return { sample, fbm };
}

function configureTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  anisotropy: number,
  wrap: THREE.Wrapping = THREE.RepeatWrapping,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = wrap;
  tex.wrapT = wrap;
  tex.anisotropy = Math.max(1, anisotropy);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * Matte dark graphite titanium armor texture set for the Ark Sub-ship.
 * Features precision beveled seams, subtle weathering, micro-fasteners, and brushed grain.
 */
export function createHullArmorTextures(maxAnisotropy: number): PBRTextureSet {
  const size = 1024;
  const albedoCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  albedoCanvas.width = bumpCanvas.width = roughCanvas.width = size;
  albedoCanvas.height = bumpCanvas.height = roughCanvas.height = size;

  const aCtx = albedoCanvas.getContext('2d')!;
  const bCtx = bumpCanvas.getContext('2d')!;
  const rCtx = roughCanvas.getContext('2d')!;

  const rand = mulberry32(4091);

  // Base matte graphite-grey tones
  aCtx.fillStyle = '#2d3139';
  aCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#888888';
  bCtx.fillRect(0, 0, size, size);

  // Roughness base (~0.56 => 143)
  rCtx.fillStyle = '#929292';
  rCtx.fillRect(0, 0, size, size);

  // Subtle brushed metal longitudinal micro-streaks
  for (let i = 0; i < 1800; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 30 + rand() * 140;
    const alpha = 0.02 + rand() * 0.04;
    const bright = rand() > 0.5 ? 210 : 20;
    aCtx.fillStyle = `rgba(${bright},${bright + 4},${bright + 10},${alpha})`;
    aCtx.fillRect(x, y, w, 1 + rand() * 1.5);
  }

  // Draw interlocking armored plate mosaic
  const rows = [0, 128, 288, 448, 608, 768, 912, 1024];
  for (let r = 0; r < rows.length - 1; r++) {
    const y = rows[r];
    const h = rows[r + 1] - y;
    let x = 0;
    while (x < size) {
      const w = Math.min(size - x, 96 + Math.floor(rand() * 4) * 64);
      const toneDelta = Math.floor((rand() - 0.5) * 16);
      const baseR = 44 + toneDelta;
      const baseG = 48 + toneDelta;
      const baseB = 56 + toneDelta;

      // Armor plate fill
      aCtx.fillStyle = `rgb(${baseR},${baseG},${baseB})`;
      aCtx.fillRect(x + 2, y + 2, w - 4, h - 4);

      // Subtle beveled top-left catch edge (worn titanium rim)
      aCtx.strokeStyle = 'rgba(130, 142, 160, 0.14)';
      aCtx.lineWidth = 1.5;
      aCtx.strokeRect(x + 3.5, y + 3.5, w - 7, h - 7);

      // Deep recessed seam channel
      aCtx.strokeStyle = '#14171c';
      aCtx.lineWidth = 3;
      aCtx.strokeRect(x + 1, y + 1, w - 2, h - 2);

      // Bump height per plate
      const bumpVal = 128 + Math.floor((rand() - 0.5) * 28);
      bCtx.fillStyle = `rgb(${bumpVal},${bumpVal},${bumpVal})`;
      bCtx.fillRect(x + 3, y + 3, w - 6, h - 6);
      bCtx.strokeStyle = '#242424';
      bCtx.lineWidth = 4;
      bCtx.strokeRect(x + 1, y + 1, w - 2, h - 2);

      // Roughness per plate (varied matte to satin metal)
      const roughVal = 128 + Math.floor((rand() - 0.5) * 44);
      rCtx.fillStyle = `rgb(${roughVal},${roughVal},${roughVal})`;
      rCtx.fillRect(x + 3, y + 3, w - 6, h - 6);
      // Worn metallic edges are slightly smoother
      rCtx.strokeStyle = '#5a5a5a';
      rCtx.lineWidth = 2;
      rCtx.strokeRect(x + 4, y + 4, w - 8, h - 8);
      // Seam interior is rough dark shadow
      rCtx.strokeStyle = '#d8d8d8';
      rCtx.lineWidth = 3;
      rCtx.strokeRect(x + 1, y + 1, w - 2, h - 2);

      // Occasional recessed inspection louver or mechanical seam detail
      if (w >= 140 && h >= 110 && rand() > 0.55) {
        const ix = x + 16;
        const iy = y + 16;
        const iw = Math.min(w - 32, 68);
        const ih = Math.min(h - 32, 36);
        aCtx.fillStyle = '#1e2128';
        aCtx.fillRect(ix, iy, iw, ih);
        bCtx.fillStyle = '#484848';
        bCtx.fillRect(ix, iy, iw, ih);
        for (let s = 5; s < ih - 4; s += 6) {
          aCtx.fillStyle = '#12151a';
          aCtx.fillRect(ix + 4, iy + s, iw - 8, 2);
          bCtx.fillStyle = '#202020';
          bCtx.fillRect(ix + 4, iy + s, iw - 8, 2);
        }
      }

      // Corner micro-fasteners (subtle rivets)
      const pad = 10;
      const corners = [
        [x + pad, y + pad],
        [x + w - pad, y + pad],
        [x + pad, y + h - pad],
        [x + w - pad, y + h - pad],
      ];
      for (const [cx, cy] of corners) {
        aCtx.fillStyle = '#1a1d24';
        aCtx.beginPath();
        aCtx.arc(cx, cy, 2, 0, Math.PI * 2);
        aCtx.fill();
        bCtx.fillStyle = '#383838';
        bCtx.beginPath();
        bCtx.arc(cx, cy, 2.2, 0, Math.PI * 2);
        bCtx.fill();
      }

      x += w;
    }
  }

  // Subtle localized space-dust abrasion scuffs
  for (let i = 0; i < 65; i++) {
    const sx = rand() * size;
    const sy = rand() * size;
    const sr = 18 + rand() * 55;
    const g = aCtx.createRadialGradient(sx, sy, 2, sx, sy, sr);
    g.addColorStop(0, 'rgba(95, 105, 120, 0.06)');
    g.addColorStop(1, 'rgba(95, 105, 120, 0)');
    aCtx.fillStyle = g;
    aCtx.fillRect(sx - sr, sy - sr, sr * 2, sr * 2);
  }

  return {
    map: configureTexture(albedoCanvas, true, maxAnisotropy),
    bumpMap: configureTexture(bumpCanvas, false, maxAnisotropy),
    roughnessMap: configureTexture(roughCanvas, false, maxAnisotropy),
  };
}

/**
 * Dense cyclopean black monolith mechanical plating for the 27-cube Ark Mothership.
 * Zero lights, zero logos — pure ancient alien-industrial matte charcoal geometry.
 */
export function createMothershipBlockTextures(maxAnisotropy: number): PBRTextureSet {
  const size = 1024;
  const albedoCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  albedoCanvas.width = bumpCanvas.width = roughCanvas.width = size;
  albedoCanvas.height = bumpCanvas.height = roughCanvas.height = size;

  const aCtx = albedoCanvas.getContext('2d')!;
  const bCtx = bumpCanvas.getContext('2d')!;
  const rCtx = roughCanvas.getContext('2d')!;

  const rand = mulberry32(8821);

  aCtx.fillStyle = '#15181f';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#707070';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#b4b4b4';
  rCtx.fillRect(0, 0, size, size);

  // Outer colossal frame border
  aCtx.strokeStyle = '#0a0c10';
  aCtx.lineWidth = 28;
  aCtx.strokeRect(14, 14, size - 28, size - 28);
  bCtx.strokeStyle = '#181818';
  bCtx.lineWidth = 28;
  bCtx.strokeRect(14, 14, size - 28, size - 28);

  // Recursive subdivision into monumental mechanical megastructure sectors
  const subdivide = (x: number, y: number, w: number, h: number, depth: number) => {
    if (depth <= 0 || (w < 90 && h < 90)) {
      const shade = 20 + Math.floor(rand() * 18);
      aCtx.fillStyle = `rgb(${shade},${shade + 2},${shade + 5})`;
      aCtx.fillRect(x + 3, y + 3, w - 6, h - 6);

      // Razor bevel catch highlight on upper-left edge so starlight reads the megastructure
      aCtx.strokeStyle = 'rgba(120, 134, 156, 0.11)';
      aCtx.lineWidth = 1.5;
      aCtx.strokeRect(x + 4, y + 4, w - 8, h - 8);

      // Deep trench seam
      aCtx.strokeStyle = '#090b0f';
      aCtx.lineWidth = 4;
      aCtx.strokeRect(x + 1, y + 1, w - 2, h - 2);

      // Bump elevation
      const bHeight = 85 + Math.floor(rand() * 115);
      bCtx.fillStyle = `rgb(${bHeight},${bHeight},${bHeight})`;
      bCtx.fillRect(x + 4, y + 4, w - 8, h - 8);
      bCtx.strokeStyle = '#141414';
      bCtx.lineWidth = 5;
      bCtx.strokeRect(x + 1, y + 1, w - 2, h - 2);

      // Matte charcoal roughness variation
      const rVal = 148 + Math.floor(rand() * 68);
      rCtx.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
      rCtx.fillRect(x + 4, y + 4, w - 8, h - 8);

      // Add dense linear radiator ribs inside selected bays
      if (w > 64 && h > 64 && rand() > 0.42) {
        const horizontal = w > h;
        const step = 8;
        aCtx.fillStyle = '#0c0e13';
        bCtx.fillStyle = '#252525';
        if (horizontal) {
          for (let rx = x + 12; rx < x + w - 12; rx += step) {
            aCtx.fillRect(rx, y + 12, 3, h - 24);
            bCtx.fillRect(rx, y + 12, 3, h - 24);
          }
        } else {
          for (let ry = y + 12; ry < y + h - 12; ry += step) {
            aCtx.fillRect(x + 12, ry, w - 24, 3);
            bCtx.fillRect(x + 12, ry, w - 24, 3);
          }
        }
      }
      return;
    }

    const splitVert = w > h ? true : h > w ? false : rand() > 0.5;
    const ratio = 0.35 + rand() * 0.3;
    if (splitVert) {
      const split = Math.floor(w * ratio);
      subdivide(x, y, split, h, depth - 1);
      subdivide(x + split, y, w - split, h, depth - 1);
    } else {
      const split = Math.floor(h * ratio);
      subdivide(x, y, w, split, depth - 1);
      subdivide(x, y + split, w, h - split, depth - 1);
    }
  };

  subdivide(32, 32, size - 64, size - 64, 5);

  // Deep orthogonal megastructure expansion trenches across center
  const drawTrench = (x: number, y: number, w: number, h: number) => {
    aCtx.fillStyle = '#080a0e';
    aCtx.fillRect(x, y, w, h);
    bCtx.fillStyle = '#0d0d0d';
    bCtx.fillRect(x, y, w, h);
    rCtx.fillStyle = '#e6e6e6';
    rCtx.fillRect(x, y, w, h);
  };
  drawTrench(size * 0.5 - 8, 28, 16, size - 56);
  drawTrench(28, size * 0.5 - 8, size - 56, 16);

  return {
    map: configureTexture(albedoCanvas, true, maxAnisotropy),
    bumpMap: configureTexture(bumpCanvas, false, maxAnisotropy),
    roughnessMap: configureTexture(roughCanvas, false, maxAnisotropy),
  };
}

/**
 * Generates volumetric wispy deep-space nebula cloud textures using domain-warped fBM.
 * Variant 0: Deep Prussian/Abyssal Blue; Variant 1: Muted Astral Slate-Violet; Variant 2: Cold Silver-Blue Mist.
 */
export function createNebulaCloudTexture(variant: 0 | 1 | 2): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const imgData = ctx.createImageData(size, size);
  const data = imgData.data;

  const noiseA = createNoise2D(1301 + variant * 97);
  const noiseB = createNoise2D(2719 + variant * 131);

  const palettes: Array<[[number, number, number], [number, number, number]]> = [
    // 0: Deep cosmic sapphire & slate indigo
    [
      [14, 34, 72],
      [62, 108, 168],
    ],
    // 1: Muted dust-violet & cold plum-grey
    [
      [34, 28, 62],
      [94, 86, 134],
    ],
    // 2: Pale cold astral mist & ice blue
    [
      [28, 52, 86],
      [118, 152, 194],
    ],
  ];
  const [darkCol, lightCol] = palettes[variant];

  const half = size * 0.5;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (x - half) / half;
      const ny = (y - half) / half;
      const dist = Math.sqrt(nx * nx + ny * ny);
      if (dist >= 1.0) continue;

      // Soft non-linear radial vignette with asymmetric wobble
      const u = (x / size) * 4.2;
      const v = (y / size) * 4.2;
      const warpX = noiseA.fbm(u + 1.3, v + 2.7, 4) - 0.5;
      const warpY = noiseB.fbm(u + 4.1, v + 0.9, 4) - 0.5;

      const cloud = noiseA.fbm(u + warpX * 1.65, v + warpY * 1.65, 5);
      const filament = noiseB.fbm(u * 1.8 - warpY * 1.2, v * 1.8 + warpX * 1.2, 4);

      const radialFalloff = Math.pow(Math.max(0, 1 - dist), 2.15);
      const density = Math.max(0, (cloud * 0.68 + filament * 0.32 - 0.24) * 1.85) * radialFalloff;
      const alpha = Math.min(1, density * 1.15);

      if (alpha <= 0.004) continue;

      const mix = Math.min(1, Math.max(0, (filament - 0.25) * 1.55));
      const r = darkCol[0] + (lightCol[0] - darkCol[0]) * mix;
      const g = darkCol[1] + (lightCol[1] - darkCol[1]) * mix;
      const b = darkCol[2] + (lightCol[2] - darkCol[2]) * mix;

      const idx = (y * size + x) * 4;
      data[idx] = Math.round(r);
      data[idx + 1] = Math.round(g);
      data[idx + 2] = Math.round(b);
      data[idx + 3] = Math.round(alpha * 255);
    }
  }

  ctx.putImageData(imgData, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates high-resolution equirectangular textures for the giant cold ringed planet.
 */
export function createPlanetTextures(maxAnisotropy: number): PBRTextureSet {
  const width = 1024;
  const height = 512;
  const aCanvas = document.createElement('canvas');
  const bCanvas = document.createElement('canvas');
  const rCanvas = document.createElement('canvas');
  aCanvas.width = bCanvas.width = rCanvas.width = width;
  aCanvas.height = bCanvas.height = rCanvas.height = height;

  const aCtx = aCanvas.getContext('2d')!;
  const bCtx = bCanvas.getContext('2d')!;
  const rCtx = rCanvas.getContext('2d')!;

  const aImg = aCtx.createImageData(width, height);
  const bImg = bCtx.createImageData(width, height);
  const rImg = rCtx.createImageData(width, height);

  const n1 = createNoise2D(5501);
  const n2 = createNoise2D(9917);

  for (let y = 0; y < height; y++) {
    const v = y / height;
    const lat = (v - 0.5) * Math.PI; // -pi/2 to pi/2
    const polarFactor = Math.abs(Math.sin(lat));

    for (let x = 0; x < width; x++) {
      const u = x / width;
      // Seamless horizontal wrapping via cylindrical coordinates
      const angle = u * Math.PI * 2;
      const cx = Math.cos(angle) * 2.2 + 4.0;
      const cy = Math.sin(angle) * 2.2 + 4.0;

      const swirl = n1.fbm(cx * 0.9, v * 7.5 + n2.fbm(cx, cy + v * 4, 3) * 0.45, 5);
      const bandCoord = v * 14.0 + (swirl - 0.5) * 1.45;
      const bandWave = Math.sin(bandCoord * Math.PI) * 0.5 + 0.5;
      const fineStreaks = n2.fbm(cx * 1.8 + cy * 0.6, v * 18.0 + swirl * 0.8, 4);

      // Subtle atmospheric storm vortex near southern mid-latitude
      const stormDu = Math.sin((u - 0.34) * Math.PI);
      const stormDv = (v - 0.61) * 4.5;
      const stormDist = Math.sqrt(stormDu * stormDu * 10 + stormDv * stormDv);
      const storm = Math.exp(-stormDist * stormDist * 3.8);

      // Muted cinematic ice-giant / slate-gas-giant palette
      // Dark Prussian storm troughs -> cold steel-blue bands -> pale silver-slate cloud tops
      const t = Math.min(
        1,
        Math.max(0, bandWave * 0.52 + fineStreaks * 0.38 + storm * 0.28 - polarFactor * 0.22),
      );

      const r = 24 + t * 88 + storm * 24;
      const g = 34 + t * 104 + storm * 28;
      const b = 52 + t * 124 + storm * 34;

      const idx = (y * width + x) * 4;
      aImg.data[idx] = Math.min(255, Math.round(r));
      aImg.data[idx + 1] = Math.min(255, Math.round(g));
      aImg.data[idx + 2] = Math.min(255, Math.round(b));
      aImg.data[idx + 3] = 255;

      const bump = Math.min(255, Math.max(0, Math.round(90 + t * 110 + fineStreaks * 35)));
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bump;
      bImg.data[idx + 3] = 255;

      const rough = Math.min(255, Math.max(150, Math.round(235 - t * 55)));
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rough;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return {
    map: configureTexture(aCanvas, true, maxAnisotropy, THREE.RepeatWrapping),
    bumpMap: configureTexture(bCanvas, false, maxAnisotropy, THREE.RepeatWrapping),
    roughnessMap: configureTexture(rCanvas, false, maxAnisotropy, THREE.RepeatWrapping),
  };
}

/**
 * Generates radial planetary ring density/albedo texture with realistic Cassini divisions.
 */
export function createRingTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const width = 1024;
  const height = 32;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const rand = mulberry32(3197);

  for (let x = 0; x < width; x++) {
    const t = x / (width - 1); // 0 = inner edge, 1 = outer edge

    // Soft inner/outer edge fade
    const innerFade = THREE.MathUtils.smoothstep(t, 0.0, 0.09);
    const outerFade = 1.0 - THREE.MathUtils.smoothstep(t, 0.88, 1.0);

    // Major divisions (Cassini & Encke style dark gaps)
    const cassiniGap =
      1.0 - 0.92 * Math.exp(-Math.pow((t - 0.56) / 0.032, 2));
    const innerGap =
      1.0 - 0.72 * Math.exp(-Math.pow((t - 0.24) / 0.014, 2));
    const outerGap =
      1.0 - 0.85 * Math.exp(-Math.pow((t - 0.79) / 0.011, 2));

    // Fine concentric ice/dust ringlets
    const ringlet =
      0.55 +
      0.22 * Math.sin(t * 170) +
      0.14 * Math.sin(t * 430 + 1.2) +
      0.09 * Math.sin(t * 890) +
      (rand() - 0.5) * 0.06;

    const alpha = Math.max(
      0,
      Math.min(0.88, innerFade * outerFade * cassiniGap * innerGap * outerGap * ringlet * 0.85),
    );

    const tint = 0.72 + 0.28 * Math.sin(t * 28 + 0.4);
    const r = Math.round((115 + 45 * tint) * (0.85 + 0.15 * t));
    const g = Math.round((128 + 48 * tint) * (0.88 + 0.12 * t));
    const b = Math.round((152 + 52 * tint) * (0.92 + 0.08 * t));

    ctx.fillStyle = `rgba(${r},${g},${b},${alpha.toFixed(4)})`;
    ctx.fillRect(x, 0, 1, height);
  }

  return configureTexture(canvas, true, maxAnisotropy, THREE.ClampToEdgeWrapping);
}

/**
 * Dark fractured carbonaceous silicate asteroid texture set.
 */
export function createAsteroidTextures(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 512;
  const aCanvas = document.createElement('canvas');
  const bCanvas = document.createElement('canvas');
  aCanvas.width = bCanvas.width = size;
  aCanvas.height = bCanvas.height = size;
  const aCtx = aCanvas.getContext('2d')!;
  const bCtx = bCanvas.getContext('2d')!;
  const n = createNoise2D(7103);
  const rand = mulberry32(7109);

  const aImg = aCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const f = n.fbm((x / size) * 7, (y / size) * 7, 5);
      const strata = n.fbm((x / size) * 14, (y / size) * 4, 3);
      const val = f * 0.7 + strata * 0.3;
      const idx = (y * size + x) * 4;
      const c = Math.round(34 + val * 58);
      aImg.data[idx] = c;
      aImg.data[idx + 1] = c + 2;
      aImg.data[idx + 2] = c + 6;
      aImg.data[idx + 3] = 255;

      const b = Math.round(40 + val * 185);
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = b;
      bImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  // Subtle impact craters
  for (let i = 0; i < 42; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const cr = 6 + rand() * 24;
    const grad = bCtx.createRadialGradient(cx, cy, cr * 0.15, cx, cy, cr);
    grad.addColorStop(0, 'rgba(18,18,18,0.65)');
    grad.addColorStop(0.75, 'rgba(30,30,30,0.45)');
    grad.addColorStop(0.9, 'rgba(215,215,215,0.4)');
    grad.addColorStop(1, 'rgba(128,128,128,0)');
    bCtx.fillStyle = grad;
    bCtx.beginPath();
    bCtx.arc(cx, cy, cr, 0, Math.PI * 2);
    bCtx.fill();
  }

  return {
    map: configureTexture(aCanvas, true, maxAnisotropy),
    bumpMap: configureTexture(bCanvas, false, maxAnisotropy),
  };
}

/**
 * Soft optical pinpoint sprite for multi-depth starfield & cosmic dust.
 */
export function createStarSpriteTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size * 0.5;
  const g = ctx.createRadialGradient(half, half, 0, half, half, half);
  g.addColorStop(0, 'rgba(255, 255, 255, 1.0)');
  g.addColorStop(0.16, 'rgba(235, 245, 255, 0.88)');
  g.addColorStop(0.42, 'rgba(180, 210, 255, 0.24)');
  g.addColorStop(1, 'rgba(120, 160, 220, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface EarthTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  cloudsMap: THREE.CanvasTexture;
  nightLightsMap: THREE.CanvasTexture;
}

/**
 * Generates high-resolution equirectangular textures for Earth (Blue Marble):
 * - Realistic deep cerulean oceans, green/ochre/alpine continents, polar ice caps
 * - Separate ocean-vs-land roughness map (oceans catch sunlight glint, land stays matte)
 * - Swirling multi-layer atmospheric cloud deck texture with cyclone eddies
 * - Delicate warm golden night-side city light clusters along coastal continents
 */
export function createEarthTextures(maxAnisotropy: number): EarthTextureSet {
  const width = 1024;
  const height = 512;

  const albedoCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  const cloudCanvas = document.createElement('canvas');
  const nightCanvas = document.createElement('canvas');

  albedoCanvas.width = bumpCanvas.width = roughCanvas.width = cloudCanvas.width = nightCanvas.width = width;
  albedoCanvas.height = bumpCanvas.height = roughCanvas.height = cloudCanvas.height = nightCanvas.height = height;

  const aCtx = albedoCanvas.getContext('2d')!;
  const bCtx = bumpCanvas.getContext('2d')!;
  const rCtx = roughCanvas.getContext('2d')!;
  const cCtx = cloudCanvas.getContext('2d')!;
  const nCtx = nightCanvas.getContext('2d')!;

  const aImg = aCtx.createImageData(width, height);
  const bImg = bCtx.createImageData(width, height);
  const rImg = rCtx.createImageData(width, height);
  const cImg = cCtx.createImageData(width, height);
  const nImg = nCtx.createImageData(width, height);

  const contNoise = createNoise2D(1777);
  const detailNoise = createNoise2D(3329);
  const cloudNoiseA = createNoise2D(4889);
  const cloudNoiseB = createNoise2D(6421);
  const cityNoise = createNoise2D(8117);

  // Macro continental anchors (approximate Americas / Eurasia / Africa / Australia distribution)
  // so Earth feels immediately recognizable as humanity's blue homeworld from orbit
  const landBlobs: Array<[number, number, number, number, number]> = [
    // [uCenter, vCenter, uRadius, vRadius, weight]
    [0.24, 0.30, 0.14, 0.14, 0.34], // North America
    [0.31, 0.62, 0.08, 0.17, 0.32], // South America
    [0.54, 0.54, 0.10, 0.18, 0.33], // Africa
    [0.57, 0.28, 0.14, 0.11, 0.32], // Europe / West Asia
    [0.74, 0.32, 0.15, 0.13, 0.34], // East Asia
    [0.82, 0.68, 0.07, 0.08, 0.28], // Australia
    [0.38, 0.16, 0.06, 0.06, 0.26], // Greenland
  ];

  for (let y = 0; y < height; y++) {
    const v = y / height;
    const lat = (v - 0.5) * Math.PI;
    const absLat = Math.abs(v - 0.5) * 2; // 0 equator -> 1 pole

    for (let x = 0; x < width; x++) {
      const u = x / width;
      const lon = u * Math.PI * 2;

      // Seamless spherical 3D projection coordinates
      const sx = Math.cos(lat) * Math.cos(lon);
      const sy = Math.sin(lat);
      const sz = Math.cos(lat) * Math.sin(lon);

      const nBase = contNoise.fbm(sx * 2.1 + 5.2, sy * 2.1 + sz * 1.4 + 3.1, 5);
      const nFine = detailNoise.fbm(sx * 5.8 + sz * 3.1 + 1.7, sy * 5.8 + 4.3, 4);

      let blobBoost = 0;
      for (const [bu, bv, ru, rv, w] of landBlobs) {
        let du = Math.abs(u - bu);
        if (du > 0.5) du = 1 - du;
        const dv = v - bv;
        const d2 = (du * du) / (ru * ru) + (dv * dv) / (rv * rv);
        if (d2 < 2.2) {
          blobBoost += Math.exp(-d2 * 1.35) * w;
        }
      }

      const elevation = nBase * 0.68 + nFine * 0.22 + blobBoost - 0.49;
      const polarIce = absLat + (nFine - 0.5) * 0.14 > 0.84;

      const idx = (y * width + x) * 4;

      if (polarIce) {
        // Crisp polar ice sheet
        aImg.data[idx] = 228;
        aImg.data[idx + 1] = 236;
        aImg.data[idx + 2] = 244;
        aImg.data[idx + 3] = 255;

        bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = 175;
        bImg.data[idx + 3] = 255;

        rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = 178;
        rImg.data[idx + 3] = 255;
      } else if (elevation <= 0) {
        // Deep oceanic waters with turquoise coastal shelf shallows
        const depth = Math.min(1, Math.max(0, -elevation * 4.2));
        const shelf = Math.exp(-depth * 4.8);
        const r = 10 + shelf * 28 + (1 - depth) * 14;
        const g = 42 + shelf * 78 + (1 - depth) * 32;
        const b = 96 + shelf * 72 + (1 - depth) * 44;

        aImg.data[idx] = Math.min(255, Math.round(r));
        aImg.data[idx + 1] = Math.min(255, Math.round(g));
        aImg.data[idx + 2] = Math.min(255, Math.round(b));
        aImg.data[idx + 3] = 255;

        bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = 95;
        bImg.data[idx + 3] = 255;

        // Smooth specular ocean roughness (~0.32 => 82)
        rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = 84;
        rImg.data[idx + 3] = 255;
      } else {
        // Continental landmass: lush forests, arid subtropical belts, and alpine ridges
        const hNorm = Math.min(1, elevation * 3.4);
        const aridity = Math.max(
          0,
          Math.exp(-Math.pow((absLat - 0.34) / 0.18, 2)) * (0.45 + nFine * 0.75) - 0.35,
        );
        const mountain = THREE.MathUtils.smoothstep(hNorm, 0.56, 0.95);

        // Forest green -> desert ochre -> rocky alpine grey/snow
        let r = 48 + (1 - hNorm) * 26 + aridity * 118 + mountain * 72;
        let g = 92 + (1 - hNorm) * 30 + aridity * 76 + mountain * 52;
        let b = 44 + (1 - hNorm) * 14 + aridity * 36 + mountain * 68;

        if (hNorm > 0.85) {
          const snow = (hNorm - 0.85) / 0.15;
          r = r + (225 - r) * snow;
          g = g + (230 - g) * snow;
          b = b + (236 - b) * snow;
        }

        aImg.data[idx] = Math.min(255, Math.round(r));
        aImg.data[idx + 1] = Math.min(255, Math.round(g));
        aImg.data[idx + 2] = Math.min(255, Math.round(b));
        aImg.data[idx + 3] = 255;

        const bump = Math.min(255, Math.round(126 + hNorm * 124));
        bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bump;
        bImg.data[idx + 3] = 255;

        // Matte continental terrain roughness (~0.84 => 214)
        rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = 216;
        rImg.data[idx + 3] = 255;

        // Warm golden night-side coastal & temperate metropolitan lights
        if (absLat < 0.68 && hNorm < 0.42) {
          const urban = cityNoise.fbm(sx * 16.0 + 3.0, sy * 16.0 + sz * 12.0, 4);
          const spark = cityNoise.sample(sx * 48.0 + 9.0, sy * 48.0 + sz * 48.0);
          if (urban > 0.62 && spark > 0.68) {
            const lum = Math.min(1, (urban - 0.62) * 3.8 * spark);
            nImg.data[idx] = Math.round(255 * lum);
            nImg.data[idx + 1] = Math.round(206 * lum);
            nImg.data[idx + 2] = Math.round(132 * lum);
            nImg.data[idx + 3] = 255;
          }
        }
      }

      // Swirling white atmospheric clouds with trade-wind distortion
      const warp = cloudNoiseB.fbm(sx * 2.8 + 2.4, sy * 3.2 + sz * 2.4, 4) - 0.5;
      const cloudVal = cloudNoiseA.fbm(
        sx * 3.6 + warp * 1.9 + 6.1,
        sy * 4.4 + sz * 3.1 + warp * 1.6,
        5,
      );
      const bandBias = 0.05 * Math.sin(absLat * Math.PI * 3.0);
      const cloudAlpha = THREE.MathUtils.smoothstep(cloudVal + bandBias, 0.49, 0.77);

      cImg.data[idx] = 244;
      cImg.data[idx + 1] = 248;
      cImg.data[idx + 2] = 255;
      cImg.data[idx + 3] = Math.round(cloudAlpha * 238);
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  cCtx.putImageData(cImg, 0, 0);
  nCtx.putImageData(nImg, 0, 0);

  return {
    map: configureTexture(albedoCanvas, true, maxAnisotropy, THREE.RepeatWrapping),
    bumpMap: configureTexture(bumpCanvas, false, maxAnisotropy, THREE.RepeatWrapping),
    roughnessMap: configureTexture(roughCanvas, false, maxAnisotropy, THREE.RepeatWrapping),
    cloudsMap: configureTexture(cloudCanvas, true, maxAnisotropy, THREE.RepeatWrapping),
    nightLightsMap: configureTexture(nightCanvas, true, maxAnisotropy, THREE.RepeatWrapping),
  };
}
