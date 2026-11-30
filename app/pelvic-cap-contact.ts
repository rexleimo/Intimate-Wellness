import { add, clamp, dot, mul, sub } from './contact-math.ts';
import { pelvicCapNormal } from './pelvic-wall-geometry.ts';
import type { V3 } from './contact-types.ts';

/** Finite planar cervical face. Its edge permits contact toward the surrounding forniceal recesses. */
export function createPelvicCapQuery(ring: V3[], reference: V3) {
  const center = mul(ring.reduce((sum, point) => add(sum, point), [0, 0, 0] as V3), 1 / ring.length);
  const normal = pelvicCapNormal(ring, center, reference);
  const faces = ring.map((point, index) => {
    const ab = sub(point, center), ac = sub(ring[(index + 1) % ring.length], center);
    const aa = dot(ab, ab), cc = dot(ac, ac), bc = dot(ab, ac);
    return { ab, ac, aa, cc, bc, denominator: aa * cc - bc * bc };
  });
  // Borrowed scratch result: the solver consumes each hit before issuing the next query.
  const result = { normal: [0, 0, 0] as V3, distance: 0, weights: new Float64Array(ring.length), face: false, side: 0, fraction: 0 };
  return (point: V3) => {
    const offset = sub(point, center), signed = dot(offset, normal), projected = sub(offset, mul(normal, signed));
    for (let side = 0; side < ring.length; side++) {
      const { ab, ac, aa, cc, bc, denominator } = faces[side];
      if (denominator < 1e-16) continue;
      const u = (cc * dot(projected, ab) - bc * dot(projected, ac)) / denominator;
      const v = (aa * dot(projected, ac) - bc * dot(projected, ab)) / denominator;
      if (u < -1e-8 || v < -1e-8 || u + v > 1 + 1e-8) continue;
      const a = Math.max(0, 1 - u - v), b = Math.max(0, u), c = Math.max(0, v), total = a + b + c;
      const weights = result.weights; weights.fill(a / (total * ring.length));
      weights[side] += b / total; weights[(side + 1) % ring.length] += c / total;
      for (let component = 0; component < 3; component++) result.normal[component] = -normal[component];
      result.distance = -signed; result.face = true; return result;
    }
    let best = Infinity, selected = 0, fraction = 0, closestX = ring[0][0], closestY = ring[0][1], closestZ = ring[0][2];
    for (let side = 0; side < ring.length; side++) {
      const a = ring[side], b = ring[(side + 1) % ring.length], dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
      const t = clamp(((point[0] - a[0]) * dx + (point[1] - a[1]) * dy + (point[2] - a[2]) * dz) / Math.max(1e-12, dx * dx + dy * dy + dz * dz));
      const x = a[0] * (1 - t) + b[0] * t, y = a[1] * (1 - t) + b[1] * t, z = a[2] * (1 - t) + b[2] * t;
      const distance = Math.hypot(point[0] - x, point[1] - y, point[2] - z);
      if (distance < best) { best = distance; selected = side; fraction = t; closestX = x; closestY = y; closestZ = z; }
    }
    const weights = result.weights; weights.fill(0);
    weights[selected] = 1 - fraction; weights[(selected + 1) % ring.length] = fraction;
    const scale = 1 / Math.max(1e-12, best);
    result.normal[0] = best > 1e-12 ? (point[0] - closestX) * scale : -normal[0];
    result.normal[1] = best > 1e-12 ? (point[1] - closestY) * scale : -normal[1];
    result.normal[2] = best > 1e-12 ? (point[2] - closestZ) * scale : -normal[2];
    result.distance = best; result.face = false; result.side = selected; result.fraction = fraction; return result;
  };
}

export function pelvicCapContact(point: V3, ring: V3[], reference: V3) { return createPelvicCapQuery(ring, reference)(point); }
