import * as THREE from 'three';

export interface OriginCelestialEntry {
  id: 'comet' | 'rocky_moon' | 'ringed_planet' | 'gas_giant' | 'sun';
  nameZh: string;
  position: THREE.Vector3;
  visualRadius: number;
}

export interface OriginSpaceCelestialsConfig {
  comet: { position: THREE.Vector3; tailLength: number; headRadius: number };
  rockyMoon: { position: THREE.Vector3; radius: number };
  ringedPlanet: { position: THREE.Vector3; radius: number };
  gasGiant: { position: THREE.Vector3; radius: number };
  sun: { position: THREE.Vector3; radius: number };
}

export interface OriginSpaceCelestialsRig {
  group: THREE.Group;
  entries: OriginCelestialEntry[];
  setCelestialVisible: (id: OriginCelestialEntry['id'], visible: boolean) => void;
  update: (dt: number, elapsedTime: number, camera: THREE.Camera) => void;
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
 * Constructs a physically sculpted cratered lunar sphere geometry (with one signature
 * giant deep impact crater on the sunlit upper-right face + 28 secondary impact basins)
 * reproducing the rugged silhouette and dramatic crater shadow of the reference Rocky Moon.
 */
function createSculptedRockyMoonGeometry(radius: number): THREE.SphereGeometry {
  const geo = new THREE.SphereGeometry(radius, 72, 54);
  const pos = geo.attributes.position;
  const rand = mulberry32(5519);

  // Signature huge deep impact crater facing toward the flight corridor on upper-right hemisphere
  const craters: Array<{ dir: THREE.Vector3; angRad: number; depth: number; rim: number }> = [
    {
      dir: new THREE.Vector3(0.28, 0.24, 0.93).normalize(),
      angRad: 0.27,
      depth: 0.115,
      rim: 0.026,
    },
  ];

  // 28 medium & small impact craters across the entire moon
  for (let i = 0; i < 28; i++) {
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(2 * rand() - 1);
    const dir = new THREE.Vector3(
      Math.sin(phi) * Math.cos(theta),
      Math.cos(phi),
      Math.sin(phi) * Math.sin(theta),
    ).normalize();
    // Avoid overwriting the iconic hero crater
    if (dir.dot(craters[0].dir) > 0.88) continue;
    const angRad = 0.065 + Math.pow(rand(), 1.8) * 0.16;
    craters.push({
      dir,
      angRad,
      depth: angRad * (0.18 + rand() * 0.14),
      rim: angRad * 0.065,
    });
  }

  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    let disp = 1.0;

    // Subtle rocky triaxial undulation
    disp +=
      0.018 * Math.sin(v.x * 7.2 + v.y * 5.1) * Math.cos(v.z * 6.4) +
      0.012 * Math.sin(v.x * 16.5 - v.z * 14.2 + v.y * 11.3);

    for (let c = 0; c < craters.length; c++) {
      const cr = craters[c];
      const dot = THREE.MathUtils.clamp(v.dot(cr.dir), -1, 1);
      const ang = Math.acos(dot);
      if (ang < cr.angRad * 1.45) {
        const u = ang / cr.angRad;
        if (u < 1.0) {
          // Smooth deep parabolic impact bowl
          const bowl = (1.0 - u * u) * cr.depth;
          disp -= bowl;
        }
        // Raised ejecta crater rim right around u ~= 1.02
        const rimBump = Math.exp(-Math.pow((u - 1.03) / 0.18, 2)) * cr.rim;
        disp += rimBump;
      }
    }

    pos.setXYZ(i, v.x * radius * disp, v.y * radius * disp, v.z * radius * disp);
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Constructs 5 distant solar-system celestial wonders exclusively for Pre-Portal Space ('origin'):
 *   1. Comet (彗星) — Blazing icy blue-white coma head & sweeping fibrous cyan-sapphire ion tail
 *   2. Rocky Moon (岩石卫星) — Sculpted heavily cratered grey-silver lunar sphere with giant sunlit crater
 *   3. Ringed Planet (环状行星) — Cream-gold & pale-cyan banded planet with multi-band golden-silver rings & real shadows
 *   4. Gas Giant (气态巨行星) — Turbulent fiery amber & ice-cyan banded giant with dual concentric storm vortices, thin ring & moons
 *   5. The Sun (太阳) — Boiling golden-orange convective solar sphere with dramatic looping magnetic prominences
 */
export function createOriginSpaceCelestials(
  config: OriginSpaceCelestialsConfig,
  focusTarget: THREE.Vector3,
): OriginSpaceCelestialsRig {
  const group = new THREE.Group();
  group.name = 'OriginSpaceCelestials_PrePortal';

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
  const orbiters: Array<{
    obj: THREE.Object3D;
    radius: number;
    speed: number;
    phase: number;
    yAmp: number;
  }> = [];

  // Pre-compute solar illumination direction from the distant Sun toward the center of Realm A
  const sunWorldPos = config.sun.position.clone();

  // =========================================================================
  // 1. COMET (彗星 — Blazing Icy Blue-White Coma & Fibrous Sweeping Ion Tail)
  // =========================================================================
  {
    const cometGroup = new THREE.Group();
    cometGroup.name = 'OriginCelestial_Comet';
    cometGroup.position.copy(config.comet.position);
    cometGroup.lookAt(focusTarget);

    const headR = config.comet.headRadius;
    const tailLen = config.comet.tailLength;

    // Tilt diagonally so coma head sits lower-left & luminous blue ion tail sweeps upper-right
    const streakGroup = new THREE.Group();
    streakGroup.rotation.z = THREE.MathUtils.degToRad(34);
    cometGroup.add(streakGroup);

    // Part A: Blazing Icy Nucleus Sphere
    const nucGeo = trackGeo(new THREE.SphereGeometry(headR * 0.42, 24, 18));
    const nucMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: new THREE.Color('#ecfbff'),
        fog: false,
      }),
    );
    const nucMesh = new THREE.Mesh(nucGeo, nucMat);
    nucMesh.position.set(-tailLen * 0.36, 0, 0);
    streakGroup.add(nucMesh);

    // Part B: Sweeping Fibrous Cyan-Blue Ion & Dust Tail Plane (+ angled 3D cross-sheet for depth)
    const tailGeo = trackGeo(new THREE.PlaneGeometry(tailLen, tailLen * 0.34));
    const makeTailMat = (alphaBoost: number) => {
      const mat = trackMat(
        new THREE.ShaderMaterial({
          uniforms: {
            uTime: { value: 0 },
            uAlphaBoost: { value: alphaBoost },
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
            uniform float uAlphaBoost;
            varying vec2 vUv;
            ${GLSL_NOISE_2D}

            void main() {
              // Coma head centered at u = 0.14, v = 0.5; tail fans smoothly rightward to u = 1.0
              vec2 head = vec2(0.14, 0.50);
              vec2 d = vUv - head;
              float distHead = length(d * vec2(1.0, 0.34));

              // Luminous icy blue-white coma halo right around the comet head
              float comaCore = exp(-distHead * distHead * 420.0) * 1.15;
              float comaHalo = exp(-distHead * 15.5) * 0.72;

              // Forward tail coordinates (x >= 0 along tail axis)
              float x = max(0.0, d.x / 0.86);
              float spread = 0.025 + pow(x, 0.88) * 0.36;
              float yNorm = abs(d.y) / spread;
              float inTail = smoothstep(-0.02, 0.04, d.x);

              // Radial angle from nucleus for sharp fibrous ion rays streaming outward
              float rayAng = atan(d.y * 0.34, max(d.x, 0.001));
              float flow = x * 5.2 - uTime * 0.42;
              float fibers1 = noise2(vec2(flow, rayAng * 42.0));
              float fibers2 = fbm2(vec2(flow * 1.4, rayAng * 22.0 + 3.7));
              float filaments = pow(clamp(fibers1 * 0.52 + fibers2 * 0.56, 0.0, 1.0), 1.35);

              // Sharp incandescent inner dust jet + wider electric blue ion tail envelope
              float coreJet = exp(-yNorm * yNorm * 7.5) * pow(max(0.0, 1.0 - x), 1.35);
              float wideIon = exp(-yNorm * yNorm * 1.65) * pow(max(0.0, 1.0 - x), 1.15) * (0.38 + 0.62 * filaments);
              float tailMask = inTail * (coreJet * 0.82 + wideIon * 0.88) * (1.0 - smoothstep(0.84, 1.0, x));

              vec3 coreWhite = vec3(0.95, 0.99, 1.0);
              vec3 electricCyan = vec3(0.32, 0.76, 1.0);
              vec3 deepSapphire = vec3(0.12, 0.32, 0.86);

              vec3 tailCol = mix(deepSapphire, electricCyan, clamp(filaments * 0.85 + (1.0 - x) * 0.45, 0.0, 1.0));
              tailCol = mix(tailCol, coreWhite, clamp(coreJet * 0.92 + comaCore, 0.0, 1.0));

              vec3 col = tailCol * tailMask + mix(electricCyan, coreWhite, comaCore) * (comaCore + comaHalo);
              float alpha = clamp((tailMask + comaCore + comaHalo) * uAlphaBoost, 0.0, 0.95);
              if (alpha < 0.008) discard;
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
      animatedUniforms.push(mat.uniforms as { uTime: { value: number } });
      return mat;
    };

    const tailMain = new THREE.Mesh(tailGeo, makeTailMat(0.96));
    tailMain.renderOrder = -4;
    const tailCross = new THREE.Mesh(tailGeo, makeTailMat(0.45));
    tailCross.rotation.x = THREE.MathUtils.degToRad(38);
    tailCross.renderOrder = -4;

    streakGroup.add(tailMain, tailCross);
    group.add(cometGroup);
  }

  // =========================================================================
  // 2. ROCKY MOON (岩石卫星 — Sculpted Cratered Grey-Silver Lunar Sphere)
  // =========================================================================
  {
    const moonGroup = new THREE.Group();
    moonGroup.name = 'OriginCelestial_RockyMoon';
    moonGroup.position.copy(config.rockyMoon.position);

    const r = config.rockyMoon.radius;
    const moonGeo = trackGeo(createSculptedRockyMoonGeometry(r));
    // Direction from moon toward our distant Sun for crisp raking crater shadows
    const moonLightDir = sunWorldPos.clone().sub(config.rockyMoon.position).normalize();

    const moonMat = trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uLightDir: { value: moonLightDir },
        },
        vertexShader: `
          varying vec3 vObjDir;
          varying vec3 vWorldNormal;
          varying vec3 vWorldPos;
          varying float vRadialHeight;
          void main() {
            vObjDir = normalize(position);
            vRadialHeight = length(position);
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            vWorldNormal = normalize(mat3(modelMatrix) * normal);
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform vec3 uLightDir;
          varying vec3 vObjDir;
          varying vec3 vWorldNormal;
          varying vec3 vWorldPos;
          varying float vRadialHeight;
          ${GLSL_NOISE_3D}

          void main() {
            vec3 d = normalize(vObjDir);
            vec3 N = normalize(vWorldNormal);
            vec3 L = normalize(uLightDir);
            vec3 V = normalize(cameraPosition - vWorldPos);

            // Multi-scale pockmarked lunar regolith & micro-crater normal perturbation
            float regolith = fbm3(d * 18.0);
            float pocks = ridged3(d * 28.0);
            float micro = noise3(d * 68.0);
            float eps = 0.012;
            float hC = fbm3(d * 24.0) * 0.65 + ridged3(d * 34.0) * 0.35;
            float hX = fbm3((d + vec3(eps, 0.0, 0.0)) * 24.0) * 0.65 + ridged3((d + vec3(eps, 0.0, 0.0)) * 34.0) * 0.35;
            float hY = fbm3((d + vec3(0.0, eps, 0.0)) * 24.0) * 0.65 + ridged3((d + vec3(0.0, eps, 0.0)) * 34.0) * 0.35;
            float hZ = fbm3((d + vec3(0.0, 0.0, eps)) * 24.0) * 0.65 + ridged3((d + vec3(0.0, 0.0, eps)) * 34.0) * 0.35;
            vec3 grad = vec3(hX - hC, hY - hC, hZ - hC) / eps;
            vec3 bumpyN = normalize(N - grad * 0.24);

            // High-contrast crisp raking sunlight across crater rims & deep shadowed basins
            float ndotl = dot(bumpyN, L);
            float diffuse = smoothstep(-0.08, 0.85, ndotl);
            // Extra micro-shadow contrast near the dramatic lunar terminator
            float terminatorContrast = smoothstep(-0.14, 0.22, dot(N, L));
            float sunLight = pow(max(0.0, diffuse), 0.92) * (0.28 + 0.72 * terminatorContrast);

            // Darken deeply recessed crater interiors (vRadialHeight dips inside sculpted bowls)
            float cavityAO = smoothstep(0.91, 1.01, vRadialHeight / ${r.toFixed(1)});

            // Pale silver-grey highland regolith with darker basaltic pockets
            vec3 darkBasalt = vec3(0.32, 0.35, 0.40);
            vec3 brightRegolith = vec3(0.84, 0.87, 0.91);
            vec3 albedo = mix(darkBasalt, brightRegolith, clamp(regolith * 0.62 + pocks * 0.28 + micro * 0.16, 0.0, 1.0));
            albedo *= (0.42 + 0.58 * cavityAO);

            // Subtle cool deep-space blue earthshine rim bounce on the shadowed lower-left crescent
            float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.5);
            vec3 earthshine = vec3(0.08, 0.15, 0.24) * (0.35 + 0.65 * fresnel) * (1.0 - terminatorContrast * 0.85);

            vec3 col = albedo * (sunLight * 1.08 + 0.04) + earthshine;
            gl_FragColor = vec4(col, 1.0);
          }
        `,
        fog: false,
      }),
    );

    const moonMesh = new THREE.Mesh(moonGeo, moonMat);
    // Orient the hero giant crater facing toward the player's cruise corridor
    moonMesh.lookAt(focusTarget);
    moonGroup.add(moonMesh);
    rotators.push({ obj: moonMesh, speedX: 0.0, speedY: 0.008, speedZ: 0.0 });

    group.add(moonGroup);
  }

  // =========================================================================
  // 3. RINGED PLANET (环状行星 — Cream-Gold Banded Sphere & Multi-Band Rings)
  // =========================================================================
  {
    const satGroup = new THREE.Group();
    satGroup.name = 'OriginCelestial_RingedPlanet';
    satGroup.position.copy(config.ringedPlanet.position);

    const tiltGroup = new THREE.Group();
    // Dramatic Saturn-like oblique tilt showcasing the sweeping elliptical rings
    tiltGroup.rotation.set(0.46, -0.34, -0.26);
    satGroup.add(tiltGroup);

    const r = config.ringedPlanet.radius;
    const ringInner = r * 1.36;
    const ringOuter = r * 2.66;
    const satLightDir = sunWorldPos.clone().sub(config.ringedPlanet.position).normalize();

    // Part A: Smooth Banded Atmospheric Sphere with Real-Time Ring Shadow Projection
    const planetGeo = trackGeo(new THREE.SphereGeometry(r, 64, 44));
    const planetMat = trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uLightDir: { value: satLightDir },
          uTime: { value: 0 },
        },
        vertexShader: `
          varying vec3 vObjPos;
          varying vec3 vWorldNormal;
          varying vec3 vWorldPos;
          void main() {
            vObjPos = position;
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            vWorldNormal = normalize(mat3(modelMatrix) * normal);
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform vec3 uLightDir;
          uniform float uTime;
          varying vec3 vObjPos;
          varying vec3 vWorldNormal;
          varying vec3 vWorldPos;
          ${GLSL_NOISE_3D}

          void main() {
            vec3 d = normalize(vObjPos);
            vec3 N = normalize(vWorldNormal);
            vec3 L = normalize(uLightDir);
            vec3 V = normalize(cameraPosition - vWorldPos);

            float lat = d.y; // -1..1
            float lon = atan(d.z, d.x);

            // Subtle zonal wind shear & northern turbulent cloud ribbon (matching image_d46f7ea7.png)
            float turb = fbm3(vec3(cos(lon) * 3.0 + uTime * 0.01, lat * 12.0, sin(lon) * 3.0));
            float fineLines = sin(lat * 62.0 + turb * 2.2) * 0.5 + 0.5;
            float microLines = sin(lat * 145.0) * 0.5 + 0.5;

            // Palette matching reference: luminous ice-cream/pale-cyan upper pole -> cream-slate bands -> warm golden-ochre lower belt
            vec3 paleIce = vec3(0.84, 0.95, 0.94);
            vec3 warmCream = vec3(0.92, 0.84, 0.68);
            vec3 slateBand = vec3(0.42, 0.45, 0.49);
            vec3 deepOchre = vec3(0.82, 0.54, 0.24);
            vec3 darkStripe = vec3(0.24, 0.25, 0.28);

            vec3 col = mix(slateBand, warmCream, smoothstep(-0.35, 0.55, lat + (fineLines - 0.5) * 0.16));
            // Prominent warm golden-ochre lower equatorial band
            float goldBelt = exp(-pow((lat + 0.36) / 0.19, 2.0));
            col = mix(col, deepOchre, goldBelt * 0.85);
            // Crisp dark equatorial division pinstripes
            float stripes = pow(1.0 - abs(sin(lat * 32.0 + 0.4)), 6.0) * (1.0 - abs(lat));
            col = mix(col, darkStripe, stripes * 0.48 + microLines * 0.08);
            // Luminous pale-cyan/cream polar crown with turbulent boundary ribbon
            float polarCap = smoothstep(0.42, 0.72, lat + (turb - 0.5) * 0.08);
            col = mix(col, paleIce, polarCap * 0.82);

            float ndotl = dot(N, L);
            float lit = smoothstep(-0.16, 0.72, ndotl);
            float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0);

            vec3 finalCol = col * (0.10 + 0.96 * lit) + vec3(0.68, 0.86, 0.92) * rim * lit * 0.28;
            gl_FragColor = vec4(finalCol, 1.0);
          }
        `,
        fog: false,
      }),
    );
    animatedUniforms.push(planetMat.uniforms as { uTime: { value: number } });
    const planetMesh = new THREE.Mesh(planetGeo, planetMat);
    tiltGroup.add(planetMesh);
    rotators.push({ obj: planetMesh, speedX: 0, speedY: 0.014, speedZ: 0 });

    // Part B: Subtle Pale-Cyan & Warm Gold Atmospheric Limb Shell
    const atmoGeo = trackGeo(new THREE.SphereGeometry(r * 1.035, 44, 32));
    const atmoMat = trackMat(
      new THREE.ShaderMaterial({
        uniforms: { uLightDir: { value: satLightDir } },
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
          uniform vec3 uLightDir;
          varying vec3 vWorldNormal;
          varying vec3 vWorldPos;
          void main() {
            vec3 N = normalize(vWorldNormal);
            vec3 V = normalize(cameraPosition - vWorldPos);
            float f = pow(1.0 - max(dot(N, V), 0.0), 3.2);
            float lit = smoothstep(-0.25, 0.55, dot(N, normalize(uLightDir)));
            vec3 col = mix(vec3(0.95, 0.78, 0.48), vec3(0.74, 0.94, 0.98), clamp(N.y * 0.5 + 0.5, 0.0, 1.0));
            gl_FragColor = vec4(col, clamp(f * lit * 0.58, 0.0, 0.62));
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      }),
    );
    tiltGroup.add(new THREE.Mesh(atmoGeo, atmoMat));

    // Part C: Multi-Band Golden-Champagne & Silver-Grey Ring System with Planet Shadow
    const ringGeo = trackGeo(new THREE.RingGeometry(ringInner, ringOuter, 128, 6));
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
          uLightDir: { value: satLightDir },
          uPlanetCenter: { value: config.ringedPlanet.position.clone() },
          uPlanetRadius: { value: r },
        },
        vertexShader: `
          varying vec2 vPolar;
          varying vec3 vWorldPos;
          void main() {
            vPolar = uv;
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform vec3 uLightDir;
          uniform vec3 uPlanetCenter;
          uniform float uPlanetRadius;
          varying vec2 vPolar;
          varying vec3 vWorldPos;

          void main() {
            float r = vPolar.x; // 0 = inner ring, 1 = outer edge
            // Sharp concentric ringlets + dark Cassini & Encke divisions
            float fine1 = 0.5 + 0.5 * sin(r * 135.0);
            float fine2 = 0.5 + 0.5 * sin(r * 310.0 + 1.4);
            float fine3 = 0.5 + 0.5 * cos(r * 58.0);

            float cassiniGap = 1.0 - exp(-pow((r - 0.54) / 0.032, 2.0)) * 0.92;
            float enckeGap = 1.0 - exp(-pow((r - 0.80) / 0.015, 2.0)) * 0.78;
            float innerFade = smoothstep(0.0, 0.08, r);
            float outerFade = 1.0 - smoothstep(0.90, 1.0, r);

            // Warm champagne-gold inner/mid rings transitioning to cool silver-slate outer ring
            vec3 champagneGold = vec3(0.95, 0.78, 0.48);
            vec3 brightIvory = vec3(0.96, 0.92, 0.84);
            vec3 silverSlate = vec3(0.56, 0.62, 0.68);
            vec3 darkDust = vec3(0.20, 0.22, 0.26);

            vec3 col = mix(champagneGold, silverSlate, smoothstep(0.46, 0.76, r));
            col = mix(darkDust, col, 0.38 + 0.62 * (fine1 * 0.5 + fine2 * 0.3 + fine3 * 0.2));
            col = mix(col, brightIvory, smoothstep(0.18, 0.44, r) * (1.0 - smoothstep(0.44, 0.52, r)) * 0.36);

            // Analytical spherical planet shadow cast cleanly across the rings
            vec3 rel = vWorldPos - uPlanetCenter;
            vec3 L = normalize(uLightDir);
            float proj = dot(rel, L);
            float shadow = 1.0;
            if (proj < 0.0) {
              float perpDist = length(rel - L * proj);
              shadow = smoothstep(uPlanetRadius * 0.94, uPlanetRadius * 1.06, perpDist);
            }

            float density = innerFade * outerFade * cassiniGap * enckeGap * (0.48 + 0.42 * fine1 + 0.14 * fine2);
            if (density < 0.02) discard;

            vec3 finalCol = col * (0.12 + 0.88 * shadow);
            gl_FragColor = vec4(finalCol, clamp(density * 0.88, 0.0, 0.92));
          }
        `,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
      }),
    );
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.rotation.x = Math.PI * 0.5;
    ringMesh.renderOrder = -3;
    tiltGroup.add(ringMesh);

    // Part D: Tiny Icy Shepherd Moonlets Gliding Along the Ring Plane
    const moonletGeo = trackGeo(new THREE.SphereGeometry(r * 0.026, 10, 8));
    const moonletMat = trackMat(
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#dce6f2'), fog: false }),
    );
    const moonletSpecs = [
      { rad: r * 1.62, speed: 0.09, phase: 0.4 },
      { rad: r * 2.15, speed: 0.06, phase: 2.3 },
      { rad: r * 2.52, speed: 0.045, phase: 4.5 },
    ];
    for (const ms of moonletSpecs) {
      const m = new THREE.Mesh(moonletGeo, moonletMat);
      tiltGroup.add(m);
      orbiters.push({ obj: m, radius: ms.rad, speed: ms.speed, phase: ms.phase, yAmp: r * 0.02 });
    }

    group.add(satGroup);
  }

  // =========================================================================
  // 4. GAS GIANT (气态巨行星 — Turbulent Amber/Cyan Bands & Dual Storm Vortices)
  // =========================================================================
  {
    const gasGroup = new THREE.Group();
    gasGroup.name = 'OriginCelestial_GasGiant';
    gasGroup.position.copy(config.gasGiant.position);

    const tiltGroup = new THREE.Group();
    tiltGroup.rotation.set(0.14, 0.25, 0.16);
    gasGroup.add(tiltGroup);

    const r = config.gasGiant.radius;
    const gasLightDir = sunWorldPos.clone().sub(config.gasGiant.position).normalize();

    // Part A: Turbulent Jovian Gas Giant Sphere with Dual Concentric Oval Storm Vortices
    const gasGeo = trackGeo(new THREE.SphereGeometry(r, 64, 48));
    const gasMat = trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uLightDir: { value: gasLightDir },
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
          uniform vec3 uLightDir;
          uniform float uTime;
          varying vec3 vObjDir;
          varying vec3 vWorldNormal;
          varying vec3 vWorldPos;
          ${GLSL_NOISE_3D}

          void main() {
            vec3 d = normalize(vObjDir);
            vec3 N = normalize(vWorldNormal);
            vec3 L = normalize(uLightDir);
            vec3 V = normalize(cameraPosition - vWorldPos);

            float lat = d.y;
            float lon = atan(d.x, d.z); // 0 faces +Z (toward flight corridor!)

            // Domain-warped zonal Kelvin-Helmholtz cloud turbulence
            vec3 flowP = vec3(lon * 2.2 + uTime * 0.012, lat * 7.5, sin(lon * 2.0));
            float swirl = fbm3(flowP) - 0.5;
            float eddies = ridged3(vec3(lon * 4.2 + swirl * 2.4, lat * 12.0 + swirl * 1.4, cos(lon) * 2.0));
            float wLat = lat + swirl * 0.14 + (eddies - 0.5) * 0.06;

            // Rich Jovian color bands echoing image_4a0b8ab6.png:
            // ice-cyan polar/mid belts, cream-white zones, dark umber bands, fiery molten amber-orange equatorial storms
            vec3 iceCyan = vec3(0.46, 0.74, 0.84);
            vec3 creamZone = vec3(0.92, 0.86, 0.76);
            vec3 warmTan = vec3(0.76, 0.56, 0.36);
            vec3 darkUmber = vec3(0.28, 0.17, 0.10);
            vec3 fieryAmber = vec3(0.96, 0.42, 0.07);
            vec3 brightGold = vec3(1.0, 0.76, 0.24);

            float b1 = 0.5 + 0.5 * sin(wLat * 18.0);
            float b2 = 0.5 + 0.5 * cos(wLat * 34.0 + swirl * 3.0);
            vec3 col = mix(warmTan, creamZone, smoothstep(0.28, 0.75, b1));
            col = mix(col, darkUmber, smoothstep(0.62, 0.92, b2) * 0.65);

            // Signature pale ice-cyan tropical & polar cloud belts
            float cyanBelts = exp(-pow((wLat + 0.18) / 0.14, 2.0)) + exp(-pow((abs(wLat) - 0.76) / 0.18, 2.0)) * 0.85;
            col = mix(col, iceCyan, clamp(cyanBelts * (0.55 + 0.45 * eddies), 0.0, 0.85));

            // Dramatic fiery amber-orange turbulent northern equatorial storm belt
            float fireBelt = exp(-pow((wLat - 0.26) / 0.15, 2.0));
            vec3 stormFire = mix(darkUmber, fieryAmber, smoothstep(0.24, 0.76, eddies));
            stormFire = mix(stormFire, brightGold, smoothstep(0.68, 0.94, eddies));
            col = mix(col, stormFire, clamp(fireBelt * 0.95, 0.0, 0.96));

            // Iconic Dual Concentric Oval Storm Vortices (matching reference image_4a0b8ab6.png):
            // Vortex 1 (Lower-Left): fiery glowing amber-orange eye with concentric cream/grey storm rings
            vec2 dv1 = vec2((lon + 0.58) * 1.15, (lat + 0.36) * 1.42);
            float r1 = length(dv1);
            if (r1 < 0.24) {
              float ring1 = 0.5 + 0.5 * sin(r1 * 56.0 + swirl * 2.5);
              vec3 v1Col = mix(vec3(0.42, 0.44, 0.46), creamZone, ring1);
              v1Col = mix(v1Col, fieryAmber, exp(-r1 * r1 * 48.0));
              v1Col = mix(v1Col, brightGold, exp(-r1 * r1 * 185.0));
              col = mix(col, v1Col, smoothstep(0.24, 0.16, r1));
            }

            // Vortex 2 (Right): large pale ringed anticyclonic storm eye with warm ochre heart
            vec2 dv2 = vec2((lon - 0.56) * 0.92, (lat + 0.08) * 1.18);
            float r2 = length(dv2);
            if (r2 < 0.29) {
              float ring2 = 0.5 + 0.5 * cos(r2 * 48.0 - swirl * 2.0);
              vec3 v2Col = mix(vec3(0.46, 0.50, 0.52), creamZone, ring2 * 0.75);
              v2Col = mix(v2Col, vec3(0.76, 0.44, 0.16), exp(-r2 * r2 * 52.0));
              col = mix(col, v2Col, smoothstep(0.29, 0.21, r2));
            }

            float ndotl = dot(N, L);
            float lit = smoothstep(-0.14, 0.76, ndotl);
            float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0);

            vec3 finalCol = col * (0.08 + 0.96 * lit) + vec3(0.48, 0.76, 0.94) * rim * lit * 0.30;
            gl_FragColor = vec4(finalCol, 1.0);
          }
        `,
        fog: false,
      }),
    );
    animatedUniforms.push(gasMat.uniforms as { uTime: { value: number } });
    const gasMesh = new THREE.Mesh(gasGeo, gasMat);
    // Orient the twin vortices facing cleanly toward the flight corridor
    gasMesh.lookAt(focusTarget);
    tiltGroup.add(gasMesh);
    rotators.push({ obj: gasMesh, speedX: 0, speedY: 0.011, speedZ: 0 });

    // Part B: Thin Faint Equatorial Jovian Dust Ring (echoing the subtle ring in reference image_4a0b8ab6.png)
    const jRingGeo = trackGeo(new THREE.RingGeometry(r * 1.44, r * 2.06, 96, 2));
    const jRingMat = trackMat(
      new THREE.ShaderMaterial({
        uniforms: {},
        vertexShader: `
          varying vec3 vLocal;
          void main() {
            vLocal = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          varying vec3 vLocal;
          void main() {
            float rad = length(vLocal.xy);
            float t = clamp((rad - ${(r * 1.44).toFixed(1)}) / ${(r * 0.62).toFixed(1)}, 0.0, 1.0);
            float band = sin(t * 26.0) * 0.35 + 0.65;
            float fade = smoothstep(0.0, 0.18, t) * (1.0 - smoothstep(0.75, 1.0, t));
            gl_FragColor = vec4(vec3(0.56, 0.64, 0.74), fade * band * 0.32);
          }
        `,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
      }),
    );
    const jRingMesh = new THREE.Mesh(jRingGeo, jRingMat);
    jRingMesh.rotation.set(Math.PI * 0.5 - 0.34, 0.22, -0.26);
    jRingMesh.renderOrder = -4;
    tiltGroup.add(jRingMesh);

    // Part C: Two Small Orbiting Moons (warm rocky moon + pale icy moon)
    const m1 = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(r * 0.045, 14, 10)),
      trackMat(new THREE.MeshBasicMaterial({ color: new THREE.Color('#a68768'), fog: false })),
    );
    const m2 = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(r * 0.052, 14, 10)),
      trackMat(new THREE.MeshBasicMaterial({ color: new THREE.Color('#c8d4e0'), fog: false })),
    );
    tiltGroup.add(m1, m2);
    orbiters.push({ obj: m1, radius: r * 1.28, speed: 0.08, phase: 0.8, yAmp: r * 0.08 });
    orbiters.push({ obj: m2, radius: r * 1.56, speed: 0.055, phase: 2.1, yAmp: -r * 0.06 });

    group.add(gasGroup);
  }

  // =========================================================================
  // 5. THE SUN (太阳 — Boiling Golden-Orange Photosphere & Magnetic Prominences)
  // =========================================================================
  {
    const sunGroup = new THREE.Group();
    sunGroup.name = 'OriginCelestial_Sun';
    sunGroup.position.copy(config.sun.position);

    const r = config.sun.radius;

    // Part A: Boiling Golden-Orange-Crimson Solar Photosphere Sphere
    const sunGeo = trackGeo(new THREE.SphereGeometry(r, 56, 40));
    const sunMat = trackMat(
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

            // Violent solar convective granulation & bright active flare filaments
            vec3 warp = vec3(
              fbm3(d * 3.8 + vec3(uTime * 0.06, 0.0, -uTime * 0.04)),
              fbm3(d * 3.8 + vec3(5.2, uTime * 0.05, 1.9)),
              fbm3(d * 3.8 + vec3(-3.1, 4.4, uTime * 0.05))
            );
            float cells = fbm3(d * 8.5 + warp * 1.45);
            float flareWeb = ridged3(d * 6.5 - warp * 1.15);
            float hotKnots = pow(clamp(flareWeb * 0.65 + cells * 0.45, 0.0, 1.0), 2.2);

            vec3 deepCrimson = vec3(0.54, 0.08, 0.01);
            vec3 fieryOrange = vec3(0.98, 0.36, 0.03);
            vec3 moltenGold = vec3(1.0, 0.78, 0.14);
            vec3 blazingWhite = vec3(1.0, 0.97, 0.80);

            vec3 col = mix(deepCrimson, fieryOrange, smoothstep(0.18, 0.56, cells * 0.65 + flareWeb * 0.42));
            col = mix(col, moltenGold, smoothstep(0.45, 0.80, hotKnots));
            col = mix(col, blazingWhite, smoothstep(0.76, 0.96, hotKnots));

            // Incandescent golden-white solar limb flare matching image_918df831.png
            float limb = pow(1.0 - ndotv, 2.2);
            col = mix(col, blazingWhite, clamp(limb * 0.88, 0.0, 0.92));

            gl_FragColor = vec4(col * 0.95, 1.0);
          }
        `,
        fog: false,
      }),
    );
    animatedUniforms.push(sunMat.uniforms as { uTime: { value: number } });
    const sunMesh = new THREE.Mesh(sunGeo, sunMat);
    sunGroup.add(sunMesh);
    rotators.push({ obj: sunMesh, speedX: 0.002, speedY: 0.018, speedZ: 0.0 });

    // Part B: Chromosphere Fresnel Shell
    const chromoGeo = trackGeo(new THREE.SphereGeometry(r * 1.12, 40, 28));
    const chromoMat = trackMat(
      new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 } },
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
            float f = pow(1.0 - max(dot(N, V), 0.0), 3.1);
            float flare = 0.68 + 0.32 * ridged3(normalize(vObjDir) * 6.0 + vec3(uTime * 0.12));
            vec3 col = mix(vec3(1.0, 0.42, 0.04), vec3(1.0, 0.92, 0.56), f);
            gl_FragColor = vec4(col * 0.92, clamp(f * flare * 0.92, 0.0, 0.92));
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      }),
    );
    animatedUniforms.push(chromoMat.uniforms as { uTime: { value: number } });
    sunGroup.add(new THREE.Mesh(chromoGeo, chromoMat));

    // Part C: Camera-Facing Fiery Corona & Sweeping Looping Magnetic Prominences (matching image_918df831.png)
    const coronaGeo = trackGeo(new THREE.PlaneGeometry(r * 4.5, r * 4.5));
    const coronaMat = trackMat(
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

            // Photosphere edge sits at 1.0 / 2.25 ~= 0.444 in [-1, 1] plane coords
            float sunR = 0.444;
            float ang = atan(p.y, p.x);
            float rimDelta = max(0.0, dist - sunR * 0.96);

            // Fiery turbulent coronal plasma streamers erupting around the entire limb
            float turb1 = fbm2(vec2(ang * 5.0 + uTime * 0.05, dist * 7.5 - uTime * 0.10));
            float turb2 = fbm2(p * 6.4 - vec2(uTime * 0.07, -uTime * 0.05));
            float edgeFlames = exp(-pow((dist - sunR * 1.08) / (0.07 + turb1 * 0.08), 2.0)) *
              smoothstep(0.28, 0.82, turb1);

            // Dramatic sweeping magnetic prominence loop 1 (upper-right giant solar arch!)
            vec2 loop1Center = vec2(0.56, 0.34);
            float dLoop1 = length((p - loop1Center) * vec2(1.15, 1.35));
            float arch1 = exp(-pow((dLoop1 - 0.26) / (0.055 + turb2 * 0.045), 2.0)) *
              smoothstep(sunR * 0.92, sunR * 1.06, dist) *
              smoothstep(0.24, 0.78, turb2);

            // Dramatic sweeping magnetic prominence loop 2 (lower-left solar arch!)
            vec2 loop2Center = vec2(-0.56, -0.14);
            float dLoop2 = length((p - loop2Center) * vec2(1.25, 1.45));
            float arch2 = exp(-pow((dLoop2 - 0.22) / (0.048 + turb1 * 0.04), 2.0)) *
              smoothstep(sunR * 0.92, sunR * 1.06, dist) *
              smoothstep(0.26, 0.80, turb1);

            float innerCorona = exp(-rimDelta * 4.8) * 0.62 * smoothstep(sunR * 0.75, sunR * 1.02, dist);
            float outerAura = exp(-dist * 2.55) * 0.24;

            vec3 deepRed = vec3(0.84, 0.16, 0.02);
            vec3 brightOrange = vec3(1.0, 0.48, 0.06);
            vec3 moltenGold = vec3(1.0, 0.86, 0.34);

            vec3 promCol = mix(deepRed, brightOrange, smoothstep(0.25, 0.75, turb2));
            promCol = mix(promCol, moltenGold, clamp((arch1 + arch2) * 0.65, 0.0, 1.0));

            vec3 col =
              vec3(0.95, 0.36, 0.04) * outerAura +
              mix(brightOrange, moltenGold, innerCorona) * innerCorona +
              promCol * (edgeFlames * 0.76 + arch1 * 0.95 + arch2 * 0.85);

            float alpha = clamp(outerAura + innerCorona + edgeFlames * 0.72 + arch1 * 0.86 + arch2 * 0.78, 0.0, 0.92);
            if (alpha < 0.008) discard;
            gl_FragColor = vec4(col * 0.88, alpha);
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      }),
    );
    animatedUniforms.push(coronaMat.uniforms as { uTime: { value: number } });
    const coronaMesh = new THREE.Mesh(coronaGeo, coronaMat);
    coronaMesh.renderOrder = -4;
    sunGroup.add(coronaMesh);
    billboards.push(coronaMesh);

    group.add(sunGroup);
  }

  const entries: OriginCelestialEntry[] = [
    {
      id: 'comet',
      nameZh: '深空彗星',
      position: config.comet.position.clone(),
      visualRadius: config.comet.tailLength * 0.35,
    },
    {
      id: 'rocky_moon',
      nameZh: '岩石卫星',
      position: config.rockyMoon.position.clone(),
      visualRadius: config.rockyMoon.radius,
    },
    {
      id: 'ringed_planet',
      nameZh: '环状行星',
      position: config.ringedPlanet.position.clone(),
      visualRadius: config.ringedPlanet.radius * 2.6,
    },
    {
      id: 'gas_giant',
      nameZh: '气态巨行星',
      position: config.gasGiant.position.clone(),
      visualRadius: config.gasGiant.radius,
    },
    {
      id: 'sun',
      nameZh: '恒星太阳',
      position: config.sun.position.clone(),
      visualRadius: config.sun.radius,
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
    for (let i = 0; i < orbiters.length; i++) {
      const o = orbiters[i];
      if (!isVisibleInSubtree(o.obj)) continue;
      const ang = elapsedTime * o.speed + o.phase;
      o.obj.position.set(
        Math.cos(ang) * o.radius,
        Math.sin(ang * 2.0) * o.yAmp,
        Math.sin(ang) * o.radius,
      );
    }
    for (let i = 0; i < billboards.length; i++) {
      if (!isVisibleInSubtree(billboards[i])) continue;
      billboards[i].quaternion.copy(camera.quaternion);
    }
  };

  const groupNameById: Record<OriginCelestialEntry['id'], string> = {
    comet: 'OriginCelestial_Comet',
    rocky_moon: 'OriginCelestial_RockyMoon',
    ringed_planet: 'OriginCelestial_RingedPlanet',
    gas_giant: 'OriginCelestial_GasGiant',
    sun: 'OriginCelestial_Sun',
  };

  const setCelestialVisible = (id: OriginCelestialEntry['id'], visible: boolean) => {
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
