export type GameMode = 'menu' | 'free';

export type QualityLevel = 'high' | 'medium' | 'low';

/**
 * Two independent spatial realms separated by the Black Hole spacetime wormhole transit:
 * - 'origin': Pre-portal universe (Earth, Asteroid Belt + Red Anomaly, Entry Black Hole)
 * - 'transit': Pure unstable Spacetime Warp & Cosmic Lightning Storm wormhole tunnel
 * - 'destination': Post-portal universe (Exit Black Hole, Azure Planet, Ark Mothership + 19 Sister Ships)
 */
export type UniverseRealm = 'origin' | 'transit' | 'destination';

export type SectorId =
  | 'earth'
  | 'asteroids'
  | 'blackhole'
  | 'spacetime'
  | 'azure_planet'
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
  | 'azure_planet'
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
  azure_planet: {
    id: 'azure_planet',
    nameZh: '蔚蓝星球空域',
    nameEn: 'AZURE OCEAN WORLD ORBIT',
  },
  mothership: {
    id: 'mothership',
    nameZh: '方舟母舰集结区',
    nameEn: 'ARK MOTHERSHIP RENDEZVOUS',
  },
};
