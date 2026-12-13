import * as THREE from 'three';
import { RouteWaypointId, SectorId, UniverseRealm } from '../types/game';

export interface RouteWaypointDef {
  id: RouteWaypointId;
  nameZh: string;
  realm: UniverseRealm;
  sector: SectorId;
  position: THREE.Vector3;
  reachRadius: number;
}

/**
 * Single source of truth for the TWO INDEPENDENT SPATIAL REALMS separated by the
 * Black Hole Spacetime Wormhole Transit:
 *
 *   [Realm A: 'origin' — 进入黑洞前的空间]
 *     - Earth (地球)
 *     - Vast 3D Asteroid Belt (陨石带) + Independent Red Spherical Anomaly (未知红色空间)
 *     - Entry Black Hole (入口黑洞)
 *
 *   [Wormhole Transit: 'transit' — 黑洞时空穿梭与宇宙雷暴通道]
 *     - Pure unstable spacetime tunnel, stretched stars, 3-layer branching cosmic lightning,
 *       and multi-directional energy rays (completely isolated from Realm A & Realm B)
 *
 *   [Realm B: 'destination' — 黑洞传送后的独立空间]
 *     - Exit Black Hole (出口黑洞，位于跃迁出口后方)
 *     - Azure Ocean Planet (蔚蓝星体)
 *     - Ark Mothership (方舟母舰) + Strictly 19 Sister Ark Sub-Ships (19艘方舟子舰)
 */
export const UNIVERSE_CONFIG = {
  cameraFar: 42000,
  skyDomeRadius: 28000,
  originFogColor: '#050914',
  stormFogColor: '#0e0a26',
  destinationFogColor: '#040a18',
  originFogDensity: 0.000042,
  stormFogDensity: 0.000105,
  destinationFogDensity: 0.000038,

  sunDirection: new THREE.Vector3(0.74, 0.36, 0.56).normalize(),

  // =========================================================================
  // REALM A ('origin'): Pre-Portal Space (Earth -> Asteroid Belt -> Entry Black Hole)
  // =========================================================================
  originBounds: {
    center: new THREE.Vector3(0, 0, -4000),
    radius: 8200,
  },

  earth: {
    center: new THREE.Vector3(-680, 145, -520),
    radius: 340,
    standoffMargin: 72,
  },

  asteroidBelt: {
    center: new THREE.Vector3(-20, 10, -3520),
    zStart: -1880,
    zEnd: -5180,
    width: 3600,
    height: 1260,
    laneSafeRadius: 96,
  },

  // Mysterious Red Spherical Story Trigger Zone (inside Realm A off starboard flank)
  redAnomaly: {
    center: new THREE.Vector3(960, 145, -3420),
    radius: 170,
    hoverSpeedThreshold: 12.0,
    hoverHoldDurationSec: 2.2,
    asteroidExclusionRadius: 270,
  },

  entryBlackHole: {
    center: new THREE.Vector3(140, 85, -7920),
    eventHorizonRadius: 310,
    standoffMultiplier: 1.08,
    /** Entering this portal channel triggers seamless teleportation into the Spacetime Wormhole */
    portalTriggerPos: new THREE.Vector3(40, 72, -7420),
    portalTriggerRadius: 510,
  },

  // =========================================================================
  // WORMHOLE TRANSIT ('transit'): Pure Spacetime Warp & Cosmic Lightning Storm
  // =========================================================================
  transit: {
    startPos: new THREE.Vector3(0, 0, 0),
    exitZ: -3450,
    corridorLength: 3450,
    boundsRadius: 4800,
  },

  // =========================================================================
  // REALM B ('destination'): Post-Portal Space (Exit Black Hole -> Azure Planet -> Ark Mothership + 19 Ships)
  // =========================================================================
  destinationBounds: {
    center: new THREE.Vector3(0, 0, -2500),
    radius: 8200,
  },

  destinationEmergePos: new THREE.Vector3(0, 35, 0),

  exitBlackHole: {
    /** Situated cleanly behind the emergence gate so looking back reveals the wormhole exit */
    center: new THREE.Vector3(110, 85, 1080),
    eventHorizonRadius: 310,
    standoffMultiplier: 1.18,
  },

  azurePlanet: {
    center: new THREE.Vector3(-1260, -110, -2450),
    radius: 490,
    standoffMargin: 95,
  },

  mothership: {
    position: new THREE.Vector3(0, 115, -5750),
    standoffRadius: 560,
    escortShipCount: 19 as const,
  },

  distantAlienFleet: {
    direction: new THREE.Vector3(-0.74, 0.24, -0.63).normalize(),
    horizonDistance: 16500,
  },

  // Main Route Wrong-Way Detection Tuning (Nian Zhou prompt: "别磨蹭了，赶紧")
  wrongDirection: {
    minActiveSpeed: 10.0,
    minForwardDot: 0.28,
    maxLateralDeviation: 980,
    sustainedTriggerSec: 4.0,
    sustainedRecoverySec: 0.9,
    cooldownSec: 18.0,
  },
};

/**
 * 8-waypoint Main Voyage Route partitioned cleanly across Realm A -> Transit -> Realm B:
 *   Realm A ('origin'): earth_departure -> asteroid_entry -> asteroid_exit -> blackhole_approach -> blackhole_portal
 *   Wormhole ('transit'): spacetime_storm
 *   Realm B ('destination'): azure_planet -> ark_mothership
 */
export const MAIN_ROUTE_WAYPOINTS: RouteWaypointDef[] = [
  {
    id: 'earth_departure',
    nameZh: '地球出发点',
    realm: 'origin',
    sector: 'earth',
    position: new THREE.Vector3(0, 0, -280),
    reachRadius: 340,
  },
  {
    id: 'asteroid_entry',
    nameZh: '陨石带入口',
    realm: 'origin',
    sector: 'asteroids',
    position: new THREE.Vector3(65, 18, -2050),
    reachRadius: 430,
  },
  {
    id: 'asteroid_exit',
    nameZh: '陨石带出口',
    realm: 'origin',
    sector: 'asteroids',
    position: new THREE.Vector3(-115, -8, -4980),
    reachRadius: 470,
  },
  {
    id: 'blackhole_approach',
    nameZh: '黑洞接近区域',
    realm: 'origin',
    sector: 'blackhole',
    position: new THREE.Vector3(-110, 46, -6420),
    reachRadius: 490,
  },
  {
    id: 'blackhole_portal',
    nameZh: '黑洞穿梭通道',
    realm: 'origin',
    sector: 'blackhole',
    position: UNIVERSE_CONFIG.entryBlackHole.portalTriggerPos.clone(),
    reachRadius: UNIVERSE_CONFIG.entryBlackHole.portalTriggerRadius,
  },
  {
    id: 'spacetime_storm',
    nameZh: '时空雷暴区域',
    realm: 'transit',
    sector: 'spacetime',
    position: new THREE.Vector3(0, 0, UNIVERSE_CONFIG.transit.exitZ),
    reachRadius: 520,
  },
  {
    id: 'azure_planet',
    nameZh: '蔚蓝星球附近',
    realm: 'destination',
    sector: 'azure_planet',
    position: new THREE.Vector3(-220, -10, -2250),
    reachRadius: 640,
  },
  {
    id: 'ark_mothership',
    nameZh: '方舟母舰区域',
    realm: 'destination',
    sector: 'mothership',
    position: new THREE.Vector3(0, 95, -4880),
    reachRadius: 820,
  },
];

export function createOriginRouteCurve(): THREE.CatmullRomCurve3 {
  const pts = [
    new THREE.Vector3(0, 0, 0),
    ...MAIN_ROUTE_WAYPOINTS.filter((w) => w.realm === 'origin').map((w) => w.position.clone()),
  ];
  return new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.45);
}

export function createDestinationRouteCurve(): THREE.CatmullRomCurve3 {
  const pts = [
    UNIVERSE_CONFIG.destinationEmergePos.clone(),
    ...MAIN_ROUTE_WAYPOINTS.filter((w) => w.realm === 'destination').map((w) => w.position.clone()),
  ];
  return new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.45);
}

/**
 * Evaluates 0..1 spacetime intensity based on the active independent realm:
 * - 'origin': 0 normally, gently rising up to ~0.35 right at the Event Horizon portal rim
 * - 'transit': strong full-intensity (0.88..1.0) throughout the entire Spacetime Storm wormhole
 * - 'destination': smoothly fades from ~0.45 right at the Exit Black Hole emergence down to 0
 */
export function evaluateSpacetimeIntensity(realm: UniverseRealm, pos: THREE.Vector3): number {
  if (realm === 'transit') {
    const prog = THREE.MathUtils.clamp(-pos.z / UNIVERSE_CONFIG.transit.corridorLength, 0, 1);
    const enterBoost = THREE.MathUtils.smoothstep(prog, 0.0, 0.06);
    const exitEase = 1.0 - THREE.MathUtils.smoothstep(prog, 0.94, 1.0) * 0.2;
    return THREE.MathUtils.clamp(0.82 + 0.18 * enterBoost * exitEase, 0.78, 1.0);
  }
  if (realm === 'origin') {
    const distPortal = pos.distanceTo(UNIVERSE_CONFIG.entryBlackHole.portalTriggerPos);
    return (1.0 - THREE.MathUtils.smoothstep(distPortal, 450, 1350)) * 0.38;
  }
  // 'destination': lingering spacetime shimmer right after emerging from the Exit Black Hole
  const distEmerge = pos.distanceTo(UNIVERSE_CONFIG.destinationEmergePos);
  return (1.0 - THREE.MathUtils.smoothstep(distEmerge, 80, 720)) * 0.32;
}
