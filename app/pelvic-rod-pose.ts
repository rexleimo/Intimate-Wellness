import { cross, dot, length, mix, mul, sub, unit } from './contact-math.ts';
import type { ContactProfile, V3 } from './contact-types.ts';

/** Material rings and their exact derivatives through parallel-transported frames. */
export function pelvicRodPose(points: V3[], spacing: number, profile: ContactProfile, reference: V3): {
  pose: Float64Array; derivatives: Float64Array[]; dofs: number;
} {
  const dofs = points.length * 3, pose = new Float64Array(profile.rings.length * 9);
  if (profile.rigid) {
    const rigid = pelvicRodPose([points[0], points.at(-1)!], profile.length, { ...profile, rigid: false }, reference);
    for (let ring = 1; ring < profile.rings.length; ring++) rigid.pose.set(rigid.pose.subarray(3, 9), ring * 9 + 3);
    return { pose: rigid.pose, dofs, derivatives: rigid.derivatives.map(source => {
      const target = new Float64Array(dofs * 9);
      for (let component = 0; component < 9; component++) for (let axis = 0; axis < 3; axis++) {
        const jacobian = component < 3 ? source : rigid.derivatives[0];
        target[component * dofs + axis] = jacobian[component * 6 + axis];
        target[component * dofs + dofs - 3 + axis] = jacobian[component * 6 + 3 + axis];
      }
      return target;
    }) };
  }
  const derivatives: Float64Array[] = [];
  let normal = reference, normalDerivative = new Float64Array(dofs * 3);
  profile.rings.forEach((ring, index) => {
    const coordinate = ring.height / spacing, segment = Math.max(0, Math.min(points.length - 2, Math.floor(coordinate)));
    const weight = Math.max(0, Math.min(1, coordinate - segment)), delta = sub(points[segment + 1], points[segment]);
    const span = length(delta), tangent = unit(delta), projection = dot(normal, tangent);
    const projected = sub(normal, mul(tangent, projection)), magnitude = length(projected), nextNormal = unit(projected);
    const binormal = cross(tangent, nextNormal), jacobian = new Float64Array(dofs * 9), nextDerivative = new Float64Array(dofs * 3);
    for (let column = 0; column < dofs; column++) {
      const node = Math.floor(column / 3), axis = column % 3;
      const factor = Number(node === segment + 1) - Number(node === segment);
      const dt = tangent.map((value, component) => factor * (Number(component === axis) - value * tangent[axis]) / span) as V3;
      const dn = [normalDerivative[column], normalDerivative[dofs + column], normalDerivative[2 * dofs + column]] as V3;
      const dp = dot(dn, tangent) + dot(normal, dt);
      const du = dn.map((value, component) => value - dt[component] * projection - tangent[component] * dp) as V3;
      const component = dot(nextNormal, du);
      const next = du.map((value, at) => (value - nextNormal[at] * component) / magnitude) as V3;
      const left = cross(dt, nextNormal), right = cross(tangent, next);
      for (let at = 0; at < 3; at++) {
        jacobian[at * dofs + column] = at === axis ? (node === segment ? 1 - weight : node === segment + 1 ? weight : 0) : 0;
        jacobian[(3 + at) * dofs + column] = next[at];
        jacobian[(6 + at) * dofs + column] = left[at] + right[at];
        nextDerivative[at * dofs + column] = next[at];
      }
    }
    pose.set([...mix(points[segment], points[segment + 1], weight), ...nextNormal, ...binormal], index * 9);
    derivatives.push(jacobian); normal = nextNormal; normalDerivative = nextDerivative;
  });
  return { pose, derivatives, dofs };
}
