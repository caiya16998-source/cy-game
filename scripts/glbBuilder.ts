import { createHash } from 'node:crypto';
import zlib from 'node:zlib';

/**
 * Pure-Node, zero-dependency lossless RGBA PNG encoder (RFC 2083) +
 * spec-compliant glTF 2.0 binary (.glb) packager with embedded PBR textures,
 * tangent-space normals, metallic-roughness, emissive maps, and alpha modes.
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

export function encodeRgbaToPng(width: number, height: number, rgba: Uint8Array): Buffer {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // Filter type 0 (None)
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), rowStart + 1);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // Bit depth 8
  ihdr[9] = 6; // Color type 6 (RGBA)
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw, { level: 6 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Generate a tangent-space normal map RGBA buffer from a grayscale height field (0..1) */
export function buildNormalMapFromHeight(
  width: number,
  height: number,
  heights: Float32Array,
  strength: number,
  wrapX = true,
): Uint8Array {
  const rgba = new Uint8Array(width * height * 4);
  const sample = (x: number, y: number): number => {
    const sx = wrapX ? ((x % width) + width) % width : Math.max(0, Math.min(width - 1, x));
    const sy = Math.max(0, Math.min(height - 1, y));
    return heights[sy * width + sx];
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const hL = sample(x - 1, y);
      const hR = sample(x + 1, y);
      const hU = sample(x, y - 1);
      const hD = sample(x, y + 1);

      let nx = (hL - hR) * strength;
      let ny = (hU - hD) * strength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * width + x) * 4;
      rgba[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      rgba[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      rgba[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      rgba[idx + 3] = 255;
    }
  }
  return rgba;
}

export interface GeometryData {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
}

/** Build a clean UV sphere with verified outward normals and continuous equirectangular UVs */
export function createUvSphereGeometry(
  radius: number,
  widthSegments: number,
  heightSegments: number,
  scaleY = 1.0,
): GeometryData {
  const vertsX = widthSegments + 1;
  const vertsY = heightSegments + 1;
  const count = vertsX * vertsY;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);

  let pIdx = 0;
  let uIdx = 0;
  for (let iy = 0; iy <= heightSegments; iy++) {
    const v = iy / heightSegments;
    const phi = v * Math.PI;
    const sinPhi = Math.sin(phi);
    const cosPhi = Math.cos(phi);

    for (let ix = 0; ix <= widthSegments; ix++) {
      const u = ix / widthSegments;
      const theta = u * Math.PI * 2;
      const sinTheta = Math.sin(theta);
      const cosTheta = Math.cos(theta);

      const nx = -cosTheta * sinPhi;
      const ny = cosPhi;
      const nz = sinTheta * sinPhi;

      positions[pIdx] = nx * radius;
      positions[pIdx + 1] = ny * radius * scaleY;
      positions[pIdx + 2] = nz * radius;

      // Exact oblate ellipsoid outward normal
      const onx = nx;
      const ony = ny / Math.max(0.1, scaleY);
      const onz = nz;
      const invLen = 1 / Math.hypot(onx, ony, onz);
      normals[pIdx] = onx * invLen;
      normals[pIdx + 1] = ony * invLen;
      normals[pIdx + 2] = onz * invLen;

      uvs[uIdx] = u;
      uvs[uIdx + 1] = v;

      pIdx += 3;
      uIdx += 2;
    }
  }

  const indices: number[] = [];
  for (let iy = 0; iy < heightSegments; iy++) {
    for (let ix = 0; ix < widthSegments; ix++) {
      const a = iy * vertsX + (ix + 1);
      const b = iy * vertsX + ix;
      const c = (iy + 1) * vertsX + ix;
      const d = (iy + 1) * vertsX + (ix + 1);
      if (iy !== 0) indices.push(a, b, d);
      if (iy !== heightSegments - 1) indices.push(b, c, d);
    }
  }

  return {
    positions,
    normals,
    uvs,
    indices: new Uint32Array(indices),
  };
}

/**
 * Build a flat annular ring geometry in the XZ plane with radial UVs:
 *   u = 0 at innerRadius -> u = 1 at outerRadius
 *   v = 0..1 around circumference
 */
export function createPlanetaryRingGeometry(
  innerRadius: number,
  outerRadius: number,
  radialSegments: number,
  ringSegments = 2,
): GeometryData {
  const vertsT = radialSegments + 1;
  const vertsR = ringSegments + 1;
  const count = vertsT * vertsR;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);

  let pIdx = 0;
  let uIdx = 0;
  for (let ir = 0; ir <= ringSegments; ir++) {
    const u = ir / ringSegments;
    const r = innerRadius + u * (outerRadius - innerRadius);
    for (let it = 0; it <= radialSegments; it++) {
      const v = it / radialSegments;
      const angle = v * Math.PI * 2;
      positions[pIdx] = Math.cos(angle) * r;
      positions[pIdx + 1] = 0;
      positions[pIdx + 2] = Math.sin(angle) * r;

      normals[pIdx] = 0;
      normals[pIdx + 1] = 1;
      normals[pIdx + 2] = 0;

      uvs[uIdx] = u;
      uvs[uIdx + 1] = v;

      pIdx += 3;
      uIdx += 2;
    }
  }

  const indices: number[] = [];
  for (let ir = 0; ir < ringSegments; ir++) {
    for (let it = 0; it < radialSegments; it++) {
      const a = ir * vertsT + it;
      const b = (ir + 1) * vertsT + it;
      const c = (ir + 1) * vertsT + (it + 1);
      const d = ir * vertsT + (it + 1);
      indices.push(a, c, b, a, d, c);
    }
  }

  return {
    positions,
    normals,
    uvs,
    indices: new Uint32Array(indices),
  };
}

/** Build a subtly warped 3D disc mesh in XZ plane with planar UVs (0..1) for galaxies & coronas */
export function createPlanarDiscGeometry(
  radius: number,
  radialSegs: number,
  ringSegs: number,
  warpAmplitude = 0,
): GeometryData {
  const vertsT = radialSegs + 1;
  const vertsR = ringSegs + 1;
  const count = vertsT * vertsR;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);

  let pIdx = 0;
  let uIdx = 0;
  for (let ir = 0; ir <= ringSegs; ir++) {
    const rFrac = ir / ringSegs;
    const r = rFrac * radius;
    for (let it = 0; it <= radialSegs; it++) {
      const angle = (it / radialSegs) * Math.PI * 2;
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;
      const y = warpAmplitude * Math.sin(angle * 2.0) * rFrac * rFrac;

      positions[pIdx] = x;
      positions[pIdx + 1] = y;
      positions[pIdx + 2] = z;

      normals[pIdx] = 0;
      normals[pIdx + 1] = 1;
      normals[pIdx + 2] = 0;

      uvs[uIdx] = 0.5 + (x / (radius * 2));
      uvs[uIdx + 1] = 0.5 + (z / (radius * 2));

      pIdx += 3;
      uIdx += 2;
    }
  }

  const indices: number[] = [];
  for (let ir = 0; ir < ringSegs; ir++) {
    for (let it = 0; it < radialSegs; it++) {
      const a = ir * vertsT + it;
      const b = (ir + 1) * vertsT + it;
      const c = (ir + 1) * vertsT + (it + 1);
      const d = ir * vertsT + (it + 1);
      indices.push(a, c, b, a, d, c);
    }
  }

  return {
    positions,
    normals,
    uvs,
    indices: new Uint32Array(indices),
  };
}

/** Build a sculpted solar magnetic prominence arch tube curving cleanly out of a sphere */
export function createProminenceArchGeometry(
  baseRadius: number,
  archHeight: number,
  spanRad: number,
  tubeRadius: number,
  tubularSegments = 28,
  radialSegments = 8,
): GeometryData {
  const vertsT = tubularSegments + 1;
  const vertsR = radialSegments + 1;
  const count = vertsT * vertsR;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);

  let pIdx = 0;
  let uIdx = 0;
  for (let i = 0; i <= tubularSegments; i++) {
    const u = i / tubularSegments;
    const angle = (u - 0.5) * spanRad;
    const h = Math.sin(u * Math.PI);
    const rCenter = baseRadius - 0.03 + h * archHeight;

    const cx = Math.cos(angle) * rCenter;
    const cy = Math.sin(angle) * rCenter;
    const cz = 0;

    // Tangent along arch
    const uNext = Math.min(1, u + 0.01);
    const angleN = (uNext - 0.5) * spanRad;
    const rNext = baseRadius - 0.03 + Math.sin(uNext * Math.PI) * archHeight;
    let tx = Math.cos(angleN) * rNext - cx;
    let ty = Math.sin(angleN) * rNext - cy;
    const tLen = Math.hypot(tx, ty) || 1;
    tx /= tLen;
    ty /= tLen;

    // In-plane normal & binormal (Z)
    const nx0 = -ty;
    const ny0 = tx;

    const rad = tubeRadius * (0.42 + 0.58 * h);

    for (let j = 0; j <= radialSegments; j++) {
      const v = j / radialSegments;
      const phi = v * Math.PI * 2;
      const cosP = Math.cos(phi);
      const sinP = Math.sin(phi);

      const nrmX = nx0 * cosP;
      const nrmY = ny0 * cosP;
      const nrmZ = sinP;

      positions[pIdx] = cx + nrmX * rad;
      positions[pIdx + 1] = cy + nrmY * rad;
      positions[pIdx + 2] = cz + nrmZ * rad;

      normals[pIdx] = nrmX;
      normals[pIdx + 1] = nrmY;
      normals[pIdx + 2] = nrmZ;

      uvs[uIdx] = u;
      uvs[uIdx + 1] = v;

      pIdx += 3;
      uIdx += 2;
    }
  }

  const indices: number[] = [];
  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * vertsR + j;
      const b = (i + 1) * vertsR + j;
      const c = (i + 1) * vertsR + (j + 1);
      const d = i * vertsR + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  return {
    positions,
    normals,
    uvs,
    indices: new Uint32Array(indices),
  };
}

/** Recompute smooth outward vertex normals from indexed triangle mesh */
export function recomputeSmoothNormals(geo: GeometryData): GeometryData {
  const nrm = new Float32Array(geo.positions.length);
  const pos = geo.positions;
  const idx = geo.indices;

  for (let i = 0; i < idx.length; i += 3) {
    const ia = idx[i] * 3;
    const ib = idx[i + 1] * 3;
    const ic = idx[i + 2] * 3;

    const abx = pos[ib] - pos[ia];
    const aby = pos[ib + 1] - pos[ia + 1];
    const abz = pos[ib + 2] - pos[ia + 2];

    const acx = pos[ic] - pos[ia];
    const acy = pos[ic + 1] - pos[ia + 1];
    const acz = pos[ic + 2] - pos[ia + 2];

    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;

    nrm[ia] += nx;
    nrm[ia + 1] += ny;
    nrm[ia + 2] += nz;
    nrm[ib] += nx;
    nrm[ib + 1] += ny;
    nrm[ib + 2] += nz;
    nrm[ic] += nx;
    nrm[ic + 1] += ny;
    nrm[ic + 2] += nz;
  }

  for (let i = 0; i < nrm.length; i += 3) {
    const len = Math.hypot(nrm[i], nrm[i + 1], nrm[i + 2]) || 1;
    nrm[i] /= len;
    nrm[i + 1] /= len;
    nrm[i + 2] /= len;
  }

  return { ...geo, normals: nrm };
}

/** Merge multiple GeometryData meshes into one clean indexed mesh */
export function mergeGeometries(parts: GeometryData[]): GeometryData {
  let totalVerts = 0;
  let totalIndices = 0;
  for (const p of parts) {
    totalVerts += p.positions.length / 3;
    totalIndices += p.indices.length;
  }
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const indices = new Uint32Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;
  for (const p of parts) {
    positions.set(p.positions, vOffset * 3);
    normals.set(p.normals, vOffset * 3);
    uvs.set(p.uvs, vOffset * 2);
    for (let i = 0; i < p.indices.length; i++) {
      indices[iOffset + i] = p.indices[i] + vOffset;
    }
    vOffset += p.positions.length / 3;
    iOffset += p.indices.length;
  }

  return { positions, normals, uvs, indices };
}

/** Build a sculpted craggy, cratered 3D asteroid boulder geometry */
export function createSculptedAsteroidGeometry(
  seed: number,
  baseRadius = 1.0,
  widthSegs = 28,
  heightSegs = 20,
): GeometryData {
  const geo = createUvSphereGeometry(baseRadius, widthSegs, heightSegs);
  let s = seed >>> 0;
  const rand = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const sx = 0.78 + rand() * 0.44;
  const sy = 0.62 + rand() * 0.42;
  const sz = 0.76 + rand() * 0.46;

  const waves = Array.from({ length: 5 }, () => ({
    dx: (rand() - 0.5) * 4.4,
    dy: (rand() - 0.5) * 4.4,
    dz: (rand() - 0.5) * 4.4,
    phase: rand() * Math.PI * 2,
    amp: 0.06 + rand() * 0.11,
  }));

  const craters = Array.from({ length: 5 }, () => {
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(2 * rand() - 1);
    return {
      x: Math.sin(phi) * Math.cos(theta),
      y: Math.cos(phi),
      z: Math.sin(phi) * Math.sin(theta),
      rad: 0.24 + rand() * 0.28,
      depth: 0.12 + rand() * 0.14,
    };
  });

  const pos = geo.positions;
  for (let i = 0; i < pos.length; i += 3) {
    const len = Math.hypot(pos[i], pos[i + 1], pos[i + 2]) || 1;
    const nx = pos[i] / len;
    const ny = pos[i + 1] / len;
    const nz = pos[i + 2] / len;

    let disp = 1.0;
    for (const w of waves) {
      const val = Math.sin(nx * w.dx + ny * w.dy + nz * w.dz + w.phase);
      disp += (1.0 - Math.abs(val) * 1.4) * w.amp;
    }
    for (const c of craters) {
      const dot = nx * c.x + ny * c.y + nz * c.z;
      const ang = Math.acos(Math.max(-1, Math.min(1, dot)));
      if (ang < c.rad * 1.35) {
        const u = ang / c.rad;
        if (u < 1.0) disp -= (1 - u * u) * c.depth;
        disp += Math.exp(-Math.pow((u - 1.04) / 0.18, 2)) * c.depth * 0.26;
      }
    }
    disp = Math.max(0.56, Math.min(1.36, disp));
    pos[i] = nx * baseRadius * disp * sx;
    pos[i + 1] = ny * baseRadius * disp * sy;
    pos[i + 2] = nz * baseRadius * disp * sz;
  }

  return recomputeSmoothNormals(geo);
}

/** Build an organic displaced plasma/nebula shell (for Supernova expanding shockwave) */
export function createDisplacedShellGeometry(
  radius: number,
  amp: number,
  seed: number,
  widthSegs = 44,
  heightSegs = 32,
): GeometryData {
  const geo = createUvSphereGeometry(radius, widthSegs, heightSegs);
  const pos = geo.positions;
  for (let i = 0; i < pos.length; i += 3) {
    const len = Math.hypot(pos[i], pos[i + 1], pos[i + 2]) || 1;
    const nx = pos[i] / len;
    const ny = pos[i + 1] / len;
    const nz = pos[i + 2] / len;
    const n1 = Math.sin(nx * 5.2 + seed) * Math.cos(ny * 4.8 - nz * 4.1);
    const n2 = Math.sin(ny * 9.3 + nz * 7.6 + seed * 1.7) * 0.5;
    const disp = 1.0 + (n1 * 0.65 + n2 * 0.35) * amp;
    pos[i] = nx * radius * disp;
    pos[i + 1] = ny * radius * disp;
    pos[i + 2] = nz * radius * disp;
  }
  return recomputeSmoothNormals(geo);
}

/** Build a tapered polar relativistic energy jet cone (extending +Y and -Y) */
export function createDualPolarJetGeometry(
  innerR: number,
  outerR: number,
  length: number,
  radialSegs = 28,
): GeometryData {
  const buildHalf = (dir: 1 | -1): GeometryData => {
    const rings = 10;
    const vertsR = radialSegs + 1;
    const count = (rings + 1) * vertsR;
    const positions = new Float32Array(count * 3);
    const normals = new Float32Array(count * 3);
    const uvs = new Float32Array(count * 2);

    let pIdx = 0;
    let uIdx = 0;
    for (let ir = 0; ir <= rings; ir++) {
      const v = ir / rings;
      const y = dir * (0.35 + v * length);
      const r = innerR + Math.pow(v, 1.35) * (outerR - innerR);
      for (let it = 0; it <= radialSegs; it++) {
        const u = it / radialSegs;
        const ang = u * Math.PI * 2;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        positions[pIdx] = ca * r;
        positions[pIdx + 1] = y;
        positions[pIdx + 2] = sa * r;
        normals[pIdx] = ca;
        normals[pIdx + 1] = 0;
        normals[pIdx + 2] = sa;
        uvs[uIdx] = u;
        uvs[uIdx + 1] = v;
        pIdx += 3;
        uIdx += 2;
      }
    }

    const indices: number[] = [];
    for (let ir = 0; ir < rings; ir++) {
      for (let it = 0; it < radialSegs; it++) {
        const a = ir * vertsR + it;
        const b = (ir + 1) * vertsR + it;
        const c = (ir + 1) * vertsR + (it + 1);
        const d = ir * vertsR + (it + 1);
        if (dir === 1) {
          indices.push(a, b, d, b, c, d);
        } else {
          indices.push(a, d, b, b, d, c);
        }
      }
    }
    return { positions, normals, uvs, indices: new Uint32Array(indices) };
  };

  return mergeGeometries([buildHalf(1), buildHalf(-1)]);
}

/** Build a sculpted curved hyperbolic Einstein-Rosen wormhole throat funnel */
export function createWormholeFunnelGeometry(
  apertureR = 1.0,
  throatR = 0.24,
  depth = 2.6,
  radialSegs = 56,
  lengthSegs = 28,
): GeometryData {
  const vertsR = radialSegs + 1;
  const count = (lengthSegs + 1) * vertsR;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);

  let pIdx = 0;
  let uIdx = 0;
  for (let il = 0; il <= lengthSegs; il++) {
    const t = il / lengthSegs; // 0 = wide front aperture, 1 = deep curved throat exit
    const r = throatR + (apertureR - throatR) * Math.pow(1 - t, 1.85);
    const z = -t * depth;
    const curveX = Math.sin(t * Math.PI * 0.65) * 0.34;
    const curveY = -Math.sin(t * Math.PI * 0.5) * 0.16;

    for (let it = 0; it <= radialSegs; it++) {
      const u = it / radialSegs;
      const ang = u * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);

      positions[pIdx] = curveX + ca * r;
      positions[pIdx + 1] = curveY + sa * r;
      positions[pIdx + 2] = z;

      normals[pIdx] = -ca;
      normals[pIdx + 1] = -sa;
      normals[pIdx + 2] = 0.25;

      uvs[uIdx] = u;
      uvs[uIdx + 1] = t;

      pIdx += 3;
      uIdx += 2;
    }
  }

  const indices: number[] = [];
  for (let il = 0; il < lengthSegs; il++) {
    for (let it = 0; it < radialSegs; it++) {
      const a = il * vertsR + it;
      const b = (il + 1) * vertsR + it;
      const c = (il + 1) * vertsR + (it + 1);
      const d = il * vertsR + (it + 1);
      indices.push(a, c, b, a, d, c);
    }
  }

  return recomputeSmoothNormals({
    positions,
    normals,
    uvs,
    indices: new Uint32Array(indices),
  });
}

/**
 * Build a solid beveled architectural sci-fi ring hull (8-point beveled cross-section swept 360 deg).
 * Used for Alien Ring Megastructure and Dyson Sphere gyroscopic collector bands.
 */
export function createBeveledRingBandGeometry(
  majorR: number,
  radialHalfWidth: number,
  axialHalfHeight: number,
  radialSegs = 72,
): GeometryData {
  // 8-vertex chamfered octagonal cross-section (rOffset, yOffset)
  const w = radialHalfWidth;
  const h = axialHalfHeight;
  const c = 0.68;
  const profile: Array<[number, number]> = [
    [-w, -h * c],
    [-w * c, -h],
    [w * c, -h],
    [w, -h * c],
    [w, h * c],
    [w * c, h],
    [-w * c, h],
    [-w, h * c],
  ];
  const profCount = profile.length;
  const vertsU = radialSegs + 1;
  const vertsV = profCount + 1;
  const count = vertsU * vertsV;

  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);

  let pIdx = 0;
  let uIdx = 0;
  for (let iu = 0; iu <= radialSegs; iu++) {
    const u = iu / radialSegs;
    const ang = u * Math.PI * 2;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);

    for (let iv = 0; iv <= profCount; iv++) {
      const [ro, yo] = profile[iv % profCount];
      const r = majorR + ro;
      positions[pIdx] = ca * r;
      positions[pIdx + 1] = yo;
      positions[pIdx + 2] = sa * r;

      const plen = Math.hypot(ro, yo) || 1;
      normals[pIdx] = ca * (ro / plen);
      normals[pIdx + 1] = yo / plen;
      normals[pIdx + 2] = sa * (ro / plen);

      uvs[uIdx] = u * 8.0;
      uvs[uIdx + 1] = iv / profCount;

      pIdx += 3;
      uIdx += 2;
    }
  }

  const indices: number[] = [];
  for (let iu = 0; iu < radialSegs; iu++) {
    for (let iv = 0; iv < profCount; iv++) {
      const a = iu * vertsV + iv;
      const b = (iu + 1) * vertsV + iv;
      const cIdx = (iu + 1) * vertsV + (iv + 1);
      const d = iu * vertsV + (iv + 1);
      indices.push(a, b, d, b, cIdx, d);
    }
  }

  return recomputeSmoothNormals({
    positions,
    normals,
    uvs,
    indices: new Uint32Array(indices),
  });
}

/** Build a clean unit box transformed by center, size, and Y-axis yaw rotation */
export function createOrientedBoxGeometry(
  cx: number,
  cy: number,
  cz: number,
  sx: number,
  sy: number,
  sz: number,
  yawRad = 0,
): GeometryData {
  const hx = sx * 0.5;
  const hy = sy * 0.5;
  const hz = sz * 0.5;
  const cosY = Math.cos(yawRad);
  const sinY = Math.sin(yawRad);

  const faces: Array<{ n: [number, number, number]; v: Array<[number, number, number]> }> = [
    { n: [1, 0, 0], v: [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz]] },
    { n: [-1, 0, 0], v: [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz]] },
    { n: [0, 1, 0], v: [[-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz]] },
    { n: [0, -1, 0], v: [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz]] },
    { n: [0, 0, 1], v: [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]] },
    { n: [0, 0, -1], v: [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]] },
  ];

  const positions = new Float32Array(24 * 3);
  const normals = new Float32Array(24 * 3);
  const uvs = new Float32Array(24 * 2);
  const indices = new Uint32Array(36);

  const faceUvs: Array<[number, number]> = [[0, 0], [1, 0], [1, 1], [0, 1]];
  let vPtr = 0;
  let uPtr = 0;
  let iPtr = 0;
  for (let f = 0; f < 6; f++) {
    const face = faces[f];
    const base = f * 4;
    const rnx = face.n[0] * cosY + face.n[2] * sinY;
    const rnz = -face.n[0] * sinY + face.n[2] * cosY;
    for (let k = 0; k < 4; k++) {
      const [vx, vy, vz] = face.v[k];
      const rx = vx * cosY + vz * sinY;
      const rz = -vx * sinY + vz * cosY;
      positions[vPtr] = cx + rx;
      positions[vPtr + 1] = cy + vy;
      positions[vPtr + 2] = cz + rz;
      normals[vPtr] = rnx;
      normals[vPtr + 1] = face.n[1];
      normals[vPtr + 2] = rnz;
      uvs[uPtr] = faceUvs[k][0];
      uvs[uPtr + 1] = faceUvs[k][1];
      vPtr += 3;
      uPtr += 2;
    }
    indices[iPtr++] = base;
    indices[iPtr++] = base + 1;
    indices[iPtr++] = base + 2;
    indices[iPtr++] = base;
    indices[iPtr++] = base + 2;
    indices[iPtr++] = base + 3;
  }

  return { positions, normals, uvs, indices };
}

/** Build an array of symmetrically mounted sci-fi structural anchor spires around an Alien Ring */
export function createRingPylonsGeometry(
  ringRadius: number,
  pylonCount = 8,
  radialLength = 0.28,
  height = 0.24,
  thickness = 0.08,
): GeometryData {
  const parts: GeometryData[] = [];
  for (let i = 0; i < pylonCount; i++) {
    const ang = (i / pylonCount) * Math.PI * 2;
    const r = ringRadius + radialLength * 0.42;
    const cx = Math.cos(ang) * r;
    const cz = Math.sin(ang) * r;
    parts.push(createOrientedBoxGeometry(cx, 0, cz, radialLength, height, thickness, -ang));
    // Secondary outer fin crest
    const r2 = ringRadius + radialLength * 0.85;
    parts.push(
      createOrientedBoxGeometry(
        Math.cos(ang) * r2,
        0,
        Math.sin(ang) * r2,
        radialLength * 0.36,
        height * 1.42,
        thickness * 0.52,
        -ang,
      ),
    );
  }
  return mergeGeometries(parts);
}

/** Build a geodesic open-window spherical collector lattice (for Dyson Sphere inner shell) */
export function createDysonLatticeGeometry(
  radius: number,
  meridianCount = 8,
  latitudeLevels = [-0.55, 0.0, 0.55],
  strutWidth = 0.045,
): GeometryData {
  const parts: GeometryData[] = [];

  // Horizontal collector latitude bands
  for (const latSin of latitudeLevels) {
    const y = latSin * radius;
    const r = Math.sqrt(Math.max(0.05, 1 - latSin * latSin)) * radius;
    const band = createBeveledRingBandGeometry(r, strutWidth * 0.85, strutWidth * 0.9, 48);
    for (let i = 1; i < band.positions.length; i += 3) {
      band.positions[i] += y;
    }
    parts.push(band);
  }

  // Vertical meridian structural ribs
  for (let m = 0; m < meridianCount; m++) {
    const yaw = (m / meridianCount) * Math.PI;
    const ring = createBeveledRingBandGeometry(radius, strutWidth * 0.72, strutWidth * 0.72, 48);
    // Rotate ring from XZ plane into vertical meridian plane (X->X*cos, Y->Z, Z->Y) then yaw
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    for (let i = 0; i < ring.positions.length; i += 3) {
      const px = ring.positions[i];
      const py = ring.positions[i + 1];
      const pz = ring.positions[i + 2];
      // Tilt 90 deg around X: (px, pz, -py)
      const tx = px;
      const ty = pz;
      const tz = -py;
      ring.positions[i] = tx * cosY + tz * sinY;
      ring.positions[i + 1] = ty;
      ring.positions[i + 2] = -tx * sinY + tz * cosY;

      const nx = ring.normals[i];
      const ny = ring.normals[i + 1];
      const nz = ring.normals[i + 2];
      const tnx = nx;
      const tny = nz;
      const tnz = -ny;
      ring.normals[i] = tnx * cosY + tnz * sinY;
      ring.normals[i + 1] = tny;
      ring.normals[i + 2] = -tnx * sinY + tnz * cosY;
    }
    parts.push(ring);
  }

  return mergeGeometries(parts);
}

export interface GlbMaterialSpec {
  name: string;
  baseColorFactor?: [number, number, number, number];
  metallicFactor?: number;
  roughnessFactor?: number;
  emissiveFactor?: [number, number, number];
  emissiveStrength?: number;
  alphaMode?: 'OPAQUE' | 'MASK' | 'BLEND';
  doubleSided?: boolean;
  baseColorPng?: Buffer;
  metallicRoughnessPng?: Buffer;
  normalPng?: Buffer;
  normalScale?: number;
  emissivePng?: Buffer;
}

export interface GlbNodeSpec {
  name: string;
  geometry: GeometryData;
  material: GlbMaterialSpec;
  translation?: [number, number, number];
  rotationQuat?: [number, number, number, number];
  scale?: [number, number, number];
}

export function eulerToQuat(rx: number, ry: number, rz: number): [number, number, number, number] {
  const cx = Math.cos(rx * 0.5);
  const sx = Math.sin(rx * 0.5);
  const cy = Math.cos(ry * 0.5);
  const sy = Math.sin(ry * 0.5);
  const cz = Math.cos(rz * 0.5);
  const sz = Math.sin(rz * 0.5);
  return [
    sx * cy * cz + cx * sy * sz,
    cx * sy * cz - sx * cy * sz,
    cx * cy * sz + sx * sy * cz,
    cx * cy * cz - sx * sy * sz,
  ];
}

/**
 * Packs one or more named meshes & their embedded PNG PBR textures into a single
 * spec-compliant glTF 2.0 binary (.glb) Buffer with zero extraneous cameras or lights.
 */
export function buildGlbBuffer(rootName: string, nodesSpec: GlbNodeSpec[]): Buffer {
  const binChunks: Buffer[] = [];
  let binOffset = 0;

  const bufferViews: Array<Record<string, unknown>> = [];
  const accessors: Array<Record<string, unknown>> = [];
  const images: Array<Record<string, unknown>> = [];
  const textures: Array<Record<string, unknown>> = [];
  const materials: Array<Record<string, unknown>> = [];
  const meshes: Array<Record<string, unknown>> = [];
  const nodes: Array<Record<string, unknown>> = [];
  let usesEmissiveStrength = false;

  const appendBin = (buf: Buffer, target?: number): number => {
    const pad = (4 - (binOffset % 4)) % 4;
    if (pad > 0) {
      binChunks.push(Buffer.alloc(pad));
      binOffset += pad;
    }
    const bvIndex = bufferViews.length;
    const bv: Record<string, unknown> = {
      buffer: 0,
      byteOffset: binOffset,
      byteLength: buf.length,
    };
    if (target !== undefined) bv.target = target;
    bufferViews.push(bv);
    binChunks.push(buf);
    binOffset += buf.length;
    return bvIndex;
  };

  const pngCache = new Map<string, number>();

  const addPngTexture = (png: Buffer): number => {
    const key = createHash('sha256').update(png).digest('hex');
    const cached = pngCache.get(key);
    if (cached !== undefined) return cached;

    const bvIndex = appendBin(png);
    const imgIndex = images.length;
    images.push({ bufferView: bvIndex, mimeType: 'image/png' });
    const texIndex = textures.length;
    textures.push({ sampler: 0, source: imgIndex });
    pngCache.set(key, texIndex);
    return texIndex;
  };

  const childIndices: number[] = [];

  for (const spec of nodesSpec) {
    const geo = spec.geometry;
    const posBuf = Buffer.from(geo.positions.buffer, geo.positions.byteOffset, geo.positions.byteLength);
    const nrmBuf = Buffer.from(geo.normals.buffer, geo.normals.byteOffset, geo.normals.byteLength);
    const uvBuf = Buffer.from(geo.uvs.buffer, geo.uvs.byteOffset, geo.uvs.byteLength);
    const idxBuf = Buffer.from(geo.indices.buffer, geo.indices.byteOffset, geo.indices.byteLength);

    // Compute exact POSITION min/max bounds (required by glTF 2.0 spec)
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < geo.positions.length; i += 3) {
      const x = geo.positions[i];
      const y = geo.positions[i + 1];
      const z = geo.positions[i + 2];
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;
    }

    const posBv = appendBin(posBuf, 34962);
    const nrmBv = appendBin(nrmBuf, 34962);
    const uvBv = appendBin(uvBuf, 34962);
    const idxBv = appendBin(idxBuf, 34963);

    const posAcc = accessors.length;
    accessors.push({
      bufferView: posBv,
      componentType: 5126,
      count: geo.positions.length / 3,
      type: 'VEC3',
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ],
    });

    const nrmAcc = accessors.length;
    accessors.push({
      bufferView: nrmBv,
      componentType: 5126,
      count: geo.normals.length / 3,
      type: 'VEC3',
    });

    const uvAcc = accessors.length;
    accessors.push({
      bufferView: uvBv,
      componentType: 5126,
      count: geo.uvs.length / 2,
      type: 'VEC2',
    });

    const idxAcc = accessors.length;
    accessors.push({
      bufferView: idxBv,
      componentType: 5125,
      count: geo.indices.length,
      type: 'SCALAR',
    });

    // Material
    const m = spec.material;
    const pbr: Record<string, unknown> = {
      baseColorFactor: m.baseColorFactor ?? [1, 1, 1, 1],
      metallicFactor: m.metallicFactor ?? 0.0,
      roughnessFactor: m.roughnessFactor ?? 0.85,
    };
    if (m.baseColorPng) {
      pbr.baseColorTexture = { index: addPngTexture(m.baseColorPng) };
    }
    if (m.metallicRoughnessPng) {
      pbr.metallicRoughnessTexture = { index: addPngTexture(m.metallicRoughnessPng) };
    }

    const matJson: Record<string, unknown> = {
      name: m.name,
      pbrMetallicRoughness: pbr,
      alphaMode: m.alphaMode ?? 'OPAQUE',
      doubleSided: m.doubleSided ?? false,
    };
    if (m.normalPng) {
      matJson.normalTexture = {
        index: addPngTexture(m.normalPng),
        scale: m.normalScale ?? 1.0,
      };
    }
    if (m.emissivePng) {
      matJson.emissiveTexture = { index: addPngTexture(m.emissivePng) };
    }
    if (m.emissiveFactor) {
      matJson.emissiveFactor = m.emissiveFactor;
    }
    if (m.emissiveStrength && m.emissiveStrength > 1.0) {
      usesEmissiveStrength = true;
      matJson.extensions = {
        KHR_materials_emissive_strength: {
          emissiveStrength: m.emissiveStrength,
        },
      };
    }

    const matIndex = materials.length;
    materials.push(matJson);

    const meshIndex = meshes.length;
    meshes.push({
      name: `${spec.name}_Mesh`,
      primitives: [
        {
          attributes: {
            POSITION: posAcc,
            NORMAL: nrmAcc,
            TEXCOORD_0: uvAcc,
          },
          indices: idxAcc,
          material: matIndex,
          mode: 4,
        },
      ],
    });

    const nodeJson: Record<string, unknown> = {
      name: spec.name,
      mesh: meshIndex,
    };
    if (spec.translation) nodeJson.translation = spec.translation;
    if (spec.rotationQuat) nodeJson.rotation = spec.rotationQuat;
    if (spec.scale) nodeJson.scale = spec.scale;

    const nodeIndex = nodes.length;
    nodes.push(nodeJson);
    childIndices.push(nodeIndex);
  }

  const rootIndex = nodes.length;
  nodes.push({
    name: rootName,
    children: childIndices,
  });

  // Pad binary buffer to 4-byte alignment
  const binPad = (4 - (binOffset % 4)) % 4;
  if (binPad > 0) {
    binChunks.push(Buffer.alloc(binPad));
    binOffset += binPad;
  }
  const binData = Buffer.concat(binChunks);

  const gltf: Record<string, unknown> = {
    asset: {
      version: '2.0',
      generator: 'DeepSpace3DUniverse-GLBBuilder',
    },
    scene: 0,
    scenes: [{ name: `${rootName}_Scene`, nodes: [rootIndex] }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: binData.length }],
    samplers: [
      {
        magFilter: 9729,
        minFilter: 9987,
        wrapS: 10497,
        wrapT: 33071,
      },
    ],
  };

  if (textures.length > 0) gltf.textures = textures;
  if (images.length > 0) gltf.images = images;
  if (usesEmissiveStrength) {
    gltf.extensionsUsed = ['KHR_materials_emissive_strength'];
  }

  let jsonBuf = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
  if (jsonPad > 0) {
    jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);
  }

  const totalLength = 12 + 8 + jsonBuf.length + 8 + binData.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // 'glTF'
  header.writeUInt32LE(2, 4); // version 2
  header.writeUInt32LE(totalLength, 8);

  const jsonChunkHeader = Buffer.alloc(8);
  jsonChunkHeader.writeUInt32LE(jsonBuf.length, 0);
  jsonChunkHeader.writeUInt32LE(0x4e4f534a, 4); // 'JSON'

  const binChunkHeader = Buffer.alloc(8);
  binChunkHeader.writeUInt32LE(binData.length, 0);
  binChunkHeader.writeUInt32LE(0x004e4942, 4); // 'BIN\0'

  return Buffer.concat([header, jsonChunkHeader, jsonBuf, binChunkHeader, binData]);
}
