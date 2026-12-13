import * as THREE from 'three';
import { UniverseRealm } from '../types/game';

export interface NavigationGuidesRig {
  group: THREE.Group;
  update: (
    elapsedTime: number,
    realm: UniverseRealm,
    shipPos: THREE.Vector3,
    camera: THREE.Camera,
    targetWaypointPos: THREE.Vector3,
    routeCompleted: boolean,
  ) => void;
  dispose: () => void;
}

function buildRouteSpline(
  routeCurve: THREE.CatmullRomCurve3,
  lineMat: THREE.ShaderMaterial,
): { line: THREE.Line; geo: THREE.BufferGeometry } {
  const sampleCount = 180;
  const pts = routeCurve.getPoints(sampleCount);
  const posArr = new Float32Array(pts.length * 3);
  const progressArr = new Float32Array(pts.length);

  for (let i = 0; i < pts.length; i++) {
    posArr[i * 3] = pts[i].x;
    posArr[i * 3 + 1] = pts[i].y;
    posArr[i * 3 + 2] = pts[i].z;
    progressArr[i] = i / (pts.length - 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  geo.setAttribute('aProgress', new THREE.BufferAttribute(progressArr, 1));

  const line = new THREE.Line(geo, lineMat);
  line.frustumCulled = false;
  line.renderOrder = -1;
  return { line, geo };
}

/**
 * Realm-aware spatial navigation cues:
 * - Separate faint silver-blue route splines for Pre-Portal Realm ('origin') and
 *   Post-Portal Realm ('destination'), hidden during the 'transit' wormhole corridor.
 * - Minimalist camera-aligned distance-scaled reticle ring marking the active waypoint.
 */
export function createNavigationGuides(
  originCurve: THREE.CatmullRomCurve3,
  destinationCurve: THREE.CatmullRomCurve3,
): NavigationGuidesRig {
  const group = new THREE.Group();
  group.name = 'MainRouteNavigationGuides';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const lineMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uShipPos: { value: new THREE.Vector3() },
    },
    vertexShader: `
      attribute float aProgress;
      varying float vProgress;
      varying vec3 vWorldPos;
      void main() {
        vProgress = aProgress;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uShipPos;
      varying float vProgress;
      varying vec3 vWorldPos;

      void main() {
        float dist = distance(vWorldPos, uShipPos);
        float nearFade = smoothstep(45.0, 220.0, dist);
        float farFade = 1.0 - smoothstep(2200.0, 5200.0, dist);
        float dash = smoothstep(0.35, 0.72, 0.5 + 0.5 * sin(vProgress * 150.0 - uTime * 2.2));
        float alpha = nearFade * farFade * (0.04 + dash * 0.14);
        if (alpha < 0.008) discard;

        vec3 col = vec3(0.56, 0.78, 0.96);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  materials.push(lineMat);

  const originBuilt = buildRouteSpline(originCurve, lineMat);
  const destBuilt = buildRouteSpline(destinationCurve, lineMat);
  geometries.push(originBuilt.geo, destBuilt.geo);
  group.add(originBuilt.line, destBuilt.line);

  // Minimalist Active Waypoint Distance-Scaled Beacon Reticle
  const beaconGroup = new THREE.Group();
  const ringGeo = new THREE.RingGeometry(0.84, 1.0, 48);
  const innerRingGeo = new THREE.RingGeometry(0.46, 0.52, 32);
  geometries.push(ringGeo, innerRingGeo);

  const ringMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#9ecbff'),
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const innerRingMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#dbeeff'),
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  materials.push(ringMat, innerRingMat);

  const outerRing = new THREE.Mesh(ringGeo, ringMat);
  const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
  beaconGroup.add(outerRing, innerRing);
  beaconGroup.renderOrder = 5;
  group.add(beaconGroup);

  const update = (
    elapsedTime: number,
    realm: UniverseRealm,
    shipPos: THREE.Vector3,
    camera: THREE.Camera,
    targetWaypointPos: THREE.Vector3,
    routeCompleted: boolean,
  ) => {
    lineMat.uniforms.uTime.value = elapsedTime;
    lineMat.uniforms.uShipPos.value.copy(shipPos);

    if (routeCompleted) {
      beaconGroup.visible = false;
      originBuilt.line.visible = false;
      destBuilt.line.visible = false;
      return;
    }

    originBuilt.line.visible = realm === 'origin';
    destBuilt.line.visible = realm === 'destination';

    beaconGroup.visible = true;
    beaconGroup.position.copy(targetWaypointPos);
    beaconGroup.quaternion.copy(camera.quaternion);

    const dist = shipPos.distanceTo(targetWaypointPos);
    const visualScale = THREE.MathUtils.clamp(dist * 0.018, 12, 95);
    beaconGroup.scale.setScalar(visualScale);

    const pulse = 0.85 + 0.15 * Math.sin(elapsedTime * 2.1);
    ringMat.opacity = (realm === 'transit' ? 0.2 : 0.28) * pulse;
    innerRingMat.opacity = (realm === 'transit' ? 0.14 : 0.18) * pulse;
    outerRing.rotation.z = elapsedTime * 0.22;
  };

  const dispose = () => {
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
  };

  return { group, update, dispose };
}
