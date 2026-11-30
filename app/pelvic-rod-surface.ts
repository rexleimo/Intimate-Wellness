import { add, clamp, cross, dot, length, mix, mul, sub, unit } from './contact-math.ts';
import type { ContactProfile, V3 } from './contact-types.ts';
import { pelvicRodPose } from './pelvic-rod-pose.ts';

type Ring = { center: V3; u: V3; v: V3; axis: V3; radius: number };
type Hit = { segment: number; gap: number; gradient: V3; poseGradients: [number, number[]][] };
type SurfaceNode = { minimum: V3; maximum: V3; segment?: number; left?: SurfaceNode; right?: SurfaceNode };

/** Continuous ruled circular rings: the same centers and frames used by the displayed prop.
 * Internal rings are shared cross-sections, never artificial contact end planes.
 */
export class PelvicRodSurface {
  readonly pose: Float64Array;
  private readonly derivatives: Float64Array[];
  private readonly dofs: number;
  private readonly rings: Ring[];
  private readonly tree: SurfaceNode;
  private readonly rodGradient: Float64Array;
  private readonly concave: boolean[];

  constructor(points: V3[], spacing: number, profile: ContactProfile, reference: V3) {
    const state = pelvicRodPose(points, spacing, profile, reference);
    this.pose = state.pose; this.derivatives = state.derivatives; this.dofs = state.dofs;
    this.rodGradient = new Float64Array(this.dofs);
    this.rings = profile.rings.map((ring, index) => {
      const at = index * 9, normal = Array.from(state.pose.subarray(at + 3, at + 6)) as V3;
      const binormal = Array.from(state.pose.subarray(at + 6, at + 9)) as V3;
      return { center: Array.from(state.pose.subarray(at, at + 3)) as V3, radius: ring.radius,
        u: mul(normal, ring.radius), v: mul(binormal, ring.radius), axis: cross(normal, binormal) };
    });
    this.concave = profile.rings.map((ring, index, rings) => {
      if (index === 0 || index === rings.length - 1) return false;
      const first = rings[index - 1], last = rings[index + 1];
      const segment = (height: number) => Math.min(points.length - 2, Math.floor(height / spacing));
      // On one rod segment these are exact coaxial cones, including their pose derivatives.
      // A convex radial profile is the maximum of its two linear pieces; outside it
      // requires both supporting cone gaps. This preserves every original ring.
      return segment(first.height) === segment(last.height) &&
        (ring.radius - first.radius) / (ring.height - first.height) < (last.radius - ring.radius) / (last.height - ring.height) - 1e-12;
    });
    const leaves = this.rings.slice(1).map((_ring, segment): SurfaceNode => {
      const pair = [this.rings[segment], this.rings[segment + 1]], minimum: V3 = [0, 0, 0], maximum: V3 = [0, 0, 0];
      for (let axis = 0; axis < 3; axis++) {
        minimum[axis] = Math.min(...pair.map(ring => ring.center[axis] - Math.hypot(ring.u[axis], ring.v[axis])));
        maximum[axis] = Math.max(...pair.map(ring => ring.center[axis] + Math.hypot(ring.u[axis], ring.v[axis])));
      }
      return { minimum, maximum, segment };
    });
    const build = (from: number, to: number): SurfaceNode => {
      if (to - from === 1) return leaves[from];
      const middle = (from + to) >> 1, left = build(from, middle), right = build(middle, to);
      return { minimum: left.minimum.map((value, axis) => Math.min(value, right.minimum[axis])) as V3,
        maximum: left.maximum.map((value, axis) => Math.max(value, right.maximum[axis])) as V3, left, right };
    };
    if (!leaves.length) throw new Error('A rod surface requires at least two material rings');
    this.tree = build(0, leaves.length);
  }

  private interval(point: V3, segment: number, extend = false): Hit | undefined {
    const first = this.rings[segment], second = this.rings[segment + 1];
    const firstAxis = first.radius > 0 ? first.axis : second.axis, secondAxis = second.radius > 0 ? second.axis : first.axis;
    const before = (point[0] - first.center[0]) * firstAxis[0] + (point[1] - first.center[1]) * firstAxis[1] + (point[2] - first.center[2]) * firstAxis[2];
    const after = (point[0] - second.center[0]) * secondAxis[0] + (point[1] - second.center[1]) * secondAxis[1] + (point[2] - second.center[2]) * secondAxis[2];
    if ((!extend && (before < -1e-12 || after > 1e-12)) || first.radius + second.radius < 1e-12) return;
    const dc = sub(second.center, first.center), du = sub(second.u, first.u), dv = sub(second.v, first.v);
    let t = before / Math.max(1e-20, before - after);
    if (!extend) t = clamp(t);
    for (let iteration = 0; iteration < 12; iteration++) {
      const u = mix(first.u, second.u, t), v = mix(first.v, second.v, t), raw = cross(u, v), magnitude = length(raw);
      if (magnitude < 1e-24) return;
      const axis = mul(raw, 1 / magnitude), offset = sub(point, mix(first.center, second.center, t)), value = dot(offset, axis);
      if (Math.abs(value) < 1e-13) break;
      const change = add(cross(du, v), cross(u, dv));
      const derivative = -dot(dc, axis) + dot(offset, mul(sub(change, mul(axis, dot(axis, change))), 1 / magnitude));
      if (Math.abs(derivative) < 1e-12) return;
      t -= value / derivative;
      if (!extend && (t < -1e-8 || t > 1 + 1e-8)) return;
      if (!extend) t = clamp(t);
    }
    const u = mix(first.u, second.u, t), v = mix(first.v, second.v, t), offset = sub(point, mix(first.center, second.center, t));
    const uu = dot(u, u), uv = dot(u, v), vv = dot(v, v), denominator = uu * vv - uv * uv;
    if (denominator < 1e-40) return;
    const a = (dot(offset, u) * vv - dot(offset, v) * uv) / denominator;
    const b = (dot(offset, v) * uu - dot(offset, u) * uv) / denominator;
    const axial = add(dc, add(mul(du, a), mul(dv, b))), area = cross(u, v), determinant = dot(axial, area);
    if (Math.abs(determinant) < 1e-24 || Math.abs(dot(offset, unit(area))) > 1e-10) return;
    const radius = first.radius * (1 - t) + second.radius * t, q = Math.hypot(a, b);
    if (radius <= 0) return;
    const gradient = mul(add(add(mul(cross(v, axial), radius * (q > 1e-12 ? a / q : 1)),
      mul(cross(axial, u), radius * (q > 1e-12 ? b / q : 0))), mul(area, (q - 1) * (second.radius - first.radius))), 1 / determinant);
    const hit: Hit = { segment, gap: (q - 1) * radius, gradient, poseGradients: [] };
    for (const [index, weight, r] of [[segment, 1 - t, first.radius], [segment + 1, t, second.radius]]) {
      hit.poseGradients.push([index, [...mul(gradient, -weight), ...mul(gradient, -weight * a * r), ...mul(gradient, -weight * b * r)]]);
    }
    // Only the two physical ends may supply a cap. Interior planes never constrain contact.
    for (const [index, sign] of [[0, -1], [this.rings.length - 1, 1]]) {
      if (index !== segment && index !== segment + 1) continue;
      const ring = this.rings[index];
      if (ring.radius === 0) continue;
      const delta = sub(point, ring.center), gap = sign * dot(delta, ring.axis);
      if (gap <= hit.gap) continue;
      const at = index * 9, normal = Array.from(this.pose.subarray(at + 3, at + 6)) as V3;
      const binormal = Array.from(this.pose.subarray(at + 6, at + 9)) as V3;
      hit.gap = gap; hit.gradient = mul(ring.axis, sign);
      hit.poseGradients = [[index, [...mul(hit.gradient, -1), ...mul(cross(binormal, delta), sign), ...mul(cross(delta, normal), sign)]]];
    }
    return hit;
  }

  private closest(point: V3, seed = 0, maximumGap = Infinity) {
    let hit: Hit | undefined;
    const inspect = (segment: number) => {
      const candidate = this.interval(point, segment);
      if (candidate && (!hit || candidate.gap < hit.gap)) hit = candidate;
    };
    if (seed >= 0 && seed < this.rings.length - 1) inspect(seed);
    const distance = (node: SurfaceNode) => {
      let squared = 0;
      for (let axis = 0; axis < 3; axis++) squared += Math.max(0, node.minimum[axis] - point[axis], point[axis] - node.maximum[axis]) ** 2;
      return squared;
    };
    // Every ruled disk lies in the convex hull of its endpoint disks. Outside that
    // bound, Euclidean distance is a lower bound for the nonnegative radial gap.
    const visit = (node: SurfaceNode) => {
      if (distance(node) > (Math.max(0, Math.min(maximumGap, hit?.gap ?? Infinity)) + 1e-12) ** 2) return;
      if (node.segment !== undefined) { if (node.segment !== seed) inspect(node.segment); return; }
      if (distance(node.left!) <= distance(node.right!)) { visit(node.left!); visit(node.right!); }
      else { visit(node.right!); visit(node.left!); }
    };
    visit(this.tree);
    // A gap bound avoids transporting a full rod Jacobian for separated samples.
    // Positive reaction warm starts pass Infinity so release remains part of the solve.
    if (!hit || hit.gap > maximumGap) return;
    return hit;
  }
  private transport(hit: Hit) {
    const nodes: number[] = [], gradients: V3[] = [[...hit.gradient]];
    this.rodGradient.fill(0);
    for (const [ring, partials] of hit.poseGradients) {
      const jacobian = this.derivatives[ring];
      for (let component = 0; component < 9; component++) {
        const coefficient = partials[component], offset = component * this.dofs;
        if (coefficient === 0) continue;
        for (let column = 0; column < this.dofs; column++) this.rodGradient[column] += coefficient * jacobian[offset + column];
      }
    }
    for (let node = 0; node < this.dofs / 3; node++) {
      const at = node * 3, x = this.rodGradient[at], y = this.rodGradient[at + 1], z = this.rodGradient[at + 2];
      if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) > 1e-13) { nodes.push(node); gradients.push([x, y, z]); }
    }
    return { segment: hit.segment, gap: hit.gap, nodes, gradients };
  }
  contact(point: V3, seed = 0, maximumGap = Infinity) {
    const hit = this.closest(point, seed, maximumGap);
    return hit && this.transport(hit);
  }
  contacts(point: V3, seed = 0, maximumGap = Infinity) {
    const hit = this.closest(point, seed, maximumGap);
    if (!hit) return [];
    const hits = [hit];
    for (const [joint, segment] of [[hit.segment, hit.segment - 1], [hit.segment + 1, hit.segment + 1]]) {
      if (!this.concave[joint]) continue;
      const support = this.interval(point, segment, true);
      if (support && support.gap <= maximumGap) hits.push(support);
    }
    return hits.map(value => this.transport(value));
  }
}
