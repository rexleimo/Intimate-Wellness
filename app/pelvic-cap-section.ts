import { add, cross, dot, length, mul, sub } from './contact-math.ts';
import { createPelvicCapQuery } from './pelvic-cap-contact.ts';
import type { V3 } from './contact-types.ts';

/** Finite cervical-face clearance for a circular section, including both surface rotations. */
export function createPelvicCapSectionQuery(ring: V3[], reference: V3) {
  const query = createPelvicCapQuery(ring, reference), count = ring.length;
  const center = mul(ring.reduce((sum, point) => add(sum, point), [0, 0, 0] as V3), 1 / count);
  const area = ring.reduce((sum, point, index) => add(sum, cross(sub(point, center), sub(ring[(index + 1) % count], center))), [0, 0, 0] as V3);
  const magnitude = length(area), orientation = dot(area, reference) < 0 ? -1 : 1;
  if (magnitude < 1e-16) throw new Error('Degenerate cervical contact face');
  const plane = mul(area, orientation / magnitude);
  return (point: V3, axis: V3, radius: number) => {
    const hit = query(point), cosine = Math.max(-1, Math.min(1, dot(axis, hit.normal)));
    const sine = Math.sqrt(Math.max(0, 1 - cosine * cosine));
    // At exact alignment the circular support has a cusp; zero is a valid subgradient.
    const support = sine > 1e-12 ? radius * cosine / sine : 0;
    const axisGradient = mul(hit.normal, support), ringGradients: V3[] = ring.map(() => [0, 0, 0]);
    let pointGradient: V3;
    if (hit.face) {
      pointGradient = mul(plane, -1);
      const adjoint = mul(add(sub(point, center), mul(axis, support)), -1);
      const areaGradient = mul(sub(adjoint, mul(plane, dot(plane, adjoint))), orientation / magnitude);
      ring.forEach((_vertex, index) => {
        const span = sub(ring[(index + 1) % count], ring[(index + count - 1) % count]);
        ringGradients[index] = add(mul(plane, 1 / count), cross(span, areaGradient));
      });
    } else {
      const first = hit.side, second = (first + 1) % count, fraction = hit.fraction;
      const edge = sub(ring[second], ring[first]), offset = sub(point, ring[first]), squared = dot(edge, edge);
      const gradient = add(hit.normal, mul(sub(axis, mul(hit.normal, cosine)), support / Math.max(1e-12, hit.distance)));
      pointGradient = [...gradient];
      ringGradients[first] = mul(gradient, -(1 - fraction)); ringGradients[second] = mul(gradient, -fraction);
      if (fraction > 0 && fraction < 1 && squared > 1e-12) {
        const projection = dot(gradient, edge) / squared;
        pointGradient = sub(pointGradient, mul(edge, projection));
        ringGradients[first] = sub(ringGradients[first], mul(sub(mul(edge, 2 * fraction - 1), offset), projection));
        ringGradients[second] = sub(ringGradients[second], mul(sub(offset, mul(edge, 2 * fraction)), projection));
      }
    }
    return { gap: hit.distance - radius * sine, pointGradient, axisGradient, ringGradients };
  };
}
