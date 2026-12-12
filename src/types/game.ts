export type GameMode = 'menu' | 'cruise' | 'free';

export type QualityLevel = 'high' | 'medium' | 'low';

export interface SectorInfo {
  id: 'nebula' | 'earth' | 'planet' | 'asteroids' | 'blackhole' | 'mothership';
  nameZh: string;
  nameEn: string;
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
  cruiseProgress: number;
  cruisePhaseZh: string;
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

export const SECTORS: Record<SectorInfo['id'], SectorInfo> = {
  nebula: {
    id: 'nebula',
    nameZh: '深空星云带',
    nameEn: 'DEEP NEBULA EXPANSE',
  },
  earth: {
    id: 'earth',
    nameZh: '旧日地球轨道',
    nameEn: 'TERRAN HOMEWORLD ORBIT',
  },
  planet: {
    id: 'planet',
    nameZh: '巨环行星轨道',
    nameEn: 'RINGED GIANT ORBIT',
  },
  asteroids: {
    id: 'asteroids',
    nameZh: '幽暗陨石带',
    nameEn: 'DRIFTING ASTEROID BELT',
  },
  blackhole: {
    id: 'blackhole',
    nameZh: '视界奇点空域',
    nameEn: 'EVENT HORIZON SINGULARITY',
  },
  mothership: {
    id: 'mothership',
    nameZh: '方舟母舰空域',
    nameEn: 'ARK MOTHERSHIP SECTOR',
  },
};
