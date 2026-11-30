import type { V3 } from './contact-types.ts';

type Edge = { a: number; b: number; rest: number; compliance: number; lambda: number; tensionOnly: boolean };
type Bend = { a: number; b: number; c: number; rest: V3; compliance: number; lambda: V3 };
type Anchor = { node: number; compliance: number; lambda: V3 };
type Coupling = { node: number; supports: number[]; weights: number[]; rest: V3; compliance: V3; lambda: V3 };
type Volume = { nodes: [number, number, number, number]; rest: number; compliance: number; lambda: number };
type LengthLimit = { a: number; b: number; maximum: number; lambda: number };

/** XPBD particles: constraints, inertia and contact determine motion; no animation targets for tissue. */
export class PelvicElasticSystem {
  readonly positions: number[] = [];
  readonly previous: number[] = [];
  readonly rest: number[] = [];
  readonly inverseMass: number[] = [];
  readonly edges: Edge[] = [];
  readonly bends: Bend[] = [];
  readonly anchors: Anchor[] = [];
  readonly couplings: Coupling[] = [];
  readonly volumes: Volume[] = [];
  readonly lengthLimits: LengthLimit[] = [];
  private readonly selectedEdges = new Map<number, Edge[]>();
  previousStep = 1 / 120;

  /** Convert a retained constraint multiplier using the integration step that produced it. */
  constraintForce(lambda: number) { return lambda / (this.previousStep * this.previousStep); }

  add(point: V3, mass: number) {
    const index = this.inverseMass.length;
    this.positions.push(...point); this.previous.push(...point); this.rest.push(...point);
    this.inverseMass.push(mass > 0 ? 1 / mass : 0);
    return index;
  }
  point(index: number): V3 { return this.positions.slice(index * 3, index * 3 + 3) as V3; }
  pin(index: number, point: V3) {
    for (let axis = 0; axis < 3; axis++) this.positions[index * 3 + axis] = this.previous[index * 3 + axis] = point[axis];
  }
  edge(a: number, b: number, stiffness = Infinity, material?: { length: number; tensionOnly: boolean }) {
    const rest = material?.length ?? Math.hypot(...[0, 1, 2].map(axis => this.rest[a * 3 + axis] - this.rest[b * 3 + axis]));
    this.edges.push({ a, b, rest, compliance: 1 / stiffness, lambda: 0, tensionOnly: material?.tensionOnly ?? false });
    this.selectedEdges.clear();
  }
  limitLength(a: number, b: number, maximum: number) {
    this.lengthLimits.push({ a, b, maximum, lambda: 0 });
  }
  /** Unilateral admissibility boundary; it never expands an edge that is shorter than its maximum. */
  solveLengthLimits() {
    for (const limit of this.lengthLimits) {
      const a = limit.a * 3, b = limit.b * 3;
      const dx = this.positions[b] - this.positions[a], dy = this.positions[b + 1] - this.positions[a + 1], dz = this.positions[b + 2] - this.positions[a + 2];
      const distance = Math.hypot(dx, dy, dz), gap = limit.maximum - distance;
      if (distance < 1e-12 || gap >= 0 && limit.lambda === 0) continue;
      const gradient: V3 = [dx / distance, dy / distance, dz / distance];
      limit.lambda = this.contact([limit.a, limit.b], [gradient, [-gradient[0], -gradient[1], -gradient[2]]], gap, limit.lambda);
    }
  }
  bend(a: number, b: number, c: number, stiffness: number) {
    const rest = [0, 1, 2].map(axis => this.rest[a * 3 + axis] - 2 * this.rest[b * 3 + axis] + this.rest[c * 3 + axis]) as V3;
    this.bends.push({ a, b, c, rest, compliance: 1 / Math.max(1e-9, stiffness), lambda: [0, 0, 0] });
  }
  anchor(node: number, stiffness: number) { this.anchors.push({ node, compliance: 1 / stiffness, lambda: [0, 0, 0] }); }
  couple(node: number, support: { nodes: number[]; weights: number[] }, stiffness: V3) {
    const rest = this.point(node);
    support.nodes.forEach((other, index) => { for (let axis = 0; axis < 3; axis++) rest[axis] -= support.weights[index] * this.rest[other * 3 + axis]; });
    this.couplings.push({ node, supports: support.nodes, weights: support.weights, rest, compliance: stiffness.map(value => 1 / value) as V3, lambda: [0, 0, 0] });
  }
  volume(nodes: [number, number, number, number], bulk: number) {
    const rest = this.volumeRatio(nodes);
    if (Math.abs(rest) < 1e-12) throw new Error('Degenerate pelvic support tetrahedron');
    this.volumes.push({ nodes, rest, compliance: 6 / (bulk * Math.abs(rest)), lambda: 0 });
  }
  private volumeRatio([a, b, c, d]: [number, number, number, number]) {
    const p = this.positions, x = p[b * 3] - p[a * 3], y = p[b * 3 + 1] - p[a * 3 + 1], z = p[b * 3 + 2] - p[a * 3 + 2];
    const u = p[c * 3] - p[a * 3], v = p[c * 3 + 1] - p[a * 3 + 1], w = p[c * 3 + 2] - p[a * 3 + 2];
    const i = p[d * 3] - p[a * 3], j = p[d * 3 + 1] - p[a * 3 + 1], k = p[d * 3 + 2] - p[a * 3 + 2];
    return x * (v * k - w * j) + y * (w * i - u * k) + z * (u * j - v * i);
  }
  minimumVolumeRatio() { return this.volumes.reduce((minimum, item) => Math.min(minimum, this.volumeRatio(item.nodes) / item.rest), 1); }
  predict(dt: number) {
    const damping = Math.exp(-dt / 0.045) * dt / this.previousStep;
    for (let index = 0; index < this.inverseMass.length; index++) {
      if (this.inverseMass[index] === 0) continue;
      for (let axis = 0; axis < 3; axis++) {
        const at = index * 3 + axis, current = this.positions[at];
        this.positions[at] += (current - this.previous[at]) * damping;
        this.previous[at] = current;
      }
    }
    this.edges.forEach(edge => { edge.lambda = 0; });
    this.bends.forEach(bend => { bend.lambda = [0, 0, 0]; });
    this.anchors.forEach(anchor => { anchor.lambda = [0, 0, 0]; });
    this.couplings.forEach(coupling => { coupling.lambda = [0, 0, 0]; });
    this.volumes.forEach(volume => { volume.lambda = 0; });
    this.lengthLimits.forEach(limit => { limit.lambda = 0; });
    this.previousStep = dt;
  }
  solve(dt: number) {
    for (const anchor of this.anchors) {
      const w = this.inverseMass[anchor.node], alpha = anchor.compliance / (dt * dt);
      for (let axis = 0; axis < 3; axis++) {
        const at = anchor.node * 3 + axis, error = this.positions[at] - this.rest[at];
        const delta = (-error - alpha * anchor.lambda[axis]) / (w + alpha);
        this.positions[at] += w * delta; anchor.lambda[axis] += delta;
      }
    }
    for (const bend of this.bends) {
      const { a, b, c } = bend, wa = this.inverseMass[a], wb = this.inverseMass[b], wc = this.inverseMass[c];
      const alpha = bend.compliance / (dt * dt), denominator = wa + 4 * wb + wc + alpha;
      if (denominator === 0) continue;
      for (let axis = 0; axis < 3; axis++) {
        const error = this.positions[a * 3 + axis] - 2 * this.positions[b * 3 + axis] + this.positions[c * 3 + axis] - bend.rest[axis];
        const delta = (-error - alpha * bend.lambda[axis]) / denominator;
        this.positions[a * 3 + axis] += wa * delta;
        this.positions[b * 3 + axis] -= 2 * wb * delta;
        this.positions[c * 3 + axis] += wc * delta; bend.lambda[axis] += delta;
      }
    }
    this.solveLengths(dt);
    this.solveVolumes(dt);
    for (const coupling of this.couplings) {
      const w = this.inverseMass[coupling.node];
      const weight = coupling.supports.reduce((sum, node, index) => sum + this.inverseMass[node] * coupling.weights[index] ** 2, w);
      for (let axis = 0; axis < 3; axis++) {
        const at = coupling.node * 3 + axis, alpha = coupling.compliance[axis] / (dt * dt);
        let error = this.positions[at] - coupling.rest[axis];
        coupling.supports.forEach((node, index) => { error -= coupling.weights[index] * this.positions[node * 3 + axis]; });
        const delta = (-error - alpha * coupling.lambda[axis]) / (weight + alpha);
        this.positions[at] += w * delta;
        coupling.supports.forEach((node, index) => { this.positions[node * 3 + axis] -= this.inverseMass[node] * coupling.weights[index] * delta; });
        coupling.lambda[axis] += delta;
      }
    }
  }
  private solveVolumes(dt: number) {
    const p = this.positions, mass = this.inverseMass;
    const gradients = new Float64Array(12);
    for (const volume of this.volumes) {
      const a = volume.nodes[0] * 3, b = volume.nodes[1] * 3, c = volume.nodes[2] * 3, d = volume.nodes[3] * 3, scale = 1 / volume.rest;
      const bx = p[b] - p[a], by = p[b + 1] - p[a + 1], bz = p[b + 2] - p[a + 2];
      const cx = p[c] - p[a], cy = p[c + 1] - p[a + 1], cz = p[c + 2] - p[a + 2];
      const dx = p[d] - p[a], dy = p[d + 1] - p[a + 1], dz = p[d + 2] - p[a + 2];
      gradients[3] = (cy * dz - cz * dy) * scale; gradients[4] = (cz * dx - cx * dz) * scale; gradients[5] = (cx * dy - cy * dx) * scale;
      gradients[6] = (dy * bz - dz * by) * scale; gradients[7] = (dz * bx - dx * bz) * scale; gradients[8] = (dx * by - dy * bx) * scale;
      gradients[9] = (by * cz - bz * cy) * scale; gradients[10] = (bz * cx - bx * cz) * scale; gradients[11] = (bx * cy - by * cx) * scale;
      for (let axis = 0; axis < 3; axis++) gradients[axis] = -gradients[3 + axis] - gradients[6 + axis] - gradients[9 + axis];
      const alpha = volume.compliance / (dt * dt), error = bx * gradients[3] + by * gradients[4] + bz * gradients[5] - 1;
      let denominator = alpha;
      for (let index = 0; index < 4; index++) denominator += mass[volume.nodes[index]] * (gradients[index * 3] ** 2 + gradients[index * 3 + 1] ** 2 + gradients[index * 3 + 2] ** 2);
      if (denominator === 0) continue;
      const delta = (-error - alpha * volume.lambda) / denominator;
      for (let index = 0; index < 4; index++) {
        const node = volume.nodes[index];
        for (let axis = 0; axis < 3; axis++) p[node * 3 + axis] += mass[node] * gradients[index * 3 + axis] * delta;
      }
      volume.lambda += delta;
    }
  }
  private lengthEdges(firstNode: number) {
    if (firstNode === 0) return this.edges;
    let selected = this.selectedEdges.get(firstNode);
    if (!selected) { selected = this.edges.filter(edge => edge.a >= firstNode && edge.b >= firstNode); this.selectedEdges.set(firstNode, selected); }
    return selected;
  }
  solveLengths(dt: number, firstNode = 0, reverse = false) {
    const positions = this.positions, inverseMass = this.inverseMass, dtSquared = dt * dt, edges = this.lengthEdges(firstNode);
    for (let index = 0; index < edges.length; index++) {
      const edge = edges[reverse ? edges.length - 1 - index : index];
      const { a, b } = edge, wa = inverseMass[a], wb = inverseMass[b];
      const atA = a * 3, atB = b * 3;
      const dx = positions[atB] - positions[atA], dy = positions[atB + 1] - positions[atA + 1], dz = positions[atB + 2] - positions[atA + 2];
      const distance = Math.hypot(dx, dy, dz), alpha = edge.compliance / dtSquared;
      if (distance < 1e-12 || wa + wb + alpha === 0) continue;
      const proposed = (edge.rest - distance - alpha * edge.lambda) / (wa + wb + alpha);
      const change = edge.tensionOnly ? Math.min(0, edge.lambda + proposed) - edge.lambda : proposed;
      const cx = dx / distance * change, cy = dy / distance * change, cz = dz / distance * change;
      positions[atA] -= wa * cx; positions[atB] += wb * cx;
      positions[atA + 1] -= wa * cy; positions[atB + 1] += wb * cy;
      positions[atA + 2] -= wa * cz; positions[atB + 2] += wb * cz;
      edge.lambda += change;
    }
  }
  /** Solve coupled rod lengths globally: a tip load must reach the drive without stretching every link. */
  solveChainLengths(dt: number, firstNode: number) {
    const edges = this.lengthEdges(firstNode).filter(edge => this.inverseMass[edge.a] + this.inverseMass[edge.b] > 0);
    const count = edges.length;
    if (!count) return;
    const diagonal = new Float64Array(count), upper = new Float64Array(count), rhs = new Float64Array(count), normals: V3[] = [];
    for (let index = 0; index < count; index++) {
      const edge = edges[index], a = edge.a * 3, b = edge.b * 3;
      const dx = this.positions[b] - this.positions[a], dy = this.positions[b + 1] - this.positions[a + 1], dz = this.positions[b + 2] - this.positions[a + 2];
      const distance = Math.hypot(dx, dy, dz), scale = 1 / Math.max(1e-12, distance), alpha = edge.compliance / (dt * dt);
      normals.push([dx * scale, dy * scale, dz * scale]);
      diagonal[index] = this.inverseMass[edge.a] + this.inverseMass[edge.b] + alpha;
      rhs[index] = edge.rest - distance - alpha * edge.lambda;
      if (index && edges[index - 1].b === edge.a) {
        const before = normals[index - 1], current = normals[index];
        upper[index - 1] = -this.inverseMass[edge.a] * (before[0] * current[0] + before[1] * current[1] + before[2] * current[2]);
      }
    }
    for (let index = 1; index < count; index++) {
      const factor = upper[index - 1] / Math.max(1e-12, diagonal[index - 1]);
      diagonal[index] -= factor * upper[index - 1]; rhs[index] -= factor * rhs[index - 1];
    }
    const delta = new Float64Array(count);
    for (let index = count - 1; index >= 0; index--) delta[index] = (rhs[index] - (index + 1 < count ? upper[index] * delta[index + 1] : 0)) / Math.max(1e-12, diagonal[index]);
    for (let index = 0; index < count; index++) {
      const edge = edges[index], normal = normals[index], change = delta[index];
      for (let axis = 0; axis < 3; axis++) {
        this.positions[edge.a * 3 + axis] -= this.inverseMass[edge.a] * normal[axis] * change;
        this.positions[edge.b * 3 + axis] += this.inverseMass[edge.b] * normal[axis] * change;
      }
      edge.lambda += change;
    }
  }
  /** Unilateral contact; gradients include both tissue and prop particles. */
  contact(nodes: number[], gradients: V3[], gap: number, lambda: number, relaxation = 1, maxCorrection = Infinity) {
    let denominator = 0;
    for (let index = 0; index < nodes.length; index++) {
      const gradient = gradients[index];
      denominator += this.inverseMass[nodes[index]] * (gradient[0] * gradient[0] + gradient[1] * gradient[1] + gradient[2] * gradient[2]);
    }
    if (denominator < 1e-12) return lambda;
    let change = relaxation * (Math.max(0, lambda - gap / denominator) - lambda);
    if (Number.isFinite(maxCorrection)) {
      let largest = 0;
      for (let index = 0; index < nodes.length; index++) {
        const gradient = gradients[index];
        largest = Math.max(largest, this.inverseMass[nodes[index]] * Math.hypot(gradient[0], gradient[1], gradient[2]) * Math.abs(change));
      }
      change *= Math.min(1, maxCorrection / Math.max(1e-12, largest));
    }
    const next = lambda + change;
    for (let index = 0; index < nodes.length; index++) {
      const node = nodes[index], at = node * 3, gradient = gradients[index], mass = this.inverseMass[node];
      this.positions[at] += mass * gradient[0] * change;
      this.positions[at + 1] += mass * gradient[1] * change;
      this.positions[at + 2] += mass * gradient[2] * change;
    }
    return next;
  }
  energy() {
    let value = 0;
    for (const anchor of this.anchors) for (let axis = 0; axis < 3; axis++) value += (this.positions[anchor.node * 3 + axis] - this.rest[anchor.node * 3 + axis]) ** 2 / (2 * anchor.compliance);
    for (const edge of this.edges) if (edge.compliance > 0) {
      const distance = Math.hypot(...[0, 1, 2].map(axis => this.positions[edge.a * 3 + axis] - this.positions[edge.b * 3 + axis]));
      value += (edge.tensionOnly ? Math.max(0, distance - edge.rest) : distance - edge.rest) ** 2 / (2 * edge.compliance);
    }
    for (const bend of this.bends) for (let axis = 0; axis < 3; axis++) value += (this.positions[bend.a * 3 + axis] - 2 * this.positions[bend.b * 3 + axis] + this.positions[bend.c * 3 + axis] - bend.rest[axis]) ** 2 / (2 * bend.compliance);
    for (const coupling of this.couplings) for (let axis = 0; axis < 3; axis++) {
      const error = this.positions[coupling.node * 3 + axis] - coupling.rest[axis] - coupling.supports.reduce((sum, node, index) => sum + this.positions[node * 3 + axis] * coupling.weights[index], 0);
      value += error * error / (2 * coupling.compliance[axis]);
    }
    for (const volume of this.volumes) value += (this.volumeRatio(volume.nodes) / volume.rest - 1) ** 2 / (2 * volume.compliance);
    return value;
  }
}
