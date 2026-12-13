import * as THREE from 'three';

export interface DeepSpaceCelestialEntry {
  id: 'nebula' | 'blue_star' | 'supernova' | 'neutron_star' | 'wormhole' | 'lava_planet';
  nameZh: string;
  position: THREE.Vector3;
  visualRadius: number;
}

export interface DeepSpaceCelestialsConfig {
  nebula: { position: THREE.Vector3; width: number; height: number };
  blueStar: { position: THREE.Vector3; radius: number };
  supernova: { position: THREE.Vector3; radius: number };
  neutronStar: { position: THREE.Vector3; coreRadius: number };
  wormhole: { position: THREE.Vector3; apertureRadius: number };
  lavaPlanet: { position: THREE.Vector3; radius: number };
}

export interface DeepSpaceCelestialsRig {
  group: THREE.Group;
  entries: DeepSpaceCelestialEntry[];
  setCelestialVisible: (id: DeepSpaceCelestialEntry['id'], visible: boolean) => void;
  update: (dt: number, elapsedTime: number, camera: THREE.Camera) => void;
  dispose: () => void;
}

// Reusable GLSL 2D & 3D noise helpers shared across deep-space celestial shaders
const GLSL_NOISE_2D = `
  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.53);
    return fract(p.x * p.y);
  }

  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm2(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
    for (int i = 0; i < 5; i++) {
      v += a * noise2(p);
      p = rot * p * 2.04 + vec2(1.7, 9.2);
      a *= 0.5;
    }
    return v;
  }
`;

const GLSL_NOISE_3D = `
  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  float noise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);

    float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
    float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
    float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
    float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
    float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
    float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
    float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
    float n111 = hash31(i + vec3(1.0, 1.0, 1.0));

    float nx00 = mix(n000, n100, f.x);
    float nx10 = mix(n010, n110, f.x);
    float nx01 = mix(n001, n101, f.x);
    float nx11 = mix(n011, n111, f.x);
    float nxy0 = mix(nx00, nx10, f.y);
    float nxy1 = mix(nx01, nx11, f.y);
    return mix(nxy0, nxy1, f.z);
  }

  float fbm3(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise3(p);
      p = p * 2.06 + vec3(13.1, 7.7, 5.3);
      a *= 0.5;
    }
    return v;
  }

  float ridged3(vec3 p) {
    float v = 0.0;
    float a = 0.52;
    for (int i = 0; i < 4; i++) {
      float n = 1.0 - abs(noise3(p) * 2.0 - 1.0);
      v += a * (n * n);
      p = p * 2.12 + vec3(4.3, 11.9, 8.1);
      a *= 0.48;
    }
    return v;
  }
`;

/**
 * Constructs 6 distant deep-space celestial wonders exclusively for Post-Portal Space ('destination'),
 * placed far from the Ark Mothership at restrained apparent scales so they frame the far cosmic
 * horizon without crowding the Ark Mothership or its 19 Sister Ships:
 *
 *   1. Cosmic Nebula (星云) — Magenta-violet left billows & electric cyan-cobalt right cavern ridges
 *   2. Blue Hypergiant Star (恒星) — Boiling sapphire-cyan convective plasma sphere & prominence corona
 *   3. Supernova Remnant (超新星) — Blazing white-gold core, radial rays, orange-crimson shockwave ring & ionized plumes
 *   4. Neutron Star / Pulsar (中子星) — Magnetized cyan core, twin polar relativistic jets & tilted amber debris ring
 *   5. Fiery-Rim Wormhole (虫洞) — Molten orange-gold aperture ring opening into a spiraling icy cyan curved tunnel
 *   6. Cracked Magma Planet (熔岩星球) — Obsidian basalt crust fractured by glowing molten tectonic veins & ember rim
 */
export function createDeepSpaceCelestials(
  config: DeepSpaceCelestialsConfig,
  focusTarget: THREE.Vector3,
  sunDirection: THREE.Vector3,
): DeepSpaceCelestialsRig {
  const group = new THREE.Group();
  group.name = 'DeepSpaceCelestials_PostPortal';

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

  const animatedUniforms: Array<{ uTime: { value: number } }> = [];
  const billboards: THREE.Object3D[] = [];
  const rotators: Array<{ obj: THREE.Object3D; speedX: number; speedY: number; speedZ: number }> = [];

  // =========================================================================
  // 1. COSMIC NEBULA (星云 — Magenta-Violet & Electric Cyan Cavern)
  // =========================================================================
  {
    const nebGroup = new THREE.Group();
    nebGroup.name = 'DistantCelestial_Nebula';
    nebGroup.position.copy(config.nebula.position);
    nebGroup.lookAt(focusTarget);

    const nebGeo = trackGeo(new THREE.PlaneGeometry(config.nebula.width, config.nebula.height));

    const makeNebulaLayer = (layerSeed: number, zOffset: number, rotZ: number, alphaScale: number) => {
      const mat = trackMat(
        new THREE.ShaderMaterial({
          uniforms: {
            uTime: { value: 0 },
            uSeed: { value: layerSeed },
            uAlphaScale: { value: alphaScale },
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
            uniform float uSeed;
            uniform float uAlphaScale;
            varying vec2 vUv;
            ${GLSL_NOISE_2D}

            void main() {
              vec2 p = (vUv - 0.5) * 2.0;
              float radial = length(p * vec2(0.95, 1.18));
              float envelope = 1.0 - smoothstep(0.32, 0.98, radial);
              if (envelope <= 0.002) discard;

              // Domain-warped cosmic filaments carving the dark central dust cavern
              vec2 uv = p * vec2(2.35, 1.65) + vec2(uSeed * 3.7, uSeed * 1.9);
              float drift = uTime * 0.015;
              vec2 q = vec2(
                fbm2(uv + vec2(drift, -drift * 0.6)),
                fbm2(uv + vec2(5.2 - drift * 0.5, 1.3 + drift * 0.4))
              );
              float cloud = fbm2(uv + q * 1.55);
              float fine = fbm2(uv * 2.6 - q * 1.15);

              // Irregular dark horizontal cavern core with bright ionized rim wall
              vec2 cavP = p * vec2(1.08, 2.05) + (q - 0.5) * 0.62;
              float cavDist = length(cavP);
              float cavernHole = smoothstep(0.28, 0.72, cavDist);
              float rimWall = exp(-pow((cavDist - 0.62) / 0.24, 2.0));

              // Sharp luminous ionization edge along the cloud boundary
              float ridge = pow(clamp(1.0 - abs(cloud * 2.0 - 1.0), 0.0, 1.0), 2.2);
              float filaments = clamp(cloud * 0.55 + fine * 0.45, 0.0, 1.0);

              // Left magenta-fuchsia-violet transitioning smoothly into right electric cyan-cobalt
              float sideMix = smoothstep(-0.55, 0.48, p.x + (q.x - 0.5) * 0.55);
              vec3 deepViolet = vec3(0.28, 0.04, 0.42);
              vec3 hotMagenta = vec3(0.92, 0.16, 0.78);
              vec3 brightPink = vec3(1.0, 0.48, 0.92);
              vec3 deepCobalt = vec3(0.05, 0.22, 0.68);
              vec3 electricCyan = vec3(0.10, 0.74, 1.0);
              vec3 iceCyan = vec3(0.62, 0.95, 1.0);

              vec3 leftCol = mix(deepViolet, hotMagenta, smoothstep(0.28, 0.78, filaments));
              leftCol = mix(leftCol, brightPink, clamp(rimWall * ridge * 0.85, 0.0, 1.0));

              vec3 rightCol = mix(deepCobalt, electricCyan, smoothstep(0.25, 0.76, filaments));
              rightCol = mix(rightCol, iceCyan, clamp(rimWall * ridge * 0.92, 0.0, 1.0));

              vec3 col = mix(leftCol, rightCol, sideMix);

              // Delicate embedded stardust specks inside the nebula cavern
              float starCell = hash21(floor(vUv * 185.0 + uSeed * 19.0));
              float sparkle = smoothstep(0.994, 0.9995, starCell) * (0.55 + 0.45 * sin(uTime * 2.4 + starCell * 60.0));
              col += vec3(0.88, 0.95, 1.0) * sparkle * 0.95;

              float density = (filaments * (0.28 + 0.72 * cavernHole) + rimWall * (0.42 + 0.55 * ridge)) * envelope;
              float alpha = clamp(density * uAlphaScale + sparkle * envelope * 0.5, 0.0, 0.86);
              if (alpha < 0.008) discard;

              gl_FragColor = vec4(col * 0.84, alpha);
            }
          `,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          fog: false,
        }),
      );
      animatedUniforms.push(mat.uniforms as { uTime: { value: number } });

      const mesh = new THREE.Mesh(nebGeo, mat);
      mesh.position.z = zOffset;
      mesh.rotation.z = rotZ;
      mesh.renderOrder = -6;
      return mesh;
    };

    // 3 parallax depth sheets give gentle 3D volume as the ship maneuvers
    const nebBack = makeNebulaLayer(0.3, -240, 0.08, 0.44);
    const nebMid = makeNebulaLayer(1.7, 0, -0.04, 0.58);
    const nebFront = makeNebulaLayer(3.1, 210, 0.05, 0.32);
    nebFront.scale.set(0.88, 0.88, 1);
    nebGroup.add(nebBack, nebMid, nebFront);
    group.add(nebGroup);
  }

  // =========================================================================
  // 2. BLUE HYPERGIANT STAR (恒星 — Boiling Electric-Blue Plasma Sphere)
  // =========================================================================
  {
    const starGroup = new THREE.Group();
    starGroup.name = 'DistantCelestial_BlueStar';
    starGroup.position.copy(config.blueStar.position);
    const r = config.blueStar.radius;

    // Part A: Boiling 3D Spherical Plasma Photosphere
    const coreGeo = trackGeo(new THREE.SphereGeometry(r, 48, 36));
    const coreMat = trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
        },
        vertexShader: `
          varying vec3 vObjDir;
          varying vec3 vWorldNormal;
          varying vec3 vWorldPos;
          void main() {
            vObjDir = normalize(position);
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            vWorldNormal = normalize(mat3(modelMatrix) * normal);
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform float uTime;
          varying vec3 vObjDir;
          varying vec3 vWorldNormal;
          varying vec3 vWorldPos;
          ${GLSL_NOISE_3D}

          void main() {
            vec3 d = normalize(vObjDir);
            vec3 N = normalize(vWorldNormal);
            vec3 V = normalize(cameraPosition - vWorldPos);
            float ndotv = max(dot(N, V), 0.0);

            // Multi-scale turbulent convective plasma boiling across the 3D sphere
            vec3 warp = vec3(
              fbm3(d * 3.4 + vec3(uTime * 0.08, 0.0, -uTime * 0.05)),
              fbm3(d * 3.4 + vec3(4.1, uTime * 0.07, 2.3)),
              fbm3(d * 3.4 + vec3(-2.7, 5.4, uTime * 0.06))
            );
            float gran = fbm3(d * 6.8 + warp * 1.45);
            float arcs = ridged3(d * 5.2 - warp * 1.2 + vec3(0.0, uTime * 0.04, 0.0));
            float sunspots = smoothstep(0.24, 0.56, fbm3(d * 2.5 + warp * 0.6));

            vec3 deepCobalt = vec3(0.02, 0.14, 0.56);
            vec3 royalBlue = vec3(0.08, 0.44, 0.96);
            vec3 electricCyan = vec3(0.28, 0.86, 1.0);
            vec3 whiteHot = vec3(0.90, 0.98, 1.0);

            float heat = clamp(gran * 0.58 + arcs * 0.55, 0.0, 1.0) * (0.42 + 0.58 * sunspots);
            vec3 col = mix(deepCobalt, royalBlue, smoothstep(0.18, 0.52, heat));
            col = mix(col, electricCyan, smoothstep(0.48, 0.78, heat));
            col = mix(col, whiteHot, smoothstep(0.76, 0.96, heat));

            // Intense incandescent cyan-white coronal limb brightening
            float limb = pow(1.0 - ndotv, 2.3);
            col = mix(col, whiteHot, clamp(limb * 0.88, 0.0, 0.92));

            gl_FragColor = vec4(col * 0.92, 1.0);
          }
        `,
        fog: false,
      }),
    );
    animatedUniforms.push(coreMat.uniforms as { uTime: { value: number } });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    starGroup.add(coreMesh);
    rotators.push({ obj: coreMesh, speedX: 0.004, speedY: 0.026, speedZ: 0.0 });

    // Part B: 3D Fresnel Coronal Plasma Shell
    const coronaGeo = trackGeo(new THREE.SphereGeometry(r * 1.13, 40, 28));
    const coronaMat = trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
        },
        vertexShader: `
          varying vec3 vObjDir;
          varying vec3 vWorldNormal;
          varying vec3 vWorldPos;
          void main() {
            vObjDir = normalize(position);
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            vWorldNormal = normalize(mat3(modelMatrix) * normal);
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform float uTime;
          varying vec3 vObjDir;
          varying vec3 vWorldNormal;
          varying vec3 vWorldPos;
          ${GLSL_NOISE_3D}

          void main() {
            vec3 N = normalize(vWorldNormal);
            vec3 V = normalize(cameraPosition - vWorldPos);
            float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.4);
            float flare = 0.65 + 0.35 * ridged3(normalize(vObjDir) * 6.5 + vec3(uTime * 0.14));
            vec3 col = mix(vec3(0.14, 0.62, 1.0), vec3(0.84, 0.97, 1.0), fresnel);
            float alpha = clamp(fresnel * flare * 0.95, 0.0, 0.92);
            gl_FragColor = vec4(col * 0.92, alpha);
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      }),
    );
    animatedUniforms.push(coronaMat.uniforms as { uTime: { value: number } });
    starGroup.add(new THREE.Mesh(coronaGeo, coronaMat));

    // Part C: Camera-Facing Coronal Prominence Loops & Sapphire Glow Halo
    const haloGeo = trackGeo(new THREE.PlaneGeometry(r * 4.2, r * 4.2));
    const haloMat = trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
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
          varying vec2 vUv;
          ${GLSL_NOISE_2D}

          void main() {
            vec2 p = (vUv - 0.5) * 2.0;
            float dist = length(p);
            // Sphere radius sits at ~0.476 in [-1, 1] space (1 / 2.1)
            float starEdge = 0.476;
            if (dist > 1.0) discard;

            float ang = atan(p.y, p.x);
            float rimDelta = max(0.0, dist - starEdge * 0.96);

            // Delicate spiked coronal plasma tufts & prominence arches along the limb
            float tufts = fbm2(vec2(ang * 5.0 + uTime * 0.08, dist * 7.5 - uTime * 0.12));
            float prominence = exp(-pow((dist - starEdge * 1.06) / (0.05 + tufts * 0.06), 2.0)) *
              smoothstep(0.38, 0.85, tufts);
            float softHalo = exp(-rimDelta * 4.4) * 0.52 * smoothstep(starEdge * 0.72, starEdge * 1.02, dist);
            float wideCobalt = exp(-dist * 2.3) * 0.22;

            vec3 col = vec3(0.08, 0.36, 0.95) * wideCobalt
              + vec3(0.28, 0.78, 1.0) * softHalo
              + vec3(0.76, 0.95, 1.0) * prominence * 0.85;
            float alpha = clamp(wideCobalt + softHalo + prominence * 0.82, 0.0, 0.88);
            if (alpha < 0.008) discard;
            gl_FragColor = vec4(col * 0.86, alpha);
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      }),
    );
    animatedUniforms.push(haloMat.uniforms as { uTime: { value: number } });
    const haloMesh = new THREE.Mesh(haloGeo, haloMat);
    haloMesh.renderOrder = -4;
    starGroup.add(haloMesh);
    billboards.push(haloMesh);

    group.add(starGroup);
  }

  // =========================================================================
  // 3. SUPERNOVA REMNANT (超新星 — Blazing Core, Molten Shockwave & Plumes)
  // =========================================================================
  {
    const snGroup = new THREE.Group();
    snGroup.name = 'DistantCelestial_Supernova';
    snGroup.position.copy(config.supernova.position);
    snGroup.lookAt(focusTarget);

    const snSize = config.supernova.radius * 2.2;
    const snGeo = trackGeo(new THREE.PlaneGeometry(snSize, snSize));

    const makeSupernovaMat = (phaseOffset: number, intensity: number) => {
      const mat = trackMat(
        new THREE.ShaderMaterial({
          uniforms: {
            uTime: { value: 0 },
            uPhase: { value: phaseOffset },
            uIntensity: { value: intensity },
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
            uniform float uPhase;
            uniform float uIntensity;
            varying vec2 vUv;
            ${GLSL_NOISE_2D}

            void main() {
              vec2 p = (vUv - 0.5) * 2.0;
              float r = length(p);
              if (r > 1.0) discard;

              float ang = atan(p.y, p.x);
              float edgeFade = 1.0 - smoothstep(0.68, 1.0, r);

              // Warped ragged blast ring radius reproducing the organic expanding supernova shell
              float nRing = fbm2(vec2(cos(ang) * 2.2 + uPhase, sin(ang) * 2.2 + uTime * 0.03));
              float nFine = fbm2(p * 5.2 + vec2(uPhase * 2.1, -uTime * 0.04));
              float targetR = 0.39 + (nRing - 0.5) * 0.16;
              float shockBand = exp(-pow((r - targetR) / (0.095 + nFine * 0.065), 2.0));
              float wispyOuter = exp(-pow((r - (targetR + 0.08)) / 0.14, 2.0)) * smoothstep(0.34, 0.82, nFine);

              // Diagonal opposing ionized blue-violet & crimson-red ejecta plumes (upper-right & lower-left)
              vec2 diagAxis = normalize(vec2(0.76, 0.58));
              float along = abs(dot(p, diagAxis));
              float across = abs(dot(p, vec2(-diagAxis.y, diagAxis.x)));
              float plumeMask = exp(-across * across * 11.5) * smoothstep(0.24, 0.55, along) * (1.0 - smoothstep(0.58, 0.98, along));
              float plumeTurb = fbm2(p * 4.4 + vec2(3.1 + uPhase, uTime * 0.025));
              float bluePlume = plumeMask * smoothstep(0.32, 0.78, plumeTurb);
              float redPlume = plumeMask * smoothstep(0.38, 0.85, fbm2(p * 5.8 - vec2(1.4, 2.8)));

              // Blazing white-gold central core & radial diffraction light rays
              float pulse = 0.94 + 0.06 * sin(uTime * 1.6 + uPhase);
              float core = exp(-r * r * 52.0) * 1.25 * pulse;
              float innerGlow = exp(-r * 4.8) * 0.52;
              float rayPattern = pow(0.5 + 0.5 * sin(ang * 14.0 + nRing * 2.0), 4.0)
                + pow(0.5 + 0.5 * cos(ang * 4.0 + 1.5), 10.0) * 0.75;
              float rays = rayPattern * exp(-r * 2.65) * 0.55;

              vec3 coreWhite = vec3(1.0, 0.96, 0.86);
              vec3 moltenGold = vec3(1.0, 0.68, 0.22);
              vec3 fieryOrange = vec3(0.98, 0.34, 0.08);
              vec3 crimson = vec3(0.78, 0.12, 0.14);
              vec3 ionizedBlue = vec3(0.32, 0.64, 1.0);
              vec3 violetMist = vec3(0.54, 0.32, 0.88);

              vec3 shellCol = mix(crimson, fieryOrange, smoothstep(0.2, 0.7, nFine));
              shellCol = mix(shellCol, moltenGold, clamp(shockBand * 0.85, 0.0, 1.0));

              vec3 col =
                coreWhite * (core + rays * 0.75) +
                mix(moltenGold, violetMist, smoothstep(0.08, 0.36, r)) * innerGlow +
                shellCol * (shockBand * 0.92 + wispyOuter * 0.52) +
                mix(ionizedBlue, violetMist, 0.35) * bluePlume * 0.82 +
                mix(fieryOrange, crimson, 0.55) * redPlume * 0.64;

              float alpha = clamp(
                (core + innerGlow + rays + shockBand * 0.88 + wispyOuter * 0.45 + bluePlume * 0.65 + redPlume * 0.45) *
                  edgeFade * uIntensity,
                0.0,
                0.94
              );
              if (alpha < 0.008) discard;
              gl_FragColor = vec4(col * 0.84, alpha);
            }
          `,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          fog: false,
        }),
      );
      animatedUniforms.push(mat.uniforms as { uTime: { value: number } });
      return mat;
    };

    const snMain = new THREE.Mesh(snGeo, makeSupernovaMat(0.0, 0.95));
    snMain.renderOrder = -5;
    const snDepth = new THREE.Mesh(snGeo, makeSupernovaMat(2.4, 0.48));
    snDepth.rotation.set(0.26, -0.32, 0.38);
    snDepth.scale.setScalar(0.92);
    snDepth.renderOrder = -5;

    // 3D incandescent core sphere anchoring parallax
    const snCoreGeo = trackGeo(new THREE.SphereGeometry(config.supernova.radius * 0.12, 20, 14));
    const snCoreMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: new THREE.Color('#fff4d8'),
        fog: false,
      }),
    );
    const snCore = new THREE.Mesh(snCoreGeo, snCoreMat);

    snGroup.add(snMain, snDepth, snCore);
    group.add(snGroup);
  }

  // =========================================================================
  // 4. NEUTRON STAR / PULSAR (中子星 — Cyan Core, Twin Jets & Amber Ring)
  // =========================================================================
  {
    const pulsarGroup = new THREE.Group();
    pulsarGroup.name = 'DistantCelestial_NeutronStar';
    pulsarGroup.position.copy(config.neutronStar.position);
    // Slight heroic diagonal magnetic axis tilt matching reference image
    pulsarGroup.rotation.set(0.18, -0.35, 0.14);

    const coreR = config.neutronStar.coreRadius;

    // Part A: Magnetized Electric-Cyan Pulsar Core Sphere
    const pCoreGeo = trackGeo(new THREE.SphereGeometry(coreR, 44, 32));
    const pCoreMat = trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
        },
        vertexShader: `
          varying vec3 vObjDir;
          varying vec3 vWorldNormal;
          varying vec3 vWorldPos;
          void main() {
            vObjDir = normalize(position);
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            vWorldNormal = normalize(mat3(modelMatrix) * normal);
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform float uTime;
          varying vec3 vObjDir;
          varying vec3 vWorldNormal;
          varying vec3 vWorldPos;
          ${GLSL_NOISE_3D}

          void main() {
            vec3 d = normalize(vObjDir);
            vec3 N = normalize(vWorldNormal);
            vec3 V = normalize(cameraPosition - vWorldPos);
            float ndotv = max(dot(N, V), 0.0);

            // Crackling magnetized plasma web & polar energy flux
            float web1 = ridged3(d * 5.8 + vec3(0.0, uTime * 0.16, 0.0));
            float web2 = ridged3(d * 10.5 - vec3(uTime * 0.12, 0.0, uTime * 0.10));
            float veins = pow(clamp(web1 * 0.6 + web2 * 0.45, 0.0, 1.0), 2.1);

            float centerSpark = pow(ndotv, 5.0) * 0.45;
            float rimGlow = pow(1.0 - ndotv, 3.0);

            vec3 deepCyan = vec3(0.03, 0.42, 0.78);
            vec3 brightAqua = vec3(0.18, 0.84, 1.0);
            vec3 electricWhite = vec3(0.84, 0.99, 1.0);

            vec3 col = mix(deepCyan, brightAqua, smoothstep(0.18, 0.72, veins + centerSpark));
            col = mix(col, electricWhite, clamp(pow(veins, 2.4) * 0.72 + rimGlow * 0.92 + centerSpark * 0.55, 0.0, 1.0));

            gl_FragColor = vec4(col * 0.94, 1.0);
          }
        `,
        fog: false,
      }),
    );
    animatedUniforms.push(pCoreMat.uniforms as { uTime: { value: number } });
    const pCoreMesh = new THREE.Mesh(pCoreGeo, pCoreMat);
    pulsarGroup.add(pCoreMesh);
    rotators.push({ obj: pCoreMesh, speedX: 0, speedY: 0.35, speedZ: 0 });

    // Part B: Outer Cyan Magnetosphere Rim Shell
    const magGeo = trackGeo(new THREE.SphereGeometry(coreR * 1.24, 32, 24));
    const magMat = trackMat(
      new THREE.ShaderMaterial({
        uniforms: {},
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
          varying vec3 vWorldNormal;
          varying vec3 vWorldPos;
          void main() {
            vec3 N = normalize(vWorldNormal);
            vec3 V = normalize(cameraPosition - vWorldPos);
            float f = pow(1.0 - max(dot(N, V), 0.0), 3.4);
            gl_FragColor = vec4(vec3(0.28, 0.88, 1.0), clamp(f * 0.72, 0.0, 0.75));
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      }),
    );
    pulsarGroup.add(new THREE.Mesh(magGeo, magMat));

    // Part C: Twin Polar Relativistic Jets (North +Y & South -Y)
    const jetLen = coreR * 6.8;
    const jetGeo = trackGeo(new THREE.CylinderGeometry(coreR * 0.58, coreR * 0.08, jetLen, 20, 1, true));
    // Shift geometry so base starts cleanly at the magnetic pole (y = 0) and shoots outward to +jetLen
    jetGeo.translate(0, jetLen * 0.5, 0);

    const jetMat = trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
        },
        vertexShader: `
          varying vec2 vUv;
          varying vec3 vNormalView;
          varying vec3 vViewDir;
          void main() {
            vUv = uv;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vNormalView = normalize(normalMatrix * normal);
            vViewDir = normalize(-mv.xyz);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: `
          uniform float uTime;
          varying vec2 vUv;
          varying vec3 vNormalView;
          varying vec3 vViewDir;
          ${GLSL_NOISE_2D}

          void main() {
            // vUv.y = 0 at magnetic pole, 1 at far outer tip
            float y = vUv.y;
            float alongFade = smoothstep(0.0, 0.06, y) * pow(max(0.0, 1.0 - y), 1.45);
            float edgeSoft = pow(abs(dot(normalize(vNormalView), normalize(vViewDir))), 1.35);

            // High-speed outward streaming relativistic plasma streaks
            float streak1 = noise2(vec2(vUv.x * 16.0, y * 7.0 - uTime * 2.8));
            float streak2 = noise2(vec2(vUv.x * 32.0 + 3.1, y * 14.0 - uTime * 4.2));
            float beam = 0.45 + 0.55 * clamp(streak1 * 0.6 + streak2 * 0.5, 0.0, 1.0);

            vec3 poleWhite = vec3(0.88, 0.99, 1.0);
            vec3 electricBlue = vec3(0.12, 0.70, 1.0);
            vec3 deepBlue = vec3(0.05, 0.34, 0.88);

            vec3 col = mix(poleWhite, electricBlue, smoothstep(0.0, 0.32, y));
            col = mix(col, deepBlue, smoothstep(0.42, 0.92, y));

            float alpha = clamp(alongFade * edgeSoft * beam * 0.92, 0.0, 0.92);
            if (alpha < 0.008) discard;
            gl_FragColor = vec4(col * 0.94, alpha);
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        fog: false,
      }),
    );
    animatedUniforms.push(jetMat.uniforms as { uTime: { value: number } });

    const northJet = new THREE.Mesh(jetGeo, jetMat);
    northJet.position.y = coreR * 0.88;
    northJet.renderOrder = -3;

    const southJet = new THREE.Mesh(jetGeo, jetMat);
    southJet.position.y = -coreR * 0.88;
    southJet.rotation.x = Math.PI;
    southJet.renderOrder = -3;

    // Inner razor-bright axial core spikes inside both jets
    const spikeGeo = trackGeo(new THREE.CylinderGeometry(coreR * 0.16, coreR * 0.03, jetLen * 0.85, 12, 1, true));
    spikeGeo.translate(0, jetLen * 0.425, 0);
    const northSpike = new THREE.Mesh(spikeGeo, jetMat);
    northSpike.position.y = coreR * 0.90;
    const southSpike = new THREE.Mesh(spikeGeo, jetMat);
    southSpike.position.y = -coreR * 0.90;
    southSpike.rotation.x = Math.PI;

    pulsarGroup.add(northJet, southJet, northSpike, southSpike);

    // Part D: Tilted Fiery Amber-Orange Equatorial Accretion/Debris Ring
    const ringInner = coreR * 1.95;
    const ringOuter = coreR * 3.55;
    const ringGeo = trackGeo(new THREE.RingGeometry(ringInner, ringOuter, 96, 4));
    const rPos = ringGeo.attributes.position;
    const rUv = ringGeo.attributes.uv;
    const tmp = new THREE.Vector3();
    for (let i = 0; i < rPos.count; i++) {
      tmp.fromBufferAttribute(rPos, i);
      const rad = tmp.length();
      const ang = Math.atan2(tmp.y, tmp.x);
      rUv.setXY(i, (rad - ringInner) / (ringOuter - ringInner), (ang + Math.PI) / (Math.PI * 2));
    }
    rUv.needsUpdate = true;

    const ringMat = trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
        },
        vertexShader: `
          varying vec2 vPolar;
          varying vec3 vLocal;
          void main() {
            vPolar = uv;
            vLocal = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          varying vec2 vPolar;
          varying vec3 vLocal;
          ${GLSL_NOISE_2D}

          void main() {
            float r = vPolar.x; // 0..1 across ring width
            float ang = atan(vLocal.y, vLocal.x);
            float spin = ang - uTime * 0.28;

            // Clumpy ember particulate arcs matching the glowing fragmented ring
            float n1 = fbm2(vec2(cos(spin) * 3.2 + r * 2.5, sin(spin) * 3.2 - r * 2.5));
            float n2 = noise2(vec2(r * 22.0, spin * 9.0));
            float band = exp(-pow((r - 0.48 + (n1 - 0.5) * 0.24) / 0.24, 2.0));
            float edge = smoothstep(0.0, 0.14, r) * (1.0 - smoothstep(0.76, 1.0, r));
            float clumps = smoothstep(0.24, 0.78, n1 * 0.72 + n2 * 0.35);

            vec3 darkEmber = vec3(0.55, 0.14, 0.03);
            vec3 fieryOrange = vec3(1.0, 0.46, 0.08);
            vec3 hotAmber = vec3(1.0, 0.80, 0.36);

            vec3 col = mix(darkEmber, fieryOrange, clumps);
            col = mix(col, hotAmber, pow(clumps, 2.4) * band * 0.85);

            float alpha = clamp(band * edge * (0.28 + clumps * 0.82) * 0.86, 0.0, 0.88);
            if (alpha < 0.01) discard;
            gl_FragColor = vec4(col * 0.90, alpha);
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        fog: false,
      }),
    );
    animatedUniforms.push(ringMat.uniforms as { uTime: { value: number } });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.rotation.set(Math.PI * 0.5 + 0.22, 0.18, 0.24);
    ringMesh.renderOrder = -4;
    pulsarGroup.add(ringMesh);

    group.add(pulsarGroup);
  }

  // =========================================================================
  // 5. FIERY-RIM WORMHOLE (虫洞 — Molten Orange Throat + Spiraling Cyan Tunnel)
  // =========================================================================
  {
    const whGroup = new THREE.Group();
    whGroup.name = 'DistantCelestial_Wormhole';
    whGroup.position.copy(config.wormhole.position);
    whGroup.lookAt(focusTarget);

    const apR = config.wormhole.apertureRadius;

    // Part A: 3D Curved Receding Spacetime Funnel (built by bending a tapered open cylinder into -Z)
    const funnelLen = apR * 3.1;
    const radialSegs = 56;
    const heightSegs = 28;
    const funnelGeo = trackGeo(new THREE.CylinderGeometry(apR * 0.26, apR * 0.96, funnelLen, radialSegs, heightSegs, true));
    // Re-orient cylinder so bottom (mouth) sits at z = 0 and recedes along -Z while curving gracefully port-upward
    const fPos = funnelGeo.attributes.position;
    for (let i = 0; i < fPos.count; i++) {
      const vx = fPos.getX(i);
      const vy = fPos.getY(i);
      const vz = fPos.getZ(i);
      // t = 0 at mouth (vy = -funnelLen/2), t = 1 at deep exit (vy = +funnelLen/2)
      const t = (vy + funnelLen * 0.5) / funnelLen;
      const curveX = -Math.pow(t, 1.55) * apR * 0.85;
      const curveY = Math.sin(t * Math.PI * 0.5) * apR * 0.16;
      const depthZ = -t * funnelLen;
      fPos.setXYZ(i, vx + curveX, vz + curveY, depthZ);
    }
    funnelGeo.computeVertexNormals();

    const funnelMat = trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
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
          varying vec2 vUv;
          ${GLSL_NOISE_2D}

          void main() {
            // vUv.y: 0 at fiery mouth, 1 at bright icy-cyan deep tunnel core
            float t = vUv.y;
            float angle = vUv.x * 6.2831853;

            // Spiraling spacetime walls rushing inward
            float swirl = angle + t * 5.2 - uTime * 0.55;
            float walls1 = fbm2(vec2(cos(swirl) * 2.2 + t * 3.0, sin(swirl) * 2.2 - t * 3.0));
            float rings = 0.5 + 0.5 * sin(t * 36.0 - uTime * 2.1 + walls1 * 3.2);
            float streaks = noise2(vec2(vUv.x * 28.0, t * 10.0 - uTime * 1.4));

            vec3 deepVoid = vec3(0.02, 0.08, 0.18);
            vec3 tunnelBlue = vec3(0.08, 0.44, 0.72);
            vec3 icyCyan = vec3(0.46, 0.88, 1.0);
            vec3 exitGlow = vec3(0.86, 0.97, 1.0);
            vec3 mouthAmber = vec3(1.0, 0.52, 0.12);

            vec3 col = mix(deepVoid, tunnelBlue, smoothstep(0.05, 0.62, t + walls1 * 0.22));
            col = mix(col, icyCyan, smoothstep(0.45, 0.88, t) * (0.58 + 0.42 * rings));
            col = mix(col, exitGlow, smoothstep(0.82, 1.0, t));
            // Subtle warm fiery rim spill right at the mouth lip
            float lipWarm = exp(-t * 9.5) * (0.45 + 0.55 * streaks);
            col = mix(col, mouthAmber, clamp(lipWarm * 0.65, 0.0, 0.65));

            // Tiny trapped starlight motes spiraling inside the throat
            float mote = smoothstep(0.985, 0.999, hash21(floor(vec2(vUv.x * 90.0, t * 48.0))));
            col += vec3(0.85, 0.95, 1.0) * mote * 0.75;

            float alpha = clamp(0.84 * smoothstep(0.0, 0.06, t) + lipWarm * 0.35, 0.0, 0.94);
            gl_FragColor = vec4(col * 0.88, alpha);
          }
        `,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
      }),
    );
    animatedUniforms.push(funnelMat.uniforms as { uTime: { value: number } });
    const funnelMesh = new THREE.Mesh(funnelGeo, funnelMat);
    funnelMesh.renderOrder = -5;
    whGroup.add(funnelMesh);

    // Part B: Blazing Molten Orange-Gold Aperture Ring & Wispy Corona
    const apPlaneGeo = trackGeo(new THREE.PlaneGeometry(apR * 3.1, apR * 3.1));
    const apPlaneMat = trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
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
          varying vec2 vUv;
          ${GLSL_NOISE_2D}

          void main() {
            vec2 p = (vUv - 0.5) * 2.0;
            float r = length(p);
            if (r > 1.0) discard;

            // Aperture ring sits at r = 0.645 (= 1.0 / 1.55)
            float ringR = 0.645;
            float ang = atan(p.y, p.x);

            float turb = fbm2(vec2(cos(ang) * 3.0 + uTime * 0.14, sin(ang) * 3.0 - uTime * 0.10));
            float wisp = fbm2(p * 6.5 + vec2(uTime * 0.09, -uTime * 0.07));

            // Razor-hot molten golden inner ring + swirling orange flame outer tendrils
            float sharpRing = exp(-pow((r - ringR) / 0.042, 2.0));
            float flameCorona = exp(-pow((r - (ringR + 0.045)) / (0.11 + turb * 0.08), 2.0)) *
              (0.45 + 0.55 * wisp);

            // Lower-right streaming fiery/icy particle tail echoing the reference composition
            vec2 tailDir = normalize(vec2(0.58, -0.81));
            float alongTail = dot(p, tailDir);
            float acrossTail = abs(dot(p, vec2(-tailDir.y, tailDir.x)));
            float tailMask = smoothstep(0.28, 0.72, alongTail) * exp(-acrossTail * acrossTail * 9.5) * (1.0 - smoothstep(0.75, 1.0, r));
            float tailStreaks = pow(noise2(vec2(acrossTail * 26.0, alongTail * 10.0 - uTime * 1.2)), 1.6);

            vec3 whiteGold = vec3(1.0, 0.92, 0.64);
            vec3 moltenOrange = vec3(1.0, 0.48, 0.06);
            vec3 deepFlame = vec3(0.76, 0.18, 0.03);
            vec3 icyStream = vec3(0.36, 0.76, 0.98);

            vec3 ringCol = mix(deepFlame, moltenOrange, smoothstep(0.22, 0.75, wisp));
            ringCol = mix(ringCol, whiteGold, clamp(sharpRing * 0.88, 0.0, 1.0));

            vec3 tailCol = mix(icyStream, moltenOrange, smoothstep(0.18, 0.62, acrossTail + 0.25)) * tailMask * (0.45 + 0.85 * tailStreaks);

            vec3 col = ringCol * (sharpRing * 1.05 + flameCorona * 0.68) + tailCol * 0.75;
            float alpha = clamp(sharpRing * 0.96 + flameCorona * 0.72 + tailMask * 0.55, 0.0, 0.95);
            if (alpha < 0.008) discard;
            gl_FragColor = vec4(col * 0.88, alpha);
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        fog: false,
      }),
    );
    animatedUniforms.push(apPlaneMat.uniforms as { uTime: { value: number } });
    const apPlane = new THREE.Mesh(apPlaneGeo, apPlaneMat);
    apPlane.position.z = 2;
    apPlane.renderOrder = -4;
    whGroup.add(apPlane);

    group.add(whGroup);
  }

  // =========================================================================
  // 6. CRACKED MAGMA / LAVA PLANET (熔岩星球 — Obsidian Crust & Glowing Veins)
  // =========================================================================
  {
    const lavaGroup = new THREE.Group();
    lavaGroup.name = 'DistantCelestial_LavaPlanet';
    lavaGroup.position.copy(config.lavaPlanet.position);
    const r = config.lavaPlanet.radius;

    // Part A: 3D Fractured Volcanic Planet Sphere (seamless 3D tectonic fissure shader)
    const lavaGeo = trackGeo(new THREE.SphereGeometry(r, 56, 40));
    const lavaMat = trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uSunDir: { value: sunDirection.clone().normalize() },
        },
        vertexShader: `
          varying vec3 vObjDir;
          varying vec3 vWorldNormal;
          varying vec3 vWorldPos;
          void main() {
            vObjDir = normalize(position);
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            vWorldNormal = normalize(mat3(modelMatrix) * normal);
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform vec3 uSunDir;
          varying vec3 vObjDir;
          varying vec3 vWorldNormal;
          varying vec3 vWorldPos;
          ${GLSL_NOISE_3D}

          void main() {
            vec3 d = normalize(vObjDir);
            vec3 N = normalize(vWorldNormal);
            vec3 V = normalize(cameraPosition - vWorldPos);
            float ndotv = max(dot(N, V), 0.0);

            // Domain-warped jagged tectonic plate faults (primary major rifts + secondary branching cracks)
            vec3 warp = vec3(
              fbm3(d * 3.1 + vec3(1.3, 4.7, 2.1)),
              fbm3(d * 3.1 + vec3(6.2, 1.8, 5.4)),
              fbm3(d * 3.1 + vec3(3.9, 7.5, 0.9))
            );
            vec3 q = d * 3.2 + (warp - 0.5) * 1.15;
            float nMain = abs(noise3(q) * 2.0 - 1.0);
            float mainRift = 1.0 - smoothstep(0.015, 0.14, nMain);

            vec3 qSub = d * 6.4 - (warp - 0.5) * 1.4;
            float nSub = abs(noise3(qSub) * 2.0 - 1.0);
            float subRift = (1.0 - smoothstep(0.01, 0.11, nSub)) * 0.72;

            float fineCracks = pow(clamp(ridged3(d * 9.5 + warp * 0.8), 0.0, 1.0), 4.5) * 0.65;
            float lavaHeat = clamp(mainRift * 1.15 + subRift * 0.75 + fineCracks, 0.0, 1.0);

            // Slow breathing volcanic pulse inside deep magma rifts
            float pulse = 0.90 + 0.10 * sin(uTime * 1.1 + d.x * 7.0 + d.y * 5.0);
            lavaHeat *= pulse;

            // Dark rugged obsidian-basalt crust with subtle sunlit rocky texture
            float rockTex = fbm3(d * 14.0);
            float sunLit = smoothstep(-0.22, 0.68, dot(N, normalize(uSunDir)));
            vec3 darkBasalt = vec3(0.045, 0.032, 0.032) + vec3(0.09, 0.068, 0.062) * rockTex * (0.28 + 0.72 * sunLit);
            // Subtle warm rim illumination on the rocky crust edges
            float rim = pow(1.0 - ndotv, 2.8);
            darkBasalt += vec3(0.32, 0.10, 0.03) * rim * (0.35 + 0.65 * sunLit);

            // Incandescent magma palette: deep crimson -> molten orange -> glowing yellow-white core
            vec3 deepCrimson = vec3(0.68, 0.07, 0.02);
            vec3 moltenOrange = vec3(1.0, 0.36, 0.04);
            vec3 brightGold = vec3(1.0, 0.82, 0.24);
            vec3 whiteCore = vec3(1.0, 0.96, 0.76);

            vec3 magma = mix(deepCrimson, moltenOrange, smoothstep(0.14, 0.48, lavaHeat));
            magma = mix(magma, brightGold, smoothstep(0.48, 0.78, lavaHeat));
            magma = mix(magma, whiteCore, smoothstep(0.78, 0.98, lavaHeat));

            vec3 col = mix(darkBasalt, magma * 0.95, smoothstep(0.08, 0.38, lavaHeat));
            // Add hot ember bleed right along the rocky edges next to fissures
            col += moltenOrange * smoothstep(0.02, 0.25, lavaHeat) * (1.0 - smoothstep(0.25, 0.55, lavaHeat)) * 0.28;

            gl_FragColor = vec4(col, 1.0);
          }
        `,
        fog: false,
      }),
    );
    animatedUniforms.push(lavaMat.uniforms as { uTime: { value: number } });
    const lavaMesh = new THREE.Mesh(lavaGeo, lavaMat);
    lavaMesh.rotation.set(0.18, 0.85, -0.22);
    lavaGroup.add(lavaMesh);
    rotators.push({ obj: lavaMesh, speedX: 0.0, speedY: 0.016, speedZ: 0.0 });

    // Part B: Fiery Ember Atmospheric Rim Halo
    const lavaAtmoGeo = trackGeo(new THREE.SphereGeometry(r * 1.08, 44, 32));
    const lavaAtmoMat = trackMat(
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
            float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.1);
            float sunBoost = 0.48 + 0.52 * smoothstep(-0.35, 0.55, dot(N, normalize(uSunDir)));
            vec3 col = mix(vec3(0.86, 0.22, 0.04), vec3(1.0, 0.62, 0.18), sunBoost);
            float alpha = clamp(fresnel * sunBoost * 0.86, 0.0, 0.86);
            gl_FragColor = vec4(col * 0.88, alpha);
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      }),
    );
    lavaGroup.add(new THREE.Mesh(lavaAtmoGeo, lavaAtmoMat));

    // Part C: Subtle Volcanic Ember Dust Halo behind the planet limb
    const emberGeo = trackGeo(new THREE.PlaneGeometry(r * 3.1, r * 3.1));
    const emberMat = trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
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
          varying vec2 vUv;
          ${GLSL_NOISE_2D}
          void main() {
            vec2 p = (vUv - 0.5) * 2.0;
            float dist = length(p);
            if (dist > 1.0) discard;
            float wisp = fbm2(p * 3.8 + vec2(uTime * 0.02, -uTime * 0.015));
            float ring = smoothstep(0.54, 0.68, dist) * (1.0 - smoothstep(0.72, 1.0, dist));
            float alpha = ring * smoothstep(0.32, 0.82, wisp) * 0.34;
            if (alpha < 0.008) discard;
            gl_FragColor = vec4(vec3(0.92, 0.34, 0.08), alpha);
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      }),
    );
    animatedUniforms.push(emberMat.uniforms as { uTime: { value: number } });
    const emberMesh = new THREE.Mesh(emberGeo, emberMat);
    emberMesh.renderOrder = -6;
    lavaGroup.add(emberMesh);
    billboards.push(emberMesh);

    group.add(lavaGroup);
  }

  const entries: DeepSpaceCelestialEntry[] = [
    {
      id: 'nebula',
      nameZh: '深空星云',
      position: config.nebula.position.clone(),
      visualRadius: Math.max(config.nebula.width, config.nebula.height) * 0.5,
    },
    {
      id: 'blue_star',
      nameZh: '蓝巨恒星',
      position: config.blueStar.position.clone(),
      visualRadius: config.blueStar.radius,
    },
    {
      id: 'supernova',
      nameZh: '超新星遗迹',
      position: config.supernova.position.clone(),
      visualRadius: config.supernova.radius,
    },
    {
      id: 'neutron_star',
      nameZh: '中子星脉冲体',
      position: config.neutronStar.position.clone(),
      visualRadius: config.neutronStar.coreRadius * 3.5,
    },
    {
      id: 'wormhole',
      nameZh: '深空虫洞',
      position: config.wormhole.position.clone(),
      visualRadius: config.wormhole.apertureRadius,
    },
    {
      id: 'lava_planet',
      nameZh: '熔岩星球',
      position: config.lavaPlanet.position.clone(),
      visualRadius: config.lavaPlanet.radius,
    },
  ];

  const isVisibleInSubtree = (obj: THREE.Object3D): boolean => {
    let cur: THREE.Object3D | null = obj;
    while (cur && cur !== group) {
      if (!cur.visible) return false;
      cur = cur.parent;
    }
    return true;
  };

  const update = (dt: number, elapsedTime: number, camera: THREE.Camera) => {
    for (let i = 0; i < animatedUniforms.length; i++) {
      animatedUniforms[i].uTime.value = elapsedTime;
    }
    for (let i = 0; i < rotators.length; i++) {
      const r = rotators[i];
      if (!isVisibleInSubtree(r.obj)) continue;
      r.obj.rotation.x += r.speedX * dt;
      r.obj.rotation.y += r.speedY * dt;
      r.obj.rotation.z += r.speedZ * dt;
    }
    for (let i = 0; i < billboards.length; i++) {
      if (!isVisibleInSubtree(billboards[i])) continue;
      billboards[i].quaternion.copy(camera.quaternion);
    }
  };

  const groupNameById: Record<DeepSpaceCelestialEntry['id'], string> = {
    nebula: 'DistantCelestial_Nebula',
    blue_star: 'DistantCelestial_BlueStar',
    supernova: 'DistantCelestial_Supernova',
    neutron_star: 'DistantCelestial_NeutronStar',
    wormhole: 'DistantCelestial_Wormhole',
    lava_planet: 'DistantCelestial_LavaPlanet',
  };

  const setCelestialVisible = (id: DeepSpaceCelestialEntry['id'], visible: boolean) => {
    const target = group.getObjectByName(groupNameById[id]);
    if (target) {
      target.visible = visible;
    }
  };

  const dispose = () => {
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
  };

  return {
    group,
    entries,
    setCelestialVisible,
    update,
    dispose,
  };
}
