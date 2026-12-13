import { useCallback, useRef } from 'react';
import * as THREE from 'three';

export interface AnimatedCelestialHandle {
  id: string;
  realm?: 'origin' | 'destination';
  enabled: boolean;
  update: (dt: number, elapsedTime: number) => void;
}

/**
 * Pure deltaTime-driven animation controller for all 12 Deep Space 3D Universe celestial bodies.
 * Never uses setInterval/setTimeout; integrates directly with SpaceEngine's single rAF loop.
 */
export class SpaceAnimationController {
  private readonly handles = new Map<string, AnimatedCelestialHandle>();
  private globalEnabled = true;

  public register(handle: AnimatedCelestialHandle): void {
    this.handles.set(handle.id, handle);
  }

  public unregister(id: string): void {
    this.handles.delete(id);
  }

  public setGlobalEnabled(enabled: boolean): void {
    this.globalEnabled = enabled;
  }

  public isGlobalEnabled(): boolean {
    return this.globalEnabled;
  }

  public setCelestialAnimationEnabled(id: string, enabled: boolean): void {
    const h = this.handles.get(id);
    if (h) h.enabled = enabled;
  }

  public setHandleRealm(id: string, realm: 'origin' | 'destination'): void {
    const h = this.handles.get(id);
    if (h) h.realm = realm;
  }

  public getRegisteredIds(): string[] {
    return Array.from(this.handles.keys());
  }

  public update(
    dt: number,
    elapsedTime: number,
    activeRealm?: 'origin' | 'destination' | 'transit',
  ): void {
    if (!this.globalEnabled || dt <= 0) return;
    const clampedDt = Math.min(dt, 0.05);
    for (const handle of this.handles.values()) {
      if (!handle.enabled) continue;
      if (activeRealm && handle.realm && handle.realm !== activeRealm) continue;
      handle.update(clampedDt, elapsedTime);
    }
  }

  public clear(): void {
    this.handles.clear();
  }
}

// =============================================================================
// BATCH 1 ANIMATION BINDINGS: Earth, Sun, Ringed Planet, Spiral Galaxy
// =============================================================================

export function bindEarthGlbAnimation(
  controller: SpaceAnimationController,
  id: string,
  root: THREE.Object3D,
): void {
  const surface = root.getObjectByName('Earth_Surface');
  const clouds = root.getObjectByName('Earth_Clouds');
  const atmosphere = root.getObjectByName('Earth_Atmosphere');

  controller.register({
    id,
    enabled: true,
    update: (dt) => {
      if (surface) surface.rotation.y += dt * 0.014;
      if (clouds) {
        clouds.rotation.y += dt * 0.021;
        clouds.rotation.z = Math.sin(clouds.rotation.y * 0.5) * 0.012;
      }
      if (atmosphere) atmosphere.rotation.y += dt * 0.008;
    },
  });
}

export function bindSunGlbAnimation(
  controller: SpaceAnimationController,
  id: string,
  root: THREE.Object3D,
  coronaHaloMesh?: THREE.Mesh,
): void {
  const photo = root.getObjectByName('Sun_Photosphere');
  const chromo = root.getObjectByName('Sun_Chromosphere');
  const coronaA = root.getObjectByName('Sun_Corona_A');
  const coronaB = root.getObjectByName('Sun_Corona_B');
  const prom1 = root.getObjectByName('Sun_Prominence_1');
  const prom2 = root.getObjectByName('Sun_Prominence_2');

  controller.register({
    id,
    enabled: true,
    update: (dt, elapsed) => {
      if (photo) {
        photo.rotation.y += dt * 0.022;
        photo.rotation.x = Math.sin(elapsed * 0.14) * 0.03;
      }
      if (chromo) {
        chromo.rotation.y -= dt * 0.034;
        chromo.rotation.z += dt * 0.012;
      }
      const pulse = 1.0 + Math.sin(elapsed * 1.15) * 0.035 + Math.sin(elapsed * 2.7) * 0.015;
      if (coronaA) {
        coronaA.rotation.y += dt * 0.048;
        coronaA.scale.setScalar(pulse);
      }
      if (coronaB) {
        coronaB.rotation.y -= dt * 0.038;
        coronaB.scale.setScalar(1.0 + Math.cos(elapsed * 0.95) * 0.032);
      }
      if (prom1) {
        prom1.rotation.y += dt * 0.022;
        prom1.scale.setScalar(0.94 + Math.sin(elapsed * 0.85) * 0.08);
      }
      if (prom2) {
        prom2.rotation.y += dt * 0.022;
        prom2.scale.setScalar(0.94 + Math.cos(elapsed * 0.72 + 1.2) * 0.08);
      }
      if (coronaHaloMesh) {
        coronaHaloMesh.scale.setScalar(1.0 + Math.sin(elapsed * 0.9) * 0.04);
      }
    },
  });
}

export function bindRingedPlanetGlbAnimation(
  controller: SpaceAnimationController,
  id: string,
  root: THREE.Object3D,
): void {
  const body = root.getObjectByName('RingedPlanet_Body');
  const rings = root.getObjectByName('RingedPlanet_Rings');

  controller.register({
    id,
    enabled: true,
    update: (dt) => {
      if (body) body.rotation.y += dt * 0.019;
      if (rings) rings.rotation.y += dt * 0.0085;
    },
  });
}

export function bindSpiralGalaxyGlbAnimation(
  controller: SpaceAnimationController,
  id: string,
  root: THREE.Object3D,
): void {
  const core = root.getObjectByName('Galaxy_Core');
  const armsMain = root.getObjectByName('Galaxy_Arms_Main');
  const armsHalo = root.getObjectByName('Galaxy_Arms_Halo');

  controller.register({
    id,
    enabled: true,
    update: (dt, elapsed) => {
      if (core) {
        core.rotation.y += dt * 0.024;
        const corePulse = 1.0 + Math.sin(elapsed * 0.65) * 0.025;
        core.scale.set(corePulse, corePulse, corePulse);
      }
      if (armsMain) armsMain.rotation.y += dt * 0.012;
      if (armsHalo) armsHalo.rotation.y += dt * 0.0075;
    },
  });
}

// =============================================================================
// BATCH 2 ANIMATION BINDINGS: Black Hole, Lava Planet, Ice Planet, Asteroid Belt
// =============================================================================

export function bindBlackHoleGlbAnimation(
  controller: SpaceAnimationController,
  id: string,
  root: THREE.Object3D,
): void {
  const diskMain = root.getObjectByName('BlackHole_AccretionDisk_Main');
  const diskLensed = root.getObjectByName('BlackHole_AccretionDisk_Lensed');
  const photonRing = root.getObjectByName('BlackHole_PhotonRing');
  const jets = root.getObjectByName('BlackHole_RelativisticJets');

  controller.register({
    id,
    enabled: true,
    update: (dt, elapsed) => {
      if (diskMain) {
        diskMain.rotation.y += dt * 0.42;
      }
      if (diskLensed) {
        diskLensed.rotation.z -= dt * 0.24;
      }
      if (photonRing) {
        photonRing.rotation.z += dt * 0.16;
        const p = 1.0 + Math.sin(elapsed * 2.1) * 0.022;
        photonRing.scale.setScalar(p);
      }
      if (jets) {
        jets.rotation.y += dt * 0.32;
        const jPulse = 0.96 + Math.sin(elapsed * 1.75) * 0.06;
        jets.scale.set(1.0, jPulse, 1.0);
      }
    },
  });
}

export function bindLavaPlanetGlbAnimation(
  controller: SpaceAnimationController,
  id: string,
  root: THREE.Object3D,
): void {
  const crust = root.getObjectByName('LavaPlanet_Crust') as THREE.Mesh | undefined;
  const haze = root.getObjectByName('LavaPlanet_AtmosphereHaze');

  controller.register({
    id,
    enabled: true,
    update: (dt, elapsed) => {
      if (crust) {
        crust.rotation.y += dt * 0.016;
        const mat = crust.material as THREE.MeshStandardMaterial | undefined;
        if (mat && 'emissiveIntensity' in mat) {
          mat.emissiveIntensity = 1.24 + Math.sin(elapsed * 1.35) * 0.14;
        }
      }
      if (haze) {
        haze.rotation.y -= dt * 0.01;
        haze.scale.setScalar(1.0 + Math.sin(elapsed * 0.9) * 0.012);
      }
    },
  });
}

export function bindIcePlanetGlbAnimation(
  controller: SpaceAnimationController,
  id: string,
  root: THREE.Object3D,
): void {
  const surface = root.getObjectByName('IcePlanet_Surface');
  const clouds = root.getObjectByName('IcePlanet_FrostClouds');

  controller.register({
    id,
    enabled: true,
    update: (dt) => {
      if (surface) surface.rotation.y += dt * 0.013;
      if (clouds) {
        clouds.rotation.y += dt * 0.022;
        clouds.rotation.z = Math.sin(clouds.rotation.y * 0.4) * 0.015;
      }
    },
  });
}

export function bindAsteroidBeltGlbAnimation(
  controller: SpaceAnimationController,
  id: string,
  root: THREE.Object3D,
): void {
  const rocks: Array<{ obj: THREE.Object3D; sx: number; sy: number; sz: number }> = [];
  for (let i = 1; i <= 7; i++) {
    const obj = root.getObjectByName(`Asteroid_Hero_0${i}`);
    if (obj) {
      rocks.push({
        obj,
        sx: (i % 2 === 0 ? 1 : -1) * (0.045 + i * 0.012),
        sy: (i % 3 === 0 ? -1 : 1) * (0.06 + i * 0.01),
        sz: (i % 2 === 0 ? -1 : 1) * (0.035 + i * 0.008),
      });
    }
  }
  const dust = root.getObjectByName('AsteroidBelt_DustRibbon');

  controller.register({
    id,
    enabled: true,
    update: (dt) => {
      for (let i = 0; i < rocks.length; i++) {
        const r = rocks[i];
        r.obj.rotation.x += dt * r.sx;
        r.obj.rotation.y += dt * r.sy;
        r.obj.rotation.z += dt * r.sz;
      }
      if (dust) dust.rotation.y += dt * 0.015;
    },
  });
}

// =============================================================================
// BATCH 3 ANIMATION BINDINGS: Wormhole, Supernova, Alien Ring, Dyson Sphere
// =============================================================================

export function bindWormholeGlbAnimation(
  controller: SpaceAnimationController,
  id: string,
  root: THREE.Object3D,
): void {
  const outerRing = root.getObjectByName('Wormhole_OuterRing');
  const funnel = root.getObjectByName('Wormhole_ThroatFunnel');
  const core = root.getObjectByName('Wormhole_EventCore');

  controller.register({
    id,
    enabled: true,
    update: (dt, elapsed) => {
      if (outerRing) {
        outerRing.rotation.z += dt * 0.28;
        outerRing.scale.setScalar(1.0 + Math.sin(elapsed * 1.6) * 0.028);
      }
      if (funnel) {
        funnel.rotation.z -= dt * 0.22;
      }
      if (core) {
        core.scale.setScalar(1.0 + Math.cos(elapsed * 2.2) * 0.06);
      }
    },
  });
}

export function bindSupernovaGlbAnimation(
  controller: SpaceAnimationController,
  id: string,
  root: THREE.Object3D,
): void {
  const core = root.getObjectByName('Supernova_Core');
  const shock = root.getObjectByName('Supernova_Shockwave_Main');
  const plumeA = root.getObjectByName('Supernova_Plume_A');
  const plumeB = root.getObjectByName('Supernova_Plume_B');
  const rays = root.getObjectByName('Supernova_Rays');

  controller.register({
    id,
    enabled: true,
    update: (dt, elapsed) => {
      if (core) {
        core.scale.setScalar(1.0 + Math.sin(elapsed * 2.8) * 0.08);
      }
      if (shock) {
        shock.rotation.y += dt * 0.028;
        shock.rotation.x += dt * 0.014;
        const breathe = 1.0 + Math.sin(elapsed * 0.55) * 0.045;
        shock.scale.setScalar(breathe);
      }
      if (plumeA) plumeA.rotation.y += dt * 0.022;
      if (plumeB) plumeB.rotation.y -= dt * 0.019;
      if (rays) {
        rays.rotation.z += dt * 0.045;
        rays.scale.setScalar(1.0 + Math.cos(elapsed * 1.9) * 0.05);
      }
    },
  });
}

export function bindAlienRingGlbAnimation(
  controller: SpaceAnimationController,
  id: string,
  root: THREE.Object3D,
): void {
  const primary = root.getObjectByName('AlienRing_PrimaryHull');
  const innerTrack = root.getObjectByName('AlienRing_InnerTrack');
  const pylons = root.getObjectByName('AlienRing_Pylons');
  const field = root.getObjectByName('AlienRing_EnergyField');

  controller.register({
    id,
    enabled: true,
    update: (dt, elapsed) => {
      if (primary) primary.rotation.y += dt * 0.032;
      if (pylons) pylons.rotation.y += dt * 0.032;
      if (innerTrack) innerTrack.rotation.y -= dt * 0.085;
      if (field) {
        field.rotation.y += dt * 0.05;
        const pulse = 0.98 + Math.sin(elapsed * 1.4) * 0.022;
        field.scale.set(pulse, 1.0, pulse);
      }
    },
  });
}

export function bindDysonSphereGlbAnimation(
  controller: SpaceAnimationController,
  id: string,
  root: THREE.Object3D,
): void {
  const star = root.getObjectByName('Dyson_CaptiveStar');
  const lattice = root.getObjectByName('Dyson_InnerLattice');
  const ringA = root.getObjectByName('Dyson_OuterRing_A');
  const ringB = root.getObjectByName('Dyson_OuterRing_B');
  const ringC = root.getObjectByName('Dyson_OuterRing_C');

  controller.register({
    id,
    enabled: true,
    update: (dt, elapsed) => {
      if (star) {
        star.rotation.y += dt * 0.04;
        star.scale.setScalar(1.0 + Math.sin(elapsed * 1.5) * 0.025);
      }
      if (lattice) {
        lattice.rotation.y += dt * 0.022;
        lattice.rotation.x += dt * 0.008;
      }
      if (ringA) ringA.rotation.y += dt * 0.095;
      if (ringB) {
        ringB.rotation.x -= dt * 0.078;
        ringB.rotation.z += dt * 0.035;
      }
      if (ringC) {
        ringC.rotation.z -= dt * 0.062;
        ringC.rotation.y += dt * 0.042;
      }
    },
  });
}

/**
 * React hook wrapper exposing a stable SpaceAnimationController reference for UI/scene bridges.
 */
export function useSpaceAnimation() {
  const controllerRef = useRef<SpaceAnimationController | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = new SpaceAnimationController();
  }

  const setAnimationsEnabled = useCallback((enabled: boolean) => {
    controllerRef.current?.setGlobalEnabled(enabled);
  }, []);

  const stepAnimation = useCallback((dt: number, elapsedTime: number) => {
    controllerRef.current?.update(dt, elapsedTime);
  }, []);

  return {
    controller: controllerRef.current,
    setAnimationsEnabled,
    stepAnimation,
  };
}
