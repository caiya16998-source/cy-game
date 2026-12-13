export type GameMode = 'menu' | 'free';

export type QualityLevel = 'high' | 'medium' | 'low';

/**
 * Two independent spatial realms separated by the Black Hole spacetime wormhole transit:
 * - 'origin': Pre-portal universe (Earth, Asteroid Belt + Red Anomaly, Entry Black Hole)
 * - 'transit': Pure unstable Spacetime Warp & Cosmic Lightning Storm wormhole tunnel
 * - 'destination': Post-portal universe (Exit Black Hole, Distant Deep-Space Celestials, Ark Mothership + 29 Sister Ships + Reserved Docking Bubble + Distant Dravok Obsidian Destroyer)
 */
export type UniverseRealm = 'origin' | 'transit' | 'destination';

export type SectorId =
  | 'earth'
  | 'asteroids'
  | 'blackhole'
  | 'spacetime'
  | 'deep_cosmos'
  | 'mothership';

export interface SectorInfo {
  id: SectorId;
  nameZh: string;
  nameEn: string;
}

export type RouteWaypointId =
  | 'earth_departure'
  | 'asteroid_entry'
  | 'asteroid_exit'
  | 'blackhole_approach'
  | 'blackhole_portal'
  | 'spacetime_storm'
  | 'deep_cosmos'
  | 'ark_mothership';

export interface RedAnomalyStatus {
  inside: boolean;
  holding: boolean;
  /** 0..1 progress while decelerated & hovering inside the red spherical zone */
  holdProgress: number;
  triggered: boolean;
}

export interface NavigationStatus {
  realm: UniverseRealm;
  waypointId: RouteWaypointId;
  waypointNameZh: string;
  waypointIndex: number;
  totalWaypoints: number;
  distanceToWaypoint: number;
  /** Normalized ship-space direction offset for subtle HUD compass guidance */
  bearingDeltaDeg: number;
  pitchDeltaDeg: number;
  offCourse: boolean;
  wrongDirectionWarningActive: boolean;
  routeCompleted: boolean;
  spacetimeIntensity: number;
}

export type EncounterPhase =
  | 'idle'
  | 'dock_dialogue'
  | 'formation_align'
  | 'formation_march'
  | 'comms_first'
  | 'comms_pause'
  | 'comms_second'
  | 'combat'
  | 'enemy_dying'
  | 'ending_dialogue'
  | 'yellow_bubble_wait'
  | 'wormhole_align'
  | 'wormhole_dialogue'
  | 'armada_emergence'
  | 'retreat_dialogue'
  | 'retreat_bubble_wait'
  | 'demo_ending'
  | 'completed';

export type EnemyWeaponType =
  | 'purple_laser'
  | 'enemy_missile'
  | 'purple_lightning'
  | 'micro_blackhole';

export interface EncounterStatus {
  phase: EncounterPhase;
  dockInsideBubble: boolean;
  dockHolding: boolean;
  /** 0..1 hold progress while parked inside the Blue Spatial Bubble */
  dockHoldProgress: number;
  /** Post-Dravok Yellow Spatial Bubble state */
  yellowBubbleActive: boolean;
  yellowInsideBubble: boolean;
  yellowHolding: boolean;
  yellowHoldProgress: number;
  yellowBubbleDistance: number;
  /** Final retreat Yellow Spatial Bubble near Ark Mothership */
  retreatBubbleActive: boolean;
  retreatInsideBubble: boolean;
  retreatHolding: boolean;
  retreatHoldProgress: number;
  retreatBubbleDistance: number;
  /** True once parked in the final mothership yellow bubble -> displays 感谢试玩 */
  demoCompleted: boolean;
  /** 34-ship Alien Imperial Armada emergence state */
  armadaActive: boolean;
  armadaEmergenceProgress: number;
  armadaShipCount: number;
  autopilotActive: boolean;
  combatActive: boolean;
  /** 0..30 discrete health segments driven strictly by friendly ship losses */
  enemyHp: number;
  enemyMaxHp: number;
  /** Total surviving Ark sub-ships INCLUDING Lu Mo (30 down to 1) */
  arkAliveCount: number;
  /** Surviving friendly sister ships EXCLUDING Lu Mo (29 down to 0) */
  friendlyAliveCount: number;
  /** Whether Lu Mo's bow reticle is currently aimed at the Dravok Destroyer */
  enemyAimed: boolean;
  /** Whether enemy Dravok is present in combat for auto-lock missiles */
  enemyLockable: boolean;
  redLaserCooldownRatio: number;
  missileCooldownRatio: number;
  enemyDistance: number;
  lastEnemyWeapon: EnemyWeaponType | null;
}

export interface FlightTelemetry {
  speed: number;
  throttle: number;
  boosting: boolean;
  braking: boolean;
  headingDeg: number;
  pitchDeg: number;
  rollDeg: number;
  sector: SectorInfo;
  distanceToMothership: number;
  navigation: NavigationStatus;
  redAnomaly: RedAnomalyStatus;
  encounter: EncounterStatus;
  /** 0..1 brief white-blue spacetime transition flash when entering/exiting the Black Hole wormhole */
  portalFlash: number;
  fps: number;
}

export interface ControlState {
  throttleUp: boolean;
  throttleDown: boolean;
  yawLeft: boolean;
  yawRight: boolean;
  pitchUp: boolean;
  pitchDown: boolean;
  rollLeft: boolean;
  rollRight: boolean;
  boost: boolean;
  brake: boolean;
  // Continuous virtual joystick axes (-1 to 1)
  joyX: number;
  joyY: number;
}

export const SECTORS: Record<SectorId, SectorInfo> = {
  earth: {
    id: 'earth',
    nameZh: '地球近地空域',
    nameEn: 'TERRAN DEPARTURE SECTOR',
  },
  asteroids: {
    id: 'asteroids',
    nameZh: '深空陨石带',
    nameEn: 'DEEP ASTEROID OCEAN',
  },
  blackhole: {
    id: 'blackhole',
    nameZh: '黑洞引力视界',
    nameEn: 'EVENT HORIZON SINGULARITY',
  },
  spacetime: {
    id: 'spacetime',
    nameZh: '时空穿梭雷暴区',
    nameEn: 'SPACETIME STORM CORRIDOR',
  },
  deep_cosmos: {
    id: 'deep_cosmos',
    nameZh: '彼岸深空星域',
    nameEn: 'FAR-SIDE DEEP COSMOS',
  },
  mothership: {
    id: 'mothership',
    nameZh: '方舟母舰集结区',
    nameEn: 'ARK MOTHERSHIP RENDEZVOUS',
  },
};
