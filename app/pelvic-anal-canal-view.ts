import * as T from 'three';
import type { InsertionFrame } from './pelvic-insertion.ts';
import { createMeshNormalUpdater } from './pelvic-mesh-normals.ts';
import { styleXrayTissue } from './pelvic-xray-material.ts';
import { analCanalStations, packStationFrames, type Route } from './pelvic-route.ts';

type CanalFrame = Pick<InsertionFrame, 'analPose' | 'analOpening'>;
type Display = { xray: boolean; touring: boolean; highlighted: boolean; inspected: boolean };

const SIDES = 48;
const directions = Array.from({ length: SIDES }, (_, side) => {
  const angle = Math.PI * 2 * side / SIDES;
  return { x: Math.cos(angle), y: Math.sin(angle) };
});

export function createAnalCanalView(route: Route, color: string) {
  const restStations = analCanalStations(route);
  const restPose = packStationFrames(restStations);
  const restOpening = Float32Array.from(restStations, ({ radius }) => radius);
  const positions = new T.BufferAttribute(new Float32Array(restStations.length * SIDES * 3), 3)
    .setUsage(T.DynamicDrawUsage);
  const geometry = new T.BufferGeometry().setAttribute('position', positions);
  const indices = [];
  for (let row = 0; row < restStations.length - 1; row++) {
    for (let side = 0; side < SIDES; side++) {
      const a = row * SIDES + side;
      const b = row * SIDES + (side + 1) % SIDES;
      indices.push(a, b, a + SIDES, b, b + SIDES, a + SIDES);
    }
  }
  geometry.setIndex(indices);
  const updateNormals = createMeshNormalUpdater(geometry);
  const material = new T.MeshStandardMaterial({ color, roughness: 0.78, side: T.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  styleXrayTissue(material);
  const wall = new T.Mesh(geometry, material);
  wall.frustumCulled = false;

  const rimPositions = new T.BufferAttribute(new Float32Array(SIDES * 3), 3).setUsage(T.DynamicDrawUsage);
  const rim = new T.LineLoop(new T.BufferGeometry().setAttribute('position', rimPositions),
    new T.LineBasicMaterial({ color: '#f4c179', opacity: 0.80, transparent: true, depthWrite: false }));
  rim.frustumCulled = false;
  rim.renderOrder = 8;
  const group = new T.Group();
  group.add(wall, rim);
  let previousPose: Float32Array | undefined;
  let previousOpening: Float32Array | undefined;

  function update(frame: CanalFrame, { xray, touring, highlighted, inspected }: Display) {
    const pose = touring ? restPose : frame.analPose;
    const opening = touring ? restOpening : frame.analOpening;
    if (pose !== previousPose || !previousOpening || opening.some((radius, i) => radius !== previousOpening![i])) {
      for (let row = 0; row < opening.length; row++) {
        const offset = row * 9;
        directions.forEach(({ x, y }, side) => {
          const u = x * opening[row], v = y * opening[row];
          positions.setXYZ(row * SIDES + side, pose[offset] + u * pose[offset + 3] + v * pose[offset + 6],
            pose[offset + 1] + u * pose[offset + 4] + v * pose[offset + 7],
            pose[offset + 2] + u * pose[offset + 5] + v * pose[offset + 8]);
        });
      }
      positions.needsUpdate = true;
      updateNormals();
      rimPositions.copyArray((positions.array as Float32Array).subarray(0, SIDES * 3));
      rimPositions.needsUpdate = true;
      previousPose = pose;
      previousOpening = opening;
    }
    rim.visible = !touring || highlighted;

    const faded = touring ? !highlighted : xray;
    material.transparent = faded;
    material.depthWrite = !faded;
    const openingChange = (opening[0] - restOpening[0]) / 0.020;
    material.opacity = touring && !highlighted ? 0.10 : faded ? 0.36 + 0.21 * Math.min(1, openingChange) : 1;
    material.emissive.set(highlighted ? '#7c4c29' : inspected ? '#673e20' : '#000000');
  }

  return { group, wall, rim, update };
}
