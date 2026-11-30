import { cross, dot, mul, sub } from './contact-math.ts';
import { pelvicWallContacts, pelvicWallDirector, pelvicWallStencil, PELVIC_ROWS, PELVIC_SIDES } from './pelvic-wall-geometry.ts';
import type { ContactStation, V3 } from './contact-types.ts';

type Director = ReturnType<typeof pelvicWallDirector>;
type Vertex = { node: number; outer: boolean; weight: number; director?: Director };

/** Orthogonal projection for the fixed-centroid, planar entrance, applied to forces or motion. */
export function projectPelvicRimVector(vector: Map<number, V3>, tangent: V3) {
  if (![...vector.keys()].some(node => node < PELVIC_SIDES)) return;
  const mean: V3 = [0, 0, 0];
  for (let node = 0; node < PELVIC_SIDES; node++) {
    const value = vector.get(node);
    if (value) for (let axis = 0; axis < 3; axis++) mean[axis] += value[axis] / PELVIC_SIDES;
  }
  for (let node = 0; node < PELVIC_SIDES; node++) {
    let value = vector.get(node);
    if (!value) { value = [0, 0, 0]; vector.set(node, value); }
    const centered = sub(value, mean), projected = sub(centered, mul(tangent, dot(centered, tangent)));
    for (let axis = 0; axis < 3; axis++) value[axis] = projected[axis];
  }
}

/** A displayed wall sample and the transpose Jacobian that transfers its load to the sheet. */
export class PelvicWallContactSample {
  readonly nodes: number[];
  readonly tissueNodes: number[];
  readonly constraintNodes: number[];
  readonly gradients: V3[];
  readonly thicknessBound: number;
  broadphaseSource?: number;
  segment = -1;
  private readonly vertices: Vertex[];
  private readonly slots: Map<number, number>;
  private readonly rim: number[];

  constructor(vertices: number[], readonly weights: number[], private readonly rows: ContactStation[]) {
    const count = PELVIC_ROWS * PELVIC_SIDES;
    this.vertices = vertices.map((vertex, index) => ({ node: vertex % count, outer: vertex >= count, weight: weights[index] }));
    this.nodes = this.vertices.map(vertex => vertex.node);
    const thickness = this.vertices.some(vertex => vertex.outer) ? Math.max(...this.vertices.map(vertex => rows[Math.floor(vertex.node / PELVIC_SIDES)].thickness)) : 0;
    this.thicknessBound = thickness * weights.reduce((sum, weight) => sum + Math.abs(weight), 0);
    const dependencies = new Set(this.nodes);
    for (const vertex of this.vertices) if (vertex.outer) {
      const stencil = pelvicWallStencil(vertex.node, rows.length);
      for (const node of [...stencil.aroundNodes, ...stencil.alongNodes]) dependencies.add(node);
    }
    if ([...dependencies].some(node => node < PELVIC_SIDES)) for (let node = 0; node < PELVIC_SIDES; node++) dependencies.add(node);
    this.tissueNodes = [...dependencies];
    this.slots = new Map(this.tissueNodes.map((node, slot) => [node, slot]));
    this.rim = this.tissueNodes.flatMap((node, slot) => node < PELVIC_SIDES ? [slot] : []);
    this.constraintNodes = [...this.tissueNodes, 0, 0];
    this.gradients = this.constraintNodes.map(() => [0, 0, 0]);
  }

  /** Cheap conservative center: every outer vertex lies within its wall thickness of this inner weighted point. */
  broadphasePoint(positions: readonly number[], target: V3 = [0, 0, 0]): V3 {
    let x = 0, y = 0, z = 0;
    for (const vertex of this.vertices) {
      const at = vertex.node * 3;
      x += positions[at] * vertex.weight; y += positions[at + 1] * vertex.weight; z += positions[at + 2] * vertex.weight;
    }
    target[0] = x; target[1] = y; target[2] = z;
    return target;
  }

  point(positions: readonly number[]): V3 {
    const read = (node: number): V3 => [positions[node * 3], positions[node * 3 + 1], positions[node * 3 + 2]];
    let x = 0, y = 0, z = 0;
    for (const vertex of this.vertices) {
      const at = vertex.node * 3;
      let px = positions[at], py = positions[at + 1], pz = positions[at + 2];
      if (vertex.outer) {
        vertex.director = pelvicWallDirector(read, this.rows, vertex.node);
        const thickness = vertex.director.thickness, normal = vertex.director.normal;
        px += normal[0] * thickness; py += normal[1] * thickness; pz += normal[2] * thickness;
      }
      x += px * vertex.weight; y += py * vertex.weight; z += pz * vertex.weight;
    }
    return [x, y, z];
  }

  /** Call after point(), before any particle changes; include the normal derivative and its bending moment. */
  projectGradient(gradient: V3, ignoreRim = false) {
    this.gradients.forEach(value => { value[0] = value[1] = value[2] = 0; });
    const accumulate = (node: number, value: V3, weight: number) => {
      const target = this.gradients[this.slots.get(node)!];
      for (let axis = 0; axis < 3; axis++) target[axis] += value[axis] * weight;
    };
    for (const vertex of this.vertices) {
      accumulate(vertex.node, gradient, vertex.weight);
      if (!vertex.director) continue;
      const director = vertex.director;
      let dual = mul(director.magnitude > 1e-12 ? sub(gradient, mul(director.normal, dot(gradient, director.normal))) : gradient,
        director.thickness / Math.max(1e-12, director.magnitude));
      if (director.entryTangent) dual = sub(dual, mul(director.entryTangent, dot(dual, director.entryTangent)));
      const around = cross(director.along, dual), along = cross(dual, director.around);
      director.aroundNodes.forEach((node, index) => accumulate(node, around, vertex.weight * (index ? -1 : 1)));
      director.alongNodes.forEach((node, index) => accumulate(node, along, vertex.weight * (index ? -1 : 1)));
    }
    if (this.rim.length && !ignoreRim) {
      const tangent = this.rows[0].tangent, mean: V3 = [0, 0, 0];
      for (const slot of this.rim) for (let axis = 0; axis < 3; axis++) mean[axis] += this.gradients[slot][axis] / this.rim.length;
      for (const slot of this.rim) {
        const gradient = this.gradients[slot];
        const centered = sub(gradient, mean), axial = dot(centered, tangent);
        for (let axis = 0; axis < 3; axis++) gradient[axis] = centered[axis] - tangent[axis] * axial;
      }
    }
  }
}

/** Both displayed sheets and the open rim participate in reciprocal contact. The closure uses its finite-face query. */
export function pelvicWallContactSamples(rows: ContactStation[]) {
  const count = PELVIC_ROWS * PELVIC_SIDES, inner = pelvicWallContacts();
  const samples = inner.map(sample => new PelvicWallContactSample(sample.nodes, sample.weights, rows));
  inner.forEach((sample, index) => {
    const outer = new PelvicWallContactSample(sample.nodes.map(node => node + count), sample.weights, rows);
    outer.broadphaseSource = index;
    samples.push(outer);
  });
  for (let side = 0; side < PELVIC_SIDES; side++) {
    const a = side, b = (side + 1) % PELVIC_SIDES;
    for (const nodes of [[a, a + count], [b, a + count], [a, b, a + count], [b, b + count, a + count]]) {
      samples.push(new PelvicWallContactSample(nodes, nodes.map(() => 1 / nodes.length), rows));
    }
  }
  return samples;
}
