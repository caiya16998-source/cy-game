import * as THREE from 'three';
import { createEarthTextures } from './textures';

export interface EarthRig {
  group: THREE.Group;
  center: THREE.Vector3;
  radius: number;
  update: (dt: number) => void;
  dispose: () => void;
}

export interface BlackHoleRig {
  group: THREE.Group;
  center: THREE.Vector3;
  eventHorizonRadius: number;
  update: (dt: number, elapsedTime: number, camera: THREE.Camera) => void;
  dispose: () => void;
}

export interface AzurePlanetRig {
  group: THREE.Group;
  center: THREE.Vector3;
  radius: number;
  update: (dt: number) => void;
  dispose: () => void;
}

/**
 * Builds humanity's homeworld — 3D Earth (地球):
 * - High-resolution procedural continents, deep cerulean oceans with specular sun-glint, polar ice caps
 * - Separate gently drifting 3D white cloud shell casting subtle depth over the surface
 * - Delicate warm golden night-side city lights appearing only across the dark terminator
 * - Rayleigh-scattering azure atmospheric Fresnel halo along the sunlit & twilight limb
 */
export function createEarthBody(
  position: THREE.Vector3,
  radius: number,
  sunDirection: THREE.Vector3,
  maxAnisotropy: number,
): EarthRig {
  const group = new THREE.Group();
  group.name = 'Earth';
  group.position.copy(position);

  const textures = createEarthTextures(maxAnisotropy);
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

  // Axial tilt (23.4°)
  const axialTilt = new THREE.Group();
  axialTilt.rotation.z = THREE.MathUtils.degToRad(23.4);
  axialTilt.rotation.x = THREE.MathUtils.degToRad(10);
  group.add(axialTilt);

  // 1. Primary Earth Surface Sphere (oceans reflect sunlight cleanly, continents stay matte)
  const earthGeo = trackGeo(new THREE.SphereGeometry(radius, 72, 48));
  const earthMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.map,
      bumpMap: textures.bumpMap,
      bumpScale: 3.4,
      roughnessMap: textures.roughnessMap,
      roughness: 0.92,
      metalness: 0.08,
      envMapIntensity: 0.14,
    }),
  );
  const earthMesh = new THREE.Mesh(earthGeo, earthMat);
  // Orient recognizable Americas/Atlantic sunlit face toward the approaching ship
  earthMesh.rotation.y = 1.95;
  axialTilt.add(earthMesh);

  // 2. Night-Side City Lights Shader Shell (visible strictly on the dark shadowed hemisphere)
  const nightGeo = trackGeo(new THREE.SphereGeometry(radius * 1.0025, 64, 40));
  const nightMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        uNightMap: { value: textures.nightLightsMap },
        uSunDir: { value: sunDirection.clone().normalize() },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        void main() {
          vUv = uv;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D uNightMap;
        uniform vec3 uSunDir;
        varying vec2 vUv;
        varying vec3 vWorldNormal;

        void main() {
          float sunDot = dot(normalize(vWorldNormal), normalize(uSunDir));
          float nightMask = smoothstep(0.08, -0.26, sunDot);
          vec3 lights = texture2D(uNightMap, vUv).rgb * nightMask * 0.85;
          float alpha = max(lights.r, max(lights.g, lights.b));
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(lights, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const nightMesh = new THREE.Mesh(nightGeo, nightMat);
  nightMesh.rotation.y = earthMesh.rotation.y;
  axialTilt.add(nightMesh);

  // 3. Elevated Swirling Atmospheric Cloud Deck
  const cloudGeo = trackGeo(new THREE.SphereGeometry(radius * 1.013, 64, 44));
  const cloudMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.cloudsMap,
      transparent: true,
      opacity: 0.92,
      roughness: 0.95,
      metalness: 0.0,
      depthWrite: false,
      envMapIntensity: 0.1,
    }),
  );
  const cloudMesh = new THREE.Mesh(cloudGeo, cloudMat);
  cloudMesh.rotation.y = 1.65;
  axialTilt.add(cloudMesh);

  // 4. Rayleigh-Scattering Azure Atmospheric Rim Halo (crisp Blue Marble edge glow)
  const atmoGeo = trackGeo(new THREE.SphereGeometry(radius * 1.045, 64, 48));
  const atmoMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        uSunDir: { value: sunDirection.clone().normalize() },
        uDayGlow: { value: new THREE.Color('#6ec0ff') },
        uLimbGlow: { value: new THREE.Color('#2168c9') },
      },
      vertexShader: `
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uSunDir;
        uniform vec3 uDayGlow;
        uniform vec3 uLimbGlow;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;

        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float ndotv = max(dot(N, V), 0.0);
          float fresnel = pow(1.0 - ndotv, 3.1);

          float sunDot = dot(N, normalize(uSunDir));
          float sunlit = smoothstep(-0.25, 0.45, sunDot);
          float twilight = smoothstep(-0.55, 0.10, sunDot) * 0.22;

          vec3 col = mix(uLimbGlow, uDayGlow, sunlit);
          float alpha = fresnel * (sunlit * 0.78 + twilight);
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.88));
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.FrontSide,
    }),
  );
  const atmoMesh = new THREE.Mesh(atmoGeo, atmoMat);
  group.add(atmoMesh);

  const update = (dt: number) => {
    earthMesh.rotation.y += dt * 0.011;
    nightMesh.rotation.y = earthMesh.rotation.y;
    cloudMesh.rotation.y += dt * 0.0155;
  };

  const dispose = () => {
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
    textures.map.dispose();
    textures.bumpMap.dispose();
    textures.roughnessMap.dispose();
    textures.cloudsMap.dispose();
    textures.nightLightsMap.dispose();
  };

  return {
    group,
    center: position.clone(),
    radius,
    update,
    dispose,
  };
}

/**
 * Builds the massive Azure Ocean World (蔚蓝星球) encountered after emerging from the
 * Black Hole & Spacetime Storm corridor:
 * - Deep cerulean & sapphire oceans with subtle shallow turquoise currents
 * - Multi-layered slowly drifting procedural white cloud deck
 * - Luminous azure Rayleigh atmospheric Fresnel rim halo
 */
export function createAzurePlanetBody(
  position: THREE.Vector3,
  radius: number,
  sunDirection: THREE.Vector3,
  maxAnisotropy: number,
): AzurePlanetRig {
  const group = new THREE.Group();
  group.name = 'AzureOceanPlanet';
  group.position.copy(position);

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

  // Generate dedicated high-res sapphire ocean + drifting cloud CanvasTextures
  const makeOceanTex = (): THREE.CanvasTexture => {
    const w = 1024;
    const h = 512;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;

    // Deep azure ocean latitude gradient (polar pale ice -> rich sapphire -> equatorial cyan-blue)
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, '#cfe8fa');
    grad.addColorStop(0.08, '#5aa4e6');
    grad.addColorStop(0.26, '#1455a6');
    grad.addColorStop(0.5, '#0c3f8a');
    grad.addColorStop(0.74, '#1455a6');
    grad.addColorStop(0.92, '#5aa4e6');
    grad.addColorStop(1.0, '#cfe8fa');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle deep-sea current swirls & turquoise archipelago shoals
    for (let i = 0; i < 42; i++) {
      const cx = ((i * 197) % w);
      const cy = 65 + ((i * 89) % (h - 130));
      const rx = 55 + (i % 5) * 34;
      const ry = 22 + (i % 4) * 14;
      const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, rx);
      if (i % 3 === 0) {
        g.addColorStop(0, 'rgba(56, 178, 224, 0.34)');
        g.addColorStop(0.55, 'rgba(26, 118, 194, 0.16)');
        g.addColorStop(1, 'rgba(12, 63, 138, 0)');
      } else {
        g.addColorStop(0, 'rgba(9, 44, 102, 0.35)');
        g.addColorStop(1, 'rgba(12, 63, 138, 0)');
      }
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, (i % 7) * 0.3, 0, Math.PI * 2);
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = Math.max(1, maxAnisotropy);
    return tex;
  };

  const makeCloudTex = (): THREE.CanvasTexture => {
    const w = 1024;
    const h = 512;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, w, h);

    // Sweeping cyclone bands and fluffy trade-wind cloud systems
    for (let i = 0; i < 95; i++) {
      const cx = (i * 131 + 40) % w;
      const cy = 38 + ((i * 73) % (h - 76));
      const rx = 38 + (i % 6) * 28;
      const ry = 10 + (i % 4) * 8;
      const alpha = 0.28 + (i % 5) * 0.11;
      const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, rx);
      g.addColorStop(0, `rgba(244, 250, 255, ${alpha})`);
      g.addColorStop(0.55, `rgba(222, 240, 255, ${alpha * 0.52})`);
      g.addColorStop(1, 'rgba(222, 240, 255, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, ((i % 5) - 2) * 0.12, 0, Math.PI * 2);
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = Math.max(1, maxAnisotropy);
    return tex;
  };

  const oceanTex = trackTex(makeOceanTex());
  const cloudTex = trackTex(makeCloudTex());

  const axialTilt = new THREE.Group();
  axialTilt.rotation.set(0.14, 0, -0.22);
  group.add(axialTilt);

  // 1. Primary Ocean Sphere
  const surfaceGeo = trackGeo(new THREE.SphereGeometry(radius, 72, 48));
  const surfaceMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: oceanTex,
      roughness: 0.42,
      metalness: 0.12,
      envMapIntensity: 0.22,
    }),
  );
  const surfaceMesh = new THREE.Mesh(surfaceGeo, surfaceMat);
  axialTilt.add(surfaceMesh);

  // 2. Drifting White Cloud Shell (inner + outer thin cirrus for parallax)
  const cloudGeo = trackGeo(new THREE.SphereGeometry(radius * 1.014, 64, 44));
  const cloudMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: cloudTex,
      transparent: true,
      opacity: 0.92,
      roughness: 0.92,
      metalness: 0.0,
      depthWrite: false,
      envMapIntensity: 0.12,
    }),
  );
  const cloudMesh = new THREE.Mesh(cloudGeo, cloudMat);
  axialTilt.add(cloudMesh);

  // 3. Radiant Azure Atmospheric Scattering Halo
  const atmoGeo = trackGeo(new THREE.SphereGeometry(radius * 1.052, 64, 48));
  const atmoMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        uSunDir: { value: sunDirection.clone().normalize() },
        uDayGlow: { value: new THREE.Color('#7cd0ff') },
        uLimbGlow: { value: new THREE.Color('#1d6fd6') },
      },
      vertexShader: `
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uSunDir;
        uniform vec3 uDayGlow;
        uniform vec3 uLimbGlow;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;

        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float ndotv = max(dot(N, V), 0.0);
          float fresnel = pow(1.0 - ndotv, 2.9);

          float sunDot = dot(N, normalize(uSunDir));
          float sunlit = smoothstep(-0.22, 0.45, sunDot);
          float twilight = smoothstep(-0.55, 0.12, sunDot) * 0.28;

          vec3 col = mix(uLimbGlow, uDayGlow, sunlit);
          float alpha = fresnel * (sunlit * 0.84 + twilight);
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.9));
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.FrontSide,
    }),
  );
  const atmoMesh = new THREE.Mesh(atmoGeo, atmoMat);
  group.add(atmoMesh);

  const update = (dt: number) => {
    surfaceMesh.rotation.y += dt * 0.008;
    cloudMesh.rotation.y += dt * 0.015;
    cloudMesh.rotation.x += dt * 0.0012;
  };

  const dispose = () => {
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
    textures.forEach((t) => t.dispose());
  };

  return {
    group,
    center: position.clone(),
    radius,
    update,
    dispose,
  };
}

/**
 * Builds a cinema-grade Relativistic Black Hole with Event Horizon Photon Ring
 * & Gravitationally Lensed Accretion Disk (带有光线视界边缘黑洞):
 * - Pitch-black absorbing event horizon shadow core (#000000)
 * - Razor-sharp luminous photon ring / light-horizon edge hugging the event horizon,
 *   featuring warm golden-white photon capture + blue-white relativistic Doppler hotspot
 * - Sweeping tilted 3D accretion disk with fibrous spiraling plasma filaments (gold-amber-rust + blue forward glare)
 * - Camera-aligned gravitationally lensed upper & lower Einstein-ring halo arches + fine outer photon ghost rings
 */
export function createBlackHoleBody(
  position: THREE.Vector3,
  eventHorizonRadius: number,
): BlackHoleRig {
  const group = new THREE.Group();
  group.name = 'EventHorizonBlackHole';
  group.position.copy(position);

  // Graceful tilted disk orientation matching the dramatic diagonal sweep in the reference image
  const diskTiltGroup = new THREE.Group();
  diskTiltGroup.rotation.set(0.32, -0.35, 0.42);
  group.add(diskTiltGroup);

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

  // 1. Pitch-Black Event Horizon Core Sphere (completely absorbs light)
  const coreGeo = trackGeo(new THREE.SphereGeometry(eventHorizonRadius, 64, 48));
  const coreMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color('#000000'),
    }),
  );
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  coreMesh.renderOrder = 2;
  group.add(coreMesh);

  // 2. Razor-Sharp Event Horizon Photon Ring Shell (光线视界边缘 + Doppler Blue-White Hotspot)
  const photonSphereGeo = trackGeo(new THREE.SphereGeometry(eventHorizonRadius * 1.055, 64, 48));
  const photonSphereMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uTiltNormal: { value: new THREE.Vector3(0, 1, 0) },
      },
      vertexShader: `
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;

        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float ndotv = max(dot(N, V), 0.0);

          // Ultra-crisp razor photon ring right along the silhouette edge of the event horizon
          float thinEdge = pow(1.0 - ndotv, 9.5);
          float softInner = pow(1.0 - ndotv, 3.6) * 0.24;

          // Asymmetric relativistic Doppler beaming: cool blue-white flare on approaching upper-left limb,
          // warm incandescent gold-white around the rest of the photon horizon
          vec3 camUp = vec3(0.0, 1.0, 0.0);
          vec3 camRight = normalize(cross(camUp, V));
          vec3 camTrueUp = cross(V, camRight);
          float sx = dot(N, camRight);
          float sy = dot(N, camTrueUp);

          float hotspot = exp(-((sx + 0.56) * (sx + 0.56) + (sy - 0.62) * (sy - 0.62)) * 3.8);
          float shimmer = 0.94 + 0.06 * sin(atan(sy, sx) * 6.0 - uTime * 2.2);

          vec3 goldPhoton = vec3(1.0, 0.72, 0.34);
          vec3 hotWhite = vec3(1.0, 0.94, 0.82);
          vec3 dopplerBlue = vec3(0.76, 0.90, 1.0);

          vec3 col = mix(goldPhoton, hotWhite, thinEdge * 0.75);
          col = mix(col, dopplerBlue, clamp(hotspot * 0.95, 0.0, 1.0));

          float alpha = clamp((thinEdge * 1.15 + softInner + hotspot * thinEdge * 0.8) * shimmer, 0.0, 1.0);
          gl_FragColor = vec4(col * (0.95 + hotspot * 0.42), alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.FrontSide,
    }),
  );
  const photonSphere = new THREE.Mesh(photonSphereGeo, photonSphereMat);
  photonSphere.renderOrder = 3;
  group.add(photonSphere);

  // 3. Sweeping 3D Relativistic Accretion Disk (Spiraling fibrous gold-amber plasma + blue-white relativistic scatter)
  const diskInner = eventHorizonRadius * 1.12;
  const diskOuter = eventHorizonRadius * 4.75;
  const diskGeo = trackGeo(new THREE.RingGeometry(diskInner, diskOuter, 144, 6));
  // Remap ring UVs to polar coordinates: uv.x = normalized radius [0..1], uv.y = angle [0..1]
  const dPos = diskGeo.attributes.position;
  const dUv = diskGeo.attributes.uv;
  const tmpV = new THREE.Vector3();
  for (let i = 0; i < dPos.count; i++) {
    tmpV.fromBufferAttribute(dPos, i);
    const r = tmpV.length();
    const ang = Math.atan2(tmpV.y, tmpV.x);
    dUv.setXY(i, (r - diskInner) / (diskOuter - diskInner), (ang + Math.PI) / (Math.PI * 2));
  }
  dUv.needsUpdate = true;

  const diskMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
      },
      vertexShader: `
        varying vec2 vPolar;
        varying vec3 vLocalPos;
        void main() {
          vPolar = uv;
          vLocalPos = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        varying vec2 vPolar;
        varying vec3 vLocalPos;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }

        void main() {
          float r = vPolar.x; // 0 = inner ISCO edge, 1 = far outer plasma fade
          float angle = atan(vLocalPos.y, vLocalPos.x);

          // Keplerian differential shear: inner orbits spin faster than outer streaks
          float spin = angle + uTime * (0.48 / (0.28 + r * 1.45)) + log(0.2 + r) * 4.5;

          // Multi-frequency fibrous plasma streaks matching the high-contrast reference filaments
          float f1 = noise(vec2(r * 28.0, spin * 3.0));
          float f2 = noise(vec2(r * 64.0, spin * 6.0 - uTime * 0.4));
          float f3 = sin(r * 88.0 + sin(spin * 2.0) * 1.8) * 0.5 + 0.5;
          float filaments = clamp(f1 * 0.45 + f2 * 0.35 + f3 * 0.25, 0.0, 1.0);
          float crispStrands = pow(filaments, 1.35);

          // Radial profile: razor-hot inner edge -> luminous mid-disk -> feathery dark outer tendrils
          float innerRamp = smoothstep(0.0, 0.06, r);
          float outerFade = pow(max(0.0, 1.0 - r), 1.65);
          float innerHot = exp(-r * 7.2);

          // Doppler beaming asymmetry (approaching side slightly hotter & brighter)
          float doppler = 0.78 + 0.32 * cos(angle + 0.8);

          // Palette: incandescent core -> molten orange-amber -> deep crimson-red -> cosmic blue-violet outer filaments
          vec3 coreWhite = vec3(1.0, 0.94, 0.80);
          vec3 moltenOrange = vec3(0.96, 0.50, 0.14);
          vec3 darkCrimson = vec3(0.56, 0.10, 0.18);
          vec3 cosmicViolet = vec3(0.38, 0.24, 0.78);
          vec3 electricBlue = vec3(0.45, 0.76, 1.0);

          vec3 col = mix(darkCrimson, moltenOrange, clamp(crispStrands * 1.25 + (1.0 - r) * 0.35, 0.0, 1.0));
          // Outer & mid-shear blue-violet relativistic cosmic energy bands
          float violetWave = smoothstep(0.22, 0.82, r) * (0.45 + 0.55 * sin(angle * 2.0 - r * 7.0 + uTime * 0.6));
          col = mix(col, cosmicViolet, clamp(violetWave * 0.62, 0.0, 0.68));
          col = mix(col, coreWhite, clamp(innerHot * 1.18 + pow(crispStrands, 3.0) * (1.0 - r) * 0.55, 0.0, 1.0));

          // Relativistic blue-white sheared reflection band on the approaching foreground disk quadrant
          float blueBand = exp(-pow(angle + 1.45, 2.0) * 2.5) * smoothstep(0.10, 0.62, r) * (1.0 - r * 0.7) * crispStrands;
          col = mix(col, electricBlue, clamp(blueBand * 0.82, 0.0, 0.82));

          float alpha = innerRamp * outerFade * (0.30 + crispStrands * 0.78) * doppler;
          // Restrained luminance so our cinema bloom only kisses the hottest inner edge
          gl_FragColor = vec4(col * (0.80 + innerHot * 0.34), clamp(alpha, 0.0, 0.92));
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }),
  );
  const diskMesh = new THREE.Mesh(diskGeo, diskMat);
  diskMesh.rotation.x = Math.PI * 0.5;
  diskMesh.renderOrder = 4;
  diskTiltGroup.add(diskMesh);

  // 4. Gravitationally Lensed Upper & Lower Einstein-Ring Halo Plane (Always faces camera around the event horizon!)
  // Recreates the iconic light-bending upper arch, lower inverted arch, and fine hairline Einstein ghost rings!
  const lensSize = eventHorizonRadius * 6.4;
  const lensGeo = trackGeo(new THREE.PlaneGeometry(lensSize, lensSize));
  const lensMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uRoll: { value: 0.42 },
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
        uniform float uRoll;
        varying vec2 vUv;

        float hash21(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.5);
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
          // Centered coordinates where event horizon radius ~= 0.3125 in [-1, 1] space
          vec2 p = (vUv - 0.5) * 2.0;
          float c = cos(-uRoll);
          float s = sin(-uRoll);
          vec2 q = vec2(p.x * c - p.y * s, p.x * s + p.y * c);

          float r = length(q);
          float ehR = 0.3125;
          if (r < ehR * 0.96) discard;

          float ang = atan(q.y, q.x);
          // Upper gravitationally lensed arch (bending behind & over the top of the black hole)
          float upperMask = smoothstep(-0.18, 0.32, q.y / max(r, 0.001));
          // Lower fainter gravitationally lensed under-arch
          float lowerMask = smoothstep(0.18, -0.45, q.y / max(r, 0.001)) * 0.52;
          float archMask = max(upperMask, lowerMask);

          // Main lensed golden accretion arch wrapping tightly around the event horizon
          float archRadius = ehR * 1.18;
          float archThickness = 0.145;
          float radialArch = exp(-pow((r - archRadius) / archThickness, 2.0));
          float innerCut = smoothstep(ehR * 0.99, ehR * 1.045, r);

          // Swirling lensed filament strands along the bent arch
          float strandNoise = noise(vec2(r * 38.0, ang * 4.5 + uTime * 0.55));
          float fineLines = 0.55 + 0.45 * sin(r * 135.0 + strandNoise * 3.0 - uTime * 1.2);
          float archDensity = radialArch * innerCut * archMask * (0.48 + 0.52 * fineLines);

          // Razor-fine concentric outer Einstein gravitational-lensing photon arcs & warped spacetime ripples
          float ring1 = exp(-pow((r - ehR * 1.72) / 0.006, 2.0)) * upperMask * 0.50;
          float ring2 = exp(-pow((r - ehR * 1.90) / 0.0048, 2.0)) * upperMask * 0.36;
          float ring3 = exp(-pow((r - ehR * 2.12) / 0.0044, 2.0)) * (0.45 + 0.55 * archMask) * 0.26;
          // Stretched background star-lensing tangential streaks around outer gravity well
          float warpStreak =
            exp(-pow((r - ehR * 2.38) / 0.09, 2.0)) *
            pow(0.5 + 0.5 * sin(ang * 14.0 + r * 26.0 - uTime * 1.4), 5.0) *
            0.34;
          float ghostRings = ring1 + ring2 + ring3 + warpStreak;

          // Subtle soft outer gravitational dust & blue-violet bending aura
          float softAura = exp(-pow((r - ehR * 1.25) / 0.48, 2.0)) * innerCut * 0.20;

          vec3 crimsonAmber = vec3(0.88, 0.34, 0.18);
          vec3 warmGold = vec3(1.0, 0.84, 0.56);
          vec3 lensVioletBlue = vec3(0.52, 0.62, 1.0);

          vec3 col = mix(crimsonAmber, warmGold, clamp(radialArch * fineLines, 0.0, 1.0));
          col = col * archDensity + mix(warmGold, lensVioletBlue, 0.58) * ghostRings + lensVioletBlue * softAura;

          float alpha = clamp(archDensity * 0.84 + ghostRings + softAura, 0.0, 0.95);
          if (alpha < 0.008) discard;

          gl_FragColor = vec4(col * 0.88, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }),
  );
  const lensBillboard = new THREE.Mesh(lensGeo, lensMat);
  lensBillboard.renderOrder = 3;
  group.add(lensBillboard);

  const update = (_dt: number, elapsedTime: number, camera: THREE.Camera) => {
    photonSphereMat.uniforms.uTime.value = elapsedTime;
    diskMat.uniforms.uTime.value = elapsedTime;
    lensMat.uniforms.uTime.value = elapsedTime;

    // Keep the gravitationally lensed Einstein halo plane facing the viewer from any 3D approach angle
    lensBillboard.quaternion.copy(camera.quaternion);
  };

  const dispose = () => {
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
  };

  return {
    group,
    center: position.clone(),
    eventHorizonRadius,
    update,
    dispose,
  };
}

export interface DistantAlienFleetRig {
  group: THREE.Group;
  direction: THREE.Vector3;
  update: (elapsedTime: number, shipPosition: THREE.Vector3) => void;
  dispose: () => void;
}

/**
 * Builds an ominous, forever-unreachable Distant Alien Hostile Fleet pinned to the infinite
 * cosmic horizon on the port-upper flank (completely separate from Earth, Ringed Planet,
 * Black Hole, and Ark Mothership).
 *
 * Uses the user's supplied alien fleet artwork (`/assets/aistudio/image_d07c4b6d.png`),
 * cropped strictly to the hostile armada silhouettes with soft elliptical & planet-limb
 * feathering, seamless deep-space sky blending, and horizon-locked positioning
 * (`shipPos + dir * dist`) so the player can fly toward it forever without ever getting closer.
 */
export function createDistantAlienFleet(
  direction: THREE.Vector3,
  horizonDistance: number,
  maxAnisotropy: number,
): DistantAlienFleetRig {
  const group = new THREE.Group();
  group.name = 'DistantAlienFleet';

  const dir = direction.clone().normalize();
  const loader = new THREE.TextureLoader();
  const fleetTex = loader.load('/assets/aistudio/image_d07c4b6d.png');
  fleetTex.colorSpace = THREE.SRGBColorSpace;
  fleetTex.anisotropy = Math.max(1, maxAnisotropy);
  fleetTex.wrapS = THREE.ClampToEdgeWrapping;
  fleetTex.wrapT = THREE.ClampToEdgeWrapping;

  // True aspect ratio of the cropped alien armada region on 16:9:
  // u: 0.27..0.99 (width = 0.72 * 16 = 11.52), OpenGL v: 0.14..0.78 (height = 0.64 * 9 = 5.76) => aspect = 2.0
  const planeWidth = 3800;
  const planeHeight = 1900;
  const geo = new THREE.PlaneGeometry(planeWidth, planeHeight);

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: fleetTex },
      uTime: { value: 0 },
      // OpenGL bottom-left UV crop isolating strictly the hostile alien armada on the right/center
      uCropMin: { value: new THREE.Vector2(0.27, 0.14) },
      uCropMax: { value: new THREE.Vector2(0.99, 0.78) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform float uTime;
      uniform vec2 uCropMin;
      uniform vec2 uCropMax;
      varying vec2 vUv;

      void main() {
        vec2 sampleUv = mix(uCropMin, uCropMax, vUv);
        vec4 tex = texture2D(uMap, sampleUv);

        // Smooth elliptical cosmic feather so no hard rectangular card border ever appears in space
        vec2 centered = (vUv - 0.5) * 2.0;
        float r = length(centered * vec2(1.0, 1.02));
        float edgeFade = 1.0 - smoothstep(0.56, 0.98, r);

        // Clean diagonal exclusion mask over the lower-left corner to completely remove the source planet limb
        float planetCut = smoothstep(0.0, 0.22, (vUv.x * 1.48 + vUv.y * 0.72) - 0.36);

        // Luminance-aware cosmic blending: deep black pixels dissolve seamlessly into our 3D starfield
        // while the gothic alien spire flagship, flanking cruisers, and blue thrusters stay sharp
        float lum = dot(tex.rgb, vec3(0.2126, 0.7152, 0.0722));
        float detailAlpha = smoothstep(0.025, 0.13, lum);

        // Subtle eerie pulsation on the distant fleet's cold-blue engine signatures
        float blueDominance = clamp((tex.b - tex.r * 0.80) * 2.2, 0.0, 1.0);
        float shimmer = 1.0 + 0.08 * sin(uTime * 1.9 + vUv.x * 18.0 + vUv.y * 9.0) * blueDominance;

        vec3 col = tex.rgb * vec3(0.92, 0.96, 1.05) * shimmer;
        float alpha = edgeFade * planetCut * clamp(detailAlpha * 0.94 + 0.10 * edgeFade, 0.0, 0.94) * 0.90;

        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.FrontSide,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -5;
  group.add(mesh);

  // Horizon-locked update: translates identically with shipPosition so distance NEVER shrinks!
  const update = (elapsedTime: number, shipPosition: THREE.Vector3) => {
    mat.uniforms.uTime.value = elapsedTime;
    group.position.copy(shipPosition).addScaledVector(dir, horizonDistance);
    group.lookAt(shipPosition);
  };

  const dispose = () => {
    geo.dispose();
    mat.dispose();
    fleetTex.dispose();
  };

  return {
    group,
    direction: dir,
    update,
    dispose,
  };
}
