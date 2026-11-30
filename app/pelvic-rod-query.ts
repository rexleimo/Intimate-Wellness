import { profileRadius, profileSlope } from './contact-profile.ts';
import type { ContactProfile, V3 } from './contact-types.ts';
import { PelvicRodSurface } from './pelvic-rod-surface.ts';

/** Conservative finite-segment radii, including profile knots that fall inside a segment. */
export function pelvicSegmentRadii(profile: ContactProfile, segments: number) {
  const spacing = profile.length / segments, radii = new Float64Array(segments);
  for (let index = 0; index < radii.length; index++) radii[index] = Math.max(profileRadius(profile, index * spacing), profileRadius(profile, (index + 1) * spacing));
  for (const ring of profile.rings) {
    const index = Math.min(radii.length - 1, Math.max(0, Math.floor(ring.height / spacing)));
    radii[index] = Math.max(radii[index], ring.radius);
  }
  return radii;
}

/** Exact nearest finite rod segment, with bounds rebuilt as contact moves its particles. */
export class PelvicRodQuery {
  private readonly base: number;
  private readonly bounds: Float64Array;
  private readonly segments: Float64Array;
  private readonly stack: Int32Array;
  private readonly dirty: Uint8Array;
  private readonly radii: Float64Array;
  private seed = 0;
  private surface?: PelvicRodSurface;
  private surfaceProfile?: ContactProfile;
  private profileRadii?: Float64Array;
  private readonly reference: V3;

  constructor(readonly points: V3[], private readonly spacing: number, reference?: V3) {
    const direction = points[1].map((value, axis) => value - points[0][axis]);
    const axis = direction.reduce((best, value, index) => Math.abs(value) < Math.abs(direction[best]) ? index : best, 0);
    this.reference = reference ?? [Number(axis === 0), Number(axis === 1), Number(axis === 2)];
    this.base = 2 ** Math.ceil(Math.log2(points.length - 1));
    this.bounds = new Float64Array(this.base * 12);
    this.segments = new Float64Array((points.length - 1) * 4);
    this.stack = new Int32Array(this.base * 2);
    this.dirty = new Uint8Array(this.base * 2);
    this.radii = new Float64Array(this.base * 2);
    this.rebuild();
  }
  private leaf(index: number) {
    const offset = (this.base + index) * 6;
    if (index >= this.points.length - 1) {
      this.bounds.fill(Infinity, offset, offset + 3); this.bounds.fill(-Infinity, offset + 3, offset + 6); return;
    }
    const a = this.points[index], b = this.points[index + 1], at = index * 4;
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    this.segments[at] = dx; this.segments[at + 1] = dy; this.segments[at + 2] = dz;
    this.segments[at + 3] = dx * dx + dy * dy + dz * dz;
    for (let axis = 0; axis < 3; axis++) {
      this.bounds[offset + axis] = Math.min(a[axis], b[axis]);
      this.bounds[offset + axis + 3] = Math.max(a[axis], b[axis]);
    }
  }
  private merge(node: number) {
    const at = node * 6, left = node * 12, right = left + 6;
    for (let axis = 0; axis < 3; axis++) {
      this.bounds[at + axis] = Math.min(this.bounds[left + axis], this.bounds[right + axis]);
      this.bounds[at + axis + 3] = Math.max(this.bounds[left + axis + 3], this.bounds[right + axis + 3]);
    }
  }
  rebuild() {
    this.surface = undefined;
    for (let index = 0; index < this.base; index++) this.leaf(index);
    for (let node = this.base - 1; node; node--) this.merge(node);
  }
  refresh(index: number) {
    this.surface = undefined;
    if (index) this.leaf(index - 1);
    if (index < this.points.length - 1) this.leaf(index);
    let a = (this.base + Math.max(0, index - 1)) >> 1, b = (this.base + Math.min(index, this.points.length - 2)) >> 1;
    while (a) { this.merge(a); if (b !== a) this.merge(b); a >>= 1; b >>= 1; }
  }
  refreshMany(indices: number[]) {
    this.surface = undefined;
    this.dirty.fill(0);
    for (const index of indices) for (let segment = Math.max(0, index - 1); segment <= Math.min(index, this.points.length - 2); segment++) {
      let node = this.base + segment;
      while (node) { this.dirty[node] = 1; node >>= 1; }
    }
    for (let index = 0; index < this.points.length - 1; index++) if (this.dirty[this.base + index]) this.leaf(index);
    for (let node = this.base - 1; node; node--) if (this.dirty[node]) this.merge(node);
  }
  /** Conservative segment radii; refresh explicitly when the profile changes. */
  setRadii(radii: Float64Array) {
    if (radii !== this.profileRadii) { this.surface = undefined; this.profileRadii = radii; }
    this.radii.fill(0);
    this.radii.set(radii, this.base);
    for (let node = this.base - 1; node; node--) this.radii[node] = Math.max(this.radii[node * 2], this.radii[node * 2 + 1]);
  }
  /** Exact membership in the union of finite segment capsules, used only to reject distant samples. */
  near(point: V3, padding: number) {
    let count = 1; this.stack[0] = 1;
    while (count) {
      const node = this.stack[--count], radius = this.radii[node] + padding;
      if (this.distanceToBounds(point, node) > radius * radius) continue;
      if (node < this.base) { this.stack[count++] = node * 2; this.stack[count++] = node * 2 + 1; continue; }
      const index = node - this.base;
      if (index >= this.points.length - 1) continue;
      const a = this.points[index], at = index * 4, dx = this.segments[at], dy = this.segments[at + 1], dz = this.segments[at + 2];
      const raw = ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy + (point[2] - a[2]) * dz) / Math.max(1e-12, this.segments[at + 3]);
      const weight = Math.max(0, Math.min(1, raw));
      const x = point[0] - (a[0] + dx * weight), y = point[1] - (a[1] + dy * weight), z = point[2] - (a[2] + dz * weight);
      if (x * x + y * y + z * z <= radius * radius) return true;
    }
    return false;
  }
  private distanceToBounds(point: V3, node: number) {
    const at = node * 6;
    const x = Math.max(this.bounds[at] - point[0], 0, point[0] - this.bounds[at + 3]);
    const y = Math.max(this.bounds[at + 1] - point[1], 0, point[1] - this.bounds[at + 4]);
    const z = Math.max(this.bounds[at + 2] - point[2], 0, point[2] - this.bounds[at + 5]);
    return x * x + y * y + z * z;
  }
  /** Conservative overlap with the finite segment capsules; a false result proves separation. */
  overlapsBounds(box: number[], padding: number) {
    let count = 1; this.stack[0] = 1;
    while (count) {
      const node = this.stack[--count], at = node * 6, radius = this.radii[node] + padding;
      const x = Math.max(this.bounds[at] - box[3], box[0] - this.bounds[at + 3], 0);
      const y = Math.max(this.bounds[at + 1] - box[4], box[1] - this.bounds[at + 4], 0);
      const z = Math.max(this.bounds[at + 2] - box[5], box[2] - this.bounds[at + 5], 0);
      if (x * x + y * y + z * z > radius * radius) continue;
      if (node >= this.base) return true;
      this.stack[count++] = node * 2; this.stack[count++] = node * 2 + 1;
    }
    return false;
  }
  /** Exact nearest finite segment; projectedOnly rejects axial overhang for radial wall contact. */
  closest(point: V3, seed = this.seed, projectedOnly = false) {
    let best = Infinity, segment = -1, bestWeight = 0, bestRaw = 0;
    const inspect = (index: number) => {
      if (index >= this.points.length - 1) return;
      const a = this.points[index], at = index * 4;
      const dx = this.segments[at], dy = this.segments[at + 1], dz = this.segments[at + 2];
      const raw = ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy + (point[2] - a[2]) * dz) / Math.max(1e-12, this.segments[at + 3]);
      if (projectedOnly && (raw < 0 || raw > 1)) return;
      const weight = Math.max(0, Math.min(1, raw));
      const x = a[0] + dx * weight, y = a[1] + dy * weight, z = a[2] + dz * weight;
      const distance = (point[0] - x) ** 2 + (point[1] - y) ** 2 + (point[2] - z) ** 2;
      if (distance < best || distance === best && index < segment) { best = distance; segment = index; bestWeight = weight; bestRaw = raw; }
    };
    inspect(Number.isInteger(seed) && seed >= 0 && seed < this.points.length - 1 ? seed : this.seed);
    let count = 1; this.stack[0] = 1;
    while (count) {
      const node = this.stack[--count];
      if (this.distanceToBounds(point, node) > best) continue;
      if (node >= this.base) { inspect(node - this.base); continue; }
      const left = node * 2, right = left + 1;
      const a = this.distanceToBounds(point, left), b = this.distanceToBounds(point, right);
      if (a < b) { if (b <= best) this.stack[count++] = right; if (a <= best) this.stack[count++] = left; }
      else { if (a <= best) this.stack[count++] = left; if (b <= best) this.stack[count++] = right; }
    }
    this.seed = Math.max(0, segment);
    if (segment < 0 || segment === 0 && bestRaw < 0 || segment === this.points.length - 2 && bestRaw > 1) return;
    const a = this.points[segment], at = segment * 4;
    const dx = this.segments[at], dy = this.segments[at + 1], dz = this.segments[at + 2];
    const scale = 1 / Math.sqrt(Math.max(1e-12, this.segments[at + 3]));
    return { segment, weight: bestWeight, point: [a[0] + dx * bestWeight, a[1] + dy * bestWeight, a[2] + dz * bestWeight] as V3,
      tangent: [dx * scale, dy * scale, dz * scale] as V3, height: (segment + bestWeight) * this.spacing };
  }

  /** Derivatives of distance minus material-profile radius, including the segment projection's rotation. */
  gradients(point: V3, hit: NonNullable<ReturnType<PelvicRodQuery['closest']>>, slope: number): [V3, V3, V3] {
    const offset = point.map((value, axis) => value - hit.point[axis]) as V3, distance = Math.hypot(...offset);
    const outward = offset.map((value, axis) => distance > 1e-12 ? value / distance : axis === 0 ? 1 : 0) as V3;
    const a = this.points[hit.segment], b = this.points[hit.segment + 1], span = Math.hypot(...b.map((value, axis) => value - a[axis]));
    const projected = hit.weight > 0 && hit.weight < 1, scale = projected ? slope * this.spacing / Math.max(1e-12, span) : 0;
    const gradient = outward.map((value, axis) => value - scale * hit.tangent[axis]) as V3;
    const rotation = offset.map(value => scale * value / Math.max(1e-12, span));
    return [gradient, gradient.map((value, axis) => (hit.weight - 1) * value + rotation[axis]) as V3,
      gradient.map((value, axis) => -hit.weight * value - rotation[axis]) as V3];
  }

  private renderedSurface(profile: ContactProfile) {
    if (!this.surface || this.surfaceProfile !== profile) {
      this.surfaceProfile = profile;
      this.surface = new PelvicRodSurface(this.points, this.spacing, profile, this.reference);
    }
    return this.surface;
  }
  pose(profile: ContactProfile) { return Float32Array.from(this.renderedSurface(profile).pose); }

  /** Contact on the continuous surface of the displayed rings, with reciprocal rod derivatives. */
  contact(point: V3, profile: ContactProfile, seed = this.seed, maximumGap = Infinity) {
    if (profile.rigid) {
      const hit = this.closest(point, seed);
      if (!hit) return;
      const gap = Math.hypot(...point.map((value, axis) => value - hit.point[axis])) - profileRadius(profile, hit.height);
      if (gap > maximumGap) return;
      return { segment: hit.segment, gap,
        nodes: [hit.segment, hit.segment + 1], gradients: this.gradients(point, hit, profileSlope(profile, hit.height)) };
    }
    return this.renderedSurface(profile).contact(point, seed, maximumGap);
  }
  /** Separate supporting normals are required at an original profile's concave crease. */
  contacts(point: V3, profile: ContactProfile, seed = this.seed, maximumGap = Infinity) {
    if (!profile.rigid) return this.renderedSurface(profile).contacts(point, seed, maximumGap);
    const hit = this.contact(point, profile, seed, maximumGap);
    return hit ? [hit] : [];
  }
}
