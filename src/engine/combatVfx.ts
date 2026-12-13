import * as THREE from 'three';

export type ExplosionPalette = 'orange_fire' | 'purple_plasma' | 'violet_void' | 'supernova';

export interface CombatVfxRig {
  group: THREE.Group;
  spawnEnemyPurpleLaser: (
    originGetter: () => THREE.Vector3,
    targetPosGetter: () => THREE.Vector3,
    onKillImpact: () => void,
  ) => void;
  spawnEnemyMissile: (
    originPos: THREE.Vector3,
    targetPosGetter: () => THREE.Vector3,
    onKillImpact: () => void,
  ) => void;
  spawnEnemyPurpleLightning: (
    originGetter: () => THREE.Vector3,
    targetPosGetter: () => THREE.Vector3,
    onTrapStart: () => void,
    onKillImpact: () => void,
  ) => void;
  spawnEnemyMicroBlackHole: (
    targetPosGetter: () => THREE.Vector3,
    onPullProgress: (bhPos: THREE.Vector3, pullProgress: number) => void,
    onKillImpact: () => void,
  ) => void;
  spawnPlayerRedLaser: (
    leftOrigin: THREE.Vector3,
    rightOrigin: THREE.Vector3,
    hitPoint: THREE.Vector3,
  ) => void;
  spawnPlayerMissile: (
    originPos: THREE.Vector3,
    initialDir: THREE.Vector3,
    sideSign: number,
    targetPosGetter: () => THREE.Vector3,
    onVisualImpact?: (impactPos: THREE.Vector3) => void,
  ) => void;
  spawnFriendlyBlueLaser: (
    leftOrigin: THREE.Vector3,
    rightOrigin: THREE.Vector3,
    hitPoint: THREE.Vector3,
  ) => void;
  spawnFriendlyMissile: (
    originPos: THREE.Vector3,
    initialDir: THREE.Vector3,
    sideSign: number,
    targetPosGetter: () => THREE.Vector3,
    onVisualImpact?: (impactPos: THREE.Vector3) => void,
  ) => void;
  spawnExplosion: (position: THREE.Vector3, scale?: number, palette?: ExplosionPalette) => void;
  update: (dt: number, elapsedTime: number, camera: THREE.Camera) => void;
  reset: () => void;
  dispose: () => void;
}

interface ActiveEffect {
  update: (dt: number, elapsedTime: number, camera: THREE.Camera) => boolean;
  destroy: () => void;
}

/**
 * High-impact, zero-leak 3D space combat weapon & VFX manager.
 * Renders all 4 Dravok enemy weapons (Purple Laser, Homing Missile, Purple Lightning Trap,
 * Micro Black Hole), Lu Mo's 2 visual-only weapons (Twin Red Laser, Auto-Homing Missiles),
 * energy shield ripples, and multi-layered 3D fireball/debris explosions.
 */
export function createCombatVfx(): CombatVfxRig {
  const group = new THREE.Group();
  group.name = 'SpaceCombatVfxGroup';

  // Shared unit geometries (created once, reused across all spawned projectiles/beams/explosions)
  const unitCylinderGeo = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true);
  // Orient unit cylinder along +Z (from 0 to 1) so lookAt() stretches beams effortlessly
  unitCylinderGeo.rotateX(Math.PI / 2);
  unitCylinderGeo.translate(0, 0, 0.5);

  const unitSphereGeo = new THREE.SphereGeometry(1, 18, 14);
  const lowSphereGeo = new THREE.SphereGeometry(1, 10, 8);
  const unitRingGeo = new THREE.RingGeometry(0.76, 1.0, 32);
  const unitTorusGeo = new THREE.TorusGeometry(1, 0.08, 8, 28);
  const missileBodyGeo = new THREE.ConeGeometry(0.65, 5.2, 8);
  missileBodyGeo.rotateX(Math.PI / 2);
  const missilePlumeGeo = new THREE.ConeGeometry(0.75, 4.4, 8, 1, true);
  missilePlumeGeo.rotateX(-Math.PI / 2);
  missilePlumeGeo.translate(0, 0, -3.6);
  const shardGeo = new THREE.OctahedronGeometry(0.65, 0);

  const sharedGeometries: THREE.BufferGeometry[] = [
    unitCylinderGeo,
    unitSphereGeo,
    lowSphereGeo,
    unitRingGeo,
    unitTorusGeo,
    missileBodyGeo,
    missilePlumeGeo,
    shardGeo,
  ];

  const effects: ActiveEffect[] = [];

  // Reusable scratch vectors (zero per-frame heap allocation in hot loops)
  const _vA = new THREE.Vector3();
  const _vB = new THREE.Vector3();
  const _vC = new THREE.Vector3();
  const _dir = new THREE.Vector3();
  const _side = new THREE.Vector3();
  const _up = new THREE.Vector3(0, 1, 0);

  function addEffect(effect: ActiveEffect) {
    effects.push(effect);
  }

  function orientBeamMesh(mesh: THREE.Mesh, start: THREE.Vector3, end: THREE.Vector3, radius: number) {
    const dist = start.distanceTo(end);
    mesh.position.copy(start);
    mesh.lookAt(end);
    mesh.scale.set(radius, radius, Math.max(0.01, dist));
  }

  // ===========================================================================
  // GENERAL 3D EXPLOSION (Core Flash + Fireball + Shockwave Ring + Debris Shards)
  // ===========================================================================
  function spawnExplosion(
    position: THREE.Vector3,
    scale = 1.0,
    palette: ExplosionPalette = 'orange_fire',
  ) {
    const root = new THREE.Group();
    root.position.copy(position);
    group.add(root);

    const colors =
      palette === 'purple_plasma'
        ? { core: '#f8e6ff', fire: '#c026d3', ring: '#a855f7', shard: '#e879f9' }
        : palette === 'violet_void'
          ? { core: '#e9d5ff', fire: '#6d28d9', ring: '#7c3aed', shard: '#c4b5fd' }
          : palette === 'supernova'
            ? { core: '#ffffff', fire: '#fb923c', ring: '#c084fc', shard: '#fde047' }
            : { core: '#fff7ed', fire: '#f97316', ring: '#fb923c', shard: '#fdba74' };

    const coreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colors.core),
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    const coreMesh = new THREE.Mesh(unitSphereGeo, coreMat);
    root.add(coreMesh);

    const fireMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colors.fire),
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    const fireMesh = new THREE.Mesh(unitSphereGeo, fireMat);
    root.add(fireMesh);

    const ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colors.ring),
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });
    const ringMesh = new THREE.Mesh(unitRingGeo, ringMat);
    ringMesh.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, 0);
    root.add(ringMesh);

    const shardMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colors.shard),
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });

    const shardCount = palette === 'supernova' ? 28 : 16;
    const shards: Array<{ mesh: THREE.Mesh; vel: THREE.Vector3; spin: THREE.Vector3 }> = [];
    for (let i = 0; i < shardCount; i++) {
      const m = new THREE.Mesh(shardGeo, shardMat);
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const speed = (24 + Math.random() * 58) * scale;
      const vel = new THREE.Vector3(
        Math.sin(phi) * Math.cos(theta) * speed,
        Math.cos(phi) * speed,
        Math.sin(phi) * Math.sin(theta) * speed,
      );
      m.scale.setScalar((0.55 + Math.random() * 1.1) * scale);
      root.add(m);
      shards.push({
        mesh: m,
        vel,
        spin: new THREE.Vector3(
          (Math.random() - 0.5) * 9,
          (Math.random() - 0.5) * 9,
          (Math.random() - 0.5) * 9,
        ),
      });
    }

    const duration = palette === 'supernova' ? 2.15 : 1.18;
    let age = 0;

    addEffect({
      update: (dt) => {
        age += dt;
        const t = Math.min(1, age / duration);
        const easeOut = 1 - Math.pow(1 - t, 3);

        coreMesh.scale.setScalar((3.5 + easeOut * 16.5) * scale);
        coreMat.opacity = Math.max(0, (1 - t * 1.65) * 0.96);

        fireMesh.scale.setScalar((4.5 + easeOut * 28.0) * scale);
        fireMat.opacity = Math.max(0, (1 - t) * (1 - t) * 0.82);

        ringMesh.scale.setScalar((6.0 + easeOut * 44.0) * scale);
        ringMat.opacity = Math.max(0, (1 - t) * 0.82);

        const drag = Math.exp(-1.55 * dt);
        for (let i = 0; i < shards.length; i++) {
          const s = shards[i];
          s.vel.multiplyScalar(drag);
          s.mesh.position.addScaledVector(s.vel, dt);
          s.mesh.rotation.x += s.spin.x * dt;
          s.mesh.rotation.y += s.spin.y * dt;
          s.mesh.rotation.z += s.spin.z * dt;
        }
        shardMat.opacity = Math.max(0, 1 - t * 1.05);

        return age < duration;
      },
      destroy: () => {
        group.remove(root);
        coreMat.dispose();
        fireMat.dispose();
        ringMat.dispose();
        shardMat.dispose();
      },
    });
  }

  // ===========================================================================
  // ENEMY WEAPON 1: PURPLE LASER BEAM (紫色激光)
  // ===========================================================================
  function spawnEnemyPurpleLaser(
    originGetter: () => THREE.Vector3,
    targetPosGetter: () => THREE.Vector3,
    onKillImpact: () => void,
  ) {
    const root = new THREE.Group();
    group.add(root);

    const chargeMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#d946ef'),
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    const chargeOrb = new THREE.Mesh(unitSphereGeo, chargeMat);
    root.add(chargeOrb);

    const outerMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#9333ea'),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });
    const outerBeam = new THREE.Mesh(unitCylinderGeo, outerMat);
    root.add(outerBeam);

    const coreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#fae8ff'),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });
    const coreBeam = new THREE.Mesh(unitCylinderGeo, coreMat);
    root.add(coreBeam);

    const impactMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#e879f9'),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    const impactOrb = new THREE.Mesh(unitSphereGeo, impactMat);
    root.add(impactOrb);

    const chargeEnd = 0.36;
    const impactTime = 0.78;
    const totalDuration = 1.24;
    let age = 0;
    let impacted = false;
    const frozenTarget = new THREE.Vector3();

    addEffect({
      update: (dt, elapsedTime) => {
        age += dt;
        const origin = _vA.copy(originGetter());
        const target = impacted ? frozenTarget : _vB.copy(targetPosGetter());

        chargeOrb.position.copy(origin);
        if (age < chargeEnd) {
          const p = age / chargeEnd;
          chargeOrb.scale.setScalar(2.5 + p * 9.5 + Math.sin(elapsedTime * 42) * 1.1);
          chargeMat.opacity = 0.4 + p * 0.55;
          outerBeam.visible = false;
          coreBeam.visible = false;
          impactOrb.visible = false;
        } else {
          const beamLife = (age - chargeEnd) / (totalDuration - chargeEnd);
          const fade = beamLife < 0.52 ? 1.0 : Math.max(0, 1 - (beamLife - 0.52) / 0.48);
          const pulse = 0.88 + 0.16 * Math.sin(elapsedTime * 55);

          chargeOrb.scale.setScalar(11.0 * fade * pulse);
          chargeMat.opacity = 0.92 * fade;

          outerBeam.visible = true;
          coreBeam.visible = true;
          orientBeamMesh(outerBeam, origin, target, 4.4 * fade * pulse);
          orientBeamMesh(coreBeam, origin, target, 1.85 * fade * pulse);
          outerMat.opacity = 0.72 * fade;
          coreMat.opacity = 0.96 * fade;

          impactOrb.visible = true;
          impactOrb.position.copy(target);
          impactOrb.scale.setScalar(9.5 * fade * pulse);
          impactMat.opacity = 0.85 * fade;

          if (!impacted && age >= impactTime) {
            impacted = true;
            frozenTarget.copy(target);
            spawnExplosion(frozenTarget, 1.35, 'purple_plasma');
            onKillImpact();
          }
        }

        return age < totalDuration;
      },
      destroy: () => {
        if (!impacted) {
          impacted = true;
          onKillImpact();
        }
        group.remove(root);
        chargeMat.dispose();
        outerMat.dispose();
        coreMat.dispose();
        impactMat.dispose();
      },
    });
  }

  // ===========================================================================
  // ENEMY WEAPON 2: HOMING ENERGY MISSILE (导弹攻击)
  // ===========================================================================
  function spawnEnemyMissile(
    originPos: THREE.Vector3,
    targetPosGetter: () => THREE.Vector3,
    onKillImpact: () => void,
  ) {
    const root = new THREE.Group();
    group.add(root);

    const bodyMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#c084fc'),
      fog: false,
    });
    const plumeMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#f43f5e'),
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });
    const trailMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#e879f9'),
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });

    const missileGrp = new THREE.Group();
    const body = new THREE.Mesh(missileBodyGeo, bodyMat);
    const plume = new THREE.Mesh(missilePlumeGeo, plumeMat);
    body.scale.setScalar(1.85);
    plume.scale.setScalar(2.15);
    missileGrp.add(body, plume);
    root.add(missileGrp);

    // Pre-allocated trail puffs along flight arc
    const trailCount = 16;
    const trailMeshes: Array<{ mesh: THREE.Mesh; life: number }> = [];
    for (let i = 0; i < trailCount; i++) {
      const m = new THREE.Mesh(lowSphereGeo, trailMat);
      m.visible = false;
      root.add(m);
      trailMeshes.push({ mesh: m, life: 0 });
    }
    let trailCursor = 0;
    let trailTimer = 0;

    const startPos = originPos.clone();
    const targetInitial = targetPosGetter().clone();
    _dir.subVectors(targetInitial, startPos).normalize();
    _side.crossVectors(_dir, _up).normalize();
    const arcSide = (Math.random() > 0.5 ? 1 : -1) * (65 + Math.random() * 55);
    const arcLift = (Math.random() - 0.35) * 60;
    const controlPos = startPos
      .clone()
      .lerp(targetInitial, 0.45)
      .addScaledVector(_side, arcSide)
      .addScaledVector(_up, arcLift);

    const duration = 1.55;
    let age = 0;
    let impacted = false;
    const prevPos = startPos.clone();
    const currPos = startPos.clone();

    addEffect({
      update: (dt) => {
        age += dt;
        const u = Math.min(1, age / duration);
        // Smooth accelerating curve toward live target position
        const t = u * u * (2.2 - 1.2 * u);
        const liveTarget = _vA.copy(targetPosGetter());

        const inv = 1 - t;
        currPos
          .set(0, 0, 0)
          .addScaledVector(startPos, inv * inv)
          .addScaledVector(controlPos, 2 * inv * t)
          .addScaledVector(liveTarget, t * t);

        missileGrp.position.copy(currPos);
        if (currPos.distanceToSquared(prevPos) > 0.0001) {
          _vB.copy(currPos).sub(prevPos).normalize().add(currPos);
          missileGrp.lookAt(_vB);
        }
        prevPos.copy(currPos);

        trailTimer += dt;
        if (trailTimer >= 0.045) {
          trailTimer = 0;
          const puff = trailMeshes[trailCursor % trailCount];
          trailCursor++;
          puff.mesh.position.copy(currPos);
          puff.mesh.scale.setScalar(2.4);
          puff.mesh.visible = true;
          puff.life = 1.0;
        }
        for (let i = 0; i < trailMeshes.length; i++) {
          const puff = trailMeshes[i];
          if (puff.life > 0) {
            puff.life = Math.max(0, puff.life - dt * 1.85);
            puff.mesh.scale.setScalar(2.2 + (1 - puff.life) * 3.8);
            puff.mesh.visible = puff.life > 0.02;
          }
        }

        if (u >= 1 && !impacted) {
          impacted = true;
          spawnExplosion(liveTarget, 1.5, 'orange_fire');
          onKillImpact();
          return false;
        }

        return true;
      },
      destroy: () => {
        if (!impacted) {
          impacted = true;
          onKillImpact();
        }
        group.remove(root);
        bodyMat.dispose();
        plumeMat.dispose();
        trailMat.dispose();
      },
    });
  }

  // ===========================================================================
  // ENEMY WEAPON 3: PURPLE LIGHTNING TRAP & DESTRUCTION (紫色闪电困住并摧毁)
  // ===========================================================================
  function spawnEnemyPurpleLightning(
    originGetter: () => THREE.Vector3,
    targetPosGetter: () => THREE.Vector3,
    onTrapStart: () => void,
    onKillImpact: () => void,
  ) {
    const root = new THREE.Group();
    group.add(root);

    const boltSegments = 18;
    const boltMat = new THREE.LineBasicMaterial({
      color: new THREE.Color('#e879f9'),
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    const boltCoreMat = new THREE.LineBasicMaterial({
      color: new THREE.Color('#ffffff'),
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      fog: false,
    });

    const boltGeos: THREE.BufferGeometry[] = [];
    const boltLines: THREE.Line[] = [];
    for (let b = 0; b < 3; b++) {
      const geo = new THREE.BufferGeometry();
      const positions = new Float32Array((boltSegments + 1) * 3);
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const line = new THREE.Line(geo, b === 0 ? boltCoreMat : boltMat);
      root.add(line);
      boltGeos.push(geo);
      boltLines.push(line);
    }

    // Electric containment cage wrapping around trapped ship
    const cageGroup = new THREE.Group();
    root.add(cageGroup);

    const cageMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#c026d3'),
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    const cageSphereMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#a855f7'),
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });

    const cageRings: THREE.Mesh[] = [];
    for (let r = 0; r < 3; r++) {
      const ring = new THREE.Mesh(unitTorusGeo, cageMat);
      ring.scale.setScalar(13.5 + r * 1.4);
      ring.rotation.set(r * 1.05, r * 0.8, r * 0.6);
      cageGroup.add(ring);
      cageRings.push(ring);
    }
    const cageSphere = new THREE.Mesh(unitSphereGeo, cageSphereMat);
    cageSphere.scale.setScalar(13.5);
    cageGroup.add(cageSphere);

    const killTime = 1.42;
    const totalDuration = 1.75;
    let age = 0;
    let jagTimer = 0;
    let trapStarted = false;
    let impacted = false;
    const frozenTarget = new THREE.Vector3();

    const rebuildBolts = (start: THREE.Vector3, end: THREE.Vector3) => {
      _dir.subVectors(end, start);
      const len = Math.max(1, _dir.length());
      _dir.divideScalar(len);
      _side.crossVectors(_dir, _up);
      if (_side.lengthSq() < 0.001) _side.set(1, 0, 0);
      _side.normalize();
      _vC.crossVectors(_side, _dir).normalize();

      for (let b = 0; b < boltGeos.length; b++) {
        const attr = boltGeos[b].getAttribute('position') as THREE.BufferAttribute;
        const amp = b === 0 ? 11.5 : 22.0;
        for (let i = 0; i <= boltSegments; i++) {
          const frac = i / boltSegments;
          const env = Math.sin(frac * Math.PI);
          const px = THREE.MathUtils.lerp(start.x, end.x, frac);
          const py = THREE.MathUtils.lerp(start.y, end.y, frac);
          const pz = THREE.MathUtils.lerp(start.z, end.z, frac);
          const j1 = (Math.random() - 0.5) * 2 * amp * env;
          const j2 = (Math.random() - 0.5) * 2 * amp * env;
          attr.setXYZ(
            i,
            px + _side.x * j1 + _vC.x * j2,
            py + _side.y * j1 + _vC.y * j2,
            pz + _side.z * j1 + _vC.z * j2,
          );
        }
        attr.needsUpdate = true;
      }
    };

    onTrapStart();
    trapStarted = true;

    addEffect({
      update: (dt, elapsedTime) => {
        age += dt;
        const origin = _vA.copy(originGetter());
        const target = impacted ? frozenTarget : _vB.copy(targetPosGetter());

        jagTimer -= dt;
        if (jagTimer <= 0) {
          jagTimer = 0.045;
          rebuildBolts(origin, target);
        }

        cageGroup.position.copy(target);
        const trapProgress = Math.min(1, age / killTime);
        const tighten = THREE.MathUtils.lerp(1.18, 0.72, trapProgress);
        for (let r = 0; r < cageRings.length; r++) {
          const ring = cageRings[r];
          ring.rotation.x += dt * (4.2 + r * 1.9);
          ring.rotation.y += dt * (3.1 + r * 1.4);
          ring.scale.setScalar((13.5 + r * 1.2) * tighten);
        }
        cageSphere.scale.setScalar(13.2 * tighten * (0.94 + 0.1 * Math.sin(elapsedTime * 48)));

        if (!impacted && age >= killTime) {
          impacted = true;
          frozenTarget.copy(target);
          cageGroup.visible = false;
          spawnExplosion(frozenTarget, 1.48, 'purple_plasma');
          onKillImpact();
        }

        if (impacted) {
          const fade = Math.max(0, 1 - (age - killTime) / (totalDuration - killTime));
          boltMat.opacity = fade * 0.85;
          boltCoreMat.opacity = fade * 0.85;
        }

        return age < totalDuration;
      },
      destroy: () => {
        if (!trapStarted) onTrapStart();
        if (!impacted) {
          impacted = true;
          onKillImpact();
        }
        group.remove(root);
        boltGeos.forEach((g) => g.dispose());
        boltMat.dispose();
        boltCoreMat.dispose();
        cageMat.dispose();
        cageSphereMat.dispose();
      },
    });
  }

  // ===========================================================================
  // ENEMY WEAPON 4: MICRO BLACK HOLE PULL & SWALLOW (小型黑洞吸引并吞噬)
  // ===========================================================================
  function spawnEnemyMicroBlackHole(
    targetPosGetter: () => THREE.Vector3,
    onPullProgress: (bhPos: THREE.Vector3, pullProgress: number) => void,
    onKillImpact: () => void,
  ) {
    const root = new THREE.Group();
    const initialTarget = targetPosGetter().clone();
    // Spawn singularity slightly offset from the target so the ship visibly pulls & spirals in!
    const offset = new THREE.Vector3(
      (Math.random() - 0.5) * 18,
      6 + Math.random() * 10,
      (Math.random() - 0.5) * 18,
    );
    const bhPos = initialTarget.clone().add(offset);
    root.position.copy(bhPos);
    group.add(root);

    // Pitch-black event horizon core
    const horizonMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#020108'),
      fog: false,
    });
    const horizonMesh = new THREE.Mesh(unitSphereGeo, horizonMat);
    root.add(horizonMesh);

    // Inner violet gravitational rim
    const rimMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#a855f7'),
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      fog: false,
    });
    const rimMesh = new THREE.Mesh(unitSphereGeo, rimMat);
    root.add(rimMesh);

    // Swirling purple-violet accretion ring + secondary tilted lensing ring
    const discMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#c026d3'),
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });
    const discA = new THREE.Mesh(unitRingGeo, discMat);
    discA.rotation.x = Math.PI * 0.42;
    const discB = new THREE.Mesh(unitRingGeo, discMat);
    discB.rotation.x = -Math.PI * 0.34;
    discB.rotation.y = Math.PI * 0.25;
    root.add(discA, discB);

    const swallowTime = 1.48;
    const totalDuration = 2.02;
    let age = 0;
    let swallowed = false;

    addEffect({
      update: (dt) => {
        age += dt;
        const grow = THREE.MathUtils.smoothstep(age, 0, 0.28);
        const collapse = swallowed
          ? 1 - THREE.MathUtils.smoothstep(age, swallowTime, totalDuration)
          : 1.0;
        const env = grow * collapse;

        horizonMesh.scale.setScalar(Math.max(0.01, 9.5 * env));
        rimMesh.scale.setScalar(Math.max(0.01, 13.8 * env));
        discA.scale.setScalar(Math.max(0.01, 27.0 * env));
        discB.scale.setScalar(Math.max(0.01, 21.5 * env));
        discA.rotation.z += dt * 4.8;
        discB.rotation.z -= dt * 3.9;
        discMat.opacity = 0.86 * env;
        rimMat.opacity = 0.72 * env;

        if (!swallowed) {
          const pull = Math.min(1, age / swallowTime);
          onPullProgress(bhPos, pull);
          if (age >= swallowTime) {
            swallowed = true;
            spawnExplosion(bhPos, 1.3, 'violet_void');
            onKillImpact();
          }
        }

        return age < totalDuration;
      },
      destroy: () => {
        if (!swallowed) {
          swallowed = true;
          onKillImpact();
        }
        group.remove(root);
        horizonMat.dispose();
        rimMat.dispose();
        discMat.dispose();
      },
    });
  }

  // ===========================================================================
  // PLAYER WEAPON 1: TWIN RED LASER BEAMS (VISUAL-ONLY — ZERO ENEMY HP DAMAGE)
  // ===========================================================================
  function spawnPlayerRedLaser(
    leftOrigin: THREE.Vector3,
    rightOrigin: THREE.Vector3,
    hitPoint: THREE.Vector3,
  ) {
    const root = new THREE.Group();
    group.add(root);

    const outerMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ef4444'),
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });
    const coreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ffe4e6'),
      transparent: true,
      opacity: 0.98,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });

    const leftOuter = new THREE.Mesh(unitCylinderGeo, outerMat);
    const leftCore = new THREE.Mesh(unitCylinderGeo, coreMat);
    const rightOuter = new THREE.Mesh(unitCylinderGeo, outerMat);
    const rightCore = new THREE.Mesh(unitCylinderGeo, coreMat);
    root.add(leftOuter, leftCore, rightOuter, rightCore);

    const hitPos = hitPoint.clone();
    orientBeamMesh(leftOuter, leftOrigin, hitPos, 1.35);
    orientBeamMesh(leftCore, leftOrigin, hitPos, 0.52);
    orientBeamMesh(rightOuter, rightOrigin, hitPos, 1.35);
    orientBeamMesh(rightCore, rightOrigin, hitPos, 0.52);

    // Crimson shield impact ripple + sparks on Dravok hull
    const impactMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#f87171'),
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });
    const impactFlash = new THREE.Mesh(unitSphereGeo, impactMat);
    impactFlash.position.copy(hitPos);
    root.add(impactFlash);

    const shieldRing = new THREE.Mesh(unitRingGeo, impactMat);
    shieldRing.position.copy(hitPos);
    shieldRing.lookAt(leftOrigin);
    root.add(shieldRing);

    const beamDuration = 0.24;
    const totalDuration = 0.46;
    let age = 0;

    addEffect({
      update: (dt) => {
        age += dt;
        const beamFade = Math.max(0, 1 - age / beamDuration);
        outerMat.opacity = 0.85 * beamFade;
        coreMat.opacity = 0.98 * beamFade;
        leftOuter.visible = beamFade > 0.01;
        leftCore.visible = beamFade > 0.01;
        rightOuter.visible = beamFade > 0.01;
        rightCore.visible = beamFade > 0.01;

        const impT = Math.min(1, age / totalDuration);
        const impFade = 1 - impT;
        impactFlash.scale.setScalar(3.2 + impT * 13.5);
        shieldRing.scale.setScalar(5.5 + impT * 24.0);
        impactMat.opacity = impFade * impFade * 0.92;

        return age < totalDuration;
      },
      destroy: () => {
        group.remove(root);
        outerMat.dispose();
        coreMat.dispose();
        impactMat.dispose();
      },
    });
  }

  // ===========================================================================
  // PLAYER WEAPON 2: AUTO-HOMING MISSILE (VISUAL-ONLY — ZERO ENEMY HP DAMAGE)
  // ===========================================================================
  function spawnPlayerMissile(
    originPos: THREE.Vector3,
    initialDir: THREE.Vector3,
    sideSign: number,
    targetPosGetter: () => THREE.Vector3,
    onVisualImpact?: (impactPos: THREE.Vector3) => void,
  ) {
    const root = new THREE.Group();
    group.add(root);

    const bodyMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#e2e8f0'),
      fog: false,
    });
    const plumeMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#38bdf8'),
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });
    const trailMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#fb923c'),
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });

    const missileGrp = new THREE.Group();
    const body = new THREE.Mesh(missileBodyGeo, bodyMat);
    const plume = new THREE.Mesh(missilePlumeGeo, plumeMat);
    body.scale.setScalar(1.35);
    plume.scale.setScalar(1.55);
    missileGrp.add(body, plume);
    root.add(missileGrp);

    const trailCount = 14;
    const trailMeshes: Array<{ mesh: THREE.Mesh; life: number }> = [];
    for (let i = 0; i < trailCount; i++) {
      const m = new THREE.Mesh(lowSphereGeo, trailMat);
      m.visible = false;
      root.add(m);
      trailMeshes.push({ mesh: m, life: 0 });
    }
    let trailCursor = 0;
    let trailTimer = 0;

    const startPos = originPos.clone();
    const targetInitial = targetPosGetter().clone();
    _side.crossVectors(initialDir, _up);
    if (_side.lengthSq() < 0.001) _side.set(1, 0, 0);
    _side.normalize();

    const controlPos = startPos
      .clone()
      .addScaledVector(initialDir, 130)
      .addScaledVector(_side, sideSign * (55 + Math.random() * 25))
      .addScaledVector(_up, 18 + Math.random() * 22);

    // Random hull impact offset on Dravok so missiles strike across its capital-ship armor
    const hullOffset = new THREE.Vector3(
      (Math.random() - 0.5) * 42,
      (Math.random() - 0.5) * 18,
      (Math.random() - 0.5) * 38,
    );

    const dist = Math.max(180, startPos.distanceTo(targetInitial));
    const duration = THREE.MathUtils.clamp(dist / 490, 0.72, 1.42);
    let age = 0;
    let impacted = false;
    const prevPos = startPos.clone();
    const currPos = startPos.clone();

    addEffect({
      update: (dt) => {
        age += dt;
        const u = Math.min(1, age / duration);
        const t = u * u * (2.1 - 1.1 * u);
        const liveTarget = _vA.copy(targetPosGetter()).add(hullOffset);

        const inv = 1 - t;
        currPos
          .set(0, 0, 0)
          .addScaledVector(startPos, inv * inv)
          .addScaledVector(controlPos, 2 * inv * t)
          .addScaledVector(liveTarget, t * t);

        missileGrp.position.copy(currPos);
        if (currPos.distanceToSquared(prevPos) > 0.0001) {
          _vB.copy(currPos).sub(prevPos).normalize().add(currPos);
          missileGrp.lookAt(_vB);
        }
        prevPos.copy(currPos);

        trailTimer += dt;
        if (trailTimer >= 0.04) {
          trailTimer = 0;
          const puff = trailMeshes[trailCursor % trailCount];
          trailCursor++;
          puff.mesh.position.copy(currPos);
          puff.mesh.scale.setScalar(1.7);
          puff.mesh.visible = true;
          puff.life = 1.0;
        }
        for (let i = 0; i < trailMeshes.length; i++) {
          const puff = trailMeshes[i];
          if (puff.life > 0) {
            puff.life = Math.max(0, puff.life - dt * 2.1);
            puff.mesh.scale.setScalar(1.6 + (1 - puff.life) * 2.8);
            puff.mesh.visible = puff.life > 0.02;
          }
        }

        if (u >= 1 && !impacted) {
          impacted = true;
          spawnExplosion(liveTarget, 1.15, 'orange_fire');
          onVisualImpact?.(liveTarget);
          return false;
        }

        return true;
      },
      destroy: () => {
        group.remove(root);
        bodyMat.dispose();
        plumeMat.dispose();
        trailMat.dispose();
      },
    });
  }

  // ===========================================================================
  // FRIENDLY ARK SUB-SHIP WEAPON 1: TWIN BLUE LASER BEAMS (蓝色激光 — VISUAL ONLY)
  // ===========================================================================
  function spawnFriendlyBlueLaser(
    leftOrigin: THREE.Vector3,
    rightOrigin: THREE.Vector3,
    hitPoint: THREE.Vector3,
  ) {
    const root = new THREE.Group();
    group.add(root);

    const outerMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#2563eb'),
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });
    const coreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#bae6fd'),
      transparent: true,
      opacity: 0.98,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });

    const leftOuter = new THREE.Mesh(unitCylinderGeo, outerMat);
    const leftCore = new THREE.Mesh(unitCylinderGeo, coreMat);
    const rightOuter = new THREE.Mesh(unitCylinderGeo, outerMat);
    const rightCore = new THREE.Mesh(unitCylinderGeo, coreMat);
    root.add(leftOuter, leftCore, rightOuter, rightCore);

    const hitPos = hitPoint.clone();
    orientBeamMesh(leftOuter, leftOrigin, hitPos, 1.45);
    orientBeamMesh(leftCore, leftOrigin, hitPos, 0.58);
    orientBeamMesh(rightOuter, rightOrigin, hitPos, 1.45);
    orientBeamMesh(rightCore, rightOrigin, hitPos, 0.58);

    const impactMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#38bdf8'),
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });
    const impactFlash = new THREE.Mesh(lowSphereGeo, impactMat);
    impactFlash.position.copy(hitPos);
    root.add(impactFlash);

    const shieldRing = new THREE.Mesh(unitRingGeo, impactMat);
    shieldRing.position.copy(hitPos);
    shieldRing.lookAt(leftOrigin);
    root.add(shieldRing);

    const beamDuration = 0.28;
    const totalDuration = 0.44;
    let age = 0;

    addEffect({
      update: (dt) => {
        age += dt;
        const beamFade = Math.max(0, 1 - age / beamDuration);
        outerMat.opacity = 0.85 * beamFade;
        coreMat.opacity = 0.98 * beamFade;
        leftOuter.visible = beamFade > 0.01;
        leftCore.visible = beamFade > 0.01;
        rightOuter.visible = beamFade > 0.01;
        rightCore.visible = beamFade > 0.01;

        const impT = Math.min(1, age / totalDuration);
        const impFade = 1 - impT;
        impactFlash.scale.setScalar(2.8 + impT * 10.5);
        shieldRing.scale.setScalar(4.8 + impT * 19.0);
        impactMat.opacity = impFade * impFade * 0.88;

        return age < totalDuration;
      },
      destroy: () => {
        group.remove(root);
        outerMat.dispose();
        coreMat.dispose();
        impactMat.dispose();
      },
    });
  }

  // ===========================================================================
  // FRIENDLY ARK SUB-SHIP WEAPON 2: HOMING MISSILE SALVO (友军导弹 — VISUAL ONLY)
  // ===========================================================================
  function spawnFriendlyMissile(
    originPos: THREE.Vector3,
    initialDir: THREE.Vector3,
    sideSign: number,
    targetPosGetter: () => THREE.Vector3,
    onVisualImpact?: (impactPos: THREE.Vector3) => void,
  ) {
    const root = new THREE.Group();
    group.add(root);

    const bodyMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#bae6fd'),
      fog: false,
    });
    const plumeMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#38bdf8'),
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });
    const trailMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#60a5fa'),
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });

    const missileGrp = new THREE.Group();
    const body = new THREE.Mesh(missileBodyGeo, bodyMat);
    const plume = new THREE.Mesh(missilePlumeGeo, plumeMat);
    body.scale.setScalar(1.25);
    plume.scale.setScalar(1.45);
    missileGrp.add(body, plume);
    root.add(missileGrp);

    const trailCount = 10;
    const trailMeshes: Array<{ mesh: THREE.Mesh; life: number }> = [];
    for (let i = 0; i < trailCount; i++) {
      const m = new THREE.Mesh(lowSphereGeo, trailMat);
      m.visible = false;
      root.add(m);
      trailMeshes.push({ mesh: m, life: 0 });
    }
    let trailCursor = 0;
    let trailTimer = 0;

    const startPos = originPos.clone();
    const targetInitial = targetPosGetter().clone();
    _side.crossVectors(initialDir, _up);
    if (_side.lengthSq() < 0.001) _side.set(1, 0, 0);
    _side.normalize();

    const controlPos = startPos
      .clone()
      .addScaledVector(initialDir, 115)
      .addScaledVector(_side, sideSign * (48 + Math.random() * 44))
      .addScaledVector(_up, (Math.random() - 0.3) * 52);

    const hullOffset = new THREE.Vector3(
      (Math.random() - 0.5) * 52,
      (Math.random() - 0.5) * 24,
      (Math.random() - 0.5) * 50,
    );

    const dist = Math.max(160, startPos.distanceTo(targetInitial));
    const duration = THREE.MathUtils.clamp(dist / 430, 0.68, 1.48);
    let age = 0;
    let impacted = false;
    const prevPos = startPos.clone();
    const currPos = startPos.clone();

    addEffect({
      update: (dt) => {
        age += dt;
        const u = Math.min(1, age / duration);
        const t = u * u * (2.1 - 1.1 * u);
        const liveTarget = _vA.copy(targetPosGetter()).add(hullOffset);

        const inv = 1 - t;
        currPos
          .set(0, 0, 0)
          .addScaledVector(startPos, inv * inv)
          .addScaledVector(controlPos, 2 * inv * t)
          .addScaledVector(liveTarget, t * t);

        missileGrp.position.copy(currPos);
        if (currPos.distanceToSquared(prevPos) > 0.0001) {
          _vB.copy(currPos).sub(prevPos).normalize().add(currPos);
          missileGrp.lookAt(_vB);
        }
        prevPos.copy(currPos);

        trailTimer += dt;
        if (trailTimer >= 0.055) {
          trailTimer = 0;
          const puff = trailMeshes[trailCursor % trailCount];
          trailCursor++;
          puff.mesh.position.copy(currPos);
          puff.mesh.scale.setScalar(1.55);
          puff.mesh.visible = true;
          puff.life = 1.0;
        }
        for (let i = 0; i < trailMeshes.length; i++) {
          const puff = trailMeshes[i];
          if (puff.life > 0) {
            puff.life = Math.max(0, puff.life - dt * 2.2);
            puff.mesh.scale.setScalar(1.4 + (1 - puff.life) * 2.4);
            puff.mesh.visible = puff.life > 0.02;
          }
        }

        if (u >= 1 && !impacted) {
          impacted = true;
          spawnExplosion(liveTarget, 0.92, 'orange_fire');
          onVisualImpact?.(liveTarget);
          return false;
        }

        return true;
      },
      destroy: () => {
        group.remove(root);
        bodyMat.dispose();
        plumeMat.dispose();
        trailMat.dispose();
      },
    });
  }

  // ===========================================================================
  // UPDATE / RESET / DISPOSE
  // ===========================================================================
  const update = (dt: number, elapsedTime: number, camera: THREE.Camera) => {
    for (let i = effects.length - 1; i >= 0; i--) {
      const alive = effects[i].update(dt, elapsedTime, camera);
      if (!alive) {
        effects[i].destroy();
        effects.splice(i, 1);
      }
    }
  };

  const reset = () => {
    for (let i = effects.length - 1; i >= 0; i--) {
      effects[i].destroy();
    }
    effects.length = 0;
  };

  const dispose = () => {
    reset();
    sharedGeometries.forEach((g) => g.dispose());
  };

  return {
    group,
    spawnEnemyPurpleLaser,
    spawnEnemyMissile,
    spawnEnemyPurpleLightning,
    spawnEnemyMicroBlackHole,
    spawnPlayerRedLaser,
    spawnPlayerMissile,
    spawnFriendlyBlueLaser,
    spawnFriendlyMissile,
    spawnExplosion,
    update,
    reset,
    dispose,
  };
}
