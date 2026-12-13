import * as THREE from 'three';
import {
  ControlState,
  EncounterStatus,
  FlightTelemetry,
  GameMode,
  NavigationStatus,
  RedAnomalyStatus,
  SECTORS,
  SectorInfo,
  UniverseRealm,
} from '../types/game';
import { AsteroidCollider } from './spaceEnvironment';
import { UNIVERSE_CONFIG } from './universeConfig';

export interface FlightControllerConfig {
  earthCenter: THREE.Vector3;
  earthRadius: number;
  asteroidCenter: THREE.Vector3;
  entryBlackHoleCenter: THREE.Vector3;
  entryBlackHoleRadius: number;
  exitBlackHoleCenter: THREE.Vector3;
  exitBlackHoleRadius: number;
  mothershipPosition: THREE.Vector3;
  mothershipStandoffRadius: number;
  majorAsteroidColliders: AsteroidCollider[];
}

/**
 * Manages ship flight physics, stationary opening-dialogue lock, title hover mode,
 * realm-isolated collision bubbles across Pre-Portal ('origin'), Wormhole ('transit'),
 * and Post-Portal ('destination') spaces, plus exponentially damped chase camera.
 */
export class FlightController {
  private readonly earthCenter: THREE.Vector3;
  private readonly earthRadius: number;
  private readonly entryBlackHoleCenter: THREE.Vector3;
  private readonly entryBlackHoleRadius: number;
  private readonly exitBlackHoleCenter: THREE.Vector3;
  private readonly exitBlackHoleRadius: number;
  private readonly mothershipPosition: THREE.Vector3;
  private readonly mothershipStandoffRadius: number;
  private readonly destLegDistance: number;
  private readonly majorAsteroidColliders: AsteroidCollider[];

  // Ship kinematics
  public readonly shipPos = new THREE.Vector3(0, 0, 0);
  public readonly shipQuat = new THREE.Quaternion();
  public readonly shipForward = new THREE.Vector3(0, 0, -1);

  private yaw = 0;
  private pitch = 0;
  private roll = 0;
  private visualBank = 0;

  private yawVel = 0;
  private pitchVel = 0;
  private rollVel = 0;

  public speed = 0;
  private targetSpeed = 0;
  public throttle = 0.14;
  public boosting = false;
  private braking = false;
  private flightLocked = false;

  // Camera state (exponentially damped, zero jitter)
  public readonly camPos = new THREE.Vector3(6.8, 3.2, 14.5);
  public readonly camLookAt = new THREE.Vector3(0, 0.5, -18);
  private currentFov = 52;

  private menuTime = 0;
  private stormShakeTime = 0;

  // Pre-allocated scratch math objects (zero GC in render loop)
  private readonly _up = new THREE.Vector3();
  private readonly _desiredCamPos = new THREE.Vector3();
  private readonly _desiredLookAt = new THREE.Vector3();
  private readonly _localOffset = new THREE.Vector3();
  private readonly _localLook = new THREE.Vector3();
  private readonly _targetQuat = new THREE.Quaternion();
  private readonly _euler = new THREE.Euler(0, 0, 0, 'YXZ');

  constructor(config: FlightControllerConfig) {
    this.earthCenter = config.earthCenter.clone();
    this.earthRadius = config.earthRadius;
    this.entryBlackHoleCenter = config.entryBlackHoleCenter.clone();
    this.entryBlackHoleRadius = config.entryBlackHoleRadius;
    this.exitBlackHoleCenter = config.exitBlackHoleCenter.clone();
    this.exitBlackHoleRadius = config.exitBlackHoleRadius;
    this.mothershipPosition = config.mothershipPosition.clone();
    this.mothershipStandoffRadius = config.mothershipStandoffRadius;
    this.destLegDistance = Math.max(
      0,
      UNIVERSE_CONFIG.destinationEmergePos.distanceTo(this.mothershipPosition) -
        this.mothershipStandoffRadius,
    );
    this.majorAsteroidColliders = config.majorAsteroidColliders;

    this.reset(true, false);
  }

  public isFlightLocked(): boolean {
    return this.flightLocked;
  }

  public setFlightLocked(locked: boolean) {
    const wasLocked = this.flightLocked;
    this.flightLocked = locked;
    if (locked) {
      this.speed = 0;
      this.targetSpeed = 0;
      this.throttle = 0.12;
      this.boosting = false;
      this.braking = false;
      this.yawVel = 0;
      this.pitchVel = 0;
      this.rollVel = 0;
    } else if (wasLocked && this.targetSpeed < 20) {
      this.targetSpeed = 88;
    }
  }

  public reset(forMenu = false, startLocked = false) {
    this.shipPos.set(0, 0, 0);
    this.yaw = 0;
    this.pitch = 0;
    this.roll = 0;
    this.visualBank = 0;
    this.yawVel = 0;
    this.pitchVel = 0;
    this.rollVel = 0;
    this.flightLocked = !forMenu && startLocked;

    if (forMenu || startLocked) {
      this.speed = 0;
      this.targetSpeed = 0;
      this.throttle = 0.14;
    } else {
      this.speed = 32;
      this.targetSpeed = 88;
      this.throttle = 0.36;
    }

    this.boosting = false;
    this.braking = false;

    this._euler.set(0, 0, 0, 'YXZ');
    this.shipQuat.setFromEuler(this._euler);
    this.shipForward.set(0, 0, -1);

    if (forMenu) {
      this.camPos.set(7.4, 3.1, 13.8);
      this.camLookAt.set(-1.6, 0.4, -24);
    } else {
      this.camPos.set(0, 3.9, 14.8);
      this.camLookAt.set(0, 0.6, -28);
    }
    this.currentFov = 52;
  }

  /**
   * Seamlessly re-anchors ship & chase camera when crossing the Black Hole portal
   * into the Spacetime Wormhole ('transit') or emerging into the Post-Portal Realm ('destination').
   */
  public teleportToRealmSpawn(realm: UniverseRealm, shipObject: THREE.Object3D, camera: THREE.PerspectiveCamera) {
    if (realm === 'transit') {
      this.shipPos.copy(UNIVERSE_CONFIG.transit.startPos);
      this.speed = Math.max(this.speed, 195);
      this.targetSpeed = Math.max(this.targetSpeed, 185);
    } else if (realm === 'destination') {
      this.shipPos.copy(UNIVERSE_CONFIG.destinationEmergePos);
      this.speed = THREE.MathUtils.clamp(this.speed, 110, 175);
      this.targetSpeed = 110;
    } else {
      this.shipPos.set(0, 0, 0);
    }

    this.yaw = 0;
    this.pitch = 0;
    this.roll = 0;
    this.visualBank = 0;
    this.yawVel = 0;
    this.pitchVel = 0;
    this.rollVel = 0;

    this._euler.set(0, 0, 0, 'YXZ');
    this.shipQuat.setFromEuler(this._euler);
    this.shipForward.set(0, 0, -1);

    shipObject.position.copy(this.shipPos);
    shipObject.quaternion.copy(this.shipQuat);

    // Snap camera smoothly behind ship (zero heap allocation) so crossing portals never whips
    this._localOffset.set(0, 3.8, 15.2);
    this._localLook.set(0, 0.7, -34);
    this.camPos.copy(this.shipPos).add(this._localOffset);
    this.camLookAt.copy(this.shipPos).add(this._localLook);
    camera.position.copy(this.camPos);
    camera.lookAt(this.camLookAt);
  }

  /**
   * Internal placement helper for deterministic runtime verification of realms & sectors.
   */
  public setPoseForInspection(
    pos: THREE.Vector3,
    yawRad: number,
    pitchRad: number,
    speedValue: number,
  ) {
    this.shipPos.copy(pos);
    this.yaw = yawRad;
    this.pitch = pitchRad;
    this.roll = 0;
    this.visualBank = 0;
    this.yawVel = 0;
    this.pitchVel = 0;
    this.rollVel = 0;
    this.speed = speedValue;
    this.targetSpeed = speedValue;
    this._euler.set(this.pitch, this.yaw, 0, 'YXZ');
    this.shipQuat.setFromEuler(this._euler);
    this.shipForward.set(0, 0, -1).applyQuaternion(this.shipQuat).normalize();
    this._localOffset.set(0, 3.8, 15.2).applyQuaternion(this.shipQuat);
    this.camPos.copy(this.shipPos).add(this._localOffset);
    this._localLook.set(0, 0.7, -34).applyQuaternion(this.shipQuat);
    this.camLookAt.copy(this.shipPos).add(this._localLook);
  }

  public update(
    dt: number,
    mode: GameMode,
    realm: UniverseRealm,
    controls: ControlState,
    shipObject: THREE.Object3D,
    camera: THREE.PerspectiveCamera,
    spacetimeIntensity: number,
    dravokCollisionActive = false,
  ) {
    const safeDt = Math.min(dt, 0.05);

    if (mode === 'menu') {
      this.updateMenuHover(safeDt, shipObject, camera);
    } else if (this.flightLocked) {
      this.updateDockedStandby(safeDt, shipObject, camera);
    } else {
      this.updateFreeFlight(
        safeDt,
        realm,
        controls,
        shipObject,
        camera,
        spacetimeIntensity,
        dravokCollisionActive,
      );
    }

    this.shipForward.set(0, 0, -1).applyQuaternion(this.shipQuat).normalize();
  }

  /**
   * Drives Lu Mo's Ark Sub-Ship smoothly under temporary vanguard formation autopilot
   * and keeps Euler angles synchronized so releasing control into combat has zero camera whip.
   */
  public updateAutopilotPose(
    dt: number,
    targetPos: THREE.Vector3,
    targetQuat: THREE.Quaternion,
    speedValue: number,
    throttleValue: number,
    shipObject: THREE.Object3D,
    camera: THREE.PerspectiveCamera,
  ) {
    const safeDt = Math.min(dt, 0.05);
    this.shipPos.copy(targetPos);
    this.shipQuat.copy(targetQuat);
    this.shipForward.set(0, 0, -1).applyQuaternion(this.shipQuat).normalize();

    this._euler.setFromQuaternion(this.shipQuat, 'YXZ');
    this.pitch = this._euler.x;
    this.yaw = this._euler.y;
    this.roll = 0;
    this.visualBank = 0;
    this.yawVel = 0;
    this.pitchVel = 0;
    this.rollVel = 0;

    this.speed = speedValue;
    this.targetSpeed = 0;
    this.throttle = THREE.MathUtils.clamp(throttleValue, 0.12, 1.0);
    this.boosting = speedValue > 135;
    this.braking = false;

    shipObject.position.copy(this.shipPos);
    shipObject.quaternion.copy(this.shipQuat);

    // Cinematic wide formation chase camera showing Lu Mo + surrounding 29 sister ships + Dravok ahead
    const speedStretch = THREE.MathUtils.clamp((Math.abs(this.speed) - 25) / 180, 0, 1);
    this._localOffset
      .set(0, 5.2 + speedStretch * 1.4, 18.8 + speedStretch * 4.2)
      .applyQuaternion(this.shipQuat);
    this._desiredCamPos.copy(this.shipPos).add(this._localOffset);

    this._localLook.set(0, 1.2, -55).applyQuaternion(this.shipQuat);
    this._desiredLookAt.copy(this.shipPos).add(this._localLook);

    const kPos = 1 - Math.exp(-4.6 * safeDt);
    const kLook = 1 - Math.exp(-5.8 * safeDt);
    this.camPos.lerp(this._desiredCamPos, kPos);
    this.camLookAt.lerp(this._desiredLookAt, kLook);

    const targetFov = 54 + speedStretch * 6.5;
    this.currentFov = THREE.MathUtils.damp(this.currentFov, targetFov, 3.2, safeDt);
    if (Math.abs(camera.fov - this.currentFov) > 0.001) {
      camera.fov = this.currentFov;
      camera.updateProjectionMatrix();
    }
    camera.position.copy(this.camPos);
    camera.lookAt(this.camLookAt);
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

    const sway = Math.sin(this.menuTime * 0.14);
    this._desiredCamPos.set(
      7.2 + sway * 2.4,
      3.0 + Math.cos(this.menuTime * 0.18) * 0.65,
      12.8 + Math.cos(this.menuTime * 0.14) * 1.4,
    );
    this._desiredLookAt.set(-2.4 + sway * 0.6, 0.55, -22);

    const kPos = 1 - Math.exp(-1.8 * dt);
    const kLook = 1 - Math.exp(-2.2 * dt);
    this.camPos.lerp(this._desiredCamPos, kPos);
    this.camLookAt.lerp(this._desiredLookAt, kLook);

    this.currentFov = THREE.MathUtils.damp(this.currentFov, 49, 2.0, dt);
    if (Math.abs(camera.fov - this.currentFov) > 0.001) {
      camera.fov = this.currentFov;
      camera.updateProjectionMatrix();
    }
    camera.position.copy(this.camPos);
    camera.lookAt(this.camLookAt);
  }

  private updateDockedStandby(
    dt: number,
    shipObject: THREE.Object3D,
    camera: THREE.PerspectiveCamera,
  ) {
    this.menuTime += dt;
    this.speed = 0;
    this.targetSpeed = 0;
    this.throttle = THREE.MathUtils.damp(this.throttle, 0.12, 3.0, dt);
    this.boosting = false;
    this.braking = false;

    const bobY = Math.sin(this.menuTime * 0.55) * 0.18;
    const bobX = Math.cos(this.menuTime * 0.35) * 0.12;
    this.shipPos.set(bobX, bobY, 0);
    this._euler.set(
      Math.sin(this.menuTime * 0.4) * 0.008,
      0,
      Math.cos(this.menuTime * 0.45) * 0.012,
      'YXZ',
    );
    this.shipQuat.setFromEuler(this._euler);
    shipObject.position.copy(this.shipPos);
    shipObject.quaternion.copy(this.shipQuat);

    this._desiredCamPos.set(bobX + 1.8, bobY + 3.6, 14.4);
    this._desiredLookAt.set(-4.5, 1.2, -32);

    const kPos = 1 - Math.exp(-3.2 * dt);
    const kLook = 1 - Math.exp(-3.6 * dt);
    this.camPos.lerp(this._desiredCamPos, kPos);
    this.camLookAt.lerp(this._desiredLookAt, kLook);

    this.currentFov = THREE.MathUtils.damp(this.currentFov, 52, 2.5, dt);
    if (Math.abs(camera.fov - this.currentFov) > 0.001) {
      camera.fov = this.currentFov;
      camera.updateProjectionMatrix();
    }
    camera.position.copy(this.camPos);
    camera.lookAt(this.camLookAt);
  }

  private updateFreeFlight(
    dt: number,
    realm: UniverseRealm,
    controls: ControlState,
    shipObject: THREE.Object3D,
    camera: THREE.PerspectiveCamera,
    spacetimeIntensity: number,
    dravokCollisionActive: boolean,
  ) {
    const yawInput =
      (controls.yawLeft ? 1 : 0) -
      (controls.yawRight ? 1 : 0) -
      THREE.MathUtils.clamp(controls.joyX, -1, 1);

    const pitchInput =
      (controls.pitchUp ? 1 : 0) -
      (controls.pitchDown ? 1 : 0) -
      THREE.MathUtils.clamp(controls.joyY, -1, 1);

    const rollInput = (controls.rollLeft ? 1 : 0) - (controls.rollRight ? 1 : 0);

    const maxYawRate = 1.12;
    const maxPitchRate = 0.88;
    const maxRollRate = 1.42;

    this.yawVel = THREE.MathUtils.damp(this.yawVel, yawInput * maxYawRate, 4.4, dt);
    this.pitchVel = THREE.MathUtils.damp(this.pitchVel, pitchInput * maxPitchRate, 4.6, dt);
    this.rollVel = THREE.MathUtils.damp(this.rollVel, rollInput * maxRollRate, 4.8, dt);

    this.yaw += this.yawVel * dt;
    this.pitch = THREE.MathUtils.clamp(this.pitch + this.pitchVel * dt, -1.22, 1.22);

    if (Math.abs(rollInput) > 0.05) {
      this.roll = THREE.MathUtils.clamp(this.roll + this.rollVel * dt, -0.88, 0.88);
    } else {
      this.roll = THREE.MathUtils.damp(this.roll, 0, 2.2, dt);
    }

    const desiredBank = THREE.MathUtils.clamp(this.yawVel * 0.34, -0.4, 0.4);
    this.visualBank = THREE.MathUtils.damp(this.visualBank, desiredBank, 4.5, dt);

    this.boosting = controls.boost && !controls.brake;
    this.braking = controls.brake;

    // Allow full forward AND tactical reverse thrust in Realm B ('destination') for space dogfighting
    const minTargetSpeed = realm === 'destination' ? -52 : 0;
    if (controls.throttleUp) {
      this.targetSpeed = Math.min(185, this.targetSpeed + 86 * dt);
    } else if (controls.throttleDown) {
      this.targetSpeed = Math.max(minTargetSpeed, this.targetSpeed - 82 * dt);
    }

    const stormBoostBonus = realm === 'transit' ? 55 : spacetimeIntensity * 30;
    const effectiveTargetSpeed = this.braking
      ? realm === 'transit'
        ? 45 // Wormhole spacetime current gently carries ship forward even while braking
        : 0
      : this.boosting
        ? Math.max(310, Math.max(0, this.targetSpeed) * 1.72) + stormBoostBonus
        : this.targetSpeed + (realm === 'transit' ? 35 : 0);

    const accelRate = this.braking ? 4.4 : this.boosting ? 2.8 : 2.3;
    this.speed = THREE.MathUtils.damp(this.speed, effectiveTargetSpeed, accelRate, dt);
    if (realm !== 'transit' && (this.braking || this.targetSpeed === 0) && Math.abs(this.speed) < 0.25) {
      this.speed = 0;
    }

    this.throttle = THREE.MathUtils.clamp(Math.abs(this.speed) / 195, 0.08, 1.0);

    this._euler.set(this.pitch, this.yaw, this.roll + this.visualBank, 'YXZ');
    this.shipQuat.setFromEuler(this._euler);

    this.shipForward.set(0, 0, -1).applyQuaternion(this.shipQuat).normalize();
    this.shipPos.addScaledVector(this.shipForward, this.speed * dt);

    // =========================================================================
    // REALM-ISOLATED CONTAINMENT & COLLISION BUBBLES
    // =========================================================================
    if (realm === 'origin') {
      this.enforceSphereBounds(UNIVERSE_CONFIG.originBounds.center, UNIVERSE_CONFIG.originBounds.radius);
      this.enforceStandOff(this.earthCenter, this.earthRadius + UNIVERSE_CONFIG.earth.standoffMargin);
      this.enforceStandOff(
        this.entryBlackHoleCenter,
        this.entryBlackHoleRadius * UNIVERSE_CONFIG.entryBlackHole.standoffMultiplier,
      );

      const beltCfg = UNIVERSE_CONFIG.asteroidBelt;
      if (this.shipPos.z <= beltCfg.zStart + 180 && this.shipPos.z >= beltCfg.zEnd - 180) {
        for (let i = 0; i < this.majorAsteroidColliders.length; i++) {
          const col = this.majorAsteroidColliders[i];
          const minR = col.radius + 7.5;
          const adx = this.shipPos.x - col.position.x;
          const ady = this.shipPos.y - col.position.y;
          const adz = this.shipPos.z - col.position.z;
          const dSq = adx * adx + ady * ady + adz * adz;
          if (dSq < minR * minR && dSq > 0.0001) {
            const d = Math.sqrt(dSq);
            this.shipPos.x = col.position.x + (adx / d) * minR;
            this.shipPos.y = col.position.y + (ady / d) * minR;
            this.shipPos.z = col.position.z + (adz / d) * minR;
          }
        }
      }
    } else if (realm === 'transit') {
      // Soft cylindrical wormhole wall keeps ship inside the spacetime storm tunnel
      const radial = Math.hypot(this.shipPos.x, this.shipPos.y);
      const maxTunnelR = 360;
      if (radial > maxTunnelR) {
        const scale = maxTunnelR / radial;
        this.shipPos.x *= scale;
        this.shipPos.y *= scale;
      }
      if (this.shipPos.z > 140) {
        this.shipPos.z = 140;
      }
    } else {
      // Realm B ('destination'): Exit Black Hole + Ark Mothership (distant celestials sit far beyond bounds)
      this.enforceSphereBounds(
        UNIVERSE_CONFIG.destinationBounds.center,
        UNIVERSE_CONFIG.destinationBounds.radius,
      );
      this.enforceStandOff(
        this.exitBlackHoleCenter,
        this.exitBlackHoleRadius * UNIVERSE_CONFIG.exitBlackHole.standoffMultiplier,
      );
      this.enforceStandOff(this.mothershipPosition, this.mothershipStandoffRadius);
      if (dravokCollisionActive) {
        this.enforceStandOff(UNIVERSE_CONFIG.dravokDestroyer.position, 112);
      }
    }

    shipObject.position.copy(this.shipPos);
    shipObject.quaternion.copy(this.shipQuat);

    // Zero-jitter exponentially damped third-person chase camera
    this._euler.set(this.pitch * 0.9, this.yaw, (this.roll + this.visualBank) * 0.25, 'YXZ');
    this._targetQuat.setFromEuler(this._euler);

    const speedStretch = THREE.MathUtils.clamp((this.speed - 35) / 260, 0, 1);
    const camLagX = -this.yawVel * 2.15;
    const camLagY = 3.7 - this.pitchVel * 0.9;
    const camDist = 14.2 + speedStretch * 2.9 + spacetimeIntensity * 1.25;

    let shakeX = 0;
    let shakeY = 0;
    if (spacetimeIntensity > 0.02) {
      this.stormShakeTime += dt * (11.5 + spacetimeIntensity * 8.0);
      const amp = spacetimeIntensity * (0.15 + speedStretch * 0.22);
      shakeX = Math.sin(this.stormShakeTime * 1.7) * amp;
      shakeY = Math.cos(this.stormShakeTime * 2.3) * amp * 0.78;
    }

    this._localOffset
      .set(camLagX + shakeX, camLagY + shakeY, camDist)
      .applyQuaternion(this._targetQuat);
    this._desiredCamPos.copy(this.shipPos).add(this._localOffset);

    this._localLook
      .set(this.yawVel * 3.0, 0.8 + this.pitchVel * 2.2, -34)
      .applyQuaternion(this._targetQuat);
    this._desiredLookAt.copy(this.shipPos).add(this._localLook);

    const kPos = 1 - Math.exp(-5.6 * dt);
    const kLook = 1 - Math.exp(-7.4 * dt);
    this.camPos.lerp(this._desiredCamPos, kPos);
    this.camLookAt.lerp(this._desiredLookAt, kLook);

    const targetFov =
      52 + speedStretch * 8.5 + (this.boosting ? 4.0 : 0) + spacetimeIntensity * 7.2;
    this.currentFov = THREE.MathUtils.damp(this.currentFov, targetFov, 3.6, dt);
    if (Math.abs(camera.fov - this.currentFov) > 0.001) {
      camera.fov = this.currentFov;
      camera.updateProjectionMatrix();
    }
    camera.position.copy(this.camPos);
    camera.lookAt(this.camLookAt);
  }

  private enforceSphereBounds(center: THREE.Vector3, maxRadius: number) {
    const dx = this.shipPos.x - center.x;
    const dy = this.shipPos.y - center.y;
    const dz = this.shipPos.z - center.z;
    const distSq = dx * dx + dy * dy + dz * dz;
    if (distSq > maxRadius * maxRadius) {
      const invDist = 1 / Math.sqrt(distSq);
      this.shipPos.x = center.x + dx * invDist * maxRadius;
      this.shipPos.y = center.y + dy * invDist * maxRadius;
      this.shipPos.z = center.z + dz * invDist * maxRadius;
    }
  }

  private enforceStandOff(center: THREE.Vector3, minRadius: number) {
    const dist = this.shipPos.distanceTo(center);
    if (dist < minRadius && dist > 0.001) {
      this._up.subVectors(this.shipPos, center).normalize();
      this.shipPos.copy(center).addScaledVector(this._up, minRadius);
    }
  }

  public detectSector(realm: UniverseRealm): SectorInfo {
    if (realm === 'transit') {
      return SECTORS.spacetime;
    }

    if (realm === 'origin') {
      const distHole = this.shipPos.distanceTo(this.entryBlackHoleCenter);
      if (distHole < 2350 || this.shipPos.z <= -5400) {
        return SECTORS.blackhole;
      }
      if (this.shipPos.z <= -1650) {
        return SECTORS.asteroids;
      }
      return SECTORS.earth;
    }

    // Realm B ('destination')
    const distMothership = this.shipPos.distanceTo(this.mothershipPosition);
    if (distMothership < 2250 || this.shipPos.z <= -3750) {
      return SECTORS.mothership;
    }
    const distExitHole = this.shipPos.distanceTo(this.exitBlackHoleCenter);
    if (distExitHole < 1450 && this.shipPos.z > -320) {
      return SECTORS.blackhole;
    }
    return SECTORS.deep_cosmos;
  }

  public buildTelemetry(
    fps: number,
    navigation: NavigationStatus,
    redAnomaly: RedAnomalyStatus,
    encounter: EncounterStatus,
    portalFlash: number,
  ): FlightTelemetry {
    this.shipForward.set(0, 0, -1).applyQuaternion(this.shipQuat).normalize();
    let headingDeg =
      (THREE.MathUtils.radToDeg(Math.atan2(-this.shipForward.x, -this.shipForward.z)) + 360) % 360;
    if (Number.isNaN(headingDeg)) headingDeg = 0;
    const pitchDeg = THREE.MathUtils.radToDeg(
      Math.asin(THREE.MathUtils.clamp(this.shipForward.y, -1, 1)),
    );
    this._euler.setFromQuaternion(this.shipQuat, 'YXZ');
    const rollDeg = THREE.MathUtils.radToDeg(this._euler.z);

    // Monotonic total remaining voyage distance to Ark Mothership across Realm A -> Transit -> Realm B
    const destLeg = this.destLegDistance;
    let distanceToMothership: number;
    if (navigation.realm === 'destination') {
      distanceToMothership = Math.max(
        0,
        Math.round(this.shipPos.distanceTo(this.mothershipPosition) - this.mothershipStandoffRadius),
      );
    } else if (navigation.realm === 'transit') {
      const remTransit = Math.max(0, this.shipPos.z - UNIVERSE_CONFIG.transit.exitZ);
      distanceToMothership = Math.round(remTransit + destLeg);
    } else {
      const distPortal = this.shipPos.distanceTo(UNIVERSE_CONFIG.entryBlackHole.portalTriggerPos);
      distanceToMothership = Math.round(
        distPortal + UNIVERSE_CONFIG.transit.corridorLength + destLeg,
      );
    }

    return {
      speed: Math.round(this.speed * 10) / 10,
      throttle: this.throttle,
      boosting: this.boosting,
      braking: this.braking,
      headingDeg: Math.round(headingDeg),
      pitchDeg: Math.round(pitchDeg),
      rollDeg: Math.round(rollDeg),
      sector: this.detectSector(navigation.realm),
      distanceToMothership,
      navigation,
      redAnomaly,
      encounter,
      portalFlash,
      fps: Math.round(fps),
    };
  }
}
