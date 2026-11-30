import { add, cross, dot, length, mul, sub } from './contact-math.ts';
import type { ContactStation, V3 } from './contact-types.ts';
import { pelvicDisplayInner, pelvicDisplayStencil, PELVIC_DISPLAY_ROWS, PELVIC_DISPLAY_SIDES, PELVIC_DISPLAY_STEP } from './pelvic-display-surface.ts';
import { pelvicWallDirector, pelvicWallStencil } from './pelvic-wall-geometry.ts';
import { projectPelvicRimVector } from './pelvic-wall-contact.ts';

const SIDES = PELVIC_DISPLAY_SIDES, ROWS = PELVIC_DISPLAY_ROWS, COUNT = SIDES * ROWS;
const stencils = Array.from({ length: COUNT }, (_value, index) => pelvicDisplayStencil(index));
const coarseSides = SIDES / PELVIC_DISPLAY_STEP;
stencils.push(Array.from({ length: coarseSides }, (_value, side) => ({ node: (ROWS - 1) / PELVIC_DISPLAY_STEP * coarseSides + side, weight: 1 / coarseSides })));
const innerVertex = (vertex: number) => vertex >= COUNT * 2 ? COUNT : vertex % COUNT;
const offsetVertex = (vertex: number) => vertex >= COUNT && vertex !== COUNT * 2;
type Director = ReturnType<typeof pelvicWallDirector>;

/** Evaluate the exact display sheet once per nonlinear trial; contact cannot move display vertices separately. */
export class PelvicDisplayContactSurface {
  private inner: V3[] = [];
  private directors = new Map<number, Director>();
  private cap?: { center: V3; normal: V3; magnitude: number; orientation: number };
  readonly thickness: number[];
  constructor(readonly rows: ContactStation[]) {
    this.thickness = Array.from({ length: ROWS }, (_value, row) => {
      const segment = Math.min(rows.length - 2, Math.floor(row / PELVIC_DISPLAY_STEP));
      const fraction = (row - segment * PELVIC_DISPLAY_STEP) / PELVIC_DISPLAY_STEP;
      return rows[segment].thickness * (1 - fraction) + rows[segment + 1].thickness * fraction;
    });
  }
  update(positions: readonly number[]) {
    const count = this.rows.length * (SIDES / PELVIC_DISPLAY_STEP);
    this.inner = pelvicDisplayInner(Array.from({ length: count }, (_value, node) => positions.slice(node * 3, node * 3 + 3) as V3));
    this.directors.clear();
    this.cap = undefined;
  }
  director(node: number) {
    let director = this.directors.get(node);
    if (!director) {
      const row = Math.floor(node / SIDES);
      director = pelvicWallDirector(index => this.inner[index], this.rows, node, SIDES, this.thickness[row],
        row === 0 ? this.rows[0].tangent : undefined, ROWS);
      this.directors.set(node, director);
    }
    return director;
  }
  point(vertex: number): V3 {
    if (vertex >= COUNT * 2) {
      const cap = this.capDirector();
      return vertex === COUNT * 2 ? cap.center : add(cap.center, mul(cap.normal, this.thickness.at(-1)!));
    }
    const node = vertex % COUNT, point = this.inner[node];
    if (vertex < COUNT) return point;
    const director = this.director(node);
    return point.map((value, axis) => value + director.normal[axis] * director.thickness) as V3;
  }
  capDirector() {
    if (this.cap) return this.cap;
    const ring = this.inner.slice(-SIDES), center = mul(ring.reduce((sum, point) => add(sum, point), [0, 0, 0] as V3), 1 / SIDES);
    const area = ring.reduce((sum, point, side) => add(sum, cross(sub(point, center), sub(ring[(side + 1) % SIDES], center))), [0, 0, 0] as V3);
    const magnitude = length(area), orientation = dot(area, this.rows.at(-1)!.tangent) < 0 ? -1 : 1;
    if (magnitude < 1e-16) throw new Error('Degenerate cervical display cap');
    return this.cap = { center, magnitude, orientation, normal: mul(area, orientation / magnitude) };
  }
  capGradient(normal: V3, accumulate: (vertex: number, gradient: V3) => void) {
    const cap = this.capDirector(), dual = mul(sub(normal, mul(cap.normal, dot(normal, cap.normal))),
      this.thickness.at(-1)! * cap.orientation / cap.magnitude);
    const start = COUNT - SIDES;
    for (let side = 0; side < SIDES; side++) {
      const span = sub(this.inner[start + (side + 1) % SIDES], this.inner[start + (side + SIDES - 1) % SIDES]);
      accumulate(start + side, cross(span, dual));
    }
  }
}

/** Exact chain rule: a display vertex/edge/face transfers its correction to the same solved sheet. */
export class PelvicDisplayContactSample {
  broadphaseSource?: number;
  segment = -1;
  readonly thicknessBound: number;
  private mapped?: { nodes: number[]; weights: number[]; dependencies: number[]; constraints: number[]; gradients: V3[]; slots: Map<number, number> };
  constructor(private readonly surface: PelvicDisplayContactSurface, private readonly vertices: number[], private readonly barycentric: number[]) {
    this.thicknessBound = vertices.some(offsetVertex) ?
      Math.max(...vertices.map(vertex => surface.thickness[Math.min(ROWS - 1, Math.floor(innerVertex(vertex) / SIDES))])) : 0;
  }
  private mapping() {
    if (this.mapped) return this.mapped;
    const weights = new Map<number, number>(), dependencies = new Set<number>();
    this.vertices.forEach((vertex, slot) => {
      const node = innerVertex(vertex);
      for (const entry of stencils[node]) {
        weights.set(entry.node, (weights.get(entry.node) ?? 0) + entry.weight * this.barycentric[slot]);
        dependencies.add(entry.node);
      }
      if (offsetVertex(vertex) && node < COUNT) {
        const stencil = pelvicWallStencil(node, ROWS, SIDES);
        for (const other of [...stencil.alongNodes, ...stencil.aroundNodes]) for (const entry of stencils[other]) dependencies.add(entry.node);
      }
    });
    // Rim gradients may acquire a balancing contribution on every coarse entry node.
    const coarseSides = SIDES / PELVIC_DISPLAY_STEP;
    if ([...dependencies].some(node => node < coarseSides)) for (let node = 0; node < coarseSides; node++) dependencies.add(node);
    const nodes = [...weights.keys()], involved = [...dependencies], constraints = [...involved, 0, 0];
    return this.mapped = { nodes, weights: nodes.map(node => weights.get(node)!), dependencies: involved, constraints,
      gradients: constraints.map(() => [0, 0, 0]), slots: new Map(involved.map((node, slot) => [node, slot])) };
  }
  get nodes() { return this.mapping().nodes; }
  get weights() { return this.mapping().weights; }
  get tissueNodes() { return this.mapping().dependencies; }
  get constraintNodes() { return this.mapping().constraints; }
  get gradients() { return this.mapping().gradients; }
  broadphasePoint(_positions: readonly number[], target: V3 = [0, 0, 0]): V3 {
    target[0] = target[1] = target[2] = 0;
    this.vertices.forEach((vertex, slot) => {
      const node = innerVertex(vertex), point = this.surface.point(node === COUNT ? COUNT * 2 : node);
      for (let axis = 0; axis < 3; axis++) target[axis] += point[axis] * this.barycentric[slot];
    });
    return target;
  }
  point(_positions: readonly number[]): V3 {
    const result: V3 = [0, 0, 0];
    this.vertices.forEach((vertex, slot) => {
      const point = this.surface.point(vertex);
      for (let axis = 0; axis < 3; axis++) result[axis] += point[axis] * this.barycentric[slot];
    });
    return result;
  }
  projectGradient(normal: V3, ignoreRim = false) {
    const mapping = this.mapping(), vector = new Map<number, V3>();
    const accumulate = (vertex: number, value: V3, weight: number) => {
      for (const entry of stencils[vertex]) {
        const previous = vector.get(entry.node) ?? [0, 0, 0];
        for (let axis = 0; axis < 3; axis++) previous[axis] += value[axis] * weight * entry.weight;
        vector.set(entry.node, previous);
      }
    };
    this.vertices.forEach((vertex, slot) => {
      const node = innerVertex(vertex), weight = this.barycentric[slot];
      accumulate(node, normal, weight);
      if (!offsetVertex(vertex)) return;
      if (node === COUNT) { this.surface.capGradient(normal, (other, gradient) => accumulate(other, gradient, weight)); return; }
      const director = this.surface.director(node);
      let dual = mul(sub(normal, mul(director.normal, dot(normal, director.normal))),
        director.thickness / Math.max(1e-12, director.magnitude));
      if (director.entryTangent) dual = sub(dual, mul(director.entryTangent, dot(dual, director.entryTangent)));
      const around = cross(director.along, dual), along = cross(dual, director.around);
      director.aroundNodes.forEach((other, index) => accumulate(other, around, weight * (index ? -1 : 1)));
      director.alongNodes.forEach((other, index) => accumulate(other, along, weight * (index ? -1 : 1)));
    });
    if (!ignoreRim) projectPelvicRimVector(vector, this.surface.rows[0].tangent);
    mapping.gradients.forEach(value => { value[0] = value[1] = value[2] = 0; });
    for (const [node, value] of vector) {
      const slot = mapping.slots.get(node);
      if (slot !== undefined) mapping.gradients[slot] = value;
    }
  }
}

/** Displayed vertices, edge midpoints and triangle centers, including both cervical cap surfaces. */
export function pelvicDisplayContactSamples(surface: PelvicDisplayContactSurface, closedCap = true) {
  const samples: PelvicDisplayContactSample[] = [], edges = new Set<string>();
  const add = (vertices: number[]) => { samples.push(new PelvicDisplayContactSample(surface, vertices, vertices.map(() => 1 / vertices.length))); };
  for (let vertex = 0; vertex < COUNT * 2; vertex++) add([vertex]);
  const face = (vertices: number[]) => {
    add(vertices);
    for (let side = 0; side < 3; side++) {
      const a = Math.min(vertices[side], vertices[(side + 1) % 3]), b = Math.max(vertices[side], vertices[(side + 1) % 3]);
      const key = `${a}/${b}`;
      if (!edges.has(key)) { edges.add(key); add([a, b]); }
    }
  };
  for (let row = 0; row < ROWS; row++) for (let side = 0; side < SIDES; side++) {
    const a = row * SIDES + side, b = row * SIDES + (side + 1) % SIDES;
    if (row) {
      const c = a - SIDES, d = b - SIDES;
      face([c, a, b]); face([c, b, d]); face([c + COUNT, b + COUNT, a + COUNT]); face([c + COUNT, d + COUNT, b + COUNT]);
    } else { face([a, b, a + COUNT]); face([b, b + COUNT, a + COUNT]); }
  }
  if (!closedCap) {
    for (let side = 0; side < SIDES; side++) {
      const a = COUNT - SIDES + side, b = COUNT - SIDES + (side + 1) % SIDES;
      face([a, a + COUNT, b]); face([b, a + COUNT, b + COUNT]);
    }
    return samples;
  }
  // The long fan triangles need interior samples as well as their edge/face witnesses.
  // All points remain barycentric combinations of the actual displayed triangles.
  const center = surface.point(COUNT * 2), radius = Math.max(...Array.from({ length: SIDES }, (_value, side) =>
    length(sub(surface.point(COUNT - SIDES + side), center))));
  const divisions = Math.max(1, Math.ceil(radius / 0.001));
  for (const offset of [0, COUNT]) {
    const middle = COUNT * 2 + Number(offset > 0);
    add([middle]);
    for (let side = 0; side < SIDES; side++) {
      const a = COUNT - SIDES + side + offset, b = COUNT - SIDES + (side + 1) % SIDES + offset;
      face([a, middle, b]);
      for (let step = 1; step < divisions; step++) for (const along of [0, 0.5]) {
        const radial = step / divisions;
        samples.push(new PelvicDisplayContactSample(surface, [middle, a, b], [1 - radial, radial * (1 - along), radial * along]));
      }
    }
  }
  return samples;
}
