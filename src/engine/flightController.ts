import * as THREE from 'three';
import { ControlState, FlightTelemetry, GameMode, SECTORS, SectorInfo } from '../types/game';

export interface FlightControllerConfig {
  earthCenter: THREE.Vector3;
  earthRadius: number;
  planetCenter: THREE.Vector3;
  planetRadius: number;
  asteroidCenter: THREE.Vector3;
  blackHoleCenter: THREE.Vector3;
  blackHoleRadius: number;
  mothershipPosition: THREE.Vector3;
}

/**
 * Manages ship flight physics, cinematic auto-cruise spline tour, title hover mode,
 * and zero-jitter exponentially damped third-person chase camera.
 */
export class FlightController {
  private readonly earthCenter: THREE.Vector3;
  private readonly earthRadius: number;
  private readonly planetCenter: THREE.Vector3;
  private readonly planetRadius: number;
  private readonly asteroidCenter: THREE.Vector3;
  private readonly blackHoleCenter: THREE.Vector3;
  private readonly blackHoleRadius: number;
  private readonly mothershipPosition: THREE.Vector3;

  // Ship kinematics
  public readonly shipPos = new THREE.Vector3(0, 0, 0);
  public readonly shipQuat = new THREE.Quaternion();
  private yaw = 0;
  private pitch = 0;
  private roll = 0;
  private visualBank = 0;

  private yawVel = 0;
  private pitchVel = 0;
  private rollVel = 0;

  private speed = 0;
  private targetSpeed = 28;
  private throttle = 0.25;
  private boosting = false;
  private braking = false;

  // Camera state (exponentially damped, zero jitter)
  public readonly camPos = new THREE.Vector3(6.8, 3.2, 14.5);
  public readonly camLookAt = new THREE.Vector3(0, 0.5, -18);
  private currentFov = 52;

  // Cinematic auto-cruise spline & progress
  private readonly cruiseCurve: THREE.CatmullRomCurve3;
  private readonly orbitCurve: THREE.CatmullRomCurve3;
  private cruiseT = 0;
  private inMothershipOrbit = false;
  private orbitT = 0;
  private menuTime = 0;

  // Pre-allocated scratch math objects (zero GC in render loop)
  private readonly _forward = new THREE.Vector3();
  private readonly _right = new THREE.Vector3();
  private readonly _up = new THREE.Vector3();
  private readonly _desiredCamPos = new THREE.Vector3();
  private readonly _desiredLookAt = new THREE.Vector3();
  private readonly _localOffset = new THREE.Vector3();
  private readonly _localLook = new THREE.Vector3();
  private readonly _targetPos = new THREE.Vector3();
  private readonly _lookAheadPos = new THREE.Vector3();
  private readonly _tangent = new THREE.Vector3();
  private readonly _lookMat = new THREE.Matrix4();
  private readonly _targetQuat = new THREE.Quaternion();
  private readonly _euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly _worldUp = new THREE.Vector3(0, 1, 0);

  constructor(config: FlightControllerConfig) {
    this.earthCenter = config.earthCenter.clone();
    this.earthRadius = config.earthRadius;
    this.planetCenter = config.planetCenter.clone();
    this.planetRadius = config.planetRadius;
    this.asteroidCenter = config.asteroidCenter.clone();
    this.blackHoleCenter = config.blackHoleCenter.clone();
    this.blackHoleRadius = config.blackHoleRadius;
    this.mothershipPosition = config.mothershipPosition.clone();

    // Sculpted 7-stage grand cinema tour curve:
    // 1. Enter deep blue nebula -> 2. Glide through starlit haze -> 3. Approach giant ringed planet
    // -> 4. Skim above the gleaming planetary rings -> 5. Weave through sparse 3D asteroid belt
    // -> 6. Grand reveal of the 27-cube black Ark Mothership -> 7. Smooth entry into Mothership orbit
    const m = this.mothershipPosition;
    this.cruiseCurve = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(45, 16, -540),
        new THREE.Vector3(165, 58, -1180),
        // Sweeping close approach to the sunlit limb of the giant ringed planet (-560, -135, -1960)
        new THREE.Vector3(310, 128, -1720),
        new THREE.Vector3(420, 152, -2220),
        // Passing serenely through the sparse 3D asteroid belt
        new THREE.Vector3(240, 52, -2780),
        new THREE.Vector3(145, 18, -3380),
        // Grand dramatic approach as the monumental black 3D cross emerges in full scale
        new THREE.Vector3(280, 95, -3960),
        new THREE.Vector3(m.x + 760, m.y + 130, m.z + 520),
      ],
      false,
      'catmullrom',
      0.5,
    );

    // Closed serene orbital circuit around the colossal Ark Mothership so the player can admire all 360°
    const r = 880;
    this.orbitCurve = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(m.x + r * 0.86, m.y + 130, m.z + r * 0.58),
        new THREE.Vector3(m.x + r * 0.72, m.y + 240, m.z - r * 0.65),
        new THREE.Vector3(m.x - r * 0.55, m.y + 110, m.z - r * 0.86),
        new THREE.Vector3(m.x - r * 0.88, m.y - 160, m.z + r * 0.25),
        new THREE.Vector3(m.x - r * 0.22, m.y - 190, m.z + r * 0.94),
        new THREE.Vector3(m.x + r * 0.68, m.y - 30, m.z + r * 0.82),
      ],
      true,
      'catmullrom',
      0.5,
    );

    this.reset(true);
  }

  public reset(forMenu = false) {
    this.shipPos.set(0, 0, 0);
    this.yaw = 0;
    this.pitch = 0;
    this.roll = 0;
    this.visualBank = 0;
    this.yawVel = 0;
    this.pitchVel = 0;
    this.rollVel = 0;
    this.speed = forMenu ? 0 : 26;
    this.targetSpeed = 30;
    this.throttle = forMenu ? 0.15 : 0.38;
    this.boosting = false;
    this.braking = false;
    this.cruiseT = 0;
    this.inMothershipOrbit = false;
    this.orbitT = 0;

    this._euler.set(0, 0, 0, 'YXZ');
    this.shipQuat.setFromEuler(this._euler);

    if (forMenu) {
      this.camPos.set(7.4, 3.1, 13.8);
      this.camLookAt.set(-0.5, 0.3, -24);
    } else {
      this.camPos.set(0, 3.9, 14.8);
      this.camLookAt.set(0, 0.6, -28);
    }
    this.currentFov = 52;
  }

  /**
   * Smoothly syncs free-flight Euler angles from current ship quaternion when switching from cruise -> free flight.
   */
  public syncFreeFlightFromCurrentPose() {
    this._euler.setFromQuaternion(this.shipQuat, 'YXZ');
    this.yaw = this._euler.y;
    this.pitch = THREE.MathUtils.clamp(this._euler.x, -1.15, 1.15);
    this.roll = 0;
    this.visualBank = 0;
    this.yawVel = 0;
    this.pitchVel = 0;
    this.rollVel = 0;
    this.targetSpeed = Math.max(26, this.speed);
  }

  public startCruiseFromBeginning() {
    this.reset(false);
    this.speed = 18;
    this.throttle = 0.25;
  }

  public update(
    dt: number,
    mode: GameMode,
    controls: ControlState,
    shipObject: THREE.Object3D,
    camera: THREE.PerspectiveCamera,
    fps: number,
  ): FlightTelemetry {
    const safeDt = Math.min(dt, 0.05);

    if (mode === 'menu') {
      this.updateMenuHover(safeDt, shipObject, camera);
    } else if (mode === 'cruise') {
      this.updateAutoCruise(safeDt, shipObject, camera);
    } else {
      this.updateFreeFlight(safeDt, controls, shipObject, camera);
    }

    return this.buildTelemetry(fps);
  }

  private updateMenuHover(
    dt: number,
    shipObject: THREE.Object3D,
    camera: THREE.PerspectiveCamera,
  ) {
    this.menuTime += dt;
    this.speed = THREE.MathUtils.damp(this.speed, 0, 2.5, dt);
    this.throttle = THREE.MathUtils.damp(this.throttle, 0.16, 2.5, dt);
    this.boosting = false;
    this.braking = false;

    // Serene zero-G hovering motion in front of the deep cosmic nebula
    this.shipPos.set(
      Math.sin(this.menuTime * 0.28) * 0.45,
      Math.sin(this.menuTime * 0.46) * 0.34,
      Math.cos(this.menuTime * 0.22) * 0.35,
    );
    this._euler.set(
      Math.sin(this.menuTime * 0.31) * 0.025,
      Math.sin(this.menuTime * 0.19) * 0.06,
      Math.cos(this.menuTime * 0.36) * 0.035,
      'YXZ',
    );
    this.shipQuat.setFromEuler(this._euler);
    shipObject.position.copy(this.shipPos);
    shipObject.quaternion.copy(this.shipQuat);

    // Slow dignified cinema hero camera showcasing the matte key-shaped hull, 4 thrusters, and nebula ahead
    const sway = Math.sin(this.menuTime * 0.14);
    this._desiredCamPos.set(
      6.8 + sway * 2.6,
      3.0 + Math.cos(this.menuTime * 0.18) * 0.7,
      12.6 + Math.cos(this.menuTime * 0.14) * 1.4,
    );
    this._desiredLookAt.set(
      -0.8 + sway * 0.6,
      0.35,
      -20,
    );

    const kPos = 1 - Math.exp(-1.8 * dt);
    const kLook = 1 - Math.exp(-2.2 * dt);
    this.camPos.lerp(this._desiredCamPos, kPos);
    this.camLookAt.lerp(this._desiredLookAt, kLook);

    this.currentFov = THREE.MathUtils.damp(this.currentFov, 49, 2.0, dt);
    camera.fov = this.currentFov;
    camera.updateProjectionMatrix();
    camera.position.copy(this.camPos);
    camera.lookAt(this.camLookAt);
  }

  private updateAutoCruise(
    dt: number,
    shipObject: THREE.Object3D,
    camera: THREE.PerspectiveCamera,
  ) {
    this.boosting = false;
    this.braking = false;

    if (!this.inMothershipOrbit) {
      // Smooth acceleration as engines awaken, serene pacing through planet & asteroids,
      // slow reverent deceleration on final approach to the Ark Mothership
      const desiredCruiseSpeed =
        this.cruiseT < 0.07
          ? THREE.MathUtils.lerp(18, 52, this.cruiseT / 0.07)
          : this.cruiseT > 0.82
            ? THREE.MathUtils.lerp(52, 34, (this.cruiseT - 0.82) / 0.18)
            : 54;

      this.speed = THREE.MathUtils.damp(this.speed, desiredCruiseSpeed, 1.8, dt);
      const totalLen = this.cruiseCurve.getLength();
      this.cruiseT += (this.speed * dt) / totalLen;

      if (this.cruiseT >= 1.0) {
        this.cruiseT = 1.0;
        this.inMothershipOrbit = true;
        this.orbitT = 0;
      }

      this.cruiseCurve.getPointAt(Math.min(this.cruiseT, 1), this._targetPos);
      this.cruiseCurve.getTangentAt(Math.min(this.cruiseT, 1), this._tangent).normalize();

      // Smooth positional tracking
      const posBlend = 1 - Math.exp(-4.5 * dt);
      this.shipPos.lerp(this._targetPos, posBlend);

      // Compute gentle banking from upcoming curvature
      const futureT = Math.min(1, this.cruiseT + 0.025);
      this.cruiseCurve.getTangentAt(futureT, this._lookAheadPos).normalize();
      const turnCrossY = this._tangent.x * this._lookAheadPos.z - this._tangent.z * this._lookAheadPos.x;
      const desiredBank = THREE.MathUtils.clamp(turnCrossY * 6.5, -0.32, 0.32);
      this.visualBank = THREE.MathUtils.damp(this.visualBank, desiredBank, 2.2, dt);

      // Orient ship forward (-Z) along curve tangent
      this._lookAheadPos.copy(this.shipPos).addScaledVector(this._tangent, 40);
      this._lookMat.lookAt(this.shipPos, this._lookAheadPos, this._worldUp);
      this._targetQuat.setFromRotationMatrix(this._lookMat);
      this.shipQuat.slerp(this._targetQuat, 1 - Math.exp(-3.2 * dt));
    } else {
      // Serene orbital flyby around the colossal 27-cube Ark Mothership
      this.speed = THREE.MathUtils.damp(this.speed, 32, 1.5, dt);
      const orbitLen = this.orbitCurve.getLength();
      this.orbitT = (this.orbitT + (this.speed * dt) / orbitLen) % 1.0;

      this.orbitCurve.getPointAt(this.orbitT, this._targetPos);
      this.orbitCurve.getTangentAt(this.orbitT, this._tangent).normalize();

      const posBlend = 1 - Math.exp(-3.6 * dt);
      this.shipPos.lerp(this._targetPos, posBlend);

      this.visualBank = THREE.MathUtils.damp(this.visualBank, -0.14, 1.8, dt);

      this._lookAheadPos.copy(this.shipPos).addScaledVector(this._tangent, 40);
      this._lookMat.lookAt(this.shipPos, this._lookAheadPos, this._worldUp);
      this._targetQuat.setFromRotationMatrix(this._lookMat);
      this.shipQuat.slerp(this._targetQuat, 1 - Math.exp(-2.6 * dt));
    }

    this.throttle = THREE.MathUtils.clamp(this.speed / 72, 0.22, 0.85);

    // Apply ship transform + subtle smooth banking roll
    shipObject.position.copy(this.shipPos);
    shipObject.quaternion.copy(this.shipQuat);
    shipObject.rotateZ(this.visualBank);

    // Gentle cinema camera choreography (subtle framing shifts near Planet & Mothership — never abrupt!)
    const camSideBias = this.inMothershipOrbit
      ? 5.8
      : this.cruiseT > 0.28 && this.cruiseT < 0.56
        ? 4.6 * Math.sin(((this.cruiseT - 0.28) / 0.28) * Math.PI)
        : 0;
    const camUpBias = this.inMothershipOrbit ? 4.4 : 3.9;
    const camDist = this.inMothershipOrbit ? 16.5 : 14.5;

    this._localOffset.set(camSideBias, camUpBias, camDist);
    this._localOffset.applyQuaternion(this.shipQuat);
    this._desiredCamPos.copy(this.shipPos).add(this._localOffset);

    if (this.inMothershipOrbit) {
      // Frame BOTH the sub-ship and the towering 27-cube black Mothership in awe-inspiring juxtaposition
      this._desiredLookAt
        .copy(this.shipPos)
        .lerp(this.mothershipPosition, 0.42);
    } else if (this.cruiseT > 0.78) {
      // Smoothly draw eye toward the emerging Mothership silhouette
      const revealWeight = THREE.MathUtils.smoothstep(this.cruiseT, 0.78, 0.98) * 0.36;
      this._localLook.set(0, 0.7, -36).applyQuaternion(this.shipQuat);
      this._desiredLookAt
        .copy(this.shipPos)
        .add(this._localLook)
        .lerp(this.mothershipPosition, revealWeight);
    } else {
      this._localLook.set(0, 0.65, -34).applyQuaternion(this.shipQuat);
      this._desiredLookAt.copy(this.shipPos).add(this._localLook);
    }

    const kCam = 1 - Math.exp(-2.8 * dt);
    const kLook = 1 - Math.exp(-3.4 * dt);
    this.camPos.lerp(this._desiredCamPos, kCam);
    this.camLookAt.lerp(this._desiredLookAt, kLook);

    const targetFov = this.inMothershipOrbit ? 56 : 53;
    this.currentFov = THREE.MathUtils.damp(this.currentFov, targetFov, 2.2, dt);
    camera.fov = this.currentFov;
    camera.updateProjectionMatrix();
    camera.position.copy(this.camPos);
    camera.lookAt(this.camLookAt);
  }

  private updateFreeFlight(
    dt: number,
    controls: ControlState,
    shipObject: THREE.Object3D,
    camera: THREE.PerspectiveCamera,
  ) {
    // Combine keyboard + mobile virtual joystick inputs smoothly
    const yawInput =
      (controls.yawLeft ? 1 : 0) -
      (controls.yawRight ? 1 : 0) -
      THREE.MathUtils.clamp(controls.joyX, -1, 1);

    const pitchInput =
      (controls.pitchUp ? 1 : 0) -
      (controls.pitchDown ? 1 : 0) -
      THREE.MathUtils.clamp(controls.joyY, -1, 1);

    const rollInput =
      (controls.rollLeft ? 1 : 0) - (controls.rollRight ? 1 : 0);

    // Smooth angular velocities with natural inertia and automatic damping stabilization
    const maxYawRate = 1.05;
    const maxPitchRate = 0.82;
    const maxRollRate = 1.35;

    this.yawVel = THREE.MathUtils.damp(this.yawVel, yawInput * maxYawRate, 4.2, dt);
    this.pitchVel = THREE.MathUtils.damp(this.pitchVel, pitchInput * maxPitchRate, 4.4, dt);
    this.rollVel = THREE.MathUtils.damp(this.rollVel, rollInput * maxRollRate, 4.6, dt);

    this.yaw += this.yawVel * dt;
    this.pitch = THREE.MathUtils.clamp(this.pitch + this.pitchVel * dt, -1.18, 1.18);

    // Gentle manual roll + smooth auto-leveling back to horizon when Q/E are released
    if (Math.abs(rollInput) > 0.05) {
      this.roll = THREE.MathUtils.clamp(this.roll + this.rollVel * dt, -0.85, 0.85);
    } else {
      this.roll = THREE.MathUtils.damp(this.roll, 0, 2.1, dt);
    }

    // Natural flight banking proportional to yaw turn rate (adds tactile weight)
    const desiredBank = THREE.MathUtils.clamp(this.yawVel * 0.34, -0.38, 0.38);
    this.visualBank = THREE.MathUtils.damp(this.visualBank, desiredBank, 4.5, dt);

    // Throttle, Cruise, Boost (Shift), and Brake (Space)
    this.boosting = controls.boost && !controls.brake;
    this.braking = controls.brake;

    if (controls.throttleUp) {
      this.targetSpeed = Math.min(78, this.targetSpeed + 38 * dt);
    } else if (controls.throttleDown) {
      this.targetSpeed = Math.max(8, this.targetSpeed - 34 * dt);
    }

    const effectiveTargetSpeed = this.braking
      ? 0
      : this.boosting
        ? Math.max(115, this.targetSpeed * 1.65)
        : this.targetSpeed;

    const accelRate = this.braking ? 3.2 : this.boosting ? 2.6 : 1.9;
    this.speed = THREE.MathUtils.damp(this.speed, effectiveTargetSpeed, accelRate, dt);
    this.throttle = THREE.MathUtils.clamp(this.speed / 82, 0.08, 1.0);

    // Compose orientation quaternion (YXZ prevents gimbal spin chaos)
    this._euler.set(this.pitch, this.yaw, this.roll + this.visualBank, 'YXZ');
    this.shipQuat.setFromEuler(this._euler);

    // Advance ship forward (-Z in ship local space)
    this._forward.set(0, 0, -1).applyQuaternion(this.shipQuat).normalize();
    this.shipPos.addScaledVector(this._forward, this.speed * dt);

    // Soft infinite-space gentle containment boundary (> 7600 units from sector midpoint gently nudges back)
    const midZ = -2400;
    const dx = this.shipPos.x;
    const dy = this.shipPos.y;
    const dz = this.shipPos.z - midZ;
    const distSq = dx * dx + dy * dy + dz * dz;
    const maxRadius = 7200;
    if (distSq > maxRadius * maxRadius) {
      const invDist = 1 / Math.sqrt(distSq);
      this.shipPos.x = dx * invDist * maxRadius;
      this.shipPos.y = dy * invDist * maxRadius;
      this.shipPos.z = midZ + dz * invDist * maxRadius;
    }

    // Gentle non-destructive orbital stand-off bubbles around celestial bodies so player never clips inside them
    const distToPlanet = this.shipPos.distanceTo(this.planetCenter);
    const minPlanetDist = this.planetRadius + 48;
    if (distToPlanet < minPlanetDist && distToPlanet > 0.001) {
      this._up.subVectors(this.shipPos, this.planetCenter).normalize();
      this.shipPos.copy(this.planetCenter).addScaledVector(this._up, minPlanetDist);
    }

    const distToEarth = this.shipPos.distanceTo(this.earthCenter);
    const minEarthDist = this.earthRadius + 46;
    if (distToEarth < minEarthDist && distToEarth > 0.001) {
      this._up.subVectors(this.shipPos, this.earthCenter).normalize();
      this.shipPos.copy(this.earthCenter).addScaledVector(this._up, minEarthDist);
    }

    const distToBlackHole = this.shipPos.distanceTo(this.blackHoleCenter);
    const minBlackHoleDist = this.blackHoleRadius * 1.48;
    if (distToBlackHole < minBlackHoleDist && distToBlackHole > 0.001) {
      this._up.subVectors(this.shipPos, this.blackHoleCenter).normalize();
      this.shipPos.copy(this.blackHoleCenter).addScaledVector(this._up, minBlackHoleDist);
    }

    shipObject.position.copy(this.shipPos);
    shipObject.quaternion.copy(this.shipQuat);

    // Zero-jitter exponentially damped third-person chase camera
    // Uses ship yaw/pitch frame (without extreme roll) so the camera stays rock-steady and readable!
    this._euler.set(this.pitch * 0.9, this.yaw, (this.roll + this.visualBank) * 0.25, 'YXZ');
    this._targetQuat.setFromEuler(this._euler);

    const speedStretch = THREE.MathUtils.clamp((this.speed - 24) / 90, 0, 1);
    const camLagX = -this.yawVel * 2.1;
    const camLagY = 3.7 - this.pitchVel * 0.9;
    const camDist = 14.2 + speedStretch * 2.4;

    this._localOffset.set(camLagX, camLagY, camDist).applyQuaternion(this._targetQuat);
    this._desiredCamPos.copy(this.shipPos).add(this._localOffset);

    this._localLook.set(this.yawVel * 3.0, 0.8 + this.pitchVel * 2.2, -32).applyQuaternion(this._targetQuat);
    this._desiredLookAt.copy(this.shipPos).add(this._localLook);

    const kPos = 1 - Math.exp(-5.4 * dt);
    const kLook = 1 - Math.exp(-7.2 * dt);
    this.camPos.lerp(this._desiredCamPos, kPos);
    this.camLookAt.lerp(this._desiredLookAt, kLook);

    // Subtle speed-responsive FOV expansion
    const targetFov = 52 + speedStretch * 7.5 + (this.boosting ? 3.5 : 0);
    this.currentFov = THREE.MathUtils.damp(this.currentFov, targetFov, 3.6, dt);
    camera.fov = this.currentFov;
    camera.updateProjectionMatrix();
    camera.position.copy(this.camPos);
    camera.lookAt(this.camLookAt);
  }

  private detectSector(): SectorInfo {
    const distMothership = this.shipPos.distanceTo(this.mothershipPosition);
    if (distMothership < 1650) {
      return SECTORS.mothership;
    }
    const distBlackHole = this.shipPos.distanceTo(this.blackHoleCenter);
    if (distBlackHole < 1380) {
      return SECTORS.blackhole;
    }
    const distEarth = this.shipPos.distanceTo(this.earthCenter);
    if (distEarth < 1150) {
      return SECTORS.earth;
    }
    const distPlanet = this.shipPos.distanceTo(this.planetCenter);
    if (distPlanet < 1850) {
      return SECTORS.planet;
    }
    const distAsteroids = this.shipPos.distanceTo(this.asteroidCenter);
    if (distAsteroids < 1050) {
      return SECTORS.asteroids;
    }
    return SECTORS.nebula;
  }

  private getCruisePhaseLabel(): string {
    if (this.inMothershipOrbit) return '绕行方舟母舰';
    if (this.cruiseT < 0.22) return '穿越深蓝星云';
    if (this.cruiseT < 0.42) return '抵近巨环行星';
    if (this.cruiseT < 0.56) return '掠过行星光环';
    if (this.cruiseT < 0.78) return '穿行幽暗陨石带';
    return '接近黑色方舟母舰';
  }

  private buildTelemetry(fps: number): FlightTelemetry {
    this._forward.set(0, 0, -1).applyQuaternion(this.shipQuat).normalize();
    let headingDeg = (THREE.MathUtils.radToDeg(Math.atan2(-this._forward.x, -this._forward.z)) + 360) % 360;
    if (Number.isNaN(headingDeg)) headingDeg = 0;
    const pitchDeg = THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(this._forward.y, -1, 1)));
    this._euler.setFromQuaternion(this.shipQuat, 'YXZ');
    const rollDeg = THREE.MathUtils.radToDeg(this._euler.z);

    return {
      speed: Math.round(this.speed * 10) / 10,
      throttle: this.throttle,
      boosting: this.boosting,
      braking: this.braking,
      headingDeg: Math.round(headingDeg),
      pitchDeg: Math.round(pitchDeg),
      rollDeg: Math.round(rollDeg),
      sector: this.detectSector(),
      distanceToMothership: Math.max(0, Math.round(this.shipPos.distanceTo(this.mothershipPosition) - 520)),
      cruiseProgress: this.inMothershipOrbit ? 1 : this.cruiseT,
      cruisePhaseZh: this.getCruisePhaseLabel(),
      fps: Math.round(fps),
    };
  }
}
