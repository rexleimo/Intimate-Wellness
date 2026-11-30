import { PelvicRodQuery } from './pelvic-rod-query.ts';
import { profileRadius } from './contact-profile.ts';
import type { ContactAnatomy, ContactProfile, V3 } from './contact-types.ts';

/** Independent checks of the displayed surfaces run once per output state, outside the native iteration loop. */
export function createPelvicSurfaceCheck(anatomy: ContactAnatomy, profile: ContactProfile) {
  const surfaces = anatomy.parts.filter(part => part.elasticWall || ['cervix', 'uterus'].includes(part.id)).map(part => {
    const samples = part.points.map((_point, index) => [index]), edges = new Set<string>();
    for (const face of part.faces) {
      samples.push(face);
      for (let side = 0; side < 3; side++) {
        const a = Math.min(face[side], face[(side + 1) % 3]), b = Math.max(face[side], face[(side + 1) % 3]), key = `${a}/${b}`;
        if (!edges.has(key)) { edges.add(key); samples.push([a, b]); }
      }
    }
    return { part, samples, rest: Float32Array.from(part.points.flat()) };
  });
  const points: V3[] = profile.rings.map(() => [0, 0, 0]);
  const query = new PelvicRodQuery(points, 1);
  query.setRadii(Float64Array.from(profile.rings.slice(1), (ring, index) => Math.max(ring.radius, profile.rings[index].radius)));
  return (pose: Float32Array, moved: Map<string, Float32Array>) => {
    for (let index = 0; index < points.length; index++) for (let axis = 0; axis < 3; axis++) points[index][axis] = pose[index * 9 + axis];
    query.rebuild();
    let residual = 0, worst: { part: string; point: V3; height: number; segment: number } | undefined;
    const gaps: Record<string, number> = {};
    for (const { part, samples, rest } of surfaces) {
      const positions = moved.get(part.id) ?? rest, bounds = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
      for (let at = 0; at < positions.length; at += 3) for (let axis = 0; axis < 3; axis++) {
        bounds[axis] = Math.min(bounds[axis], positions[at + axis]); bounds[axis + 3] = Math.max(bounds[axis + 3], positions[at + axis]);
      }
      let gap = Infinity;
      if (query.overlapsBounds(bounds, 0.0002)) for (const sample of samples) {
        const point: V3 = [0, 0, 0];
        for (const node of sample) for (let axis = 0; axis < 3; axis++) point[axis] += positions[node * 3 + axis] / sample.length;
        if (!query.near(point, 0.0002)) continue;
        const hit = query.closest(point);
        if (!hit) continue;
        const height = profile.rings[hit.segment].height * (1 - hit.weight) + profile.rings[hit.segment + 1].height * hit.weight;
        const distance = Math.hypot(point[0] - hit.point[0], point[1] - hit.point[1], point[2] - hit.point[2]);
        const candidate = distance - profileRadius(profile, height);
        if (candidate < -residual) { residual = -candidate; worst = { part: part.id, point: [...point], height, segment: hit.segment }; }
        gap = Math.min(gap, candidate);
      }
      gaps[part.id] = gap; residual = Math.max(residual, -gap);
    }
    return { residual, gaps, worst };
  };
}
