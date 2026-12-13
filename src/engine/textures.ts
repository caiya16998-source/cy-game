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

// Fast power-of-2 bitmask 2D value noise + fBM (zero modulo/division in inner loop)
function createNoise2D(seed: number) {
  const rand = mulberry32(seed);
  const size = 64;
  const mask = 63;
  const grid = new Float32Array(size * size);
  for (let i = 0; i < grid.length; i++) {
    grid[i] = rand();
  }

  const sample = (x: number, y: number): number => {
    const fxFloor = Math.floor(x);
    const fyFloor = Math.floor(y);
    const xi = fxFloor & mask;
    const yi = fyFloor & mask;
    const x1 = (xi + 1) & mask;
    const y1 = (yi + 1) & mask;
    const fx = x - fxFloor;
    const fy = y - fyFloor;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);

    const row0 = yi << 6;
    const row1 = y1 << 6;
    const a = grid[row0 + xi];
    const b = grid[row0 + x1];
    const c = grid[row1 + xi];
    const d = grid[row1 + x1];

    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };

  const fbm = (x: number, y: number, octaves = 4): number => {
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
  for (let i = 0; i < 1200; i++) {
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

      aCtx.fillStyle = `rgb(${baseR},${baseG},${baseB})`;
      aCtx.fillRect(x + 2, y + 2, w - 4, h - 4);

      aCtx.strokeStyle = 'rgba(130, 142, 160, 0.14)';
      aCtx.lineWidth = 1.5;
      aCtx.strokeRect(x + 3.5, y + 3.5, w - 7, h - 7);

      aCtx.strokeStyle = '#14171c';
      aCtx.lineWidth = 3;
      aCtx.strokeRect(x + 1, y + 1, w - 2, h - 2);

      const bumpVal = 128 + Math.floor((rand() - 0.5) * 28);
      bCtx.fillStyle = `rgb(${bumpVal},${bumpVal},${bumpVal})`;
      bCtx.fillRect(x + 3, y + 3, w - 6, h - 6);
      bCtx.strokeStyle = '#242424';
      bCtx.lineWidth = 4;
      bCtx.strokeRect(x + 1, y + 1, w - 2, h - 2);

      const roughVal = 128 + Math.floor((rand() - 0.5) * 44);
      rCtx.fillStyle = `rgb(${roughVal},${roughVal},${roughVal})`;
      rCtx.fillRect(x + 3, y + 3, w - 6, h - 6);
      rCtx.strokeStyle = '#5a5a5a';
      rCtx.lineWidth = 2;
      rCtx.strokeRect(x + 4, y + 4, w - 8, h - 8);
      rCtx.strokeStyle = '#d8d8d8';
      rCtx.lineWidth = 3;
      rCtx.strokeRect(x + 1, y + 1, w - 2, h - 2);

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

  for (let i = 0; i < 48; i++) {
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
 * Lazily constructed when Realm B ('destination') is prepared.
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

  aCtx.strokeStyle = '#0a0c10';
  aCtx.lineWidth = 28;
  aCtx.strokeRect(14, 14, size - 28, size - 28);
  bCtx.strokeStyle = '#181818';
  bCtx.lineWidth = 28;
  bCtx.strokeRect(14, 14, size - 28, size - 28);

  const subdivide = (x: number, y: number, w: number, h: number, depth: number) => {
    if (depth <= 0 || (w < 90 && h < 90)) {
      const shade = 20 + Math.floor(rand() * 18);
      aCtx.fillStyle = `rgb(${shade},${shade + 2},${shade + 5})`;
      aCtx.fillRect(x + 3, y + 3, w - 6, h - 6);

      aCtx.strokeStyle = 'rgba(120, 134, 156, 0.11)';
      aCtx.lineWidth = 1.5;
      aCtx.strokeRect(x + 4, y + 4, w - 8, h - 8);

      aCtx.strokeStyle = '#090b0f';
      aCtx.lineWidth = 4;
      aCtx.strokeRect(x + 1, y + 1, w - 2, h - 2);

      const bHeight = 85 + Math.floor(rand() * 115);
      bCtx.fillStyle = `rgb(${bHeight},${bHeight},${bHeight})`;
      bCtx.fillRect(x + 4, y + 4, w - 8, h - 8);
      bCtx.strokeStyle = '#141414';
      bCtx.lineWidth = 5;
      bCtx.strokeRect(x + 1, y + 1, w - 2, h - 2);

      const rVal = 148 + Math.floor(rand() * 68);
      rCtx.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
      rCtx.fillRect(x + 4, y + 4, w - 8, h - 8);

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
 * Generates volumetric wispy deep-space nebula cloud textures using fast domain-warped fBM.
 * 256×256 bilinear-filtered soft clouds give 4× faster startup with identical visual smoothness.
 */
export function createNebulaCloudTexture(variant: 0 | 1 | 2): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const imgData = ctx.createImageData(size, size);
  const data = imgData.data;

  const noiseA = createNoise2D(1301 + variant * 97);
  const noiseB = createNoise2D(2719 + variant * 131);

  const palettes: Array<[[number, number, number], [number, number, number]]> = [
    [
      [14, 34, 72],
      [62, 108, 168],
    ],
    [
      [34, 28, 62],
      [94, 86, 134],
    ],
    [
      [28, 52, 86],
      [118, 152, 194],
    ],
  ];
  const [darkCol, lightCol] = palettes[variant];

  const half = size * 0.5;
  const invHalf = 1 / half;
  const scaleUV = 4.2 / size;

  for (let y = 0; y < size; y++) {
    const ny = (y - half) * invHalf;
    const nySq = ny * ny;
    const v = y * scaleUV;
    const rowOff = y * size;
    for (let x = 0; x < size; x++) {
      const nx = (x - half) * invHalf;
      const distSq = nx * nx + nySq;
      if (distSq >= 1.0) continue;

      const dist = Math.sqrt(distSq);
      const u = x * scaleUV;
      const warpX = noiseA.fbm(u + 1.3, v + 2.7, 3) - 0.5;
      const warpY = noiseB.fbm(u + 4.1, v + 0.9, 3) - 0.5;

      const cloud = noiseA.fbm(u + warpX * 1.65, v + warpY * 1.65, 4);
      const filament = noiseB.fbm(u * 1.8 - warpY * 1.2, v * 1.8 + warpX * 1.2, 3);

      const radialFalloff = Math.pow(1 - dist, 2.15);
      const density = (cloud * 0.68 + filament * 0.32 - 0.24) * 1.85 * radialFalloff;
      if (density <= 0.0035) continue;

      const alpha = density > 0.87 ? 1 : density * 1.15;
      const mix = Math.min(1, Math.max(0, (filament - 0.25) * 1.55));
      const idx = (rowOff + x) * 4;
      data[idx] = (darkCol[0] + (lightCol[0] - darkCol[0]) * mix) | 0;
      data[idx + 1] = (darkCol[1] + (lightCol[1] - darkCol[1]) * mix) | 0;
      data[idx + 2] = (darkCol[2] + (lightCol[2] - darkCol[2]) * mix) | 0;
      data[idx + 3] = (alpha * 255) | 0;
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
 * Dark fractured carbonaceous silicate asteroid texture set (256×256 for fast startup).
 */
export function createAsteroidTextures(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 256;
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
  const aData = aImg.data;
  const bData = bImg.data;
  const invSize = 1 / size;

  for (let y = 0; y < size; y++) {
    const vy7 = y * invSize * 7;
    const vy4 = y * invSize * 4;
    const rowOff = y * size;
    for (let x = 0; x < size; x++) {
      const ux = x * invSize;
      const f = n.fbm(ux * 7, vy7, 4);
      const strata = n.fbm(ux * 14, vy4, 3);
      const val = f * 0.7 + strata * 0.3;
      const idx = (rowOff + x) * 4;
      const c = (34 + val * 58) | 0;
      aData[idx] = c;
      aData[idx + 1] = c + 2;
      aData[idx + 2] = c + 6;
      aData[idx + 3] = 255;

      const b = (40 + val * 185) | 0;
      bData[idx] = bData[idx + 1] = bData[idx + 2] = b;
      bData[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  for (let i = 0; i < 32; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const cr = 3 + rand() * 14;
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
 * Generates ultra-sharp 2048×1024 equirectangular textures for Earth (Blue Marble):
 * - Recognizable vector-outlined continents (Americas, Greenland, Eurasia, Africa, Australia, Antarctica)
 *   perturbed with fine fractal coastline micro-detail so shorelines stay razor-sharp at close orbit
 * - Deep royal-sapphire oceans with delicate turquoise continental shelves & crisp specular roughness mask
 * - Lush emerald tropical forests, temperate greens, golden-ochre deserts & mountain chains (Andes/Rockies/Himalayas)
 * - Crisp swirling white trade-wind cloud systems & distinct spiral cyclones (Atlantic & Pacific)
 * - Sparkling warm golden-amber metropolitan & coastal city light clusters
 */
export function createEarthTextures(maxAnisotropy: number): EarthTextureSet {
  // 1024×512 procedural fallback (4× faster main-thread startup & 75% lower GPU RAM; earth.glb replaces it seamlessly)
  const width = 1024;
  const height = 512;

  const albedoCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  const cloudCanvas = document.createElement('canvas');
  const nightCanvas = document.createElement('canvas');
  const maskCanvas = document.createElement('canvas');

  albedoCanvas.width = bumpCanvas.width = roughCanvas.width = cloudCanvas.width = nightCanvas.width = maskCanvas.width = width;
  albedoCanvas.height = bumpCanvas.height = roughCanvas.height = cloudCanvas.height = nightCanvas.height = maskCanvas.height = height;

  const aCtx = albedoCanvas.getContext('2d')!;
  const bCtx = bumpCanvas.getContext('2d')!;
  const rCtx = roughCanvas.getContext('2d')!;
  const cCtx = cloudCanvas.getContext('2d')!;
  const nCtx = nightCanvas.getContext('2d')!;
  const mCtx = maskCanvas.getContext('2d')!;

  const detailNoise = createNoise2D(3329);
  const microNoise = createNoise2D(5923);
  const rand = mulberry32(20489);

  // Helper: convert geographic (lonDeg in [-180, 180], latDeg in [-90, 90]) to canvas pixel
  const lonToX = (lon: number) => ((lon + 180) / 360) * width;
  const latToY = (lat: number) => ((90 - lat) / 180) * height;

  // Subdivide polygon edges with deterministic fractal coastline crags for razor-sharp natural shorelines
  const drawFractalContinent = (
    ctx: CanvasRenderingContext2D,
    pts: Array<[number, number]>,
    jitterDeg = 1.65,
  ) => {
    const detailed: Array<[number, number]> = [];
    for (let i = 0; i < pts.length; i++) {
      const p0 = pts[i];
      const p1 = pts[(i + 1) % pts.length];
      const steps = Math.max(4, Math.ceil(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) / 3.2));
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        const lon = p0[0] + (p1[0] - p0[0]) * t;
        const lat = p0[1] + (p1[1] - p0[1]) * t;
        const env = Math.sin(t * Math.PI);
        const n1 = detailNoise.fbm((lon + 180) * 0.085, (lat + 90) * 0.085, 3) - 0.5;
        const n2 = microNoise.sample((lon + 180) * 0.34, (lat + 90) * 0.34) - 0.5;
        const j = (n1 * 1.15 + n2 * 0.45) * jitterDeg * (0.35 + 0.65 * env);
        const k = (microNoise.sample((lon + 180) * 0.27 + 9, (lat + 90) * 0.27 + 4) - 0.5) * jitterDeg * 0.65 * env;
        detailed.push([lon + j, Math.max(-88, Math.min(88, lat + k))]);
      }
    }

    ctx.beginPath();
    for (let i = 0; i < detailed.length; i++) {
      const x = lonToX(detailed[i][0]);
      const y = latToY(detailed[i][1]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  };

  // Recognizable geographic polygons [lonDeg, latDeg]
  const northAmerica: Array<[number, number]> = [
    [-166, 65], [-154, 71], [-134, 69], [-115, 68], [-94, 68], [-82, 62],
    [-90, 56], [-78, 52], [-66, 59], [-55, 52], [-62, 45], [-70, 42],
    [-75, 35], [-81, 31], [-80, 25], [-83, 29], [-90, 29], [-97, 26],
    [-97, 19], [-88, 21], [-83, 15], [-79, 9], [-83, 8], [-89, 13],
    [-105, 19], [-110, 24], [-117, 32], [-124, 40], [-125, 49], [-136, 58],
    [-152, 60], [-164, 55],
  ];
  const cuba: Array<[number, number]> = [[-85, 22], [-78, 22.5], [-74, 20], [-77, 19.8], [-83, 21.3]];
  const hispaniola: Array<[number, number]> = [[-74.2, 19.8], [-68.4, 18.6], [-71.5, 17.8], [-74.3, 18.4]];
  const greenland: Array<[number, number]> = [
    [-72, 77], [-52, 82], [-24, 82], [-14, 73], [-24, 68], [-39, 64],
    [-45, 60], [-52, 64], [-58, 72],
  ];
  const baffin: Array<[number, number]> = [[-86, 73], [-74, 72], [-64, 66], [-70, 62], [-78, 66], [-85, 70]];
  const ellesmere: Array<[number, number]> = [[-94, 81], [-68, 82], [-76, 76], [-92, 76]];
  const victoriaIsl: Array<[number, number]> = [[-118, 73], [-104, 73], [-104, 68.5], [-116, 69]];
  const southAmerica: Array<[number, number]> = [
    [-79, 9], [-72, 12], [-62, 10], [-50, 1], [-35, -6], [-38, -14],
    [-41, -22], [-48, -28], [-54, -34], [-63, -41], [-66, -49], [-68, -55],
    [-74, -53], [-73, -42], [-71, -30], [-71, -18], [-81, -5], [-78, 2],
  ];
  const europe: Array<[number, number]> = [
    [-9, 37], [-9, 43], [-2, 43], [-4, 48], [2, 51], [8, 54], [10, 58],
    [6, 62], [16, 69], [28, 71], [42, 67], [58, 69], [60, 56], [48, 46],
    [36, 46], [28, 41], [23, 37], [16, 40], [12, 44], [5, 43], [0, 39], [-5, 36],
  ];
  const uk: Array<[number, number]> = [[-6, 50], [1.5, 51], [-2, 58], [-6, 57]];
  const iceland: Array<[number, number]> = [[-24, 64], [-14, 65], [-16, 66.4], [-23, 66]];
  const africa: Array<[number, number]> = [
    [-17, 15], [-10, 31], [-5, 36], [10, 37], [15, 32], [25, 32], [33, 31],
    [43, 12], [51, 11], [41, -2], [40, -15], [34, -26], [25, -34], [18, -34],
    [14, -22], [12, -6], [9, 4], [1, 6], [-8, 5], [-15, 11],
  ];
  const madagascar: Array<[number, number]> = [[44, -25], [47, -25], [50, -13], [48, -12], [44, -18]];
  const asia: Array<[number, number]> = [
    [34, 37], [42, 42], [56, 46], [60, 56], [58, 69], [78, 73], [104, 77],
    [136, 73], [168, 66], [162, 56], [142, 53], [136, 44], [129, 35], [122, 31],
    [120, 23], [108, 20], [109, 12], [103, 2], [99, 8], [97, 16], [89, 22],
    [80, 14], [77, 8], [72, 20], [66, 25], [56, 26], [59, 21], [45, 13],
    [39, 22], [35, 31],
  ];
  const japan: Array<[number, number]> = [[130, 31], [136, 34], [141, 38], [145, 44], [140, 42], [135, 36]];
  const sumatra: Array<[number, number]> = [[95, 5], [104, -5], [106, -6], [98, 2]];
  const borneo: Array<[number, number]> = [[109, 1], [116, 6], [118, 1], [115, -3], [110, -2]];
  const australia: Array<[number, number]> = [
    [114, -22], [122, -17], [132, -12], [136, -15], [142, -11], [149, -20],
    [153, -28], [150, -37], [140, -38], [130, -32], [115, -34], [113, -26],
  ];
  const newZealand: Array<[number, number]> = [[167, -46], [174, -41], [178, -37], [173, -35], [170, -42]];
  const antarctica: Array<[number, number]> = [
    [-180, -72], [-130, -74], [-80, -73], [-60, -64], [-40, -74], [0, -70],
    [45, -68], [95, -67], [140, -68], [180, -72], [180, -90], [-180, -90],
  ];

  // 1. Render crisp land mask (R = land, G = icy/polar landmasses)
  mCtx.fillStyle = '#000000';
  mCtx.fillRect(0, 0, width, height);

  mCtx.fillStyle = '#ff0000';
  for (const poly of [
    northAmerica, cuba, hispaniola, southAmerica, europe, uk, africa,
    madagascar, asia, japan, sumatra, borneo, australia, newZealand,
  ]) {
    drawFractalContinent(mCtx, poly, 1.55);
  }
  // High-latitude snowy/icy islands & Antarctica
  mCtx.fillStyle = '#ffff00';
  for (const poly of [greenland, baffin, ellesmere, victoriaIsl, iceland, antarctica]) {
    drawFractalContinent(mCtx, poly, 1.25);
  }

  // Create soft coastal continental-shelf glow mask using a lightweight blurred pass
  const shelfCanvas = document.createElement('canvas');
  shelfCanvas.width = 512;
  shelfCanvas.height = 256;
  const sCtx = shelfCanvas.getContext('2d')!;
  sCtx.filter = 'blur(5px)';
  sCtx.drawImage(maskCanvas, 0, 0, 512, 256);
  const shelfImg = sCtx.getImageData(0, 0, 512, 256).data;

  const maskData = mCtx.getImageData(0, 0, width, height).data;

  // 2. Synthesize razor-sharp 2048×1024 Albedo, Bump, and Roughness maps
  const aImg = aCtx.createImageData(width, height);
  const bImg = bCtx.createImageData(width, height);
  const rImg = rCtx.createImageData(width, height);
  const aData = aImg.data;
  const bData = bImg.data;
  const rData = rImg.data;

  // Mountain ranges [lonDeg, latDeg, sigmaLon, sigmaLat, strength]
  const mountains: Array<[number, number, number, number, number]> = [
    [-112, 43, 9, 14, 0.95],  // Rockies
    [-104, 24, 5, 7, 0.75],   // Sierra Madre
    [-71, -18, 4.2, 22, 1.0], // Andes spine
    [10, 46, 8, 3.5, 0.8],    // Alps
    [84, 31, 14, 5.5, 1.0],   // Himalayas / Tibetan Plateau
    [36, 4, 5, 12, 0.72],     // East African Rift
  ];

  // Arid desert zones [lonDeg, latDeg, sigmaLon, sigmaLat, strength]
  const deserts: Array<[number, number, number, number, number]> = [
    [-110, 32, 11, 8, 0.92],  // US Southwest / Sonora
    [-68, -28, 6, 10, 0.72],  // Atacama / Patagonia
    [14, 22, 24, 9.5, 1.0],   // Sahara
    [46, 23, 10, 8, 0.95],    // Arabian Desert
    [66, 36, 18, 9, 0.85],    // Central Asia / Gobi
    [132, -25, 13, 7, 0.92],  // Australian Outback
    [20, -25, 6, 7, 0.72],    // Kalahari
  ];

  for (let y = 0; y < height; y++) {
    const v = y / height;
    const latDeg = 90 - v * 180;
    const absLat = Math.abs(latDeg) / 90;
    const sy = y >> 1;
    const rowOff = y * width;

    for (let x = 0; x < width; x++) {
      const u = x / width;
      const lonDeg = u * 360 - 180;
      const idx = (rowOff + x) * 4;
      const isLand = maskData[idx] > 96;
      const isIcyLand = maskData[idx + 1] > 96;

      const sx = x >> 1;
      const shelfVal = shelfImg[(sy * 512 + sx) * 4] / 255;

      // High-frequency crisp terrain & ocean micro-variation
      const nMacro = detailNoise.fbm(u * 26.0, v * 13.0, 4);
      const nMicro = microNoise.fbm(u * 84.0, v * 42.0, 3);

      if (!isLand) {
        // Vibrant deep royal-sapphire oceans
        const latNorm = absLat / 0.62;
        const eqBright = Math.exp(-(latNorm * latNorm));
        const bathymetry = nMacro * 0.6 + nMicro * 0.4;
        const shallow = shelfVal * Math.sqrt(shelfVal);

        const r = Math.min(255, (5 + eqBright * 10 + bathymetry * 12 + shallow * 38) | 0);
        const g = Math.min(255, (44 + eqBright * 34 + bathymetry * 26 + shallow * 116) | 0);
        const b = Math.min(255, (124 + eqBright * 54 + bathymetry * 36 + shallow * 82) | 0);

        aData[idx] = r;
        aData[idx + 1] = g;
        aData[idx + 2] = b;
        aData[idx + 3] = 255;

        bData[idx] = bData[idx + 1] = bData[idx + 2] = 74;
        bData[idx + 3] = 255;

        // Smooth glossy ocean surface (low roughness for crisp sun specular reflection)
        rData[idx] = rData[idx + 1] = rData[idx + 2] = 68;
        rData[idx + 3] = 255;
      } else if (isIcyLand || absLat > 0.80 + (nMacro - 0.5) * 0.08) {
        // Crisp snow-white Greenland, Arctic islands & Antarctica with subtle ice-blue crevasses
        const iceShade = 0.86 + nMicro * 0.14;
        aData[idx] = Math.min(255, (232 * iceShade) | 0);
        aData[idx + 1] = Math.min(255, (242 * iceShade) | 0);
        aData[idx + 2] = Math.min(255, (252 * iceShade) | 0);
        aData[idx + 3] = 255;

        const bump = (158 + nMicro * 48) | 0;
        bData[idx] = bData[idx + 1] = bData[idx + 2] = bump;
        bData[idx + 3] = 255;

        rData[idx] = rData[idx + 1] = rData[idx + 2] = 178;
        rData[idx + 3] = 255;
      } else {
        // Compute mountain elevation & aridity from geographic anchors + crisp micro-noise
        let mtn = 0;
        for (let m = 0; m < mountains.length; m++) {
          const mt = mountains[m];
          const dl = (lonDeg - mt[0]) / mt[2];
          const da = (latDeg - mt[1]) / mt[3];
          const d2 = dl * dl + da * da;
          if (d2 < 6.0) {
            mtn = Math.max(mtn, Math.exp(-d2 * 0.85) * mt[4]);
          }
        }

        let desert = 0;
        for (let d = 0; d < deserts.length; d++) {
          const ds = deserts[d];
          const dl = (lonDeg - ds[0]) / ds[2];
          const da = (latDeg - ds[1]) / ds[3];
          const d2 = dl * dl + da * da;
          if (d2 < 6.0) {
            desert = Math.max(desert, Math.exp(-d2 * 0.78) * ds[4]);
          }
        }

        const elev = Math.min(1, mtn * (0.68 + nMicro * 0.52) + nMacro * 0.24);
        const aridity = Math.min(1, desert * (0.72 + nMacro * 0.45));
        const tropNorm = absLat / 0.26;
        const tropical = Math.exp(-(tropNorm * tropNorm));
        const boreal = THREE.MathUtils.smoothstep(absLat, 0.52, 0.76);

        // Rich lush emerald Amazon & temperate forest greens -> golden ochre deserts -> rocky Andes & snow peaks
        let r = 24 + (1 - tropical) * 24 + nMicro * 18;
        let g = 96 + tropical * 30 - boreal * 14 + nMicro * 24;
        let b = 26 + boreal * 16 + nMicro * 12;

        // Blend arid ochre/sandstone biomes
        r = r + (186 + nMicro * 30 - r) * aridity;
        g = g + (146 + nMicro * 24 - g) * aridity;
        b = b + (92 + nMicro * 18 - b) * aridity;

        // Blend mountain ridges (warm granite-brown -> snowy alpine crests)
        const mtnBlend = THREE.MathUtils.smoothstep(elev, 0.36, 0.85);
        r = r + (148 + nMicro * 36 - r) * mtnBlend;
        g = g + (124 + nMicro * 30 - g) * mtnBlend;
        b = b + (98 + nMicro * 28 - b) * mtnBlend;

        if (elev > 0.74) {
          const snow = THREE.MathUtils.smoothstep(elev, 0.74, 0.94);
          r += (242 - r) * snow;
          g += (246 - g) * snow;
          b += (252 - b) * snow;
        } else if (boreal > 0.45 && nMacro > 0.52) {
          const tundra = (boreal - 0.45) * 1.1;
          r += (175 - r) * tundra * 0.55;
          g += (186 - g) * tundra * 0.55;
          b += (192 - b) * tundra * 0.55;
        }

        // Crisp coastal emerald-gold rim contrast
        const coastHighlight = Math.max(0, 1 - shelfVal) * 14;
        aData[idx] = Math.min(255, (r + coastHighlight) | 0);
        aData[idx + 1] = Math.min(255, (g + coastHighlight * 0.8) | 0);
        aData[idx + 2] = Math.min(255, b | 0);
        aData[idx + 3] = 255;

        const bump = Math.min(255, (118 + elev * 116 + nMicro * 22) | 0);
        bData[idx] = bData[idx + 1] = bData[idx + 2] = bump;
        bData[idx + 3] = 255;

        rData[idx] = rData[idx + 1] = rData[idx + 2] = 218;
        rData[idx + 3] = 255;
      }
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // 3. Crisp 2048×1024 Swirling Clouds with Distinct Atlantic & Pacific Hurricanes (matching image_0bc7b9d3.png)
  cCtx.clearRect(0, 0, width, height);

  // Helper to paint a crisp spiral cyclone/hurricane system
  const drawCyclone = (lon: number, lat: number, radiusPx: number, spinSign: 1 | -1) => {
    const cx = lonToX(lon);
    const cy = latToY(lat);
    cCtx.save();
    cCtx.translate(cx, cy);

    // Tight bright eyewall ring
    const eyeGrad = cCtx.createRadialGradient(0, 0, radiusPx * 0.06, 0, 0, radiusPx * 0.34);
    eyeGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.05)');
    eyeGrad.addColorStop(0.32, 'rgba(248, 252, 255, 0.96)');
    eyeGrad.addColorStop(0.68, 'rgba(236, 246, 255, 0.58)');
    eyeGrad.addColorStop(1.0, 'rgba(232, 244, 255, 0.0)');
    cCtx.fillStyle = eyeGrad;
    cCtx.beginPath();
    cCtx.arc(0, 0, radiusPx * 0.36, 0, Math.PI * 2);
    cCtx.fill();

    // Sweeping logarithmic spiral cloud arms
    for (let arm = 0; arm < 5; arm++) {
      const baseAngle = (arm / 5) * Math.PI * 2;
      for (let s = 0; s < 48; s++) {
        const t = s / 47;
        const theta = baseAngle + spinSign * t * Math.PI * 2.55;
        const rad = radiusPx * (0.11 + Math.pow(t, 1.18) * 0.95);
        const px = Math.cos(theta) * rad;
        const py = Math.sin(theta) * rad * 0.88;
        const puffR = radiusPx * (0.045 + (1 - t) * 0.065) * (0.75 + rand() * 0.5);
        const alpha = (1 - t) * 0.42 * (0.6 + rand() * 0.4);
        const g = cCtx.createRadialGradient(px, py, 0, px, py, puffR);
        g.addColorStop(0, `rgba(252, 254, 255, ${alpha})`);
        g.addColorStop(0.55, `rgba(238, 246, 255, ${alpha * 0.42})`);
        g.addColorStop(1, 'rgba(235, 244, 255, 0)');
        cCtx.fillStyle = g;
        cCtx.beginPath();
        cCtx.arc(px, py, puffR, 0, Math.PI * 2);
        cCtx.fill();
      }
    }
    cCtx.restore();
  };

  // Sweeping frontal bands & trade-wind cloud systems (kept clear enough over Americas so continents pop sharply!)
  for (let i = 0; i < 260; i++) {
    const lon = rand() * 360 - 180;
    const lat = (rand() - 0.5) * 144;
    // Keep central North/South America relatively clear so emerald land & coastlines shine crisply
    const overAmericasCore =
      (lon > -114 && lon < -76 && lat > 24 && lat < 50) ||
      (lon > -74 && lon < -44 && lat > -26 && lat < 4);
    if (overAmericasCore && rand() > 0.24) continue;

    const cx = lonToX(lon);
    const cy = latToY(lat);
    const rx = 9 + rand() * 44;
    const ry = 2.5 + rand() * 10;
    const rot = (lat > 0 ? -0.22 : 0.22) + (rand() - 0.5) * 0.45;
    const alpha = 0.14 + rand() * 0.34;

    const g = cCtx.createRadialGradient(cx, cy, 0.5, cx, cy, rx);
    g.addColorStop(0, `rgba(252, 254, 255, ${alpha})`);
    g.addColorStop(0.48, `rgba(240, 248, 255, ${alpha * 0.52})`);
    g.addColorStop(1, 'rgba(236, 246, 255, 0)');
    cCtx.fillStyle = g;
    cCtx.beginPath();
    cCtx.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2);
    cCtx.fill();
  }

  // Signature sharp cyclones (scaled proportionally to 1024×512 canvas)
  drawCyclone(-56, 20, 37, -1);
  drawCyclone(-124, 16, 33, -1);
  drawCyclone(-26, -34, 31, 1);
  drawCyclone(138, 22, 34, -1);
  drawCyclone(72, -24, 29, 1);

  // 4. Sparkling Golden Metropolitan & Coastal City Lights (matching image_0bc7b9d3.png)
  nCtx.fillStyle = '#000000';
  nCtx.fillRect(0, 0, width, height);

  const cityHubs: Array<[number, number, number, number]> = [
    // [lonDeg, latDeg, spreadDeg, dotCount]
    [-75, 40, 7, 52],   // US Northeast corridor
    [-87, 41, 6, 36],   // Great Lakes / Midwest
    [-82, 30, 5, 32],   // US Southeast / Florida
    [-97, 31, 6, 30],   // Texas
    [-119, 35, 5, 40],  // California coast
    [-122, 47, 3.5, 18],// Pacific NW
    [-99, 19.5, 4, 26], // Mexico City / Central Mexico
    [-74, 6, 5, 22],    // Colombia / Venezuela coast
    [-46, -23, 6, 42],  // Rio / Sao Paulo Brazil coast
    [-38, -11, 5, 24],  // Northeast Brazil coast
    [-58, -34, 4.5, 26],// Buenos Aires / Montevideo
    [-71, -33, 3.5, 18],// Santiago / Andes coast
    [-77, -12, 3, 14],  // Lima coast
    [4, 49, 10, 64],    // Western Europe
    [15, 45, 8, 42],    // Italy / Central Europe
    [37, 55, 7, 28],    // Moscow
    [31, 30, 4, 24],    // Nile Delta
    [77, 24, 10, 58],   // India
    [116, 34, 10, 68],  // Eastern China
    [138, 36, 4.5, 42], // Japan / Korea
    [150, -34, 4, 18],  // Sydney / Melbourne
  ];

  for (const [hLon, hLat, spread, count] of cityHubs) {
    // Soft warm golden glow core over major metro region
    const hx = lonToX(hLon);
    const hy = latToY(hLat);
    const haloR = (spread / 360) * width * 0.9;
    const hg = nCtx.createRadialGradient(hx, hy, 1, hx, hy, haloR);
    hg.addColorStop(0, 'rgba(255, 206, 104, 0.52)');
    hg.addColorStop(0.5, 'rgba(255, 162, 58, 0.18)');
    hg.addColorStop(1, 'rgba(255, 140, 40, 0)');
    nCtx.fillStyle = hg;
    nCtx.beginPath();
    nCtx.arc(hx, hy, haloR, 0, Math.PI * 2);
    nCtx.fill();

    for (let i = 0; i < count; i++) {
      const ang = rand() * Math.PI * 2;
      const dist = Math.pow(rand(), 1.45) * spread;
      const lon = hLon + Math.cos(ang) * dist;
      const lat = hLat + Math.sin(ang) * dist * 0.72;
      const px = Math.max(0, Math.min(width - 1, Math.round(lonToX(lon))));
      const py = Math.max(0, Math.min(height - 1, Math.round(latToY(lat))));
      // Only illuminate cities strictly on land!
      if (maskData[(py * width + px) * 4] < 100) continue;

      const dotR = 0.65 + Math.pow(rand(), 2.2) * 1.8;
      const dg = nCtx.createRadialGradient(px, py, 0, px, py, dotR * 2.2);
      dg.addColorStop(0, 'rgba(255, 242, 194, 0.98)');
      dg.addColorStop(0.45, 'rgba(255, 190, 82, 0.62)');
      dg.addColorStop(1, 'rgba(255, 140, 32, 0)');
      nCtx.fillStyle = dg;
      nCtx.beginPath();
      nCtx.arc(px, py, dotR * 2.2, 0, Math.PI * 2);
      nCtx.fill();
    }
  }

  return {
    map: configureTexture(albedoCanvas, true, maxAnisotropy, THREE.RepeatWrapping),
    bumpMap: configureTexture(bumpCanvas, false, maxAnisotropy, THREE.RepeatWrapping),
    roughnessMap: configureTexture(roughCanvas, false, maxAnisotropy, THREE.RepeatWrapping),
    cloudsMap: configureTexture(cloudCanvas, true, maxAnisotropy, THREE.RepeatWrapping),
    nightLightsMap: configureTexture(nightCanvas, true, maxAnisotropy, THREE.RepeatWrapping),
  };
}
