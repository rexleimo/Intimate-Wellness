import { length, sub } from './contact-math.ts';
import { pelvicSegmentRadii } from './pelvic-rod-query.ts';
import type { ContactPart, ContactProfile, V3 } from './contact-types.ts';
import type { PelvicElasticSystem } from './pelvic-elastic-system.ts';
import type { PelvicRodContact } from './pelvic-rod-contact.ts';
import type { PelvicRodQuery } from './pelvic-rod-query.ts';
import { PELVIC_ACTIVE_CONTACT_HALO, type PelvicConstraintSink } from './pelvic-constraint-system.ts';
import type { PelvicBoneQuery } from './pelvic-bone-query.ts';

export type PelvicEmbedding = { nodes: number[]; weights: number[] };
type Sample = PelvicEmbedding & { rest: V3; constraintNodes: number[]; gradients: V3[]; segment: number };
type SampleNode = { start: number; end: number; minimum: V3; maximum: V3; left?: SampleNode; right?: SampleNode };
type Region = { start: number; end: number; bounds: number[]; nodes: number[]; outsideWeight: number; tree: SampleNode };
const EMBEDDED_LEAF_SIZE = 4;

type ContactQuery = {
  system: PelvicElasticSystem; rod: number[]; points: V3[]; profile: ContactProfile; query: PelvicRodQuery; contact: PelvicRodContact;
  solve: boolean; refresh: boolean; penetrationsOnly: boolean; updateRod: () => void;
  collect?: PelvicConstraintSink;
};

/** Contact on the displayed embedded solid, with reciprocal corrections on its cage nodes. */
export class PelvicEmbeddedContact {
  private samples: Sample[] = [];
  private active: number[] = [];
  private regions: Region[] = [];
  private profileGeometry?: { length: number; segments: number; rings: Float64Array; radii: Float64Array; radius: number };
  lambda: Float64Array;
  boneLambda = new Float64Array(0);

  constructor(parts: { part: ContactPart; vertices: PelvicEmbedding[] }[]) {
    for (const { part, vertices } of parts) {
      const start = this.samples.length, bounds = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
      for (const point of part.points) for (let axis = 0; axis < 3; axis++) {
        bounds[axis] = Math.min(bounds[axis], point[axis]); bounds[axis + 3] = Math.max(bounds[axis + 3], point[axis]);
      }
      const sample = (indices: number[], barycentric: number[]) => {
        const coefficients = new Map<number, number>(), rest: V3 = [0, 0, 0];
        indices.forEach((vertex, at) => {
          const weight = barycentric[at];
          for (let axis = 0; axis < 3; axis++) rest[axis] += part.points[vertex][axis] * weight;
          vertices[vertex].nodes.forEach((node, index) => coefficients.set(node,
            (coefficients.get(node) ?? 0) + weight * vertices[vertex].weights[index]));
        });
        const entries = [...coefficients].filter(([, weight]) => Math.abs(weight) > 1e-14);
        const nodes = entries.map(([node]) => node), weights = entries.map(([, weight]) => weight);
        const constraintNodes = [...nodes, 0, 0], gradients: V3[] = constraintNodes.map(() => [0, 0, 0]);
        this.samples.push({ rest, nodes, weights, constraintNodes, gradients, segment: -1 });
      };
      part.points.forEach((_point, index) => sample([index], [1]));
      const edges = new Set<string>();
      for (const face of part.faces) {
        let longest = 0;
        for (let side = 0; side < 3; side++) {
          const a = Math.min(face[side], face[(side + 1) % 3]), b = Math.max(face[side], face[(side + 1) % 3]);
          const distance = length(sub(part.points[a], part.points[b])); longest = Math.max(longest, distance);
          const key = `${a}/${b}`;
          if (edges.has(key)) continue;
          edges.add(key);
          // Include the midpoint and sample the complete original edge at no more than 2 mm.
          const divisions = Math.max(2, Math.ceil(distance / 0.002));
          for (const t of new Set([0.5, ...Array.from({ length: divisions - 1 }, (_value, at) => (at + 1) / divisions)])) sample([a, b], [1 - t, t]);
        }
        sample(face, [1 / 3, 1 / 3, 1 / 3]);
        const divisions = Math.max(3, Math.ceil(longest / 0.002));
        for (let a = 1; a < divisions - 1; a++) for (let b = 1; b < divisions - a; b++) {
          const c = divisions - a - b;
          if (a === b && b === c) continue;
          sample(face, [a / divisions, b / divisions, c / divisions]);
        }
      }
      const outsideWeight = Math.max(0, ...vertices.map(vertex => vertex.weights.reduce((sum, weight) => sum + Math.max(0, -weight), 0)));
      const end = this.samples.length;
      const buildTree = (from: number, to: number): SampleNode => {
        const minimum: V3 = [Infinity, Infinity, Infinity], maximum: V3 = [-Infinity, -Infinity, -Infinity];
        for (let index = from; index < to; index++) {
          const point = this.samples[index].rest;
          for (let axis = 0; axis < 3; axis++) {
            minimum[axis] = Math.min(minimum[axis], point[axis]); maximum[axis] = Math.max(maximum[axis], point[axis]);
          }
        }
        if (to - from <= EMBEDDED_LEAF_SIZE) return { start: from, end: to, minimum, maximum };
        const middle = (from + to) >> 1;
        return { start: from, end: to, minimum, maximum, left: buildTree(from, middle), right: buildTree(middle, to) };
      };
      this.regions.push({ start, end, bounds, nodes: [...new Set(vertices.flatMap(vertex => vertex.nodes))], outsideWeight, tree: buildTree(start, end) });
    }
    this.active = this.samples.map((_sample, index) => index);
    this.lambda = new Float64Array(this.samples.length);
  }

  private geometry(profile: ContactProfile, segments: number) {
    const cached = this.profileGeometry;
    let unchanged = cached?.length === profile.length && cached.segments === segments && cached.rings.length === profile.rings.length * 2;
    for (let index = 0; unchanged && index < profile.rings.length; index++) {
      const ring = profile.rings[index];
      unchanged = cached!.rings[index * 2] === ring.height && cached!.rings[index * 2 + 1] === ring.radius;
    }
    if (unchanged) return cached!;
    const radii = pelvicSegmentRadii(profile, segments);
    return this.profileGeometry = { length: profile.length, segments, radii,
      rings: Float64Array.from(profile.rings.flatMap(ring => [ring.height, ring.radius])),
      radius: Math.max(...profile.rings.map(ring => ring.radius)) + 0.002 };
  }

  /** The same displayed solid embedding participates in bone separation, not just prop contact. */
  minimumBoneClearance(system: PelvicElasticSystem, geometry: PelvicBoneQuery, minimum = Infinity) {
    for (const sample of this.samples) {
      const point: V3 = [...sample.rest];
      sample.nodes.forEach((node, slot) => {
        for (let axis = 0; axis < 3; axis++) point[axis] += sample.weights[slot] * (system.positions[node * 3 + axis] - system.rest[node * 3 + axis]);
      });
      const padding = Math.max(0, minimum);
      if (!geometry.near(point, padding)) continue;
      for (const hit of geometry.query(point, padding)) minimum = Math.min(minimum, hit.gap);
    }
    return minimum;
  }

  /** Collect nearby constraints independently of the finite all-sample readout. */
  queryBones(system: PelvicElasticSystem, geometry: PelvicBoneQuery, collect?: PelvicConstraintSink) {
    const count = this.samples.length;
    if (this.boneLambda.length !== count * geometry.bones.length) this.boneLambda = new Float64Array(count * geometry.bones.length);
    let clearance = Infinity;
    for (const region of this.regions) {
      const offsets = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
      for (const node of region.nodes) for (let axis = 0; axis < 3; axis++) {
        const shift = system.positions[node * 3 + axis] - system.rest[node * 3 + axis];
        offsets[axis] = Math.min(offsets[axis], shift); offsets[axis + 3] = Math.max(offsets[axis + 3], shift);
      }
      for (let axis = 0; axis < 3; axis++) {
        const spread = (offsets[axis + 3] - offsets[axis]) * region.outsideWeight;
        offsets[axis] -= spread; offsets[axis + 3] += spread;
      }
      if (!geometry.overlapsBounds(region.bounds.map((value, index) => value + offsets[index]), 0.002)) continue;
      for (let index = region.start; index < region.end; index++) {
        const sample = this.samples[index], point: V3 = [...sample.rest];
        sample.nodes.forEach((node, slot) => {
          for (let axis = 0; axis < 3; axis++) point[axis] += sample.weights[slot] * (system.positions[node * 3 + axis] - system.rest[node * 3 + axis]);
        });
        if (!geometry.near(point, 0.002)) continue;
        for (const hit of geometry.query(point, 0.002)) {
          clearance = Math.min(clearance, hit.gap);
          const slot = geometry.bones.findIndex(bone => bone.id === hit.bone) * count + index;
          if (collect && (hit.gap < 0.002 || this.boneLambda[slot] > 0)) collect({ nodes: [...sample.nodes],
            gradients: sample.weights.map(weight => hit.normal.map(value => value * weight) as V3), gap: hit.gap,
            lambda: this.boneLambda[slot], unilateral: true, commit: value => { this.boneLambda[slot] = value; } });
          else if (!collect && hit.gap >= 0.002) this.boneLambda[slot] = 0;
        }
      }
    }
    return clearance;
  }

  query({ system, rod, points, profile, query, contact, solve, refresh, penetrationsOnly, updateRod, collect }: ContactQuery) {
    const bounds = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    const { radius, radii } = this.geometry(profile, points.length - 1);
    query.setRadii(radii);
    for (const point of points) for (let axis = 0; axis < 3; axis++) {
      bounds[axis] = Math.min(bounds[axis], point[axis] - radius); bounds[axis + 3] = Math.max(bounds[axis + 3], point[axis] + radius);
    }
    const candidates: number[] = [], root: V3 = [0, 0, 0], point: V3 = [0, 0, 0];
    const positions = system.positions, rest = system.rest;
    let residual = 0, normalForce = 0;
    const visit = (index: number, offsets?: number[]) => {
      const sample = this.samples[index], origin = sample.rest;
      if (offsets && (origin[0] + offsets[3] < bounds[0] || origin[0] + offsets[0] > bounds[3] ||
        origin[1] + offsets[4] < bounds[1] || origin[1] + offsets[1] > bounds[4] ||
        origin[2] + offsets[5] < bounds[2] || origin[2] + offsets[2] > bounds[5])) {
         if (solve && !collect) this.lambda[index] = 0; return;
      }
      let x = origin[0], y = origin[1], z = origin[2];
      for (let at = 0; at < sample.nodes.length; at++) {
        const node = sample.nodes[at] * 3, weight = sample.weights[at];
        x += weight * (positions[node] - rest[node]); y += weight * (positions[node + 1] - rest[node + 1]); z += weight * (positions[node + 2] - rest[node + 2]);
      }
      if (x < bounds[0] || x > bounds[3] || y < bounds[1] || y > bounds[4] || z < bounds[2] || z > bounds[5]) { if (solve && !collect) this.lambda[index] = 0; return; }
      point[0] = x; point[1] = y; point[2] = z;
      // Positive multipliers still need their release correction, even after their sample moves away.
      if (this.lambda[index] === 0 && !query.near(point, 0.002 + 1e-12)) return;
      const hit = query.contact(point, profile, sample.segment);
      if (!hit) { if (solve && !collect) this.lambda[index] = 0; return; }
      sample.segment = hit.segment;
      const gap = hit.gap;
      if (gap < 0.002 || this.lambda[index] > 0) candidates.push(index);
      if (gap >= (collect ? PELVIC_ACTIVE_CONTACT_HALO : 0) && (this.lambda[index] === 0 || solve && penetrationsOnly)) return;
      const [gradient, ...rodGradients] = hit.gradients, rodNodes = hit.nodes.map(node => rod[node]);
      const count = sample.nodes.length;
      if (solve) {
        for (let at = 0; at < sample.nodes.length; at++) for (let axis = 0; axis < 3; axis++) sample.gradients[at][axis] = gradient[axis] * sample.weights[at];
        const nodes = [...sample.nodes, ...rodNodes], gradients = [...sample.gradients.slice(0, count), ...rodGradients];
        if (collect) collect({ nodes, gradients: gradients.map(value => [...value] as V3),
          gap, lambda: this.lambda[index], unilateral: true, commit: value => { this.lambda[index] = value; } });
        else {
          this.lambda[index] = contact.solve(nodes, gradients, gap, this.lambda[index], profile.rigid ? 1 : 0.65, 0.0005);
          if (rodNodes.some(node => system.inverseMass[node])) updateRod();
        }
      } else {
        residual = Math.max(residual, -gap);
        const force = system.constraintForce(this.lambda[index]); normalForce += force * length(gradient);
        rodNodes.forEach((node, slot) => {
          if (!system.inverseMass[node]) for (let axis = 0; axis < 3; axis++) root[axis] += force * rodGradients[slot][axis];
        });
      }
    };
    const visitTree = (node: SampleNode, offsets: number[]) => {
      if (node.minimum[0] + offsets[3] < bounds[0] || node.maximum[0] + offsets[0] > bounds[3] ||
        node.minimum[1] + offsets[4] < bounds[1] || node.maximum[1] + offsets[1] > bounds[4] ||
        node.minimum[2] + offsets[5] < bounds[2] || node.maximum[2] + offsets[2] > bounds[5]) {
        if (solve && !collect) this.lambda.fill(0, node.start, node.end);
        return;
      }
      if (node.left && node.right) { visitTree(node.left, offsets); visitTree(node.right, offsets); return; }
      for (let index = node.start; index < node.end; index++) visit(index, offsets);
    };
    if (solve && !refresh) for (const index of this.active) visit(index);
    else for (const region of this.regions) {
      // Affine coordinates may extrapolate beyond the cage; negative-weight mass widens the conservative bound.
      const offsets = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
      for (const node of region.nodes) for (let axis = 0; axis < 3; axis++) {
        const shift = system.positions[node * 3 + axis] - system.rest[node * 3 + axis];
        offsets[axis] = Math.min(offsets[axis], shift - 1e-12); offsets[axis + 3] = Math.max(offsets[axis + 3], shift + 1e-12);
      }
      for (let axis = 0; axis < 3; axis++) {
        const spread = (offsets[axis + 3] - offsets[axis]) * region.outsideWeight;
        offsets[axis] -= spread; offsets[axis + 3] += spread;
      }
      if ([0, 1, 2].some(axis => region.bounds[axis + 3] + offsets[axis + 3] < bounds[axis] || region.bounds[axis] + offsets[axis] > bounds[axis + 3])) {
        if (solve && !collect) this.lambda.fill(0, region.start, region.end); continue;
      }
      const box = region.bounds.map((value, index) => value + offsets[index]);
      if (!query.overlapsBounds(box, 0.002 + 1e-12)) {
        let loaded = false;
        for (let index = region.start; index < region.end; index++) if (this.lambda[index] !== 0) { loaded = true; break; }
        if (!loaded) continue;
      }
      visitTree(region.tree, offsets);
    }
    if (solve && refresh) this.active = candidates;
    return { residual, normalForce, root };
  }
}
