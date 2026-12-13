import * as THREE from 'three';
import {
  cloneShipWithUniqueMaterials,
  loadShipGlbAsset,
  MODEL_URLS,
} from './modelLoader';

export interface AlienDravokRig {
  group: THREE.Group;
  position: THREE.Vector3;
  isModelLoaded: () => boolean;
  getWorldPosition: (out: THREE.Vector3) => THREE.Vector3;
  getProwEmitterPosition: (out: THREE.Vector3) => THREE.Vector3;
  setStationaryCombatLock: (locked: boolean) => void;
  triggerHitFlash: () => void;
  setDyingProgress: (progress: number) => void;
  reset: () => void;
  update: (elapsedTime: number, camera: THREE.Camera, playerPos: THREE.Vector3) => void;
  dispose: () => void;
}

function createDravokPlumeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCoreColor: { value: new THREE.Color('#c2f0ff') },
      uOuterColor: { value: new THREE.Color('#4f46e5') },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uCoreColor;
      uniform vec3 uOuterColor;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;

      void main() {
        float axial = clamp(vUv.y, 0.0, 1.0);
        float fresnel = abs(dot(normalize(vNormal), normalize(vViewPos)));
        float edgeSoft = pow(fresnel, 1.45);
        float ripple = 0.89 + 0.11 * sin(axial * 20.0 - uTime * 22.0);
        float tailFade = pow(axial, 2.05);
        float alpha = tailFade * edgeSoft * ripple * 0.78;
        vec3 col = mix(uOuterColor, uCoreColor, pow(axial, 1.65) * edgeSoft);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  });
}

function createDistantDestroyerBeaconMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uDistAlpha: { value: 0.85 },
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
      uniform float uDistAlpha;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;

        // Menacing electric-blue & obsidian-violet distant warship optical flare
        float core = exp(-r * r * 16.0);
        float halo = exp(-r * r * 3.6) * 0.34;
        float streak = exp(-abs(p.y) * 20.0) * exp(-abs(p.x) * 2.1) * 0.56;
        float pulse = 0.86 + 0.14 * sin(uTime * 1.85);

        vec3 alienViolet = vec3(0.54, 0.28, 0.98);
        vec3 electricBlue = vec3(0.24, 0.78, 1.0);
        vec3 whiteHot = vec3(0.88, 0.96, 1.0);

        vec3 col = mix(alienViolet, electricBlue, clamp(r * 0.6 + streak * 0.8, 0.0, 1.0));
        col = mix(col, whiteHot, clamp(core * 1.1, 0.0, 1.0));

        float alpha = (core * 0.72 + halo + streak) * pulse * uDistAlpha;
        if (alpha < 0.008) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.84));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
}

/**
 * Builds the distant Alien Heavy Capital Warship:
 *   03 Dravok级·黑曜石驱逐舰 (`dravok_destroyer.glb`)
 * positioned in far deep space in Realm B ('destination'), facing directly back
 * toward the Ark Mothership and its 30-ship standby formation in a tense standoff.
 */
export function createAlienDravokDestroyer(
  position: THREE.Vector3,
  faceTarget: THREE.Vector3,
  scale: number,
  maxAnisotropy: number,
): AlienDravokRig {
  const group = new THREE.Group();
  group.name = 'AlienShip_Dravok_Destroyer';
  group.position.copy(position);

  const hullPivot = new THREE.Group();
  hullPivot.scale.setScalar(scale);
  group.add(hullPivot);

  // Align local -Z (prow of dravok_destroyer.glb) directly toward faceTarget (Ark fleet)
  const dirToArk = faceTarget.clone().sub(position).normalize();
  const baseQuat = new THREE.Quaternion();
  const lookHelper = new THREE.Object3D();
  lookHelper.position.copy(position);
  lookHelper.lookAt(position.clone().sub(dirToArk));
  baseQuat.copy(lookHelper.quaternion);
  group.quaternion.copy(baseQuat);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  let energyMaterials: THREE.MeshStandardMaterial[] = [];
  let loaded = false;
  let disposed = false;

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // 4 Heavy Aft Electric-Blue/Violet Thruster Plumes aligned to exact dravok_destroyer.glb nozzle clusters:
  // inner (±4.50, -1.15, 34.45), outer (±9.65, -1.55, 33.40)
  const plumeMat = trackMat(createDravokPlumeMaterial());
  const innerPlumeGeo = trackGeo(new THREE.ConeGeometry(1.45, 13.5, 14, 1, true));
  innerPlumeGeo.rotateX(-Math.PI / 2);
  innerPlumeGeo.translate(0, 0, 6.75);

  const outerPlumeGeo = trackGeo(new THREE.ConeGeometry(1.15, 10.5, 12, 1, true));
  outerPlumeGeo.rotateX(-Math.PI / 2);
  outerPlumeGeo.translate(0, 0, 5.25);

  const innerPort = new THREE.Mesh(innerPlumeGeo, plumeMat);
  innerPort.position.set(-4.5, -1.15, 34.35);
  const innerStarboard = new THREE.Mesh(innerPlumeGeo, plumeMat);
  innerStarboard.position.set(4.5, -1.15, 34.35);
  const outerPort = new THREE.Mesh(outerPlumeGeo, plumeMat);
  outerPort.position.set(-9.65, -1.55, 33.3);
  const outerStarboard = new THREE.Mesh(outerPlumeGeo, plumeMat);
  outerStarboard.position.set(9.65, -1.55, 33.3);
  hullPivot.add(innerPort, innerStarboard, outerPort, outerStarboard);

  // Subtle distance-readable violet-cyan optical flare (readable at 3x standoff, fades cleanly up close)
  const beaconGeo = trackGeo(new THREE.PlaneGeometry(290, 290));
  const beaconMat = trackMat(createDistantDestroyerBeaconMaterial());
  const beaconMesh = new THREE.Mesh(beaconGeo, beaconMat);
  beaconMesh.renderOrder = 2;
  group.add(beaconMesh);

  // Async load of public/models/dravok_destroyer.glb
  loadShipGlbAsset(MODEL_URLS.dravokDestroyer, maxAnisotropy, true)
    .then((asset) => {
      if (disposed) return;
      const cloned = cloneShipWithUniqueMaterials(asset.template);
      materials.push(...cloned.materials);
      energyMaterials = cloned.energyMaterials;
      hullPivot.add(cloned.root);
      loaded = true;
    })
    .catch(() => {
      // Safe no-op in non-browser environments
    });

  const _hoverEuler = new THREE.Euler();
  const _hoverQuat = new THREE.Quaternion();
  const _invParentQuat = new THREE.Quaternion();
  const _prowLocal = new THREE.Vector3(0, 0.5, -34.0 * scale);

  let stationaryCombatLock = false;
  let hitFlashTimer = 0;
  let dyingProgress = 0;
  let lastUpdateTime = 0;

  const getWorldPosition = (out: THREE.Vector3): THREE.Vector3 => {
    return out.copy(group.position);
  };

  const getProwEmitterPosition = (out: THREE.Vector3): THREE.Vector3 => {
    return out.copy(_prowLocal).applyQuaternion(group.quaternion).add(group.position);
  };

  const setStationaryCombatLock = (locked: boolean) => {
    stationaryCombatLock = locked;
  };

  const triggerHitFlash = () => {
    hitFlashTimer = 0.22;
  };

  const setDyingProgress = (progress: number) => {
    dyingProgress = THREE.MathUtils.clamp(progress, 0, 1);
  };

  const reset = () => {
    stationaryCombatLock = false;
    hitFlashTimer = 0;
    dyingProgress = 0;
    group.position.copy(position);
    group.quaternion.copy(baseQuat);
    hullPivot.visible = true;
    hullPivot.scale.setScalar(scale);
    beaconMesh.visible = true;
  };

  const update = (elapsedTime: number, camera: THREE.Camera, playerPos: THREE.Vector3) => {
    const dt = lastUpdateTime > 0 ? Math.min(0.05, Math.max(0, elapsedTime - lastUpdateTime)) : 0.016;
    lastUpdateTime = elapsedTime;

    if (hitFlashTimer > 0) {
      hitFlashTimer = Math.max(0, hitFlashTimer - dt);
    }

    plumeMat.uniforms.uTime.value = elapsedTime;
    beaconMat.uniforms.uTime.value = elapsedTime;

    if (dyingProgress > 0) {
      // Dramatic multi-stage destruction & spiral crash downward into deep space
      const p = dyingProgress;
      const hullGone = p >= 0.96;
      hullPivot.visible = !hullGone;
      beaconMesh.visible = false;

      if (!hullGone) {
        const dropY = -Math.pow(p, 2.05) * 145;
        const driftSide = Math.sin(p * Math.PI * 1.4) * 38 * p;
        const tremor = (1 - p * 0.4) * 2.4;
        group.position.set(
          position.x + driftSide + Math.sin(elapsedTime * 36) * tremor,
          position.y + dropY + Math.cos(elapsedTime * 42) * tremor,
          position.z + Math.sin(elapsedTime * 29) * tremor,
        );

        // Loses attitude control: nose pitches down, hull lists and rolls uncontrollably
        _hoverEuler.set(
          -p * 0.72 + Math.sin(elapsedTime * 11) * 0.04,
          Math.sin(p * 3.1) * 0.28,
          p * 1.38 + Math.cos(elapsedTime * 9) * 0.05,
        );
        _hoverQuat.setFromEuler(_hoverEuler);
        group.quaternion.copy(baseQuat).multiply(_hoverQuat);

        // Flickering dying reactors before final core rupture
        const flicker = Math.max(0.05, (1 - p) * (0.65 + 0.75 * Math.abs(Math.sin(elapsedTime * 24))));
        for (let i = 0; i < energyMaterials.length; i++) {
          energyMaterials[i].emissiveIntensity = flicker * 2.2;
        }
      }
      return;
    }

    hullPivot.visible = true;

    if (stationaryCombatLock) {
      // Strictly stationary at fixed combat coordinates (never chases or flees!)
      group.position.copy(position);
      group.quaternion.copy(baseQuat);
    } else {
      // Slow, heavy capital-ship hovering menace prior to combat
      const hoverX = Math.sin(elapsedTime * 0.14) * 8.0;
      const hoverY = Math.cos(elapsedTime * 0.21) * 6.5;
      const hoverZ = Math.sin(elapsedTime * 0.11) * 5.0;
      group.position.set(position.x + hoverX, position.y + hoverY, position.z + hoverZ);

      _hoverEuler.set(
        Math.sin(elapsedTime * 0.18) * 0.016,
        Math.cos(elapsedTime * 0.13) * 0.022,
        Math.sin(elapsedTime * 0.22) * 0.028,
      );
      _hoverQuat.setFromEuler(_hoverEuler);
      group.quaternion.copy(baseQuat).multiply(_hoverQuat);
    }

    // Keep distant optical flare camera-aligned & smoothly fade when player approaches close
    _invParentQuat.copy(group.quaternion).invert();
    beaconMesh.quaternion.copy(_invParentQuat).multiply(camera.quaternion);
    const distToPlayer = playerPos.distanceTo(group.position);
    const distAlpha = THREE.MathUtils.smoothstep(distToPlayer, 360, 1280) * 0.72;
    beaconMat.uniforms.uDistAlpha.value = distAlpha;
    beaconMesh.visible = distAlpha > 0.01;

    // Rhythmic obsidian-violet reactor pulse + brief visual impact flare when player shoots hull
    const flashBoost = hitFlashTimer > 0 ? (hitFlashTimer / 0.22) * 1.45 : 0;
    const pulse = 1.42 + 0.28 * Math.sin(elapsedTime * 1.8) + flashBoost;
    for (let i = 0; i < energyMaterials.length; i++) {
      energyMaterials[i].emissiveIntensity = pulse;
    }
  };

  const dispose = () => {
    disposed = true;
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
  };

  return {
    group,
    position: position.clone(),
    isModelLoaded: () => loaded,
    getWorldPosition,
    getProwEmitterPosition,
    setStationaryCombatLock,
    triggerHitFlash,
    setDyingProgress,
    reset,
    update,
    dispose,
  };
}
