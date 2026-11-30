import { dot, length, mul, sub } from './contact-math.ts';
import type { PelvicElasticSystem } from './pelvic-elastic-system.ts';
import type { V3 } from './contact-types.ts';

export type PelvicNodalVector = Map<number, V3>;
type Contact = { nodes: number[]; gradients: V3[]; gap: number; lambda: number; relaxation: number; maxCorrection: number };
type RodMobility = { movement: Float64Array; weight: number };
type Row = { index: number; gradient: PelvicNodalVector; gap: number; lambda: number };

/** Small positive-definite solve; dependent active rows fall back to the existing sequential projection. */
function solveActive(matrix: number[][], rhs: number[]) {
  const count = rhs.length, lower = Array.from({ length: count }, () => new Float64Array(count));
  const scale = Math.max(1, ...matrix.map((row, index) => row[index]));
  for (let row = 0; row < count; row++) for (let col = 0; col <= row; col++) {
    let value = matrix[row][col];
    for (let at = 0; at < col; at++) value -= lower[row][at] * lower[col][at];
    if (row === col) {
      if (value <= scale * 1e-12) return;
      lower[row][col] = Math.sqrt(value);
    } else lower[row][col] = value / lower[col][col];
  }
  const result = new Float64Array(count);
  for (let row = 0; row < count; row++) {
    let value = rhs[row];
    for (let col = 0; col < row; col++) value -= lower[row][col] * result[col];
    result[row] = value / lower[row][row];
  }
  for (let row = count - 1; row >= 0; row--) {
    let value = result[row];
    for (let col = row + 1; col < count; col++) value -= lower[col][row] * result[col];
    result[row] = value / lower[row][row];
  }
  return result;
}

/** Joint contact/material complementarity. Material multipliers may release during withdrawal. */
export class PelvicMaterialContact {
  private readonly adjacency = new Map<number, number[]>();
  private indexed = -1;
  constructor(private readonly system: PelvicElasticSystem, private readonly firstRod: number,
    private readonly project?: (vector: PelvicNodalVector) => void) {}

  private index() {
    if (this.indexed === this.system.lengthLimits.length) return;
    this.adjacency.clear();
    this.system.lengthLimits.forEach((limit, index) => {
      if (limit.a >= this.firstRod || limit.b >= this.firstRod) return;
      for (const node of [limit.a, limit.b]) {
        const indices = this.adjacency.get(node) ?? [];
        indices.push(index); this.adjacency.set(node, indices);
      }
    });
    this.indexed = this.system.lengthLimits.length;
  }

  solve(contact: Contact, rod?: RodMobility) {
    if (!this.system.lengthLimits.length || contact.relaxation > 1) return;
    this.index();
    const system = this.system, mass = system.inverseMass, gradient: PelvicNodalVector = new Map();
    contact.nodes.forEach((node, index) => {
      if (node >= this.firstRod) return;
      const previous = gradient.get(node) ?? [0, 0, 0];
      gradient.set(node, previous.map((value, axis) => value + contact.gradients[index][axis]) as V3);
    });
    this.project?.(gradient);
    const queue = [...gradient].filter(([node, value]) => mass[node] > 0 && length(value) > 0).map(([node]) => node);
    const visited = new Set(queue), examined = new Set<number>(), rows: Row[] = [];
    for (let at = 0; at < queue.length; at++) for (const index of this.adjacency.get(queue[at]) ?? []) {
      if (examined.has(index)) continue;
      examined.add(index);
      const limit = system.lengthLimits[index], offset = sub(system.point(limit.b), system.point(limit.a)), distance = length(offset);
      const gap = limit.maximum - distance;
      // Every corrected particle moves at most maxCorrection; an edge farther away cannot cross its bound.
      if (gap > 2 * contact.maxCorrection && limit.lambda === 0 || distance < 1e-12) continue;
      const normal = mul(offset, 1 / distance), mapped: PelvicNodalVector = new Map([[limit.a, normal], [limit.b, mul(normal, -1)]]);
      this.project?.(mapped);
      rows.push({ index, gradient: mapped, gap, lambda: limit.lambda });
      for (const [node, value] of mapped) if (mass[node] > 0 && length(value) > 0 && !visited.has(node)) { visited.add(node); queue.push(node); }
    }
    if (!rows.length) return;
    const product = (left: PelvicNodalVector, right: PelvicNodalVector) => {
      let result = 0;
      for (const [node, value] of left) { const other = right.get(node); if (other) result += mass[node] * dot(value, other); }
      return result;
    };
    const all = [{ index: -1, gradient, gap: contact.gap, lambda: contact.lambda }, ...rows];
    // Inactive multipliers are zero. Their pairwise Gram coefficients cannot affect the active solve.
    const cache = new Map<number, Map<number, number>>();
    const coefficient = (a: number, b: number) => {
      let row = cache.get(a);
      if (!row) { row = new Map(); cache.set(a, row); }
      const known = row.get(b);
      if (known !== undefined) return known;
      const value = product(all[a].gradient, all[b].gradient) + (a === 0 && b === 0 ? rod?.weight ?? 0 : 0);
      row.set(b, value); return value;
    };
    if (coefficient(0, 0) < 1e-12) return;
    const previousActive = all.flatMap((row, index) => row.lambda !== 0 ? [index] : []);
    const bias = all.map((row, a) => row.gap - previousActive.reduce((sum, b) => sum + coefficient(a, b) * all[b].lambda, 0));
    const active = new Set(all.flatMap((row, index) => row.lambda > 0 || row.gap < 0 ? [index] : []));
    let solution: Float64Array | undefined;
    for (let attempt = 0; attempt < all.length * 4 + 4; attempt++) {
      const indices = [...active].sort((a, b) => a - b);
      const values = solveActive(indices.map(a => indices.map(b => coefficient(a, b))), indices.map(index => -bias[index]));
      if (!values) return;
      const negative = indices.find((_index, at) => values[at] < 0);
      if (negative !== undefined) { active.delete(negative); continue; }
      const candidate = new Float64Array(all.length);
      indices.forEach((index, at) => { candidate[index] = values[at]; });
      const nonzero = indices.filter(index => candidate[index] !== 0);
      const violated = all.findIndex((_row, index) => !active.has(index) && bias[index] + nonzero.reduce((sum, at) => sum + coefficient(index, at) * candidate[at], 0) < 0);
      if (violated >= 0) { active.add(violated); continue; }
      solution = candidate; break;
    }
    if (!solution) return;
    const changes = solution.map((value, index) => value - all[index].lambda);
    if (changes.slice(1).every(value => value === 0)) return;
    const movement: PelvicNodalVector = new Map();
    all.forEach((row, index) => {
      for (const [node, value] of row.gradient) {
        const previous = movement.get(node) ?? [0, 0, 0];
        movement.set(node, previous.map((component, axis) => component + mass[node] * value[axis] * changes[index]) as V3);
      }
    });
    this.project?.(movement);
    let largest = Math.max(0, ...[...movement.values()].map(length));
    if (rod) for (let at = 0; at < rod.movement.length; at += 3) largest = Math.max(largest, Math.hypot(...rod.movement.subarray(at, at + 3)) * Math.abs(changes[0]));
    if (!Number.isFinite(largest)) return;
    const fraction = Math.min(contact.relaxation, contact.maxCorrection / Math.max(1e-30, largest));
    if (!Number.isFinite(fraction) || ![...changes].every(Number.isFinite)) return;
    for (const [node, value] of movement) for (let axis = 0; axis < 3; axis++) system.positions[node * 3 + axis] += fraction * value[axis];
    rows.forEach((row, index) => { system.lengthLimits[row.index].lambda = Math.max(0, row.lambda + fraction * changes[index + 1]); });
    return { lambda: Math.max(0, contact.lambda + fraction * changes[0]), change: fraction * changes[0] };
  }
}
