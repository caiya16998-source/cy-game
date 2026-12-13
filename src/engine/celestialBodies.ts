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

/**
 * Builds humanity's homeworld — Crystal-Clear High-Definition 3D Earth (地球):
 * - Razor-sharp 2048×1024 continents (Americas, Greenland, Eurasia, Africa, Australia) & deep sapphire oceans
 * - Crisp elevated cloud deck featuring Atlantic & Pacific spiral hurricanes without obscuring coastlines
 * - Sparkling golden-amber metropolitan city lights gleaming across coastal hubs & night-side terminator
 * - Vivid dual-layer electric sky-blue Rayleigh atmospheric Fresnel rim halo (fog-immune for maximum clarity)
 */
export function createEarthBody(
  position: THREE.Vector3,
  radius: number,
  sunDirection: THREE.Vector3,
  maxAnisotropy: number,
): EarthRig {
  const group = new THREE.Group();
  group.name = 'Earth_HD';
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

  // Subtle natural axial tilt keeping Americas & Greenland prominently framed
  const axialTilt = new THREE.Group();
  axialTilt.rotation.z = THREE.MathUtils.degToRad(14.5);
  axialTilt.rotation.x = THREE.MathUtils.degToRad(6.5);
  group.add(axialTilt);

  // 1. High-Definition Earth Surface Sphere (crisp oceans & vibrant lush continents, fog: false for optical clarity)
  const earthGeo = trackGeo(new THREE.SphereGeometry(radius, 96, 64));
  const earthMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.map,
      bumpMap: textures.bumpMap,
      bumpScale: 4.2,
      roughnessMap: textures.roughnessMap,
      roughness: 0.88,
      metalness: 0.06,
      envMapIntensity: 0.22,
      fog: false,
    }),
  );
  const earthMesh = new THREE.Mesh(earthGeo, earthMat);
  // Orient Americas + Greenland + Atlantic hurricane directly toward the player's starting ship
  earthMesh.rotation.y = 0.92;
  axialTilt.add(earthMesh);

  // 2. Sparkling Golden City Lights Shell (bright across twilight/night terminator + subtle glint on sunlit coastal metros)
  const nightGeo = trackGeo(new THREE.SphereGeometry(radius * 1.0022, 80, 56));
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
          // Full glow across night/twilight plus subtle golden sparkle along coastal metro hubs (echoing reference Earth)
          float nightBoost = smoothstep(0.35, -0.22, sunDot);
          float weight = mix(0.42, 1.05, nightBoost);
          vec3 lights = texture2D(uNightMap, vUv).rgb * weight;
          float alpha = max(lights.r, max(lights.g, lights.b));
          if (alpha < 0.012) discard;
          gl_FragColor = vec4(lights, clamp(alpha, 0.0, 0.96));
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    }),
  );
  const nightMesh = new THREE.Mesh(nightGeo, nightMat);
  nightMesh.rotation.y = earthMesh.rotation.y;
  axialTilt.add(nightMesh);

  // 3. Elevated Crisp Swirling Atmospheric Cloud Deck (Atlantic & Pacific cyclones + trade-wind bands)
  const cloudGeo = trackGeo(new THREE.SphereGeometry(radius * 1.0095, 84, 56));
  const cloudMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.cloudsMap,
      transparent: true,
      opacity: 0.94,
      roughness: 0.94,
      metalness: 0.0,
      depthWrite: false,
      envMapIntensity: 0.14,
      fog: false,
    }),
  );
  const cloudMesh = new THREE.Mesh(cloudGeo, cloudMat);
  cloudMesh.rotation.y = earthMesh.rotation.y;
  axialTilt.add(cloudMesh);

  // 4A. Inner Tight Electric Sky-Blue Rayleigh Atmosphere Shell (crisp Blue Marble limb glow)
  const atmoInnerGeo = trackGeo(new THREE.SphereGeometry(radius * 1.032, 72, 52));
  const atmoInnerMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        uSunDir: { value: sunDirection.clone().normalize() },
        uDayGlow: { value: new THREE.Color('#78dcff') },
        uLimbGlow: { value: new THREE.Color('#1d7cf2') },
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
          float fresnel = pow(1.0 - ndotv, 2.85);

          float sunDot = dot(N, normalize(uSunDir));
          float sunlit = smoothstep(-0.35, 0.45, sunDot);
          float rimBase = 0.36 + 0.64 * sunlit;

          vec3 col = mix(uLimbGlow, uDayGlow, clamp(sunlit * 0.72 + fresnel * 0.45, 0.0, 1.0));
          float alpha = fresnel * rimBase * 0.94;
          gl_FragColor = vec4(col * 0.94, clamp(alpha, 0.0, 0.92));
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.FrontSide,
      fog: false,
    }),
  );
  group.add(new THREE.Mesh(atmoInnerGeo, atmoInnerMat));

  // 4B. Outer Luminous Sapphire Atmospheric Corona (BackSide scattering aura around Earth's silhouette)
  const atmoOuterGeo = trackGeo(new THREE.SphereGeometry(radius * 1.088, 64, 48));
  const atmoOuterMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        uSunDir: { value: sunDirection.clone().normalize() },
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
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;

        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          // On BackSide sphere, dot(N, V) is negative; edges approach 0 -> peaks crisply just outside Earth's rim
          float edge = clamp(0.62 - abs(dot(N, V)), 0.0, 1.0);
          float glow = pow(edge / 0.62, 3.2);
          float sunlit = 0.45 + 0.55 * smoothstep(-0.35, 0.45, dot(N, normalize(uSunDir)));
          vec3 col = mix(vec3(0.08, 0.45, 0.95), vec3(0.45, 0.85, 1.0), glow);
          float alpha = glow * sunlit * 0.62;
          if (alpha < 0.006) discard;
          gl_FragColor = vec4(col * 0.90, clamp(alpha, 0.0, 0.68));
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      fog: false,
    }),
  );
  group.add(new THREE.Mesh(atmoOuterGeo, atmoOuterMat));

  const update = (dt: number) => {
    earthMesh.rotation.y += dt * 0.009;
    nightMesh.rotation.y = earthMesh.rotation.y;
    cloudMesh.rotation.y += dt * 0.013;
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
