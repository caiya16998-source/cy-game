import * as THREE from 'three';
import {
  EncounterPhase,
  EncounterStatus,
  EnemyWeaponType,
  UniverseRealm,
} from '../types/game';
import { AlienDravokRig } from './alienDravokShip';
import {
  ALIEN_ARMADA_TOTAL_SHIPS,
  AlienImperialArmadaRig,
  RETURN_BUBBLE_RADIUS,
  YELLOW_BUBBLE_RADIUS,
} from './alienImperialArmada';
import { ARK_ESCORT_SHIP_COUNT, ArkEscortFleetRig } from './arkSubShip';
import { CombatVfxRig } from './combatVfx';
import { UNIVERSE_CONFIG } from './universeConfig';

/** Unique immutable ship ID for protagonist Lu Mo — strictly excluded from enemy targeting */
export const PLAYER_SHIP_ID = 'ARK_LUMO_00';

export type EncounterDialogueKey =
  | 'encounter_dock_trigger'
  | 'encounter_comms_1'
  | 'encounter_comms_2'
  | 'encounter_combat_15'
  | 'encounter_combat_2'
  | 'encounter_ending'
  | 'encounter_wormhole_armada'
  | 'encounter_retreat_order';

export type CombatSfxEvent =
  | { type: 'red_laser' }
  | { type: 'missile_launch' }
  | { type: 'friendly_laser' }
  | { type: 'friendly_missile' }
  | { type: 'enemy_weapon'; weapon: EnemyWeaponType }
  | { type: 'explosion'; heavy: boolean };

export type EncounterMusicCue =
  | 'preload_armada_theme'
  | 'fade_out_bgm'
  | 'play_armada_theme'
  | 'fade_out_armada_theme'
  | 'restore_ambient_bgm';

export interface EncounterCallbacks {
  onStartDialogue: (key: EncounterDialogueKey) => void;
  onCombatSfx?: (event: CombatSfxEvent) => void;
  onMusicCue?: (cue: EncounterMusicCue) => void;
}

export interface AutopilotPose {
  active: boolean;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  speed: number;
  throttle: number;
}

const DOCK_HOLD_SPEED_MAX = 16.0;
const DOCK_HOLD_DURATION_SEC = 2.2;
const YELLOW_HOLD_DURATION_SEC = 3.2;
const WORMHOLE_ALIGN_DURATION_SEC = 2.8;
const ARMADA_EMERGENCE_DURATION_SEC = 56.0;
const ALIGN_DURATION_SEC = 1.85;
const COMBAT_STANDOFF_FROM_DRAVOK = 580;
const MARCH_ADVANCE_DISTANCE = Math.max(
  600,
  UNIVERSE_CONFIG.dravokDestroyer.position.distanceTo(UNIVERSE_CONFIG.mothership.position) -
    UNIVERSE_CONFIG.mothership.formationForwardOffset -
    COMBAT_STANDOFF_FROM_DRAVOK,
);
const MARCH_DURATION_SEC = 13.5;
const COMMS_PAUSE_DURATION_SEC = 1.6;
const ENEMY_ATTACK_INTERVAL_SEC = 3.0;
const ENEMY_DYING_DURATION_SEC = 5.2;
const RED_LASER_COOLDOWN_SEC = 0.26;
const PLAYER_MISSILE_COOLDOWN_SEC = 1.05;
const ENEMY_MAX_HP = 30;
const TOTAL_ARK_SHIPS = ARK_ESCORT_SHIP_COUNT + 1; // 29 sister ships + Lu Mo = 30

const ALL_ENEMY_WEAPONS: EnemyWeaponType[] = [
  'purple_laser',
  'enemy_missile',
  'purple_lightning',
  'micro_blackhole',
];

function shuffleArray<T>(items: T[]): T[] {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/**
 * Deterministic narrative & scripted space combat controller for:
 *   "遭遇 Dravok 级·黑曜石驱逐舰"
 *
 * Enforces the fixed-ending combat invariant:
 *   - Dravok stays stationary with 30 discrete HP segments.
 *   - Every 3.0s Dravok destroys 1 non-player Ark sub-ship (never repeating, never Lu Mo)
 *     using 4 alternating 3D weapons (Purple Laser, Homing Missile, Purple Lightning, Micro Black Hole).
 *   - Player's Red Laser & Auto-Homing Missiles produce 3D visuals/SFX ONLY and NEVER reduce enemyHp.
 *   - Only when all 29 friendly Ark sub-ships are destroyed does enemyHp hit 0 and trigger Dravok's crash.
 */
export class EncounterManager {
  private readonly callbacks: EncounterCallbacks;

  private phase: EncounterPhase = 'idle';
  private dockTriggered = false;
  private dockInsideBubble = false;
  private dockHolding = false;
  private dockHoldTimer = 0;

  // Post-Dravok Yellow Spatial Bubble, 34-Ship Alien Armada & Retreat Return Bubble state
  private yellowTriggered = false;
  private yellowInsideBubble = false;
  private yellowHolding = false;
  private yellowHoldTimer = 0;
  private yellowBubbleDistance = 0;
  private retreatTriggered = false;
  private retreatInsideBubble = false;
  private retreatHolding = false;
  private retreatHoldTimer = 0;
  private retreatBubbleDistance = 0;
  private armadaActive = false;
  private armadaEmergenceProgress = 0;
  private retreatDialogueFired = false;

  // Autopilot alignment & march interpolation state
  private phaseTimer = 0;
  private readonly alignStartPos = new THREE.Vector3();
  private readonly alignStartQuat = new THREE.Quaternion();
  private readonly autopilotPos = new THREE.Vector3();
  private readonly autopilotQuat = new THREE.Quaternion();
  private autopilotSpeed = 0;
  private autopilotThrottle = 0.14;

  // Scripted 30 vs 1 combat state
  private enemyHp = ENEMY_MAX_HP;
  private friendlyAliveCount = ARK_ESCORT_SHIP_COUNT;
  private readonly destroyedFriendlies = new Set<number>();
  private targetQueue: number[] = [];
  private weaponBag: EnemyWeaponType[] = [];
  private attackTimer = 0;
  private friendlyFireTimer = 0;
  private friendlyFireCursor = 0;
  private lastEnemyWeapon: EnemyWeaponType | null = null;
  private dialogue15Fired = false;
  private dialogue2Fired = false;
  private endingDialogueFired = false;

  // Dying cascade state
  private dyingBlastTimer = 0;
  private finalSupernovaFired = false;

  // Player weapon state (visual-only)
  private enemyAimed = false;
  private enemyDistance = 0;
  private redLaserCooldown = 0;
  private missileCooldown = 0;

  // Reusable scratch math objects (zero GC per frame)
  private readonly _slotPos = new THREE.Vector3();
  private readonly _enemyPos = new THREE.Vector3();
  private readonly _toEnemy = new THREE.Vector3();
  private readonly _emitterLeft = new THREE.Vector3();
  private readonly _emitterRight = new THREE.Vector3();
  private readonly _hitPoint = new THREE.Vector3();
  private readonly _prowPos = new THREE.Vector3();
  private readonly _blastOffset = new THREE.Vector3();
  private readonly _allyPos = new THREE.Vector3();
  private readonly _allyQuat = new THREE.Quaternion();
  private readonly _allyFwd = new THREE.Vector3();
  private readonly _allyToEnemy = new THREE.Vector3();
  private readonly _autopilotResult: AutopilotPose = {
    active: false,
    position: this.autopilotPos,
    quaternion: this.autopilotQuat,
    speed: 0,
    throttle: 0.14,
  };

  constructor(callbacks: EncounterCallbacks) {
    this.callbacks = callbacks;
  }

  public getPhase(): EncounterPhase {
    return this.phase;
  }

  public isAutopilotActive(): boolean {
    return (
      this.phase === 'formation_align' ||
      this.phase === 'formation_march' ||
      this.phase === 'comms_first' ||
      this.phase === 'comms_pause' ||
      this.phase === 'comms_second' ||
      this.phase === 'wormhole_align' ||
      this.phase === 'wormhole_dialogue' ||
      this.phase === 'armada_emergence' ||
      this.phase === 'retreat_dialogue' ||
      this.phase === 'demo_ending'
    );
  }

  public isEncounterActive(): boolean {
    return this.phase !== 'idle';
  }

  public reset(
    escortFleet?: ArkEscortFleetRig | null,
    dravokShip?: AlienDravokRig | null,
    combatVfx?: CombatVfxRig | null,
    alienArmada?: AlienImperialArmadaRig | null,
  ) {
    this.phase = 'idle';
    this.dockTriggered = false;
    this.dockInsideBubble = false;
    this.dockHolding = false;
    this.dockHoldTimer = 0;
    this.yellowTriggered = false;
    this.yellowInsideBubble = false;
    this.yellowHolding = false;
    this.yellowHoldTimer = 0;
    this.yellowBubbleDistance = 0;
    this.retreatTriggered = false;
    this.retreatInsideBubble = false;
    this.retreatHolding = false;
    this.retreatHoldTimer = 0;
    this.retreatBubbleDistance = 0;
    this.armadaActive = false;
    this.armadaEmergenceProgress = 0;
    this.retreatDialogueFired = false;
    this.phaseTimer = 0;
    this.autopilotSpeed = 0;
    this.autopilotThrottle = 0.14;

    this.enemyHp = ENEMY_MAX_HP;
    this.friendlyAliveCount = ARK_ESCORT_SHIP_COUNT;
    this.destroyedFriendlies.clear();
    this.targetQueue = [];
    this.weaponBag = [];
    this.attackTimer = 0;
    this.friendlyFireTimer = 0;
    this.friendlyFireCursor = 0;
    this.lastEnemyWeapon = null;
    this.dialogue15Fired = false;
    this.dialogue2Fired = false;
    this.endingDialogueFired = false;

    this.dyingBlastTimer = 0;
    this.finalSupernovaFired = false;

    this.enemyAimed = false;
    this.enemyDistance = 0;
    this.redLaserCooldown = 0;
    this.missileCooldown = 0;

    escortFleet?.resetFleet();
    dravokShip?.reset();
    combatVfx?.reset();
    alienArmada?.reset();
    this.callbacks.onMusicCue?.('restore_ambient_bgm');
  }

  /**
   * Inspection helper to jump cleanly straight to the Yellow Bubble or Armada Emergence stage
   * without touching normal player progression.
   */
  public jumpToYellowBubbleForInspection(
    escortFleet: ArkEscortFleetRig | null,
    dravokShip: AlienDravokRig | null,
    alienArmada: AlienImperialArmadaRig | null,
  ) {
    this.dockTriggered = true;
    this.yellowTriggered = false;
    this.yellowInsideBubble = false;
    this.yellowHolding = false;
    this.yellowHoldTimer = 0;
    this.retreatTriggered = false;
    this.retreatInsideBubble = false;
    this.retreatHolding = false;
    this.retreatHoldTimer = 0;
    this.retreatDialogueFired = false;
    this.armadaActive = false;
    this.armadaEmergenceProgress = 0;
    this.enemyHp = 0;
    this.friendlyAliveCount = 0;
    this.phase = 'yellow_bubble_wait';
    this.phaseTimer = 0;
    escortFleet?.setBubbleVisible(false);
    escortFleet?.setCombatManeuverActive(false);
    for (let i = 0; i < ARK_ESCORT_SHIP_COUNT; i++) {
      this.destroyedFriendlies.add(i);
      escortFleet?.setFriendlyShipState(i, 'destroyed');
    }
    dravokShip?.setDyingProgress(1);
    alienArmada?.reset();
    alienArmada?.setYellowBubbleVisible(true);
    alienArmada?.setWormholeVisible(true);
    alienArmada?.preloadModels();
    this.callbacks.onMusicCue?.('preload_armada_theme');
  }

  /**
   * Called by App.tsx / SpaceEngine the instant a scripted encounter dialogue sequence finishes.
   * Advances the state machine deterministically with zero timers fighting user click/skip speed.
   */
  public notifyDialogueComplete(
    sequenceId: string,
    shipPos: THREE.Vector3,
    shipQuat: THREE.Quaternion,
    escortFleet: ArkEscortFleetRig | null,
    dravokShip: AlienDravokRig | null,
    alienArmada: AlienImperialArmadaRig | null = null,
  ) {
    if (sequenceId === 'encounter_dock_trigger' && this.phase === 'dock_dialogue') {
      this.phase = 'formation_align';
      this.phaseTimer = 0;
      this.alignStartPos.copy(shipPos);
      this.alignStartQuat.copy(shipQuat);
      escortFleet?.setBubbleVisible(false);
      return;
    }

    if (sequenceId === 'encounter_comms_1' && this.phase === 'comms_first') {
      this.phase = 'comms_pause';
      this.phaseTimer = 0;
      return;
    }

    if (sequenceId === 'encounter_comms_2' && this.phase === 'comms_second') {
      this.beginCombat(escortFleet, dravokShip);
      return;
    }

    if (sequenceId === 'encounter_ending' && this.phase === 'ending_dialogue') {
      // Spawn Yellow Spatial Bubble #1 at Dravok's fall site + reveal distant Dark Nebula & preload 6 alien GLBs + theme
      this.phase = 'yellow_bubble_wait';
      this.phaseTimer = 0;
      this.yellowTriggered = false;
      this.yellowHoldTimer = 0;
      alienArmada?.setYellowBubbleVisible(true);
      alienArmada?.setWormholeVisible(true);
      alienArmada?.preloadModels();
      this.callbacks.onMusicCue?.('preload_armada_theme');
      return;
    }

    if (sequenceId === 'encounter_wormhole_armada' && this.phase === 'wormhole_dialogue') {
      // Ship stays locked facing the distant Dark Nebula while the 68-ship Imperial Armada emerges slowly over 56s!
      this.phase = 'armada_emergence';
      this.phaseTimer = 0;
      this.armadaActive = true;
      this.armadaEmergenceProgress = 0;
      this.retreatDialogueFired = false;
      alienArmada?.setWormholeVisible(true);
      alienArmada?.setArmadaActive(true);
      alienArmada?.setEmergenceProgress(0);
      this.callbacks.onMusicCue?.('play_armada_theme');
      return;
    }

    if (sequenceId === 'encounter_retreat_order' && this.phase === 'retreat_dialogue') {
      // Unlock ship heading & controls immediately and spawn the Return Yellow Spatial Bubble near Ark Mothership!
      this.phase = 'retreat_bubble_wait';
      this.phaseTimer = 0;
      this.retreatTriggered = false;
      this.retreatHoldTimer = 0;
      alienArmada?.setReturnBubbleVisible(true);
    }
  }

  private beginCombat(escortFleet: ArkEscortFleetRig | null, dravokShip: AlienDravokRig | null) {
    this.phase = 'combat';
    this.phaseTimer = 0;
    this.enemyHp = ENEMY_MAX_HP;
    this.friendlyAliveCount = ARK_ESCORT_SHIP_COUNT;
    this.destroyedFriendlies.clear();
    this.dialogue15Fired = false;
    this.dialogue2Fired = false;
    this.lastEnemyWeapon = null;

    // Build randomized order of all 29 non-player sister ships (strictly excludes PLAYER_SHIP_ID)
    const indices: number[] = [];
    for (let i = 0; i < ARK_ESCORT_SHIP_COUNT; i++) {
      indices.push(i);
    }
    this.targetQueue = shuffleArray(indices);
    this.weaponBag = shuffleArray(ALL_ENEMY_WEAPONS);

    // Fire FIRST enemy strike immediately on combat start, then every 3.0s
    this.attackTimer = 0;
    this.friendlyFireTimer = 0.25;
    this.friendlyFireCursor = 0;

    // Launch the 24 ace dogfighters into high-speed 3D aerial maneuvers (while 5 fire-support ships hold station)
    escortFleet?.setCombatManeuverActive(true);

    // Lock Dravok strictly stationary at its combat coordinates
    dravokShip?.setStationaryCombatLock(true);
  }

  private drawNextEnemyWeapon(): EnemyWeaponType {
    if (this.weaponBag.length === 0) {
      this.weaponBag = shuffleArray(ALL_ENEMY_WEAPONS);
      // Avoid identical back-to-back weapon across bag boundary when possible
      if (this.weaponBag.length > 1 && this.weaponBag[0] === this.lastEnemyWeapon) {
        const swap = this.weaponBag[0];
        this.weaponBag[0] = this.weaponBag[1];
        this.weaponBag[1] = swap;
      }
    }
    const weapon = this.weaponBag.shift()!;
    this.lastEnemyWeapon = weapon;
    return weapon;
  }

  private confirmFriendlyDestroyed(
    shipIndex: number,
    escortFleet: ArkEscortFleetRig,
    dravokShip: AlienDravokRig | null,
  ) {
    // Hard idempotency guard: each of the 29 friendlies can only ever be destroyed ONCE
    if (this.destroyedFriendlies.has(shipIndex)) return;
    if (this.phase !== 'combat') return;

    this.destroyedFriendlies.add(shipIndex);
    escortFleet.setFriendlyShipState(shipIndex, 'destroyed');
    this.callbacks.onCombatSfx?.({ type: 'explosion', heavy: false });

    this.friendlyAliveCount = Math.max(0, ARK_ESCORT_SHIP_COUNT - this.destroyedFriendlies.size);
    const arkAliveCount = this.friendlyAliveCount + 1; // Includes Lu Mo

    // Fixed-ending HP synchronization: 1 segment lost per friendly destroyed; hits 0 when all 29 fall
    if (this.friendlyAliveCount === 0) {
      this.enemyHp = 0;
      this.phase = 'enemy_dying';
      this.phaseTimer = 0;
      this.dyingBlastTimer = 0;
      this.finalSupernovaFired = false;
      escortFleet.setCombatManeuverActive(false);
      dravokShip?.setStationaryCombatLock(false);
      return;
    }

    this.enemyHp = Math.max(1, arkAliveCount);

    // Trigger exact mid-battle Nian Zhou dialogue nodes strictly ONCE each
    if (arkAliveCount === 15 && !this.dialogue15Fired) {
      this.dialogue15Fired = true;
      this.callbacks.onStartDialogue('encounter_combat_15');
    } else if (arkAliveCount === 2 && !this.dialogue2Fired) {
      this.dialogue2Fired = true;
      this.callbacks.onStartDialogue('encounter_combat_2');
    }
  }

  private launchEnemyAttack(
    escortFleet: ArkEscortFleetRig,
    dravokShip: AlienDravokRig,
    combatVfx: CombatVfxRig,
  ) {
    // Select next alive, non-targeted friendly from the 29 sister ships (never Lu Mo!)
    let targetIndex = -1;
    while (this.targetQueue.length > 0) {
      const candidate = this.targetQueue.shift()!;
      if (
        !this.destroyedFriendlies.has(candidate) &&
        escortFleet.getFriendlyShipState(candidate) === 'alive'
      ) {
        targetIndex = candidate;
        break;
      }
    }
    if (targetIndex < 0) {
      const remaining = escortFleet.getAliveFriendlyIndices();
      if (remaining.length === 0) return;
      targetIndex = remaining[0];
    }

    escortFleet.setFriendlyShipState(targetIndex, 'targeted');
    const weapon = this.drawNextEnemyWeapon();
    this.callbacks.onCombatSfx?.({ type: 'enemy_weapon', weapon });

    const prowGetter = () => dravokShip.getProwEmitterPosition(this._prowPos);
    const targetGetter = () => escortFleet.getFriendlyWorldPosition(targetIndex, this._slotPos);
    const onKill = () => this.confirmFriendlyDestroyed(targetIndex, escortFleet, dravokShip);

    if (weapon === 'purple_laser') {
      combatVfx.spawnEnemyPurpleLaser(prowGetter, targetGetter, onKill);
    } else if (weapon === 'enemy_missile') {
      const launchOrigin = dravokShip.getProwEmitterPosition(new THREE.Vector3());
      combatVfx.spawnEnemyMissile(launchOrigin, targetGetter, onKill);
    } else if (weapon === 'purple_lightning') {
      combatVfx.spawnEnemyPurpleLightning(
        prowGetter,
        targetGetter,
        () => {
          if (!this.destroyedFriendlies.has(targetIndex)) {
            escortFleet.setFriendlyShipState(targetIndex, 'trapped_lightning');
          }
        },
        onKill,
      );
    } else {
      combatVfx.spawnEnemyMicroBlackHole(
        targetGetter,
        (bhPos, pullProgress) => {
          if (!this.destroyedFriendlies.has(targetIndex)) {
            escortFleet.setFriendlyShipState(targetIndex, 'pulled_blackhole', bhPos, pullProgress);
          }
        },
        onKill,
      );
    }
  }

  /**
   * Player Weapon 1: Red Laser (requires aiming at Dravok).
   * STRICT RULE: Visual & audio effect ONLY — NEVER reduces enemyHp!
   */
  public firePlayerRedLaser(
    shipPos: THREE.Vector3,
    shipQuat: THREE.Quaternion,
    dravokShip: AlienDravokRig | null,
    combatVfx: CombatVfxRig | null,
  ): boolean {
    if (this.phase !== 'combat' || !dravokShip || !combatVfx) return false;
    if (!this.enemyAimed || this.redLaserCooldown > 0) return false;

    this.redLaserCooldown = RED_LASER_COOLDOWN_SEC;

    // Exact bow hardpoints on Lu Mo's Ark Sub-Ship (ark_subship.glb bow at -Z = -8.8)
    this._emitterLeft.set(-1.35, -0.25, -8.8).applyQuaternion(shipQuat).add(shipPos);
    this._emitterRight.set(1.35, -0.25, -8.8).applyQuaternion(shipQuat).add(shipPos);

    // Hit point on Dravok's facing armor surface with subtle impact scatter
    dravokShip.getWorldPosition(this._enemyPos);
    this._toEnemy.subVectors(shipPos, this._enemyPos).normalize();
    this._hitPoint
      .copy(this._enemyPos)
      .addScaledVector(this._toEnemy, 44)
      .add(
        this._blastOffset.set(
          (Math.random() - 0.5) * 26,
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 26,
        ),
      );

    combatVfx.spawnPlayerRedLaser(this._emitterLeft, this._emitterRight, this._hitPoint);
    dravokShip.triggerHitFlash();
    this.callbacks.onCombatSfx?.({ type: 'red_laser' });
    return true;
  }

  /**
   * Player Weapon 2: Auto-Homing Missiles (auto-locks Dravok whenever in combat).
   * STRICT RULE: Visual & audio effect ONLY — NEVER reduces enemyHp!
   */
  public firePlayerMissile(
    shipPos: THREE.Vector3,
    shipQuat: THREE.Quaternion,
    shipForward: THREE.Vector3,
    dravokShip: AlienDravokRig | null,
    combatVfx: CombatVfxRig | null,
  ): boolean {
    if (this.phase !== 'combat' || !dravokShip || !combatVfx) return false;
    if (this.missileCooldown > 0) return false;

    this.missileCooldown = PLAYER_MISSILE_COOLDOWN_SEC;

    const leftOrigin = new THREE.Vector3(-2.2, -0.45, -2.0).applyQuaternion(shipQuat).add(shipPos);
    const rightOrigin = new THREE.Vector3(2.2, -0.45, -2.0).applyQuaternion(shipQuat).add(shipPos);
    const dirCopy = shipForward.clone().normalize();
    const targetGetter = () => dravokShip.getWorldPosition(this._enemyPos);

    const onVisualImpact = () => {
      dravokShip.triggerHitFlash();
      this.callbacks.onCombatSfx?.({ type: 'explosion', heavy: false });
    };

    combatVfx.spawnPlayerMissile(leftOrigin, dirCopy, -1, targetGetter, onVisualImpact);
    combatVfx.spawnPlayerMissile(rightOrigin, dirCopy, 1, targetGetter, onVisualImpact);
    this.callbacks.onCombatSfx?.({ type: 'missile_launch' });
    return true;
  }

  public update(
    dt: number,
    realm: UniverseRealm,
    shipPos: THREE.Vector3,
    shipQuat: THREE.Quaternion,
    shipForward: THREE.Vector3,
    shipSpeed: number,
    flightLocked: boolean,
    escortFleet: ArkEscortFleetRig | null,
    dravokShip: AlienDravokRig | null,
    combatVfx: CombatVfxRig | null,
    alienArmada: AlienImperialArmadaRig | null = null,
  ): { status: EncounterStatus; autopilot: AutopilotPose } {
    this._autopilotResult.active = false;

    if (this.redLaserCooldown > 0) {
      this.redLaserCooldown = Math.max(0, this.redLaserCooldown - dt);
    }
    if (this.missileCooldown > 0) {
      this.missileCooldown = Math.max(0, this.missileCooldown - dt);
    }

    if (realm !== 'destination' || !escortFleet || !dravokShip) {
      this.dockInsideBubble = false;
      this.dockHolding = false;
      this.yellowInsideBubble = false;
      this.yellowHolding = false;
      this.retreatInsideBubble = false;
      this.retreatHolding = false;
      this.enemyAimed = false;
      return { status: this.buildStatus(), autopilot: this._autopilotResult };
    }

    dravokShip.getWorldPosition(this._enemyPos);
    this.enemyDistance = shipPos.distanceTo(this._enemyPos);
    const yellowCenter = alienArmada
      ? alienArmada.yellowBubblePosition
      : UNIVERSE_CONFIG.dravokDestroyer.position;
    this.yellowBubbleDistance = shipPos.distanceTo(yellowCenter);
    const returnCenter = alienArmada
      ? alienArmada.returnBubblePosition
      : UNIVERSE_CONFIG.mothershipReturnBubble.position;
    this.retreatBubbleDistance = shipPos.distanceTo(returnCenter);

    // -------------------------------------------------------------------------
    // PHASE 1: BLUE SPATIAL BUBBLE DOCKING HOLD DETECTION
    // -------------------------------------------------------------------------
    if (this.phase === 'idle') {
      const distBubble = shipPos.distanceTo(escortFleet.dockingSlotPosition);
      this.dockInsideBubble = distBubble <= escortFleet.dockingBubbleRadius;

      if (!this.dockTriggered && this.dockInsideBubble && !flightLocked && Math.abs(shipSpeed) <= DOCK_HOLD_SPEED_MAX) {
        this.dockHolding = true;
        this.dockHoldTimer += dt;
        if (this.dockHoldTimer >= DOCK_HOLD_DURATION_SEC) {
          this.dockTriggered = true;
          this.dockHolding = false;
          this.dockHoldTimer = DOCK_HOLD_DURATION_SEC;
          this.phase = 'dock_dialogue';
          this.phaseTimer = 0;
          this.callbacks.onStartDialogue('encounter_dock_trigger');
        }
      } else {
        this.dockHolding = false;
        this.dockHoldTimer = 0;
      }
    } else {
      this.dockInsideBubble = false;
      this.dockHolding = false;
    }

    // -------------------------------------------------------------------------
    // PHASE 2: AUTOPILOT ALIGNMENT INTO 30-SHIP FORMATION
    // -------------------------------------------------------------------------
    if (this.phase === 'formation_align') {
      this.phaseTimer += dt;
      const u = Math.min(1, this.phaseTimer / ALIGN_DURATION_SEC);
      const smooth = u * u * (3 - 2 * u);

      escortFleet.getPlayerSlotWorldPosition(0, this._slotPos);
      this.autopilotPos.lerpVectors(this.alignStartPos, this._slotPos, smooth);
      this.autopilotQuat.copy(this.alignStartQuat).slerp(escortFleet.fleetQuaternion, smooth);
      this.autopilotSpeed = 24 * Math.sin(u * Math.PI);
      this.autopilotThrottle = 0.24 + 0.16 * Math.sin(u * Math.PI);

      this._autopilotResult.active = true;
      this._autopilotResult.speed = this.autopilotSpeed;
      this._autopilotResult.throttle = this.autopilotThrottle;

      if (u >= 1) {
        this.phase = 'formation_march';
        this.phaseTimer = 0;
      }
    }

    // -------------------------------------------------------------------------
    // PHASE 3: SYNCHRONIZED 30-SHIP VANGUARD FORMATION MARCH & COLLECTIVE HALT
    // -------------------------------------------------------------------------
    else if (this.phase === 'formation_march') {
      this.phaseTimer += dt;
      const u = Math.min(1, this.phaseTimer / MARCH_DURATION_SEC);
      // Smooth S-curve position & exact analytical derivative speed: zero start, brisk cruise, zero halt
      const s = u * u * (3 - 2 * u);
      const dsDu = 6 * u * (1 - u); // peak 1.5 at u = 0.5
      const advance = s * MARCH_ADVANCE_DISTANCE;
      const speedVal = (dsDu * MARCH_ADVANCE_DISTANCE) / MARCH_DURATION_SEC;
      const thrustRatio = THREE.MathUtils.clamp(dsDu / 1.5, 0, 1);

      escortFleet.setFormationAdvance(advance, thrustRatio);
      escortFleet.getPlayerSlotWorldPosition(advance, this.autopilotPos);
      this.autopilotQuat.copy(escortFleet.fleetQuaternion);
      this.autopilotSpeed = speedVal;
      this.autopilotThrottle = THREE.MathUtils.lerp(0.16, 0.88, thrustRatio);

      this._autopilotResult.active = true;
      this._autopilotResult.speed = this.autopilotSpeed;
      this._autopilotResult.throttle = this.autopilotThrottle;

      if (u >= 1) {
        escortFleet.setFormationAdvance(MARCH_ADVANCE_DISTANCE, 0);
        this.phase = 'comms_first';
        this.phaseTimer = 0;
        this.callbacks.onStartDialogue('encounter_comms_1');
      }
    }

    // -------------------------------------------------------------------------
    // PHASE 4: HAILING COMMS AT COLLECTIVE BATTLE STANDOFF
    // -------------------------------------------------------------------------
    else if (
      this.phase === 'comms_first' ||
      this.phase === 'comms_pause' ||
      this.phase === 'comms_second'
    ) {
      escortFleet.setFormationAdvance(MARCH_ADVANCE_DISTANCE, 0);
      escortFleet.getPlayerSlotWorldPosition(MARCH_ADVANCE_DISTANCE, this.autopilotPos);
      this.autopilotQuat.copy(escortFleet.fleetQuaternion);
      this.autopilotSpeed = 0;
      this.autopilotThrottle = 0.14;

      this._autopilotResult.active = true;
      this._autopilotResult.speed = 0;
      this._autopilotResult.throttle = 0.14;

      if (this.phase === 'comms_pause') {
        this.phaseTimer += dt;
        if (this.phaseTimer >= COMMS_PAUSE_DURATION_SEC) {
          this.phase = 'comms_second';
          this.phaseTimer = 0;
          this.callbacks.onStartDialogue('encounter_comms_2');
        }
      }
    }

    // -------------------------------------------------------------------------
    // PHASE 5: SCRIPTED 30 vs 1 SPACE COMBAT (PLAYER FREE FLIGHT + 3s ENEMY CADENCE)
    // -------------------------------------------------------------------------
    else if (this.phase === 'combat') {
      // Evaluate whether Lu Mo's bow reticle is aimed at Dravok Destroyer
      this._toEnemy.subVectors(this._enemyPos, shipPos);
      const dist = Math.max(0.001, this._toEnemy.length());
      this._toEnemy.divideScalar(dist);
      const forwardDot = shipForward.dot(this._toEnemy);
      const lateralMiss = dist * Math.sqrt(Math.max(0, 1 - forwardDot * forwardDot));
      this.enemyAimed = forwardDot > 0.965 || (forwardDot > 0.85 && lateralMiss <= 95);

      // Periodic 3.0-second enemy attack cadence (strictly 1 alive sister ship per strike)
      if (this.friendlyAliveCount > 0 && combatVfx) {
        this.attackTimer -= dt;
        if (this.attackTimer <= 0) {
          const aliveNow = escortFleet.getAliveFriendlyIndices();
          if (aliveNow.length > 0) {
            this.launchEnemyAttack(escortFleet, dravokShip, combatVfx);
            this.attackTimer = ENEMY_ATTACK_INTERVAL_SEC;
          } else {
            // Wait briefly for in-flight final kill projectile to resolve
            this.attackTimer = 0.25;
          }
        }

        // Choreographed friendly blue laser & missile volleys (stationary fire-support + strafing dogfighters)
        // Strictly visual-only — NEVER reduces enemyHp!
        this.friendlyFireTimer -= dt;
        if (this.friendlyFireTimer <= 0) {
          this.friendlyFireTimer = this.friendlyAliveCount > 10 ? 0.26 : 0.44;
          this.fireFriendlyVolley(escortFleet, dravokShip, combatVfx);
        }
      }
    }

    // -------------------------------------------------------------------------
    // PHASE 6: DRAVOK DESTRUCTION & SPIRAL CRASH INTO DEEP SPACE
    // -------------------------------------------------------------------------
    else if (this.phase === 'enemy_dying') {
      this.enemyAimed = false;
      this.phaseTimer += dt;
      const progress = Math.min(1, this.phaseTimer / ENEMY_DYING_DURATION_SEC);
      dravokShip.setDyingProgress(progress);

      if (combatVfx && progress < 0.94) {
        this.dyingBlastTimer -= dt;
        if (this.dyingBlastTimer <= 0) {
          this.dyingBlastTimer = 0.36;
          dravokShip.getWorldPosition(this._enemyPos);
          this._blastOffset.set(
            (Math.random() - 0.5) * 76,
            (Math.random() - 0.5) * 32,
            (Math.random() - 0.5) * 86,
          );
          const blastPos = this._enemyPos.clone().add(this._blastOffset);
          combatVfx.spawnExplosion(
            blastPos,
            1.55 + Math.random() * 1.15,
            Math.random() > 0.4 ? 'orange_fire' : 'purple_plasma',
          );
          this.callbacks.onCombatSfx?.({ type: 'explosion', heavy: false });
        }
      }

      if (combatVfx && !this.finalSupernovaFired && progress >= 0.93) {
        this.finalSupernovaFired = true;
        dravokShip.getWorldPosition(this._enemyPos);
        combatVfx.spawnExplosion(this._enemyPos.clone(), 4.3, 'supernova');
        this.callbacks.onCombatSfx?.({ type: 'explosion', heavy: true });
      }

      if (progress >= 1 && !this.endingDialogueFired) {
        this.endingDialogueFired = true;
        this.phase = 'ending_dialogue';
        this.phaseTimer = 0;
        alienArmada?.preloadModels();
        this.callbacks.onStartDialogue('encounter_ending');
      }
    }

    // -------------------------------------------------------------------------
    // PHASE 7: YELLOW SPATIAL BUBBLE AT DRAVOK FALL SITE — HOLD DETECTION
    // -------------------------------------------------------------------------
    else if (this.phase === 'yellow_bubble_wait') {
      this.enemyAimed = false;
      const bubbleRadius = alienArmada ? alienArmada.yellowBubbleRadius : YELLOW_BUBBLE_RADIUS;
      this.yellowInsideBubble = this.yellowBubbleDistance <= bubbleRadius;

      if (
        !this.yellowTriggered &&
        this.yellowInsideBubble &&
        !flightLocked &&
        Math.abs(shipSpeed) <= DOCK_HOLD_SPEED_MAX
      ) {
        this.yellowHolding = true;
        this.yellowHoldTimer += dt;
        if (this.yellowHoldTimer >= YELLOW_HOLD_DURATION_SEC) {
          this.yellowTriggered = true;
          this.yellowHolding = false;
          this.yellowHoldTimer = YELLOW_HOLD_DURATION_SEC;
          this.phase = 'wormhole_align';
          this.phaseTimer = 0;
          this.alignStartPos.copy(shipPos);
          this.alignStartQuat.copy(shipQuat);
          alienArmada?.setYellowBubbleVisible(false);
          alienArmada?.preloadModels();
          // Smoothly fade out existing ambient BGM while Lu Mo's ship rotates toward the distant Dark Nebula
          this.callbacks.onMusicCue?.('fade_out_bgm');
        }
      } else {
        this.yellowHolding = false;
        this.yellowHoldTimer = 0;
      }
    }

    // -------------------------------------------------------------------------
    // PHASE 8: AUTOPILOT ALIGNMENT DIRECTLY TOWARD THE REALM B WORMHOLE
    // -------------------------------------------------------------------------
    else if (this.phase === 'wormhole_align') {
      this.enemyAimed = false;
      this.yellowInsideBubble = false;
      this.yellowHolding = false;
      this.phaseTimer += dt;
      const u = Math.min(1, this.phaseTimer / WORMHOLE_ALIGN_DURATION_SEC);
      const smooth = u * u * (3 - 2 * u);

      const targetQuat = alienArmada ? alienArmada.wormholeAlignQuaternion : escortFleet.fleetQuaternion;
      this.autopilotPos.lerpVectors(this.alignStartPos, yellowCenter, smooth);
      this.autopilotQuat.copy(this.alignStartQuat).slerp(targetQuat, smooth);
      this.autopilotSpeed = 12 * Math.sin(u * Math.PI);
      this.autopilotThrottle = 0.18 + 0.10 * Math.sin(u * Math.PI);

      this._autopilotResult.active = true;
      this._autopilotResult.speed = this.autopilotSpeed;
      this._autopilotResult.throttle = this.autopilotThrottle;

      if (u >= 1) {
        this.phase = 'wormhole_dialogue';
        this.phaseTimer = 0;
        this.callbacks.onStartDialogue('encounter_wormhole_armada');
      }
    }

    // -------------------------------------------------------------------------
    // PHASE 9: FACING THE WORMHOLE — NIAN ZHOU & LU MO DIALOGUE
    // -------------------------------------------------------------------------
    else if (this.phase === 'wormhole_dialogue') {
      this.enemyAimed = false;
      this.yellowInsideBubble = false;
      this.yellowHolding = false;
      const targetQuat = alienArmada ? alienArmada.wormholeAlignQuaternion : escortFleet.fleetQuaternion;
      this.autopilotPos.copy(yellowCenter);
      this.autopilotQuat.copy(targetQuat);
      this.autopilotSpeed = 0;
      this.autopilotThrottle = 0.14;

      this._autopilotResult.active = true;
      this._autopilotResult.speed = 0;
      this._autopilotResult.throttle = 0.14;
    }

    // -------------------------------------------------------------------------
    // PHASE 10: 34-SHIP ALIEN IMPERIAL ARMADA EMERGING FROM NEARBY WORMHOLE
    // (Ship heading remains locked facing the Wormhole until formation completes!)
    // -------------------------------------------------------------------------
    else if (this.phase === 'armada_emergence') {
      this.enemyAimed = false;
      this.yellowInsideBubble = false;
      this.yellowHolding = false;
      this.retreatInsideBubble = false;
      this.retreatHolding = false;
      this.armadaActive = true;
      this.phaseTimer += dt;
      this.armadaEmergenceProgress = Math.min(1, this.phaseTimer / ARMADA_EMERGENCE_DURATION_SEC);

      const targetQuat = alienArmada ? alienArmada.wormholeAlignQuaternion : escortFleet.fleetQuaternion;
      this.autopilotPos.copy(yellowCenter);
      this.autopilotQuat.copy(targetQuat);
      this.autopilotSpeed = 0;
      this.autopilotThrottle = 0.14;
      this._autopilotResult.active = true;
      this._autopilotResult.speed = 0;
      this._autopilotResult.throttle = 0.14;

      alienArmada?.setWormholeVisible(true);
      alienArmada?.setArmadaActive(true);
      alienArmada?.setEmergenceProgress(this.armadaEmergenceProgress);

      if (this.armadaEmergenceProgress >= 1 && !this.retreatDialogueFired) {
        this.retreatDialogueFired = true;
        this.phase = 'retreat_dialogue';
        this.phaseTimer = 0;
        this.callbacks.onStartDialogue('encounter_retreat_order');
      }
    }

    // -------------------------------------------------------------------------
    // PHASE 11: ENEMY FORMATION COMPLETE — RETREAT ORDER DIALOGUE (LOCKED FACING ARMADA)
    // -------------------------------------------------------------------------
    else if (this.phase === 'retreat_dialogue') {
      this.enemyAimed = false;
      this.yellowInsideBubble = false;
      this.yellowHolding = false;
      this.retreatInsideBubble = false;
      this.retreatHolding = false;

      const targetQuat = alienArmada ? alienArmada.wormholeAlignQuaternion : escortFleet.fleetQuaternion;
      this.autopilotPos.copy(yellowCenter);
      this.autopilotQuat.copy(targetQuat);
      this.autopilotSpeed = 0;
      this.autopilotThrottle = 0.14;
      this._autopilotResult.active = true;
      this._autopilotResult.speed = 0;
      this._autopilotResult.throttle = 0.14;

      alienArmada?.setArmadaActive(true);
      alienArmada?.setEmergenceProgress(1);
    }

    // -------------------------------------------------------------------------
    // PHASE 12: FREE FLIGHT UNLOCKED — RETREAT TO ARK MOTHERSHIP YELLOW BUBBLE
    // -------------------------------------------------------------------------
    else if (this.phase === 'retreat_bubble_wait') {
      this.enemyAimed = false;
      this.yellowInsideBubble = false;
      this.yellowHolding = false;
      alienArmada?.setArmadaActive(true);
      alienArmada?.setEmergenceProgress(1);
      alienArmada?.setReturnBubbleVisible(true);

      const retRadius = alienArmada ? alienArmada.returnBubbleRadius : RETURN_BUBBLE_RADIUS;
      this.retreatInsideBubble = this.retreatBubbleDistance <= retRadius;

      if (
        !this.retreatTriggered &&
        this.retreatInsideBubble &&
        !flightLocked &&
        Math.abs(shipSpeed) <= DOCK_HOLD_SPEED_MAX
      ) {
        this.retreatHolding = true;
        this.retreatHoldTimer += dt;
        if (this.retreatHoldTimer >= YELLOW_HOLD_DURATION_SEC) {
          this.retreatTriggered = true;
          this.retreatHolding = false;
          this.retreatHoldTimer = YELLOW_HOLD_DURATION_SEC;
          this.phase = 'demo_ending';
          this.phaseTimer = 0;
          this.autopilotPos.copy(shipPos);
          this.autopilotQuat.copy(shipQuat);
          alienArmada?.setReturnBubbleVisible(false);
          this.callbacks.onMusicCue?.('fade_out_armada_theme');
        }
      } else {
        this.retreatHolding = false;
        this.retreatHoldTimer = 0;
      }
    }

    // -------------------------------------------------------------------------
    // PHASE 13: DEMO ENDING — DOCKED AT ARK MOTHERSHIP ("感谢试玩")
    // -------------------------------------------------------------------------
    else if (this.phase === 'demo_ending') {
      this.enemyAimed = false;
      this.yellowInsideBubble = false;
      this.yellowHolding = false;
      this.retreatInsideBubble = false;
      this.retreatHolding = false;
      this.autopilotSpeed = 0;
      this.autopilotThrottle = 0.08;
      this._autopilotResult.active = true;
      this._autopilotResult.speed = 0;
      this._autopilotResult.throttle = 0.08;
      alienArmada?.setArmadaActive(true);
      alienArmada?.setEmergenceProgress(1);
    } else {
      this.enemyAimed = false;
      this.yellowInsideBubble = false;
      this.yellowHolding = false;
      this.retreatInsideBubble = false;
      this.retreatHolding = false;
      if (this.phase === 'completed' && this.armadaActive) {
        alienArmada?.setArmadaActive(true);
        alienArmada?.setEmergenceProgress(1);
      }
    }

    return { status: this.buildStatus(), autopilot: this._autopilotResult };
  }

  /**
   * Choreographs visual-only friendly Ark fleet fire:
   * - The 5 stationary fire-support ships steadily fire blue twin lasers and homing missiles.
   * - The 24 maneuvering dogfighters snap off blue laser bursts & flank missiles whenever
   *   their high-G strafing run swings across Dravok's hull.
   * NEVER reduces enemyHp (strictly preserves fixed-ending rule).
   */
  private fireFriendlyVolley(
    escortFleet: ArkEscortFleetRig,
    dravokShip: AlienDravokRig,
    combatVfx: CombatVfxRig,
  ) {
    const alive = escortFleet.getAliveFriendlyIndices();
    if (alive.length === 0) return;

    dravokShip.getWorldPosition(this._enemyPos);

    // Pick 1–2 shooters per volley favoring stationary fire-support ships & forward-facing dogfighters
    const shotsThisTick = alive.length >= 12 ? 2 : 1;
    for (let s = 0; s < shotsThisTick; s++) {
      let chosenIdx = -1;
      for (let attempt = 0; attempt < alive.length; attempt++) {
        const idx = alive[(this.friendlyFireCursor + attempt) % alive.length];
        if (!escortFleet.getFriendlyPose(idx, this._allyPos, this._allyQuat, this._allyFwd)) {
          continue;
        }
        const role = escortFleet.getFriendlyCombatRole(idx);
        this._allyToEnemy.subVectors(this._enemyPos, this._allyPos).normalize();
        const aimDot = this._allyFwd.dot(this._allyToEnemy);
        if (role === 'fire_support' || aimDot > 0.28) {
          chosenIdx = idx;
          this.friendlyFireCursor = (this.friendlyFireCursor + attempt + 1) % alive.length;
          break;
        }
      }

      if (chosenIdx < 0) continue;
      if (!escortFleet.getFriendlyPose(chosenIdx, this._allyPos, this._allyQuat, this._allyFwd)) {
        continue;
      }

      const role = escortFleet.getFriendlyCombatRole(chosenIdx);
      const fireMissile = role === 'fire_support' ? Math.random() < 0.34 : Math.random() < 0.22;

      if (fireMissile) {
        const sideSign = Math.random() > 0.5 ? 1 : -1;
        const origin = new THREE.Vector3(sideSign * 2.1, -0.45, -2.0)
          .applyQuaternion(this._allyQuat)
          .add(this._allyPos);
        const dirCopy = this._allyFwd.clone();
        combatVfx.spawnFriendlyMissile(
          origin,
          dirCopy,
          sideSign,
          () => dravokShip.getWorldPosition(this._enemyPos),
          () => dravokShip.triggerHitFlash(),
        );
        if (s === 0) {
          this.callbacks.onCombatSfx?.({ type: 'friendly_missile' });
        }
      } else {
        this._emitterLeft.set(-1.35, -0.25, -8.8).applyQuaternion(this._allyQuat).add(this._allyPos);
        this._emitterRight.set(1.35, -0.25, -8.8).applyQuaternion(this._allyQuat).add(this._allyPos);
        this._toEnemy.subVectors(this._allyPos, this._enemyPos).normalize();
        if (s === 0) {
          this.callbacks.onCombatSfx?.({ type: 'friendly_laser' });
        }
        this._hitPoint
          .copy(this._enemyPos)
          .addScaledVector(this._toEnemy, 45)
          .add(
            this._blastOffset.set(
              (Math.random() - 0.5) * 44,
              (Math.random() - 0.5) * 20,
              (Math.random() - 0.5) * 44,
            ),
          );
        combatVfx.spawnFriendlyBlueLaser(this._emitterLeft, this._emitterRight, this._hitPoint);
        dravokShip.triggerHitFlash();
      }
    }
  }

  public buildStatus(): EncounterStatus {
    return {
      phase: this.phase,
      dockInsideBubble: this.dockInsideBubble,
      dockHolding: this.dockHolding,
      dockHoldProgress: this.dockTriggered
        ? 1
        : THREE.MathUtils.clamp(this.dockHoldTimer / DOCK_HOLD_DURATION_SEC, 0, 1),
      yellowBubbleActive: this.phase === 'yellow_bubble_wait',
      yellowInsideBubble: this.yellowInsideBubble,
      yellowHolding: this.yellowHolding,
      yellowHoldProgress: this.yellowTriggered
        ? 1
        : THREE.MathUtils.clamp(this.yellowHoldTimer / YELLOW_HOLD_DURATION_SEC, 0, 1),
      yellowBubbleDistance: Math.round(this.yellowBubbleDistance),
      retreatBubbleActive: this.phase === 'retreat_bubble_wait',
      retreatInsideBubble: this.retreatInsideBubble,
      retreatHolding: this.retreatHolding,
      retreatHoldProgress: this.retreatTriggered
        ? 1
        : THREE.MathUtils.clamp(this.retreatHoldTimer / YELLOW_HOLD_DURATION_SEC, 0, 1),
      retreatBubbleDistance: Math.round(this.retreatBubbleDistance),
      demoCompleted: this.phase === 'demo_ending',
      armadaActive: this.armadaActive,
      armadaEmergenceProgress: this.armadaEmergenceProgress,
      armadaShipCount: ALIEN_ARMADA_TOTAL_SHIPS,
      autopilotActive: this.isAutopilotActive(),
      combatActive: this.phase === 'combat',
      enemyHp: this.enemyHp,
      enemyMaxHp: ENEMY_MAX_HP,
      arkAliveCount: Math.min(TOTAL_ARK_SHIPS, this.friendlyAliveCount + 1),
      friendlyAliveCount: this.friendlyAliveCount,
      enemyAimed: this.enemyAimed,
      enemyLockable: this.phase === 'combat',
      redLaserCooldownRatio: THREE.MathUtils.clamp(
        this.redLaserCooldown / RED_LASER_COOLDOWN_SEC,
        0,
        1,
      ),
      missileCooldownRatio: THREE.MathUtils.clamp(
        this.missileCooldown / PLAYER_MISSILE_COOLDOWN_SEC,
        0,
        1,
      ),
      enemyDistance: Math.round(this.enemyDistance),
      lastEnemyWeapon: this.lastEnemyWeapon,
    };
  }
}
