import { PelvicElasticSystem } from './pelvic-elastic-system.ts';
import { PelvicMaterialContact, type PelvicNodalVector } from './pelvic-material-contact.ts';
import type { V3 } from './contact-types.ts';

/** Project contact mobility through the inextensible rod chain before assigning the tissue/rod correction. */
export class PelvicRodContact {
  private readonly edges;
  private readonly projected: Float64Array;
  private readonly normals: Float64Array;
  private readonly diagonal: Float64Array;
  private readonly upper: Float64Array;
  private readonly lower: Float64Array;
  private readonly multipliers: Float64Array;
  private start = -1;
  private readonly material?: PelvicMaterialContact;
  constructor(private readonly system: PelvicElasticSystem, private readonly rod: number[], project?: (vector: PelvicNodalVector) => void) {
    if (project) this.material = new PelvicMaterialContact(system, rod[0], project);
    this.edges = system.edges.filter(edge => edge.a >= rod[0] && edge.b >= rod[0]);
    this.projected = new Float64Array(rod.length * 3);
    this.normals = new Float64Array(this.edges.length * 3);
    this.diagonal = new Float64Array(this.edges.length);
    this.upper = new Float64Array(this.edges.length);
    this.lower = new Float64Array(this.edges.length);
    this.multipliers = new Float64Array(this.edges.length);
  }
  /** Linearize the current chain; an earlier contact can change its length Jacobian. */
  prepare() {
    const mass = this.system.inverseMass, p = this.system.positions, normals = this.normals;
    const diagonal = this.diagonal, upper = this.upper, lower = this.lower;
    this.start = this.edges.findIndex(edge => mass[edge.a] + mass[edge.b] > 0);
    if (this.start < 0) return;
    upper.fill(0); lower.fill(0);
    for (let index = this.start; index < this.edges.length; index++) {
      const edge = this.edges[index], a = edge.a * 3, b = edge.b * 3, at = index * 3;
      const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2], scale = 1 / Math.max(1e-12, Math.hypot(dx, dy, dz));
      normals[at] = dx * scale; normals[at + 1] = dy * scale; normals[at + 2] = dz * scale;
      diagonal[index] = mass[edge.a] + mass[edge.b];
      if (index > this.start) upper[index - 1] = -mass[edge.a] * (normals[at - 3] * normals[at] + normals[at - 2] * normals[at + 1] + normals[at - 1] * normals[at + 2]);
    }
    for (let index = this.start + 1; index < this.edges.length; index++) {
      lower[index] = upper[index - 1] / Math.max(1e-12, diagonal[index - 1]);
      diagonal[index] -= lower[index] * upper[index - 1];
    }
  }
  solve(nodes: number[], gradients: V3[], gap: number, lambda: number, relaxation: number, maxCorrection: number) {
    const system = this.system, mass = system.inverseMass, p = system.positions, first = this.rod[0];
    let mobile = false;
    for (const node of nodes) if (node >= first && mass[node] > 0) { mobile = true; break; }
    if (!mobile) {
      const joint = this.material?.solve({ nodes, gradients, gap, lambda, relaxation, maxCorrection });
      return joint?.lambda ?? system.contact(nodes, gradients, gap, lambda, relaxation, maxCorrection);
    }
    this.prepare();
    const start = this.start;
    if (start < 0) return system.contact(nodes, gradients, gap, lambda, relaxation, maxCorrection);
    const q = this.projected, normals = this.normals, diagonal = this.diagonal, upper = this.upper, y = this.multipliers;
    q.fill(0); y.fill(0);
    let tissueWeight = 0;
    for (let index = 0; index < nodes.length; index++) {
      const node = nodes[index], gradient = gradients[index];
      if (node < first) tissueWeight += mass[node] * (gradient[0] ** 2 + gradient[1] ** 2 + gradient[2] ** 2);
      else for (let component = 0; component < 3; component++) q[(node - first) * 3 + component] += mass[node] * gradient[component];
    }
    for (let index = start; index < this.edges.length; index++) {
      const edge = this.edges[index], at = index * 3;
      for (let component = 0; component < 3; component++) y[index] += normals[at + component] * (q[(edge.b - first) * 3 + component] - q[(edge.a - first) * 3 + component]);
    }
    for (let index = start + 1; index < this.edges.length; index++) {
      y[index] -= this.lower[index] * y[index - 1];
    }
    for (let index = this.edges.length - 1; index >= start; index--) y[index] = (y[index] - (index + 1 < this.edges.length ? upper[index] * y[index + 1] : 0)) / Math.max(1e-12, diagonal[index]);
    for (let index = start; index < this.edges.length; index++) {
      const edge = this.edges[index];
      for (let component = 0; component < 3; component++) {
        q[(edge.a - first) * 3 + component] += mass[edge.a] * normals[index * 3 + component] * y[index];
        q[(edge.b - first) * 3 + component] -= mass[edge.b] * normals[index * 3 + component] * y[index];
      }
    }
    let rodWeight = 0;
    for (let index = 0; index < nodes.length; index++) if (nodes[index] >= first) {
      for (let component = 0; component < 3; component++) rodWeight += gradients[index][component] * q[(nodes[index] - first) * 3 + component];
    }
    const denominator = tissueWeight + Math.max(0, rodWeight);
    if (denominator < 1e-12) return lambda;
    const joint = this.material?.solve({ nodes, gradients, gap, lambda, relaxation, maxCorrection }, { movement: q, weight: Math.max(0, rodWeight) });
    let change = joint?.change ?? relaxation * (Math.max(0, lambda - gap / denominator) - lambda);
    if (!joint) {
      let largest = 0;
      for (let index = 0; index < nodes.length; index++) if (nodes[index] < first) {
        const gradient = gradients[index];
        largest = Math.max(largest, mass[nodes[index]] * Math.hypot(gradient[0], gradient[1], gradient[2]) * Math.abs(change));
      }
      for (let index = 0; index < this.rod.length; index++) largest = Math.max(largest, Math.hypot(q[index * 3], q[index * 3 + 1], q[index * 3 + 2]) * Math.abs(change));
      change *= Math.min(1, maxCorrection / Math.max(1e-12, largest));
      for (let index = 0; index < nodes.length; index++) if (nodes[index] < first) {
        for (let component = 0; component < 3; component++) p[nodes[index] * 3 + component] += mass[nodes[index]] * gradients[index][component] * change;
      }
    }
    for (let index = 0; index < this.rod.length; index++) for (let component = 0; component < 3; component++) p[this.rod[index] * 3 + component] += q[index * 3 + component] * change;
    for (let index = start; index < this.edges.length; index++) this.edges[index].lambda -= y[index] * change;
    return joint?.lambda ?? lambda + change;
  }
}
