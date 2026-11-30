import * as T from 'three';
import type { InsertionFrame } from './pelvic-insertion.ts';
import type { MoldProfile } from './pelvic-mold.ts';
import type { Vec } from './pelvic-solver.ts';

export type PelvicPosture = 'kneeling' | 'upright';
export const DEFAULT_POSTURE: PelvicPosture = 'kneeling';
export const UPRIGHT_EYE = new T.Vector3(-0.61, -0.72, 0.1);
export const SIDE_EYE = new T.Vector3(0.025, -0.95, 0.08);
export const LONG_MOLD_LENGTH = 0.60;
const KNEELING_TILT = -110 * Math.PI / 180;

export function orientPelvicAnatomy(anatomy: T.Group, posture: PelvicPosture, entry: T.Vector3) {
  anatomy.rotation.y = posture === 'kneeling' ? KNEELING_TILT : 0;
  if (posture === 'kneeling') anatomy.position.copy(entry).applyQuaternion(anatomy.quaternion).negate();
  else anatomy.position.set(0, 0, 0);
  anatomy.updateMatrixWorld(true);
}

export function anatomyFraming(points: readonly Vec[], transform: T.Matrix4, eye: T.Vector3) {
  const backward = eye.clone().normalize();
  const right = new T.Vector3(0, 0, 1).cross(backward).normalize();
  const up = new T.Vector3().crossVectors(backward, right);
  const basis = new T.Matrix4().makeBasis(right, up, backward);
  const toView = basis.clone().invert().multiply(transform);
  const bounds = new T.Box3();
  const sample = new T.Vector3();
  for (const point of points) bounds.expandByPoint(sample.fromArray(point).applyMatrix4(toView));
  const size = bounds.getSize(new T.Vector3());
  return {
    center: bounds.getCenter(new T.Vector3()).applyMatrix4(basis),
    halfWidth: size.x / 2 + 0.034,
    halfHeight: size.y / 2 + 0.055,
  };
}

export function moldFramingPoints(mold: MoldProfile, frames: readonly InsertionFrame[]): Vec[] {
  const bounds = new T.Box3();
  const edge = new T.Vector3();
  for (const { pose, scales } of frames) {
    mold.rings.forEach(({ radius }, index) => {
      const offset = index * 9;
      const currentRadius = radius * scales[index];
      const x = currentRadius * Math.hypot(pose[offset + 3], pose[offset + 6]);
      const y = currentRadius * Math.hypot(pose[offset + 4], pose[offset + 7]);
      const z = currentRadius * Math.hypot(pose[offset + 5], pose[offset + 8]);
      bounds.expandByPoint(edge.set(pose[offset] - x, pose[offset + 1] - y, pose[offset + 2] - z));
      bounds.expandByPoint(edge.set(pose[offset] + x, pose[offset + 1] + y, pose[offset + 2] + z));
    });
  }
  const { min, max } = bounds;
  return [min.x, max.x].flatMap(x => [min.y, max.y].flatMap(y => [min.z, max.z].map(z => [x, y, z] as Vec)));
}

export function sideOverviewFraming(base: T.Vector3, width: number) {
  const compact = width < 500;
  const left = compact ? -0.42 : -0.77;
  const right = Math.max(compact ? 0.17 : 0.385, base.x + 0.068);
  const bottom = -0.475;
  const top = Math.max(0.15, base.z + 0.065);
  return {
    center: new T.Vector3((left + right) / 2, 0, (bottom + top) / 2),
    halfWidth: (right - left) / 2,
    halfHeight: (top - bottom) / 2,
  };
}

type Point = [x: number, z: number];
type Cubic = [cx1: number, cz1: number, cx2: number, cz2: number, x: number, z: number];
const contourSamples = 24;

/** Reference silhouette in viewport metres, with the external entry at the origin. */
export function createKneelingGuide() {
  const group = new T.Group();
  const near = new T.LineBasicMaterial({ color: '#a8b3c5', opacity: 0.53, transparent: true, depthWrite: false });
  const far = new T.LineBasicMaterial({ color: '#8996aa', opacity: 0.25, transparent: true, depthWrite: false });
  const profileDepth = -0.073;
  const back: Point = [-0.052, 0.040];
  const thigh: Point = [0.077, -0.114];
  const position = ([x, z]: Point) => new T.Vector3(x, profileDepth, z);

  function profile(start: Point, curves: Cubic[], lateral = profileDepth, material = near) {
    const path = new T.Path();
    path.moveTo(...start);
    curves.forEach(curve => path.bezierCurveTo(...curve));
    const points = path.getPoints(contourSamples).map(({ x, y }) => new T.Vector3(x, lateral, y));
    group.add(new T.Line(new T.BufferGeometry().setFromPoints(points), material));
  }

  function openingContour(name: string) {
    const points = new T.BufferAttribute(new Float32Array((contourSamples + 1) * 3), 3).setUsage(T.DynamicDrawUsage);
    const line = new T.Line(new T.BufferGeometry().setAttribute('position', points), near);
    line.name = name;
    line.frustumCulled = false;
    group.add(line);
    return points;
  }

  const upperContour = openingContour('Contour from hip to entrance');
  const lowerContour = openingContour('Contour from entrance to thigh');
  const tiltAxis = new T.Vector3(0, 1, 0);
  const along = new T.Vector3();
  const across = new T.Vector3();
  const entryNormal = new T.Vector3();
  const sample = new T.Vector3();
  const upperCurve = new T.CubicBezierCurve3(position(back), position([-0.006, 0.043]),
    new T.Vector3(0.101, -0.029, 0.081));
  const lowerCurve = new T.CubicBezierCurve3(new T.Vector3(), new T.Vector3(),
    position([0.081, -0.064]), position(thigh));

  function updateOpening(pose: Float32Array, radius: number) {
    entryNormal.fromArray(pose, 3);
    along.fromArray(pose, 6).cross(entryNormal).applyAxisAngle(tiltAxis, KNEELING_TILT).setY(0).normalize();
    // The intersection of the entrance plane and the silhouette's sagittal plane gives both rim edges.
    across.set(-along.z, 0, along.x);
    upperCurve.v3.copy(across).multiplyScalar(radius);
    lowerCurve.v0.copy(upperCurve.v3).negate();
    lowerCurve.v1.copy(lowerCurve.v0).addScaledVector(along, 0.038).addScaledVector(across, -0.012).setY(-0.022);
    for (let i = 0; i <= contourSamples; i++) {
      upperCurve.getPoint(i / contourSamples, sample).toArray(upperContour.array, i * 3);
      lowerCurve.getPoint(i / contourSamples, sample).toArray(lowerContour.array, i * 3);
    }
    upperContour.needsUpdate = true;
    lowerContour.needsUpdate = true;
  }

  // Draw only the exposed portions of the far limbs where the two profiles overlap.
  profile([-0.526, -0.337], [
    [-0.579, -0.38, -0.646, -0.406, -0.703, -0.424],
    [-0.725, -0.43, -0.744, -0.438, -0.744, -0.445],
    [-0.732, -0.451, -0.703, -0.444, -0.685, -0.439],
  ], 0.12, far);
  profile([0.041, -0.351], [
    [0.041, -0.374, 0.06, -0.382, 0.084, -0.382],
    [0.144, -0.381, 0.207, -0.393, 0.249, -0.397],
    [0.276, -0.399, 0.294, -0.416, 0.318, -0.426],
    [0.328, -0.431, 0.328, -0.435, 0.315, -0.438],
  ], 0.09, far);

  // The hip and thigh meet the moving sides of the entrance through the perineal contours.
  profile([-0.416, -0.213], [
    [-0.449, -0.232, -0.474, -0.225, -0.488, -0.204],
    [-0.51, -0.177, -0.506, -0.123, -0.479, -0.104],
    [-0.453, -0.084, -0.415, -0.092, -0.397, -0.117],
    [-0.381, -0.138, -0.39, -0.16, -0.375, -0.167],
    [-0.348, -0.17, -0.326, -0.174, -0.298, -0.172],
    // Join the shoulder to the atlas's dorsal skin level around the sacrum in the tilted reference.
    [-0.244, -0.165, -0.217, -0.055, -0.182, -0.012],
    [-0.148, 0.030, -0.110, 0.036, ...back],
  ]);
  profile(thigh, [
    [0.072, -0.196, 0.061, -0.287, 0.047, -0.345],
    [0.041, -0.368, 0.046, -0.381, 0.071, -0.386],
    [0.129, -0.393, 0.199, -0.396, 0.252, -0.405],
    [0.278, -0.408, 0.288, -0.416, 0.305, -0.426],
    [0.319, -0.434, 0.349, -0.433, 0.352, -0.445],
    [0.35, -0.451, 0.318, -0.449, 0.289, -0.45],
    [0.23, -0.451, 0.152, -0.451, 0.094, -0.454],
    [0.053, -0.456, 0.017, -0.454, 0.002, -0.443],
    [-0.02, -0.429, -0.023, -0.397, -0.026, -0.369],
    [-0.035, -0.31, -0.039, -0.244, -0.057, -0.191],
    [-0.065, -0.169, -0.078, -0.157, -0.092, -0.154],
  ]);

  // The near upper arm covers the short stretch between these two contours.
  profile([-0.416, -0.213], [[-0.409, -0.215, -0.405, -0.219, -0.402, -0.223]]);
  profile([-0.363, -0.273], [[-0.337, -0.288, -0.305, -0.298, -0.281, -0.306]]);
  profile([-0.349, -0.18], [
    [-0.378, -0.181, -0.405, -0.208, -0.427, -0.234],
    [-0.459, -0.272, -0.505, -0.318, -0.55, -0.35],
    [-0.594, -0.383, -0.65, -0.41, -0.701, -0.431],
    [-0.722, -0.439, -0.744, -0.443, -0.75, -0.45],
    [-0.744, -0.458, -0.718, -0.455, -0.688, -0.449],
    [-0.642, -0.44, -0.591, -0.421, -0.543, -0.395],
    [-0.504, -0.374, -0.463, -0.342, -0.423, -0.313],
    [-0.392, -0.291, -0.362, -0.264, -0.338, -0.235],
    [-0.321, -0.215, -0.32, -0.188, -0.349, -0.18],
  ]);

  const floor = new T.Line(new T.BufferGeometry().setFromPoints([
    new T.Vector3(-0.782, 0, -0.459), new T.Vector3(0.41, 0, -0.459),
  ]), new T.LineBasicMaterial({ color: '#718096', transparent: true, opacity: 0.32, depthWrite: false }));
  group.add(floor);
  return { group, updateOpening };
}
