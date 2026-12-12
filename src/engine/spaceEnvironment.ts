import * as THREE from 'three';
import { QualityLevel } from '../types/game';
import { createBlackHoleBody, createDistantAlienFleet, createEarthBody } from './celestialBodies';
import {
  createAsteroidTextures,
  createNebulaCloudTexture,
  createPlanetTextures,
  createRingTexture,
  createStarSpriteTexture,
} from './textures';

export interface SpaceEnvironmentRig {
  group: THREE.Group;
  earthCenter: THREE.Vector3;
  earthRadius: number;
  planetCenter: THREE.Vector3;
  planetRadius: number;
  asteroidCenter: THREE.Vector3;
  blackHoleCenter: THREE.Vector3;
  blackHoleRadius: number;
  mothershipPosition: THREE.Vector3;
  alienFleetDirection: THREE.Vector3;
  sunDirection: THREE.Vector3;
  setQuality: (quality: QualityLevel) => void;
  update: (dt: number, elapsedTime: number, shipPosition: THREE.Vector3, camera: THREE.Camera) => void;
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
 * asymmetric boulders, and subtle impact concavities (never a plain sphere or cube).
 */
function createCraggyAsteroidGeometry(seed: number, detail = 2): THREE.BufferGeometry {
  const rand = mulberry32(seed);
  const geo = new THREE.IcosahedronGeometry(1.0, detail);
  const pos = geo.attributes.position;

  // Random axial aspect ratio for realistic irregular rock silhouettes
  const sx = 0.72 + rand() * 0.65;
  const sy = 0.58 + rand() * 0.55;
  const sz = 0.75 + rand() * 0.65;

  // Random 3D wave vectors for ridge displacement + 2 impact crater directions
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
      // Sharpened ridged noise for faceted rock strata
      disp += (1.0 - Math.abs(s) * 1.45) * w.amp;
    }

    for (const c of craters) {
      const dot = v.dot(c.dir);
      if (dot > 1 - c.radius) {
        const u = (dot - (1 - c.radius)) / c.radius;
        // Slight raised rim + recessed interior bowl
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
 * Builds the full cinematic deep-space universe:
 * - Deep cosmic dome gradient
 * - 3-depth parallax starfield + wrapping local space dust
 * - Multi-distance volumetric nebula cloud layers (blue, slate-violet, cold mist)
 * - Colossal ringed planet with true terminator, GLSL atmospheric Fresnel rim & real shadow on rings
 * - Sparse instanced 3D asteroid belt
 */
export function createSpaceEnvironment(
  maxAnisotropy: number,
  initialQuality: QualityLevel,
): SpaceEnvironmentRig {
  const group = new THREE.Group();
  group.name = 'SpaceEnvironment';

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

  // Landmark coordinates defining our 360-degree deep-space sector geography
  const earthCenter = new THREE.Vector3(2150, 480, -1720);
  const earthRadius = 210;
  const planetCenter = new THREE.Vector3(-1240, -240, -2520);
  const planetRadius = 390;
  const asteroidCenter = new THREE.Vector3(220, 35, -3100);
  const blackHoleCenter = new THREE.Vector3(1540, 390, -3560);
  const blackHoleRadius = 215;
  const mothershipPosition = new THREE.Vector3(-120, 95, -4720);

  // Normalized key starlight direction (from upper-right-front so Earth, ringed planet & mothership have dramatic chiaroscuro)
  const sunDirection = new THREE.Vector3(0.76, 0.34, 0.55).normalize();

  // Mount Earth (upper-right starboard sector), Event-Horizon Black Hole (upper-right deep sector),
  // and forever-unreachable Distant Alien Hostile Fleet (port-upper infinite horizon)
  const earthRig = createEarthBody(earthCenter, earthRadius, sunDirection, maxAnisotropy);
  const blackHoleRig = createBlackHoleBody(blackHoleCenter, blackHoleRadius);
  const alienFleetRig = createDistantAlienFleet(
    new THREE.Vector3(-0.76, 0.25, -0.59),
    8400,
    maxAnisotropy,
  );
  group.add(earthRig.group, blackHoleRig.group, alienFleetRig.group);

  // =========================================================================
  // 1. DEEP COSMIC SKY DOME (Subtle abyssal blue-black interstellar gradient)
  // =========================================================================
  const skyDomeGeo = trackGeo(new THREE.SphereGeometry(14000, 32, 24));
  const skyDomeMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        uSunDir: { value: sunDirection.clone() },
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
        varying vec3 vDir;

        void main() {
          vec3 d = normalize(vDir);
          // Deep obsidian space base
          vec3 voidCol = vec3(0.010, 0.015, 0.028);
          // Diagonal galactic Milky Way band tilted across the sky (matches Ark Mothership reference framing)
          float planeDist = abs(d.y * 0.80 - d.x * 0.56 - 0.04);
          float bandWide = exp(-pow(planeDist * 3.2, 1.7));
          float bandCore = exp(-pow(planeDist * 8.5, 1.9));
          // Organic mottled dust lanes inside the galactic band
          float dustNoise =
            0.5 +
            0.28 * sin(d.x * 19.0 + d.y * 13.0 + d.z * 9.0) * cos(d.y * 17.0 - d.z * 14.0) +
            0.22 * sin(d.x * 37.0 - d.z * 29.0);
          float dustLane = smoothstep(0.28, 0.82, dustNoise);

          vec3 nebulaTint = mix(vec3(0.032, 0.056, 0.105), vec3(0.068, 0.064, 0.118), clamp(d.z * 0.5 + 0.5, 0.0, 1.0));
          vec3 milkyCore = vec3(0.145, 0.175, 0.245) * bandCore * dustLane * 0.58;
          // Faint distant starlight scatter near sun direction
          float sunHalo = pow(max(dot(d, uSunDir), 0.0), 18.0) * 0.14;
          vec3 col = voidCol + nebulaTint * bandWide * 0.65 + milkyCore + vec3(0.55, 0.72, 0.96) * sunHalo;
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
  // 2. MULTI-DEPTH PARALLAX STARFIELD + STREAMING COSMIC MICRO-DUST
  // =========================================================================
  const starTex = trackTex(createStarSpriteTexture());

  const createStarLayer = (
    maxCount: number,
    minR: number,
    maxR: number,
    baseSize: number,
    seed: number,
    opacity: number,
  ) => {
    const rand = mulberry32(seed);
    const positions = new Float32Array(maxCount * 3);
    const colors = new Float32Array(maxCount * 3);

    // Restrained realistic astronomical star color temperatures (cold white, blue-white, pale ice, subtle warm ivory)
    const palette = [
      new THREE.Color('#dceaff'),
      new THREE.Color('#f2f7ff'),
      new THREE.Color('#9fc4f5'),
      new THREE.Color('#c6d6ec'),
      new THREE.Color('#e6dfd5'),
    ];

    for (let i = 0; i < maxCount; i++) {
      // Distribute across an expansive volume covering the entire corridor
      const theta = rand() * Math.PI * 2;
      const phi = Math.acos(2 * rand() - 1);
      const r = minR + Math.pow(rand(), 0.7) * (maxR - minR);

      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      positions[i * 3 + 2] = r * Math.cos(phi) - 2400;

      const c = palette[Math.floor(rand() * palette.length)];
      const brightness = 0.45 + Math.pow(rand(), 1.8) * 0.55;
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

  // Far deep celestial stars + mid-corridor parallax stars
  const farStars = createStarLayer(4200, 4800, 11500, 26, 1009, 0.92);
  const midStars = createStarLayer(2200, 750, 4600, 11, 2027, 0.85);
  group.add(farStars.points, midStars.points);

  // Local wrapping cosmic dust motes (gives visceral 3D spatial speed reference around the sub-ship)
  const dustCount = 520;
  const dustBoxSize = 260;
  const dustHalf = dustBoxSize * 0.5;
  const dustPositions = new Float32Array(dustCount * 3);
  const dustColors = new Float32Array(dustCount * 3);
  const dustRand = mulberry32(4409);
  for (let i = 0; i < dustCount; i++) {
    dustPositions[i * 3] = (dustRand() - 0.5) * dustBoxSize;
    dustPositions[i * 3 + 1] = (dustRand() - 0.5) * dustBoxSize;
    dustPositions[i * 3 + 2] = (dustRand() - 0.5) * dustBoxSize;
    const b = 0.35 + dustRand() * 0.45;
    dustColors[i * 3] = 0.68 * b;
    dustColors[i * 3 + 1] = 0.80 * b;
    dustColors[i * 3 + 2] = 0.98 * b;
  }
  const dustGeo = trackGeo(new THREE.BufferGeometry());
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  dustGeo.setAttribute('color', new THREE.BufferAttribute(dustColors, 3));
  const dustMat = trackMat(
    new THREE.PointsMaterial({
      size: 1.35,
      map: starTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    }),
  );
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  dustPoints.frustumCulled = false;
  group.add(dustPoints);

  // =========================================================================
  // 3. VOLUMETRIC MULTI-LAYER DEEP SPACE NEBULA (Different distances, opacities & textures)
  // =========================================================================
  const nebulaTex0 = trackTex(createNebulaCloudTexture(0)); // Deep Prussian/Sapphire Blue
  const nebulaTex1 = trackTex(createNebulaCloudTexture(1)); // Muted Slate-Violet
  const nebulaTex2 = trackTex(createNebulaCloudTexture(2)); // Cold Silver-Blue Mist
  const nebulaTextures = [nebulaTex0, nebulaTex1, nebulaTex2];

  const nebulaGroup = new THREE.Group();
  nebulaGroup.name = 'VolumetricNebula';
  const nebulaSprites: Array<{
    mesh: THREE.Mesh;
    tier: 'far' | 'mid' | 'near';
    baseRotZ: number;
    rotSpeed: number;
  }> = [];

  const cloudPlaneGeo = trackGeo(new THREE.PlaneGeometry(1, 1));
  const nebRand = mulberry32(6131);

  interface NebulaPlacement {
    x: number;
    y: number;
    z: number;
    scale: number;
    opacity: number;
    texIdx: 0 | 1 | 2;
    tier: 'far' | 'mid' | 'near';
    tint: string;
  }

  const placements: NebulaPlacement[] = [];

  // Layer A (Hero Title Vista & Forward Deep Nebula Corridor, Z = -220 to -1600)
  // Layered depth planes with varied opacity & textures so the ship truly flies THROUGH volumetric mist
  for (let i = 0; i < 34; i++) {
    const z = -180 - nebRand() * 1450;
    const radialAngle = nebRand() * Math.PI * 2;
    const radialDist = 110 + nebRand() * 680;
    const x = Math.cos(radialAngle) * radialDist;
    const y = Math.sin(radialAngle) * radialDist * 0.65;
    const texIdx = (i % 3) as 0 | 1 | 2;
    placements.push({
      x,
      y,
      z,
      scale: 460 + nebRand() * 760,
      opacity: 0.08 + nebRand() * 0.14,
      texIdx,
      tier: i < 16 ? 'near' : 'mid',
      tint: texIdx === 0 ? '#5c8ed1' : texIdx === 1 ? '#7d73ab' : '#8cb3dc',
    });
  }

  // Layer B (Vast Mid-Space Cosmic Veil framing the Planet & Asteroid Corridor, Z = -1800 to -4200)
  for (let i = 0; i < 28; i++) {
    const z = -1700 - nebRand() * 2600;
    const x = (nebRand() - 0.5) * 3200;
    const y = (nebRand() - 0.5) * 1800;
    const texIdx = ((i + 1) % 3) as 0 | 1 | 2;
    placements.push({
      x,
      y,
      z,
      scale: 950 + nebRand() * 1350,
      opacity: 0.07 + nebRand() * 0.12,
      texIdx,
      tier: 'mid',
      tint: texIdx === 0 ? '#4270b3' : texIdx === 1 ? '#6b6096' : '#6c92bd',
    });
  }

  // Layer C (Colossal Far Horizon Nebula Curtain behind the Ark Mothership & all around the sky, Z = -4600 to -8500)
  // Silhouettes the matte black 27-cube Ark Mothership against faint ghostly astral clouds!
  for (let i = 0; i < 24; i++) {
    const isBehindMothership = i < 10;
    const x = isBehindMothership
      ? mothershipPosition.x + (nebRand() - 0.5) * 2800
      : (nebRand() - 0.5) * 7500;
    const y = isBehindMothership
      ? mothershipPosition.y + (nebRand() - 0.5) * 1900
      : (nebRand() - 0.5) * 4200;
    const z = isBehindMothership
      ? mothershipPosition.z - 900 - nebRand() * 1900
      : -500 - nebRand() * 7200;
    const texIdx = (i % 3) as 0 | 1 | 2;
    placements.push({
      x,
      y,
      z,
      scale: 1850 + nebRand() * 2300,
      opacity: isBehindMothership ? 0.14 + nebRand() * 0.12 : 0.06 + nebRand() * 0.09,
      texIdx,
      tier: 'far',
      tint: texIdx === 0 ? '#3b6cb0' : texIdx === 1 ? '#5e558c' : '#7ea6d4',
    });
  }

  for (const p of placements) {
    const mat = trackMat(
      new THREE.MeshBasicMaterial({
        map: nebulaTextures[p.texIdx],
        color: new THREE.Color(p.tint),
        transparent: true,
        opacity: p.opacity,
        depthWrite: false,
        blending: THREE.NormalBlending,
        side: THREE.DoubleSide,
      }),
    );
    const mesh = new THREE.Mesh(cloudPlaneGeo, mat);
    mesh.position.set(p.x, p.y, p.z);
    mesh.scale.set(p.scale, p.scale * (0.72 + nebRand() * 0.45), 1);
    const baseRotZ = nebRand() * Math.PI * 2;
    mesh.rotation.set(
      (nebRand() - 0.5) * 0.65,
      (nebRand() - 0.5) * 0.85,
      baseRotZ,
    );
    mesh.renderOrder = p.tier === 'far' ? -3 : p.tier === 'mid' ? -2 : -1;
    nebulaGroup.add(mesh);
    nebulaSprites.push({
      mesh,
      tier: p.tier,
      baseRotZ,
      rotSpeed: (nebRand() - 0.5) * 0.012,
    });
  }

  group.add(nebulaGroup);

  // =========================================================================
  // 4. GIANT RINGED PLANET (Real Terminator, Fresnel Rim Halo & Shadowed Rings)
  // =========================================================================
  const planetGroup = new THREE.Group();
  planetGroup.name = 'RingedPlanet';
  planetGroup.position.copy(planetCenter);

  const planetTextures = createPlanetTextures(maxAnisotropy);
  trackTex(planetTextures.map);
  trackTex(planetTextures.bumpMap);
  trackTex(planetTextures.roughnessMap);

  const planetGeo = trackGeo(new THREE.SphereGeometry(planetRadius, 72, 48));
  const planetMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: planetTextures.map,
      bumpMap: planetTextures.bumpMap,
      bumpScale: 5.5,
      roughnessMap: planetTextures.roughnessMap,
      roughness: 0.92,
      metalness: 0.04,
      envMapIntensity: 0.12, // Keep night side deeply shadowed for authentic sharp terminator!
    }),
  );
  const planetMesh = new THREE.Mesh(planetGeo, planetMat);
  planetMesh.rotation.z = 0.24; // Axial obliquity
  planetGroup.add(planetMesh);

  // Custom GLSL Atmospheric Fresnel Scattering Rim & Eclipsed Backlight Silhouette
  const atmoGeo = trackGeo(new THREE.SphereGeometry(planetRadius * 1.032, 64, 48));
  const atmoMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        uSunDir: { value: sunDirection.clone() },
        uDayColor: { value: new THREE.Color('#7db4f0') },
        uTwilightColor: { value: new THREE.Color('#2a558c') },
      },
      vertexShader: `
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPos.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uSunDir;
        uniform vec3 uDayColor;
        uniform vec3 uTwilightColor;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;

        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float ndotv = max(dot(N, V), 0.0);
          float fresnel = pow(1.0 - ndotv, 3.4);

          float sunDot = dot(N, normalize(uSunDir));
          // Strong scattering along sunlit limb + delicate eclipsed twilight wrap
          float daySide = smoothstep(-0.22, 0.45, sunDot);
          float rimArc = smoothstep(-0.48, 0.08, sunDot) * 0.28;

          vec3 col = mix(uTwilightColor, uDayColor, daySide);
          float alpha = fresnel * (daySide * 0.72 + rimArc);
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.85));
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.FrontSide,
    }),
  );
  const atmoMesh = new THREE.Mesh(atmoGeo, atmoMat);
  planetGroup.add(atmoMesh);

  // Wide Planetary Ring System with real-time analytical sphere shadow projection!
  const ringInner = planetRadius * 1.32;
  const ringOuter = planetRadius * 2.38;
  const ringGeo = trackGeo(new THREE.RingGeometry(ringInner, ringOuter, 128, 1));
  // Remap RingGeometry UVs radially (u = 0 at inner edge, u = 1 at outer edge)
  const rPos = ringGeo.attributes.position;
  const rUv = ringGeo.attributes.uv;
  const vTmp = new THREE.Vector3();
  for (let i = 0; i < rPos.count; i++) {
    vTmp.fromBufferAttribute(rPos, i);
    const radius = vTmp.length();
    const u = THREE.MathUtils.clamp((radius - ringInner) / (ringOuter - ringInner), 0, 1);
    rUv.setXY(i, u, 0.5);
  }
  rUv.needsUpdate = true;

  const ringTex = trackTex(createRingTexture(maxAnisotropy));
  const ringMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        uRingTex: { value: ringTex },
        uSunDir: { value: sunDirection.clone() },
        uPlanetCenter: { value: planetCenter.clone() },
        uPlanetRadius: { value: planetRadius },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPos.xyz;
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform sampler2D uRingTex;
        uniform vec3 uSunDir;
        uniform vec3 uPlanetCenter;
        uniform float uPlanetRadius;
        varying vec2 vUv;
        varying vec3 vWorldPos;

        void main() {
          vec4 tex = texture2D(uRingTex, vUv);
          if (tex.a < 0.01) discard;

          // Ray-sphere occlusion test from ring fragment toward sun
          vec3 rel = vWorldPos - uPlanetCenter;
          vec3 L = normalize(uSunDir);
          float proj = dot(rel, L);
          float shadow = 1.0;
          if (proj < 0.0) {
            vec3 closest = rel - L * proj;
            float distFromAxis = length(closest);
            // Soft penumbra edge across the planetary ring
            shadow = smoothstep(uPlanetRadius * 0.96, uPlanetRadius * 1.04, distFromAxis);
            shadow = mix(0.07, 1.0, shadow);
          }

          // Subtle angle-dependent ice shimmer
          vec3 V = normalize(cameraPosition - vWorldPos);
          float forwardScatter = 0.85 + 0.25 * pow(max(dot(-V, L), 0.0), 3.0);

          vec3 col = tex.rgb * shadow * forwardScatter;
          gl_FragColor = vec4(col, tex.a * 0.92);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );

  const ringMesh = new THREE.Mesh(ringGeo, ringMat);
  ringMesh.rotation.set(Math.PI * 0.43, 0.16, -0.24);
  planetGroup.add(ringMesh);

  group.add(planetGroup);

  // =========================================================================
  // 5. SPARSE VOLUMETRIC 3D ASTEROID BELT (3 sculpted geometries x InstancedMesh)
  // =========================================================================
  const asteroidTextures = createAsteroidTextures(maxAnisotropy);
  trackTex(asteroidTextures.map);
  trackTex(asteroidTextures.bumpMap);

  const asteroidMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#666d78'),
      map: asteroidTextures.map,
      bumpMap: asteroidTextures.bumpMap,
      bumpScale: 0.45,
      roughness: 0.92,
      metalness: 0.12,
      envMapIntensity: 0.22,
    }),
  );

  const rockGeos = [
    trackGeo(createCraggyAsteroidGeometry(901, 2)),
    trackGeo(createCraggyAsteroidGeometry(902, 2)),
    trackGeo(createCraggyAsteroidGeometry(903, 2)),
  ];

  const maxPerBatch = 120; // 360 total sculpted 3D asteroids on High quality
  interface AsteroidState {
    pos: THREE.Vector3;
    rot: THREE.Euler;
    rotVel: THREE.Vector3;
    scale: number;
  }

  const asteroidBatches: Array<{
    mesh: THREE.InstancedMesh;
    states: AsteroidState[];
  }> = [];

  const astRand = mulberry32(9973);
  const dummy = new THREE.Object3D();
  const tintColor = new THREE.Color();

  for (let b = 0; b < 3; b++) {
    const mesh = new THREE.InstancedMesh(rockGeos[b], asteroidMat, maxPerBatch);
    mesh.frustumCulled = false;
    const states: AsteroidState[] = [];

    for (let i = 0; i < maxPerBatch; i++) {
      // Sweeping sparse belt between planet & mothership (Z = -2450 to -3950)
      let x = asteroidCenter.x + (astRand() - 0.5) * 1950;
      let y = asteroidCenter.y + (astRand() - 0.5) * 680;
      const z = asteroidCenter.z + (astRand() - 0.5) * 1450;

      // Guarantee a clear scenic flight lane through the auto-cruise centerline so the ship glides safely past nearby boulders
      const laneX = 180 + Math.sin((z + 3100) * 0.0022) * 160;
      const laneY = 25;
      const dx = x - laneX;
      const dy = y - laneY;
      const distFromLane = Math.sqrt(dx * dx + dy * dy);
      if (distFromLane < 68) {
        const pushAngle = Math.atan2(dy || 1, dx || 1);
        x = laneX + Math.cos(pushAngle) * (72 + astRand() * 90);
        y = laneY + Math.sin(pushAngle) * (72 + astRand() * 75);
      }

      // Power-law asteroid size distribution: many small/medium rocks + occasional monumental crags
      const scale = 3.5 + Math.pow(astRand(), 2.4) * 34;

      const state: AsteroidState = {
        pos: new THREE.Vector3(x, y, z),
        rot: new THREE.Euler(astRand() * Math.PI * 2, astRand() * Math.PI * 2, astRand() * Math.PI * 2),
        rotVel: new THREE.Vector3(
          (astRand() - 0.5) * 0.14,
          (astRand() - 0.5) * 0.16,
          (astRand() - 0.5) * 0.12,
        ),
        scale,
      };
      states.push(state);

      dummy.position.copy(state.pos);
      dummy.rotation.copy(state.rot);
      dummy.scale.setScalar(state.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);

      // Subtle mineral tint variation across dark basalt / iron-silicate tones
      const shade = 0.65 + astRand() * 0.45;
      tintColor.setRGB(shade, shade * 1.02, shade * 1.07);
      mesh.setColorAt(i, tintColor);
    }

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
    asteroidBatches.push({ mesh, states });
  }

  // Quality scaling controller (adjusts draw counts cleanly without recreating WebGL buffers)
  const setQuality = (quality: QualityLevel) => {
    const starRatio = quality === 'high' ? 1.0 : quality === 'medium' ? 0.65 : 0.38;
    farStars.points.geometry.setDrawRange(0, Math.floor(farStars.maxCount * starRatio));
    midStars.points.geometry.setDrawRange(0, Math.floor(midStars.maxCount * starRatio));
    dustPoints.geometry.setDrawRange(0, Math.floor(dustCount * starRatio));

    const astRatio = quality === 'high' ? 1.0 : quality === 'medium' ? 0.62 : 0.35;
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
  };

  setQuality(initialQuality);

  // Per-frame subtle cosmic motion (zero allocations)
  const update = (
    dt: number,
    elapsedTime: number,
    shipPosition: THREE.Vector3,
    camera: THREE.Camera,
  ) => {
    // Keep deep sky dome centered on camera/ship so horizon never shifts
    skyDome.position.copy(shipPosition);

    // Update Earth rotation/clouds, Event-Horizon Black Hole, and horizon-locked Alien Hostile Fleet
    earthRig.update(dt);
    blackHoleRig.update(dt, elapsedTime, camera);
    alienFleetRig.update(elapsedTime, shipPosition);

    // Slow dignified rotation of the giant planet
    planetMesh.rotation.y += dt * 0.0045;

    // Gentle drift of volumetric nebula layers
    for (let i = 0; i < nebulaSprites.length; i++) {
      const n = nebulaSprites[i];
      if (n.mesh.visible) {
        n.mesh.rotation.z = n.baseRotZ + elapsedTime * n.rotSpeed;
      }
    }

    // Wrap local cosmic micro-dust around the ship so you always perceive subtle 3D velocity
    const posAttr = dustGeo.attributes.position as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const sx = shipPosition.x;
    const sy = shipPosition.y;
    const sz = shipPosition.z;
    for (let i = 0; i < dustCount; i++) {
      const i3 = i * 3;
      let dx = arr[i3] - sx;
      let dy = arr[i3 + 1] - sy;
      let dz = arr[i3 + 2] - sz;

      if (dx > dustHalf) arr[i3] -= dustBoxSize;
      else if (dx < -dustHalf) arr[i3] += dustBoxSize;

      if (dy > dustHalf) arr[i3 + 1] -= dustBoxSize;
      else if (dy < -dustHalf) arr[i3 + 1] += dustBoxSize;

      if (dz > dustHalf) arr[i3 + 2] -= dustBoxSize;
      else if (dz < -dustHalf) arr[i3 + 2] += dustBoxSize;
    }
    posAttr.needsUpdate = true;

    // Slow tumbling rotation of the 3D asteroid belt
    for (let b = 0; b < asteroidBatches.length; b++) {
      const batch = asteroidBatches[b];
      const count = batch.mesh.count;
      for (let i = 0; i < count; i++) {
        const st = batch.states[i];
        st.rot.x += st.rotVel.x * dt;
        st.rot.y += st.rotVel.y * dt;
        st.rot.z += st.rotVel.z * dt;
        dummy.position.copy(st.pos);
        dummy.rotation.copy(st.rot);
        dummy.scale.setScalar(st.scale);
        dummy.updateMatrix();
        batch.mesh.setMatrixAt(i, dummy.matrix);
      }
      batch.mesh.instanceMatrix.needsUpdate = true;
    }
  };

  const dispose = () => {
    earthRig.dispose();
    blackHoleRig.dispose();
    alienFleetRig.dispose();
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
    textures.forEach((t) => t.dispose());
  };

  return {
    group,
    earthCenter,
    earthRadius,
    planetCenter,
    planetRadius,
    asteroidCenter,
    blackHoleCenter,
    blackHoleRadius,
    mothershipPosition,
    alienFleetDirection: alienFleetRig.direction,
    sunDirection,
    setQuality,
    update,
    dispose,
  };
}
