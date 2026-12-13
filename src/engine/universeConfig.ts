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
 *     - Crystal-Clear High-Definition Earth (高清地球)
 *     - Distant Solar-System Celestials (远景：彗星、岩石卫星、环状行星、气态巨行星、太阳)
 *     - Vast 3D Asteroid Belt (陨石带) + Independent Red Spherical Anomaly (未知红色空间)
 *     - Entry Black Hole (入口黑洞)
 *
 *   [Wormhole Transit: 'transit' — 黑洞时空穿梭与宇宙雷暴通道]
 *     - Pure unstable spacetime tunnel, stretched stars, 3-layer branching cosmic lightning,
 *       and multi-directional energy rays (completely isolated from Realm A & Realm B)
 *
 *   [Realm B: 'destination' — 黑洞传送后的独立空间]
 *     - Exit Black Hole (出口黑洞，位于跃迁出口后方)
 *     - Ark Mothership (方舟母舰，无外围环状物) + Strictly 29 Orderly Sister Ark Sub-Ships (29艘方舟子舰整齐列队)
 *       + 1 Reserved Player Docking Slot (蓝色空间气泡指引，与主角共30艘)
 *     - Distant Alien Ship: Dravok级·黑曜石驱逐舰 (dravok_destroyer.glb) ahead of the fleet formation
 *     - Distant Deep-Space Celestial Wonders (远景深空天体：星云、恒星、超新星、中子星、虫洞、熔岩星球)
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

  /**
   * 5 Distant Pre-Portal Solar-System Celestials positioned cleanly in the far background vista
   * of Realm A ('origin'), framing the voyage from Earth through the Asteroid Belt to the Black Hole.
   */
  originDistantCelestials: {
    comet: {
      position: new THREE.Vector3(-6600, 4900, -13800),
      tailLength: 3400,
      headRadius: 160,
    },
    rockyMoon: {
      position: new THREE.Vector3(11200, 1200, -9400),
      radius: 470,
    },
    ringedPlanet: {
      position: new THREE.Vector3(7200, -3900, -15600),
      radius: 520,
    },
    gasGiant: {
      position: new THREE.Vector3(-9400, -3200, -14600),
      radius: 660,
    },
    sun: {
      position: new THREE.Vector3(7600, 5600, -14800),
      radius: 640,
    },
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
  // REALM B ('destination'): Post-Portal Space (Exit Black Hole -> Deep Cosmos -> Ark Mothership + 29 Ships + Distant Dravok)
  // =========================================================================
  destinationBounds: {
    center: new THREE.Vector3(-2800, 50, -6000),
    radius: 14800,
  },

  destinationEmergePos: new THREE.Vector3(0, 35, 0),

  exitBlackHole: {
    /** Situated cleanly behind the emergence gate so looking back reveals the wormhole exit */
    center: new THREE.Vector3(110, 85, 1080),
    eventHorizonRadius: 310,
    standoffMultiplier: 1.18,
  },

  mothership: (() => {
    const position = new THREE.Vector3(0, 115, -5750);
    // Exact 3x distance from Ark Mothership along the original standoff vector:
    // original offset (-1950, +150, -1270) * 3 = (-5850, +450, -3810) -> (-5850, 565, -9560)
    const dravokPos = new THREE.Vector3(-5850, 565, -9560);
    const escortFacingDirection = dravokPos.clone().sub(position).normalize();
    const formationForwardOffset = 820;
    // 2x denser military formation spacing (ark_subship.glb is 4.48 W x 5.04 H x 19.0 L -> crisp >22u hull clearance)
    const formationColSpacing = 38;
    const formationRankSpacing = 43;
    const formationDeckSpacing = 32;
    const dockingBubbleRadius = 22;
    // Front-center vanguard slot (rank +0.5, col 0, deck 0) reserved exclusively for Lu Mo's Ark Sub-Ship
    const playerDockingSlotPos = position
      .clone()
      .addScaledVector(escortFacingDirection, formationForwardOffset + formationRankSpacing * 0.5);

    return {
      position,
      standoffRadius: 560,
      escortShipCount: 29 as const,
      escortFacingDirection,
      formationForwardOffset,
      formationColSpacing,
      formationRankSpacing,
      formationDeckSpacing,
      dockingBubbleRadius,
      playerDockingSlotPos,
    };
  })(),

  /** Distant Alien Ship: 03 Dravok级·黑曜石驱逐舰 at exact 3x Mothership standoff distance */
  dravokDestroyer: {
    position: new THREE.Vector3(-5850, 565, -9560),
    scale: 1.65,
  },

  /** Distant Deep-Space Dark Nebula (~7,600 units ahead of Dravok's fall site) where the 68-ship Imperial Armada slowly emerges */
  alienDarkNebula: {
    position: new THREE.Vector3(-10550, 1025, -15510),
    radius: 3200,
  },

  /** Return Yellow Spatial Bubble near the Ark Mothership for final retreat docking (outside 560 standoff radius) */
  mothershipReturnBubble: {
    position: new THREE.Vector3(0, 115, -5750).add(
      new THREE.Vector3(-5850, 450, -3810).normalize().multiplyScalar(700),
    ),
    radius: 68,
  },

  /**
   * 6 Distant Deep-Space Celestial Wonders positioned far from the Ark Mothership
   * (~14,100–16,950 units away, compact visual scale) framing the post-portal cosmic horizon.
   */
  deepSpaceCelestials: {
    nebula: {
      position: new THREE.Vector3(-11800, 4200, -17200),
      width: 3400,
      height: 1950,
    },
    blueStar: {
      position: new THREE.Vector3(7400, 3900, -18600),
      radius: 420,
    },
    supernova: {
      position: new THREE.Vector3(-4800, 5600, -19800),
      radius: 980,
    },
    neutronStar: {
      position: new THREE.Vector3(11600, -1400, -15800),
      coreRadius: 260,
    },
    wormhole: {
      position: new THREE.Vector3(-11200, -2550, -14600),
      apertureRadius: 560,
    },
    lavaPlanet: {
      position: new THREE.Vector3(5200, -3550, -18400),
      radius: 450,
    },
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
 *   Realm B ('destination'): deep_cosmos -> ark_mothership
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
    id: 'deep_cosmos',
    nameZh: '彼岸深空航道',
    realm: 'destination',
    sector: 'deep_cosmos',
    position: new THREE.Vector3(-120, 45, -2350),
    reachRadius: 680,
  },
  {
    id: 'ark_mothership',
    nameZh: '方舟舰队驻停位',
    realm: 'destination',
    sector: 'mothership',
    position: UNIVERSE_CONFIG.mothership.playerDockingSlotPos.clone(),
    reachRadius: 240,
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
