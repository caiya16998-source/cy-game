import * as THREE from 'three';
import { QualityLevel } from '../types/game';

export interface SpacetimeStormRig {
  group: THREE.Group;
  setQuality: (quality: QualityLevel) => void;
  update: (
    dt: number,
    elapsedTime: number,
    shipPos: THREE.Vector3,
    shipQuat: THREE.Quaternion,
    shipSpeed: number,
    intensity: number,
  ) => void;
  dispose: () => void;
}

interface LightningBoltState {
  layer: 'near' | 'mid' | 'far';
  timer: number;
  duration: number;
  cooldown: number;
  active: boolean;
  flashOrigin: THREE.Vector3;
  maxSegments: number;
  segmentCount: number;
  geometry: THREE.BufferGeometry;
  material: THREE.LineBasicMaterial;
  line: THREE.LineSegments;
}

interface EnergyRayItem {
  offset: THREE.Vector3;
  dir: THREE.Vector3;
  speed: number;
  length: number;
  color: THREE.Color;
}

/**
 * Generates jagged branching tree-like lightning bolt segments into a pre-allocated Float32Array
 * (zero per-frame GC allocations).
 */
function buildForkedLightningSegments(
  outPos: Float32Array,
  maxSegments: number,
  start: THREE.Vector3,
  end: THREE.Vector3,
  jitter: number,
  branchChance: number,
): number {
  let segCursor = 0;

  const pushSeg = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
    if (segCursor >= maxSegments) return;
    const base = segCursor * 6;
    outPos[base] = ax;
    outPos[base + 1] = ay;
    outPos[base + 2] = az;
    outPos[base + 3] = bx;
    outPos[base + 4] = by;
    outPos[base + 5] = bz;
    segCursor++;
  };

  const trunkSteps = 14;
  let prevX = start.x;
  let prevY = start.y;
  let prevZ = start.z;

  for (let i = 1; i <= trunkSteps; i++) {
    const t = i / trunkSteps;
    const env = Math.sin(t * Math.PI);
    const nx = THREE.MathUtils.lerp(start.x, end.x, t) + (Math.random() - 0.5) * jitter * env;
    const ny = THREE.MathUtils.lerp(start.y, end.y, t) + (Math.random() - 0.5) * jitter * env;
    const nz = THREE.MathUtils.lerp(start.z, end.z, t) + (Math.random() - 0.5) * jitter * env * 0.7;

    pushSeg(prevX, prevY, prevZ, nx, ny, nz);

    // Forked tree-like secondary branch
    if (i > 2 && i < trunkSteps - 1 && Math.random() < branchChance && segCursor < maxSegments - 8) {
      const bSteps = 5 + Math.floor(Math.random() * 4);
      const bDirX = (Math.random() - 0.5) * 1.4;
      const bDirY = (Math.random() - 0.5) * 1.4;
      const bDirZ = (Math.random() - 0.5) * 1.1;
      const bLen = jitter * (0.45 + Math.random() * 0.55);
      let bx0 = nx;
      let by0 = ny;
      let bz0 = nz;

      for (let b = 1; b <= bSteps; b++) {
        const bt = b / bSteps;
        const bx1 = bx0 + (bDirX * bLen) / bSteps + (Math.random() - 0.5) * jitter * 0.28 * bt;
        const by1 = by0 + (bDirY * bLen) / bSteps + (Math.random() - 0.5) * jitter * 0.28 * bt;
        const bz1 = bz0 + (bDirZ * bLen) / bSteps + (Math.random() - 0.5) * jitter * 0.24 * bt;
        pushSeg(bx0, by0, bz0, bx1, by1, bz1);

        // Occasional fine tertiary twig
        if (b === 2 && Math.random() < 0.45 && segCursor < maxSegments - 3) {
          const tx1 = bx1 + (Math.random() - 0.5) * jitter * 0.42;
          const ty1 = by1 + (Math.random() - 0.5) * jitter * 0.42;
          const tz1 = bz1 + (Math.random() - 0.5) * jitter * 0.35;
          pushSeg(bx1, by1, bz1, tx1, ty1, tz1);
        }

        bx0 = bx1;
        by0 = by1;
        bz0 = bz1;
      }
    }

    prevX = nx;
    prevY = ny;
    prevZ = nz;
  }

  return segCursor;
}

/**
 * Builds the immersive Spacetime Warp Tunnel, Multi-Layer Cosmic Lightning Storm,
 * Stretched Hyperspace Star Trails, and Multi-Directional Energy Ray Field.
 *
 * Activates smoothly upon entering the Black Hole Portal and dissipates cleanly
 * as the player emerges into Azure Planet space, with restrained luminance so
 * Bloom never washes out the pilot's forward sightline.
 */
export function createSpacetimeStorm(initialQuality: QualityLevel): SpacetimeStormRig {
  const group = new THREE.Group();
  group.name = 'SpacetimeStormSystem';
  group.visible = false;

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

  // =========================================================================
  // 1. SPACETIME WARP TUNNEL (Twisting, undulating blue-violet-white ribbons)
  // =========================================================================
  const tunnelRadius = 175;
  const tunnelLength = 1280;
  const tunnelGeo = trackGeo(new THREE.CylinderGeometry(tunnelRadius, tunnelRadius * 1.12, tunnelLength, 48, 36, true));
  // Align cylinder axis along Z (open tunnel facing ship -Z)
  tunnelGeo.rotateX(Math.PI * 0.5);

  const tunnelMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 0 },
        uSpeed: { value: 1 },
      },
      vertexShader: `
        uniform float uTime;
        uniform float uIntensity;
        varying vec2 vUv;
        varying float vDepthFade;

        void main() {
          vUv = uv;
          vec3 p = position;

          // Spatial folding, twisting & wave undulation along the tunnel walls
          float zNorm = (p.z / 640.0); // -1..1
          float twist = zNorm * 1.65 + uTime * 0.55;
          float c = cos(twist * 0.45 * uIntensity);
          float s = sin(twist * 0.45 * uIntensity);
          vec2 twisted = vec2(p.x * c - p.y * s, p.x * s + p.y * c);
          float fold = 1.0 + 0.14 * sin(zNorm * 7.5 - uTime * 2.8) * cos(atan(p.y, p.x) * 3.0 + uTime * 1.1);
          p.xy = twisted * fold;

          // Smooth fade at both ends of the wormhole tube
          vDepthFade = smoothstep(0.0, 0.22, uv.y) * smoothstep(1.0, 0.78, uv.y);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uIntensity;
        uniform float uSpeed;
        varying vec2 vUv;
        varying float vDepthFade;

        float hash21(vec2 p) {
          p = fract(p * vec2(234.34, 435.345));
          p += dot(p, p + 34.23);
          return fract(p.x * p.y);
        }

        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
            mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }

        void main() {
          float angleU = vUv.x;
          float flowV = vUv.y * 5.2 - uTime * (1.25 + uSpeed * 0.45);

          // Spiraling longitudinal blue, violet, and crisp white energy ribbons
          float swirl = angleU * 6.28318 + sin(vUv.y * 9.0 - uTime * 1.8) * 0.55;
          float ribbonA = pow(0.5 + 0.5 * sin(swirl * 5.0 + flowV * 2.1), 4.0);
          float ribbonB = pow(0.5 + 0.5 * sin(swirl * 9.0 - flowV * 3.2 + 1.4), 5.0);
          float plasmaNoise = noise(vec2(angleU * 14.0, flowV * 3.4));
          float warpFold = smoothstep(0.32, 0.85, plasmaNoise);

          // Gravitational wave shimmer ripples
          float waveRing = pow(0.5 + 0.5 * sin(vUv.y * 28.0 - uTime * 5.4), 6.0) * 0.35;

          vec3 deepViolet = vec3(0.32, 0.18, 0.72);
          vec3 electricBlue = vec3(0.22, 0.58, 0.96);
          vec3 silverWhite = vec3(0.82, 0.92, 1.0);

          vec3 col = mix(deepViolet, electricBlue, clamp(ribbonA * 0.8 + warpFold * 0.5, 0.0, 1.0));
          col = mix(col, silverWhite, clamp(ribbonB * 0.72 + waveRing, 0.0, 0.85));

          float density = (ribbonA * 0.44 + ribbonB * 0.36 + warpFold * 0.24 + waveRing * 0.32);
          // Restrained alpha so the center view & ship silhouette stay sharp and never overexpose
          float alpha = density * vDepthFade * uIntensity * 0.42;
          if (alpha < 0.008) discard;

          gl_FragColor = vec4(col * 0.82, clamp(alpha, 0.0, 0.56));
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
    }),
  );
  const tunnelMesh = new THREE.Mesh(tunnelGeo, tunnelMat);
  tunnelMesh.frustumCulled = false;
  tunnelMesh.renderOrder = -2;
  group.add(tunnelMesh);

  // Inner concentric gravitational refraction veil (subtle secondary warp ring layer)
  const innerTunnelGeo = trackGeo(new THREE.CylinderGeometry(86, 98, 720, 32, 16, true));
  innerTunnelGeo.rotateX(Math.PI * 0.5);
  const innerTunnelMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uIntensity;
        varying vec2 vUv;
        void main() {
          float fade = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
          float streaks = pow(0.5 + 0.5 * sin(vUv.x * 62.8318 + sin(vUv.y * 12.0 - uTime * 3.5) * 1.4), 7.0);
          float pulse = 0.55 + 0.45 * sin(vUv.y * 18.0 - uTime * 6.0);
          vec3 col = mix(vec3(0.42, 0.34, 0.92), vec3(0.75, 0.90, 1.0), pulse);
          float alpha = streaks * fade * uIntensity * 0.24;
          if (alpha < 0.006) discard;
          gl_FragColor = vec4(col * 0.78, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
    }),
  );
  const innerTunnelMesh = new THREE.Mesh(innerTunnelGeo, innerTunnelMat);
  innerTunnelMesh.frustumCulled = false;
  innerTunnelMesh.renderOrder = -1;
  group.add(innerTunnelMesh);

  // =========================================================================
  // 2. STRETCHED HYPERSPACE STAR TRAILS (Backward velocity streaks)
  // =========================================================================
  const maxStreaks = 160;
  const streakPositions = new Float32Array(maxStreaks * 6);
  const streakColors = new Float32Array(maxStreaks * 6);
  const streakData = Array.from({ length: maxStreaks }, () => {
    const angle = Math.random() * Math.PI * 2;
    const rad = 24 + Math.random() * 210;
    return {
      x: Math.cos(angle) * rad,
      y: Math.sin(angle) * rad,
      z: -620 + Math.random() * 820,
      speedMul: 0.7 + Math.random() * 1.1,
      baseLen: 18 + Math.random() * 44,
    };
  });

  const streakPalette = [
    new THREE.Color('#d8eeff'),
    new THREE.Color('#7ec4ff'),
    new THREE.Color('#a78bfa'),
    new THREE.Color('#f1f5f9'),
  ];
  for (let i = 0; i < maxStreaks; i++) {
    const c = streakPalette[i % streakPalette.length];
    const i6 = i * 6;
    // Bright leading head -> softer fading tail
    streakColors[i6] = c.r;
    streakColors[i6 + 1] = c.g;
    streakColors[i6 + 2] = c.b;
    streakColors[i6 + 3] = c.r * 0.16;
    streakColors[i6 + 4] = c.g * 0.22;
    streakColors[i6 + 5] = c.b * 0.38;
  }

  const streakGeo = trackGeo(new THREE.BufferGeometry());
  streakGeo.setAttribute('position', new THREE.BufferAttribute(streakPositions, 3));
  streakGeo.setAttribute('color', new THREE.BufferAttribute(streakColors, 3));
  const streakMat = trackMat(
    new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const streakLines = new THREE.LineSegments(streakGeo, streakMat);
  streakLines.frustumCulled = false;
  group.add(streakLines);

  // =========================================================================
  // 3. MULTI-LAYER COSMIC LIGHTNING STORM (Near, Mid & Far Forked Bolts + Flash Light)
  // =========================================================================
  const boltConfigs: Array<{ layer: 'near' | 'mid' | 'far'; count: number; maxSegs: number }> = [
    { layer: 'near', count: 4, maxSegs: 42 },
    { layer: 'mid', count: 5, maxSegs: 48 },
    { layer: 'far', count: 5, maxSegs: 52 },
  ];

  const bolts: LightningBoltState[] = [];
  for (const cfg of boltConfigs) {
    for (let i = 0; i < cfg.count; i++) {
      const arr = new Float32Array(cfg.maxSegs * 6);
      const geo = trackGeo(new THREE.BufferGeometry());
      geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      geo.setDrawRange(0, 0);

      const mat = trackMat(
        new THREE.LineBasicMaterial({
          color: cfg.layer === 'far' ? '#8fb8ff' : cfg.layer === 'mid' ? '#bae6fd' : '#e0f4ff',
          transparent: true,
          opacity: 0,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );

      const line = new THREE.LineSegments(geo, mat);
      line.frustumCulled = false;
      group.add(line);

      bolts.push({
        layer: cfg.layer,
        timer: 0,
        duration: 0.22 + Math.random() * 0.24,
        cooldown: Math.random() * 1.4,
        active: false,
        flashOrigin: new THREE.Vector3(),
        maxSegments: cfg.maxSegs,
        segmentCount: 0,
        geometry: geo,
        material: mat,
        line,
      });
    }
  }

  // Dynamic brief lightning flash light illuminating ship armor when near/mid bolts strike
  const flashLight = new THREE.PointLight('#8ad4ff', 0, 520, 1.5);
  group.add(flashLight);

  // =========================================================================
  // 4. DENSE MULTI-DIRECTIONAL COSMIC ENERGY RAYS (Blue-white, Violet & Crimson accents)
  // =========================================================================
  const maxRays = 110;
  const rayPositions = new Float32Array(maxRays * 6);
  const rayColors = new Float32Array(maxRays * 6);
  const rays: EnergyRayItem[] = [];

  for (let i = 0; i < maxRays; i++) {
    const rChoice = Math.random();
    // Mostly electric blue-white & violet, plus sparse crimson-red energy bursts
    const col =
      rChoice < 0.52
        ? new THREE.Color('#9ad7ff')
        : rChoice < 0.86
          ? new THREE.Color('#9d7aff')
          : new THREE.Color('#e0485e');

    // Varied oblique trajectories cutting across space with clear 3D perspective depth
    const dir = new THREE.Vector3(
      (Math.random() - 0.5) * 1.35,
      (Math.random() - 0.5) * 1.15,
      0.75 + Math.random() * 1.35,
    ).normalize();

    rays.push({
      offset: new THREE.Vector3(
        (Math.random() - 0.5) * 540,
        (Math.random() - 0.5) * 340,
        -520 + Math.random() * 760,
      ),
      dir,
      speed: 220 + Math.random() * 340,
      length: 34 + Math.random() * 88,
      color: col,
    });

    const i6 = i * 6;
    rayColors[i6] = col.r;
    rayColors[i6 + 1] = col.g;
    rayColors[i6 + 2] = col.b;
    rayColors[i6 + 3] = col.r * 0.14;
    rayColors[i6 + 4] = col.g * 0.14;
    rayColors[i6 + 5] = col.b * 0.18;
  }

  const rayGeo = trackGeo(new THREE.BufferGeometry());
  rayGeo.setAttribute('position', new THREE.BufferAttribute(rayPositions, 3));
  rayGeo.setAttribute('color', new THREE.BufferAttribute(rayColors, 3));
  const rayMat = trackMat(
    new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const rayLines = new THREE.LineSegments(rayGeo, rayMat);
  rayLines.frustumCulled = false;
  group.add(rayLines);

  let activeStreakCount = maxStreaks;
  let activeRayCount = maxRays;
  let activeBoltLimit = bolts.length;

  const setQuality = (quality: QualityLevel) => {
    const ratio = quality === 'high' ? 1.0 : quality === 'medium' ? 0.65 : 0.38;
    activeStreakCount = Math.floor(maxStreaks * ratio);
    activeRayCount = Math.floor(maxRays * ratio);
    activeBoltLimit = Math.max(4, Math.floor(bolts.length * ratio));
    streakGeo.setDrawRange(0, activeStreakCount * 2);
    rayGeo.setDrawRange(0, activeRayCount * 2);
    for (let i = 0; i < bolts.length; i++) {
      bolts[i].line.visible = i < activeBoltLimit;
    }
  };
  setQuality(initialQuality);

  // Reusable scratch vectors (zero GC in loop)
  const _start = new THREE.Vector3();
  const _end = new THREE.Vector3();
  const _forward = new THREE.Vector3();
  const _alignQuat = new THREE.Quaternion();
  const _euler = new THREE.Euler(0, 0, 0, 'YXZ');

  const update = (
    dt: number,
    elapsedTime: number,
    shipPos: THREE.Vector3,
    shipQuat: THREE.Quaternion,
    shipSpeed: number,
    intensity: number,
  ) => {
    if (intensity <= 0.004) {
      group.visible = false;
      flashLight.intensity = 0;
      return;
    }

    group.visible = true;

    // Anchor local storm volume around the ship while aligning softly with ship heading (zero jarring roll)
    group.position.copy(shipPos);
    _euler.setFromQuaternion(shipQuat, 'YXZ');
    _alignQuat.setFromEuler(_euler.set(_euler.x * 0.55, _euler.y, 0, 'YXZ'));
    group.quaternion.slerp(_alignQuat, 1 - Math.exp(-3.5 * dt));

    const speedFactor = THREE.MathUtils.clamp(shipSpeed / 55, 0.4, 2.2);

    // 1. Update Spacetime Tunnel shaders
    tunnelMat.uniforms.uTime.value = elapsedTime;
    tunnelMat.uniforms.uIntensity.value = intensity;
    tunnelMat.uniforms.uSpeed.value = speedFactor;
    innerTunnelMat.uniforms.uTime.value = elapsedTime;
    innerTunnelMat.uniforms.uIntensity.value = intensity;

    // 2. Update Stretched Star Trails streaming rapidly backward (+Z)
    const sPosAttr = streakGeo.attributes.position as THREE.BufferAttribute;
    const sArr = sPosAttr.array as Float32Array;
    for (let i = 0; i < activeStreakCount; i++) {
      const st = streakData[i];
      st.z += (170 + shipSpeed * 3.4) * st.speedMul * dt;
      if (st.z > 210) {
        st.z -= 830;
        const a = Math.random() * Math.PI * 2;
        const r = 24 + Math.random() * 210;
        st.x = Math.cos(a) * r;
        st.y = Math.sin(a) * r;
      }
      const len = st.baseLen * (0.65 + speedFactor * 0.85) * intensity;
      const i6 = i * 6;
      sArr[i6] = st.x;
      sArr[i6 + 1] = st.y;
      sArr[i6 + 2] = st.z;
      sArr[i6 + 3] = st.x;
      sArr[i6 + 4] = st.y;
      sArr[i6 + 5] = st.z + len;
    }
    sPosAttr.needsUpdate = true;
    streakMat.opacity = intensity * 0.72;

    // 3. Update Multi-Layer Forked Cosmic Lightning Bolts + Transient Lighting Flash
    let peakFlash = 0;
    for (let i = 0; i < activeBoltLimit; i++) {
      const bolt = bolts[i];
      if (!bolt.active) {
        bolt.cooldown -= dt * (0.65 + intensity * 0.85);
        bolt.material.opacity = 0;
        if (bolt.cooldown <= 0) {
          bolt.active = true;
          bolt.timer = 0;
          bolt.duration = 0.16 + Math.random() * 0.24;

          // Position bolt according to its depth layer around the corridor
          const radialMin = bolt.layer === 'near' ? 28 : bolt.layer === 'mid' ? 75 : 155;
          const radialMax = bolt.layer === 'near' ? 92 : bolt.layer === 'mid' ? 190 : 340;
          const zMin = bolt.layer === 'near' ? -220 : bolt.layer === 'mid' ? -460 : -720;
          const zMax = bolt.layer === 'near' ? -18 : bolt.layer === 'mid' ? -110 : -240;

          const a1 = Math.random() * Math.PI * 2;
          const r1 = radialMin + Math.random() * (radialMax - radialMin);
          const z1 = zMin + Math.random() * (zMax - zMin);
          _start.set(Math.cos(a1) * r1, Math.sin(a1) * r1, z1);

          const span = bolt.layer === 'near' ? 85 : bolt.layer === 'mid' ? 175 : 320;
          const a2 = a1 + (Math.random() - 0.5) * 1.9;
          const r2 = radialMin + Math.random() * (radialMax - radialMin);
          _end.set(
            Math.cos(a2) * r2 + (Math.random() - 0.5) * span * 0.35,
            Math.sin(a2) * r2 + (Math.random() - 0.5) * span * 0.35,
            z1 + (Math.random() - 0.5) * span * 0.85,
          );

          const jitter = bolt.layer === 'near' ? 22 : bolt.layer === 'mid' ? 42 : 76;
          const posAttr = bolt.geometry.attributes.position as THREE.BufferAttribute;
          bolt.segmentCount = buildForkedLightningSegments(
            posAttr.array as Float32Array,
            bolt.maxSegments,
            _start,
            _end,
            jitter,
            bolt.layer === 'far' ? 0.42 : 0.34,
          );
          posAttr.needsUpdate = true;
          bolt.geometry.setDrawRange(0, bolt.segmentCount * 2);
          bolt.flashOrigin.copy(_start).lerp(_end, 0.5);
        }
      } else {
        bolt.timer += dt;
        const progress = bolt.timer / bolt.duration;
        if (progress >= 1) {
          bolt.active = false;
          bolt.cooldown =
            bolt.layer === 'near'
              ? 0.55 + Math.random() * 1.45
              : bolt.layer === 'mid'
                ? 0.35 + Math.random() * 1.05
                : 0.28 + Math.random() * 0.9;
          bolt.material.opacity = 0;
          bolt.geometry.setDrawRange(0, 0);
        } else {
          // Double-pulse electrical discharge flicker envelope
          const flicker =
            progress < 0.25
              ? 1.0
              : progress < 0.45
                ? 0.35
                : progress < 0.65
                  ? 0.82
                  : (1.0 - progress) * 2.4;
          const layerAlpha = bolt.layer === 'near' ? 0.88 : bolt.layer === 'mid' ? 0.72 : 0.54;
          bolt.material.opacity = THREE.MathUtils.clamp(flicker * layerAlpha * intensity, 0, 0.92);

          if (bolt.layer !== 'far') {
            const contrib = flicker * (bolt.layer === 'near' ? 1.0 : 0.55);
            if (contrib > peakFlash) {
              peakFlash = contrib;
              flashLight.position.copy(bolt.flashOrigin);
            }
          }
        }
      }
    }

    // Brief restrained dynamic lighting pulse on hull (never overexposes Bloom)
    const targetFlashIntensity = peakFlash * intensity * 4.2;
    flashLight.intensity = THREE.MathUtils.damp(flashLight.intensity, targetFlashIntensity, 14, dt);

    // 4. Update Multi-Directional Cosmic Energy Rays
    const rPosAttr = rayGeo.attributes.position as THREE.BufferAttribute;
    const rArr = rPosAttr.array as Float32Array;
    for (let i = 0; i < activeRayCount; i++) {
      const ray = rays[i];
      ray.offset.addScaledVector(ray.dir, ray.speed * dt);
      if (
        ray.offset.z > 240 ||
        Math.abs(ray.offset.x) > 340 ||
        Math.abs(ray.offset.y) > 240
      ) {
        ray.offset.set(
          (Math.random() - 0.5) * 460,
          (Math.random() - 0.5) * 290,
          -560 + Math.random() * 160,
        );
      }

      const i6 = i * 6;
      const len = ray.length * (0.7 + intensity * 0.6);
      rArr[i6] = ray.offset.x;
      rArr[i6 + 1] = ray.offset.y;
      rArr[i6 + 2] = ray.offset.z;
      rArr[i6 + 3] = ray.offset.x - ray.dir.x * len;
      rArr[i6 + 4] = ray.offset.y - ray.dir.y * len;
      rArr[i6 + 5] = ray.offset.z - ray.dir.z * len;
    }
    rPosAttr.needsUpdate = true;
    rayMat.opacity = intensity * 0.62;
    void _forward;
  };

  const dispose = () => {
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
  };

  return { group, setQuality, update, dispose };
}
