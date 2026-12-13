import * as THREE from 'three';
import { NavigationStatus, RedAnomalyStatus, UniverseRealm } from '../types/game';
import {
  evaluateSpacetimeIntensity,
  MAIN_ROUTE_WAYPOINTS,
  UNIVERSE_CONFIG,
} from './universeConfig';

export interface MissionEvents {
  wrongWayJustTriggered: boolean;
  wrongWayJustCleared: boolean;
  redAnomalyJustTriggered: boolean;
  enteredTransit: boolean;
  emergedDestination: boolean;
  mothershipArrived: boolean;
}

export interface MissionStepResult {
  realm: UniverseRealm;
  navigation: NavigationStatus;
  redAnomaly: RedAnomalyStatus;
  activeWaypointPos: THREE.Vector3;
  spacetimeIntensity: number;
  events: MissionEvents;
}

/**
 * Coordinates the 8-waypoint Main Voyage Route across TWO INDEPENDENT SPATIAL REALMS
 * separated by the Black Hole Spacetime Wormhole Transit:
 *   Realm A ('origin') -> Black Hole Portal -> Wormhole ('transit') -> Realm B ('destination')
 *
 * Also manages Nian Zhou's sustained wrong-way prompt and Realm A's independent Red Anomaly hover trigger.
 */
export class MissionManager {
  private realm: UniverseRealm = 'origin';
  private currentWaypointIndex = 0;
  private routeCompleted = false;

  // Wrong-way / off-course sustained timers
  private wrongDirectionWarningActive = false;
  private wrongWayTimer = 0;
  private recoveryTimer = 0;
  private cooldownTimer = 0;

  // Independent Mysterious Red Anomaly hover state (exists exclusively in Realm A 'origin')
  private redInside = false;
  private redHolding = false;
  private redHoldTimer = 0;
  private redTriggered = false;

  // Pre-allocated scratch math objects (zero GC per frame)
  private readonly _toTarget = new THREE.Vector3();
  private readonly _toTargetDir = new THREE.Vector3();
  private readonly _localDir = new THREE.Vector3();
  private readonly _invQuat = new THREE.Quaternion();
  private readonly _segStart = new THREE.Vector3();
  private readonly _segEnd = new THREE.Vector3();
  private readonly _segVec = new THREE.Vector3();
  private readonly _ptVec = new THREE.Vector3();
  private readonly _closestOnSeg = new THREE.Vector3();
  private readonly _activeWaypointPos = new THREE.Vector3();

  constructor() {
    this.reset();
  }

  public getRealm(): UniverseRealm {
    return this.realm;
  }

  public reset() {
    this.realm = 'origin';
    this.currentWaypointIndex = 0;
    this.routeCompleted = false;
    this.wrongDirectionWarningActive = false;
    this.wrongWayTimer = 0;
    this.recoveryTimer = 0;
    this.cooldownTimer = 0;

    this.redInside = false;
    this.redHolding = false;
    this.redHoldTimer = 0;
    this.redTriggered = false;

    this._activeWaypointPos.copy(MAIN_ROUTE_WAYPOINTS[0].position);
  }

  /**
   * Internal inspection helper allowing automated verification to switch directly to a realm.
   */
  public setRealmForInspection(nextRealm: UniverseRealm) {
    this.realm = nextRealm;
    this.wrongDirectionWarningActive = false;
    this.wrongWayTimer = 0;
    this.recoveryTimer = 0;
    this.routeCompleted = false;
    const firstIdx = MAIN_ROUTE_WAYPOINTS.findIndex((w) => w.realm === nextRealm);
    this.currentWaypointIndex = firstIdx >= 0 ? firstIdx : 0;
    this._activeWaypointPos.copy(MAIN_ROUTE_WAYPOINTS[this.currentWaypointIndex].position);
  }

  public update(
    dt: number,
    shipPos: THREE.Vector3,
    shipQuat: THREE.Quaternion,
    shipForward: THREE.Vector3,
    shipSpeed: number,
    flightLocked: boolean,
    suppressWrongWay = false,
  ): MissionStepResult {
    const events: MissionEvents = {
      wrongWayJustTriggered: false,
      wrongWayJustCleared: false,
      redAnomalyJustTriggered: false,
      enteredTransit: false,
      emergedDestination: false,
      mothershipArrived: false,
    };

    // -------------------------------------------------------------------------
    // 1. Sequential Waypoint Progression & Black Hole Realm Transitions
    // -------------------------------------------------------------------------
    if (!this.routeCompleted && !flightLocked) {
      while (this.currentWaypointIndex < MAIN_ROUTE_WAYPOINTS.length) {
        const wp = MAIN_ROUTE_WAYPOINTS[this.currentWaypointIndex];
        if (wp.realm !== this.realm) break;

        const dist = shipPos.distanceTo(wp.position);

        // Special Portal Trigger 1: Entering the Black Hole in Realm A -> Teleport into Spacetime Transit!
        if (wp.id === 'blackhole_portal') {
          const distHoleCore = shipPos.distanceTo(UNIVERSE_CONFIG.entryBlackHole.center);
          const enteredPortal =
            dist <= wp.reachRadius ||
            distHoleCore <= UNIVERSE_CONFIG.entryBlackHole.eventHorizonRadius * 1.65 ||
            (shipPos.z <= -7600 && Math.abs(shipPos.x) < 1200 && Math.abs(shipPos.y) < 850);

          if (enteredPortal) {
            this.realm = 'transit';
            this.currentWaypointIndex += 1; // -> 'spacetime_storm'
            this.wrongWayTimer = 0;
            this.recoveryTimer = 0;
            if (this.wrongDirectionWarningActive) {
              this.wrongDirectionWarningActive = false;
              events.wrongWayJustCleared = true;
            }
            events.enteredTransit = true;
          }
          break;
        }

        // Special Portal Trigger 2: Exiting the Spacetime Storm -> Materialize independent Realm B!
        if (wp.id === 'spacetime_storm') {
          const reachedExit =
            dist <= wp.reachRadius || shipPos.z <= UNIVERSE_CONFIG.transit.exitZ + 120;
          if (reachedExit) {
            this.realm = 'destination';
            this.currentWaypointIndex += 1; // -> 'deep_cosmos'
            this.wrongWayTimer = 0;
            this.recoveryTimer = 0;
            if (this.wrongDirectionWarningActive) {
              this.wrongDirectionWarningActive = false;
              events.wrongWayJustCleared = true;
            }
            events.emergedDestination = true;
          }
          break;
        }

        // Final Destination: Ark Mothership in Realm B
        if (wp.id === 'ark_mothership') {
          if (dist <= wp.reachRadius) {
            this.routeCompleted = true;
            events.mothershipArrived = true;
            if (this.wrongDirectionWarningActive) {
              this.wrongDirectionWarningActive = false;
              events.wrongWayJustCleared = true;
            }
          }
          break;
        }

        // Standard intermediate waypoints within current realm
        const passedZCorridor =
          shipPos.z <= wp.position.z - 140 &&
          Math.abs(shipPos.x - wp.position.x) < 1350 &&
          Math.abs(shipPos.y - wp.position.y) < 880;

        if (dist <= wp.reachRadius || passedZCorridor) {
          this.currentWaypointIndex += 1;
        } else {
          break;
        }
      }
    }

    const spacetimeIntensity = evaluateSpacetimeIntensity(this.realm, shipPos);

    const activeWp =
      MAIN_ROUTE_WAYPOINTS[Math.min(this.currentWaypointIndex, MAIN_ROUTE_WAYPOINTS.length - 1)];
    this._activeWaypointPos.copy(activeWp.position);

    this._toTarget.subVectors(activeWp.position, shipPos);
    const distanceToWaypoint = this._toTarget.length();
    if (distanceToWaypoint > 0.001) {
      this._toTargetDir.copy(this._toTarget).divideScalar(distanceToWaypoint);
    } else {
      this._toTargetDir.set(0, 0, -1);
    }

    // Compute local ship-space bearing & pitch offsets toward the active waypoint
    this._invQuat.copy(shipQuat).invert();
    this._localDir.copy(this._toTargetDir).applyQuaternion(this._invQuat).normalize();
    const bearingDeltaDeg = THREE.MathUtils.radToDeg(Math.atan2(this._localDir.x, -this._localDir.z));
    const pitchDeltaDeg = THREE.MathUtils.radToDeg(
      Math.asin(THREE.MathUtils.clamp(this._localDir.y, -1, 1)),
    );

    // -------------------------------------------------------------------------
    // 2. Independent Mysterious Red Spherical Story Trigger (EXCLUSIVELY IN REALM A)
    // -------------------------------------------------------------------------
    const redCfg = UNIVERSE_CONFIG.redAnomaly;
    const distRed =
      this.realm === 'origin' ? shipPos.distanceTo(redCfg.center) : Number.POSITIVE_INFINITY;
    this.redInside = this.realm === 'origin' && distRed <= redCfg.radius;

    if (!this.redTriggered) {
      if (this.redInside && !flightLocked && shipSpeed <= redCfg.hoverSpeedThreshold) {
        this.redHolding = true;
        this.redHoldTimer += dt;
        if (this.redHoldTimer >= redCfg.hoverHoldDurationSec) {
          this.redTriggered = true;
          this.redHolding = false;
          this.redHoldTimer = redCfg.hoverHoldDurationSec;
          events.redAnomalyJustTriggered = true;
        }
      } else {
        this.redHolding = false;
        this.redHoldTimer = 0;
      }
    } else {
      this.redHolding = false;
    }

    const redAnomaly: RedAnomalyStatus = {
      inside: this.redInside,
      holding: this.redHolding,
      holdProgress: this.redTriggered
        ? 1
        : THREE.MathUtils.clamp(this.redHoldTimer / redCfg.hoverHoldDurationSec, 0, 1),
      triggered: this.redTriggered,
    };

    // -------------------------------------------------------------------------
    // 3. Sustained Wrong-Way / Off-Course Detection (Nian Zhou: "别磨蹭了，赶紧")
    // -------------------------------------------------------------------------
    if (this.cooldownTimer > 0) {
      this.cooldownTimer = Math.max(0, this.cooldownTimer - dt);
    }

    const wdCfg = UNIVERSE_CONFIG.wrongDirection;
    const forwardDot = shipForward.dot(this._toTargetDir);

    // Compute lateral deviation strictly within the current realm's active segment
    const prevWp =
      this.currentWaypointIndex > 0 ? MAIN_ROUTE_WAYPOINTS[this.currentWaypointIndex - 1] : null;
    if (prevWp && prevWp.realm === this.realm) {
      this._segStart.copy(prevWp.position);
    } else if (this.realm === 'destination') {
      this._segStart.copy(UNIVERSE_CONFIG.destinationEmergePos);
    } else {
      this._segStart.set(0, 0, 0);
    }
    this._segEnd.copy(activeWp.position);
    this._segVec.subVectors(this._segEnd, this._segStart);
    const segLenSq = this._segVec.lengthSq();
    let tSeg = 0;
    if (segLenSq > 0.001) {
      this._ptVec.subVectors(shipPos, this._segStart);
      tSeg = THREE.MathUtils.clamp(this._ptVec.dot(this._segVec) / segLenSq, 0, 1);
    }
    this._closestOnSeg.copy(this._segStart).addScaledVector(this._segVec, tSeg);
    const lateralDeviation = shipPos.distanceTo(this._closestOnSeg);

    const exploringRedAnomaly = this.realm === 'origin' && distRed <= redCfg.radius + 230;
    const isOffCourseNow =
      !flightLocked &&
      !suppressWrongWay &&
      !this.routeCompleted &&
      !exploringRedAnomaly &&
      shipSpeed >= wdCfg.minActiveSpeed &&
      (forwardDot < wdCfg.minForwardDot ||
        (lateralDeviation > wdCfg.maxLateralDeviation && forwardDot < 0.62));

    if (flightLocked || suppressWrongWay || this.routeCompleted) {
      this.wrongWayTimer = 0;
      this.recoveryTimer = 0;
      if (this.wrongDirectionWarningActive) {
        this.wrongDirectionWarningActive = false;
        events.wrongWayJustCleared = true;
      }
    } else if (this.wrongDirectionWarningActive) {
      const headingBackOnTrack = forwardDot > 0.72 || exploringRedAnomaly;
      if (headingBackOnTrack) {
        this.recoveryTimer += dt;
        if (this.recoveryTimer >= wdCfg.sustainedRecoverySec) {
          this.wrongDirectionWarningActive = false;
          this.wrongWayTimer = 0;
          this.recoveryTimer = 0;
          this.cooldownTimer = wdCfg.cooldownSec;
          events.wrongWayJustCleared = true;
        }
      } else {
        this.recoveryTimer = Math.max(0, this.recoveryTimer - dt * 1.5);
      }
    } else {
      if (isOffCourseNow) {
        this.wrongWayTimer += dt;
        if (this.cooldownTimer <= 0 && this.wrongWayTimer >= wdCfg.sustainedTriggerSec) {
          this.wrongDirectionWarningActive = true;
          this.recoveryTimer = 0;
          events.wrongWayJustTriggered = true;
        }
      } else {
        this.wrongWayTimer = Math.max(0, this.wrongWayTimer - dt * 2.4);
      }
    }

    const navigation: NavigationStatus = {
      realm: this.realm,
      waypointId: activeWp.id,
      waypointNameZh: this.routeCompleted ? '方舟母舰集结区' : activeWp.nameZh,
      waypointIndex: this.currentWaypointIndex,
      totalWaypoints: MAIN_ROUTE_WAYPOINTS.length,
      distanceToWaypoint: Math.round(distanceToWaypoint),
      bearingDeltaDeg: Math.round(bearingDeltaDeg),
      pitchDeltaDeg: Math.round(pitchDeltaDeg),
      offCourse: isOffCourseNow || this.wrongDirectionWarningActive,
      wrongDirectionWarningActive: this.wrongDirectionWarningActive,
      routeCompleted: this.routeCompleted,
      spacetimeIntensity,
    };

    return {
      realm: this.realm,
      navigation,
      redAnomaly,
      activeWaypointPos: this._activeWaypointPos,
      spacetimeIntensity,
      events,
    };
  }
}
