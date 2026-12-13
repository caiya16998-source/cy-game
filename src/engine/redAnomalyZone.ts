import * as THREE from 'three';

export interface RedAnomalyRig {
  group: THREE.Group;
  center: THREE.Vector3;
  radius: number;
  update: (elapsedTime: number, holdProgress: number, triggered: boolean) => void;
  dispose: () => void;
}

/**
 * Builds the Mysterious Dark-Red Semi-Transparent Spherical Story Trigger Zone.
 * - Subtle, enigmatic crimson volumetric aura with slow-flowing organic surface energy
 *   and gentle rhythmic brightness breathing.
 * - Semi-transparent & non-obstructive so it reads as an intriguing hidden anomaly
 *   rather than a bright routine waypoint.
 */
export function createRedAnomalyZone(center: THREE.Vector3, radius: number): RedAnomalyRig {
  const group = new THREE.Group();
  group.name = 'MysteriousRedAnomalyZone';
  group.position.copy(center);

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

  // 1. Outer Translucent Dark-Crimson Energy Sphere (organic flowing filaments + Fresnel rim)
  const outerGeo = trackGeo(new THREE.SphereGeometry(radius, 56, 40));
  const outerMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uHoldProgress: { value: 0 },
        uTriggered: { value: 0 },
      },
      vertexShader: `
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        varying vec3 vLocalDir;
        void main() {
          vLocalDir = normalize(position);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uHoldProgress;
        uniform float uTriggered;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        varying vec3 vLocalDir;

        float hash31(vec3 p) {
          p = fract(p * 0.1031);
          p += dot(p, p.yzx + 33.33);
          return fract((p.x + p.y) * p.z);
        }

        float noise3(vec3 x) {
          vec3 i = floor(x);
          vec3 f = fract(x);
          f = f * f * (3.0 - 2.0 * f);
          float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
          float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
          float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
          float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
          float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
          float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
          float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
          float n111 = hash31(i + vec3(1.0, 1.0, 1.0));
          return mix(
            mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
            mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
            f.z
          );
        }

        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float ndotv = abs(dot(N, V));
          float fresnel = pow(1.0 - ndotv, 2.35);

          // Slow-flowing mysterious crimson surface veins
          vec3 flowA = vLocalDir * 3.8 + vec3(uTime * 0.12, -uTime * 0.09, uTime * 0.07);
          vec3 flowB = vLocalDir * 7.2 - vec3(uTime * 0.15, uTime * 0.11, -uTime * 0.10);
          float n1 = noise3(flowA);
          float n2 = noise3(flowB);
          float veins = smoothstep(0.36, 0.78, n1 * 0.62 + n2 * 0.38);

          // Gentle mysterious rhythmic breathing (intensifies softly while player hovers inside)
          float pulse = 0.76 + 0.24 * sin(uTime * 0.92);
          float resonance = 1.0 + uHoldProgress * 0.55 - uTriggered * 0.25;

          vec3 darkCrimson = vec3(0.42, 0.04, 0.08);
          vec3 deepRuby = vec3(0.76, 0.10, 0.16);
          vec3 rimEmber = vec3(0.95, 0.26, 0.28);

          vec3 col = mix(darkCrimson, deepRuby, veins);
          col = mix(col, rimEmber, fresnel * 0.75);

          float bodyAlpha = 0.06 + veins * 0.11;
          float rimAlpha = fresnel * 0.38;
          float alpha = (bodyAlpha + rimAlpha) * pulse * resonance;

          gl_FragColor = vec4(col * 0.85, clamp(alpha, 0.02, 0.54));
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }),
  );
  const outerMesh = new THREE.Mesh(outerGeo, outerMat);
  outerMesh.renderOrder = 1;
  group.add(outerMesh);

  // 2. Inner Translucent Volumetric Core Shell (counter-drifting for spatial volume)
  const innerGeo = trackGeo(new THREE.SphereGeometry(radius * 0.56, 36, 24));
  const innerMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uHoldProgress: { value: 0 },
      },
      vertexShader: `
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        varying vec3 vLocalDir;
        void main() {
          vLocalDir = normalize(position);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uHoldProgress;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        varying vec3 vLocalDir;

        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float ndotv = abs(dot(N, V));
          float fresnel = pow(1.0 - ndotv, 1.9);
          float ripple = 0.5 + 0.5 * sin(vLocalDir.y * 12.0 + vLocalDir.x * 9.0 - uTime * 1.1);
          float breath = 0.7 + 0.3 * sin(uTime * 0.72 + 1.4);

          vec3 col = mix(vec3(0.45, 0.03, 0.07), vec3(0.86, 0.14, 0.20), ripple * 0.6 + fresnel * 0.4);
          float alpha = (0.05 + fresnel * 0.22) * breath * (1.0 + uHoldProgress * 0.45);
          gl_FragColor = vec4(col * 0.78, clamp(alpha, 0.0, 0.36));
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }),
  );
  const innerMesh = new THREE.Mesh(innerGeo, innerMat);
  innerMesh.renderOrder = 1;
  group.add(innerMesh);

  const update = (elapsedTime: number, holdProgress: number, triggered: boolean) => {
    outerMat.uniforms.uTime.value = elapsedTime;
    outerMat.uniforms.uHoldProgress.value = holdProgress;
    outerMat.uniforms.uTriggered.value = triggered ? 1 : 0;
    innerMat.uniforms.uTime.value = elapsedTime;
    innerMat.uniforms.uHoldProgress.value = holdProgress;

    outerMesh.rotation.y = elapsedTime * 0.04;
    innerMesh.rotation.y = -elapsedTime * 0.065;
    innerMesh.rotation.x = Math.sin(elapsedTime * 0.18) * 0.12;
  };

  const dispose = () => {
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
  };

  return {
    group,
    center: center.clone(),
    radius,
    update,
    dispose,
  };
}
