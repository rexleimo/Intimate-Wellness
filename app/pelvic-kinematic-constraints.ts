import { add, cross, dot, length, mul, sub } from './contact-math.ts';
import type { V3 } from './contact-types.ts';
import type { PelvicElasticSystem } from './pelvic-elastic-system.ts';
import type { PelvicConstraint } from './pelvic-constraint-system.ts';

/** Coplanarity derivatives preserve all six rigid motions, including cervical-face rotation. */
export function pelvicPlanarityConstraints(system: PelvicElasticSystem, ring: number[]): PelvicConstraint[] {
  const anchors = [ring[0], ring[Math.floor(ring.length / 3)], ring[Math.floor(ring.length * 2 / 3)]];
  const [a, b, c] = anchors.map(node => system.point(node));
  const ab = sub(b, a), ac = sub(c, a), area = cross(ab, ac), magnitude = length(area);
  if (magnitude < 1e-12) throw new Error('Degenerate cervical face');
  const normal = mul(area, 1 / magnitude);
  return ring.filter(node => !anchors.includes(node)).map(node => {
    const offset = sub(system.point(node), a), gap = dot(offset, normal);
    const gb = mul(sub(cross(ac, offset), mul(cross(ac, normal), gap)), 1 / magnitude);
    const gc = mul(sub(cross(offset, ab), mul(cross(normal, ab), gap)), 1 / magnitude);
    const ga = mul(add(add(gb, gc), normal), -1);
    return { nodes: [...anchors, node], gradients: [ga, gb, gc, normal], gap, lambda: 0, unilateral: false };
  });
}

export function pelvicEntranceConstraints(system: PelvicElasticSystem, ring: number[], entry: { point: V3; tangent: V3 }): PelvicConstraint[] {
  const rows: PelvicConstraint[] = ring.map(node => ({ nodes: [node], gradients: [entry.tangent],
    gap: dot(sub(system.point(node), entry.point), entry.tangent), lambda: 0, unilateral: false }));
  const center = mul(ring.reduce((sum, node) => add(sum, system.point(node)), [0, 0, 0] as V3), 1 / ring.length);
  for (let axis = 0; axis < 3; axis++) {
    const normal: V3 = [0, 0, 0]; normal[axis] = 1 / ring.length;
    rows.push({ nodes: [...ring], gradients: ring.map(() => [...normal] as V3),
      gap: center[axis] - entry.point[axis], lambda: 0, unilateral: false });
  }
  return rows;
}
