import type { pelvicElasticEnergy } from './pelvic-elastic-energy.ts';
import type { PelvicSparseRow } from './pelvic-constraint-system.ts';

type Energy = ReturnType<typeof pelvicElasticEnergy>;
type PrimalFactor = {
  metric: Energy; globals: number[]; order: number[]; permutation: Int32Array; bandwidth: number; nonzeros: number;
  solve(rhs: Float64Array, result: Float64Array): void;
  multiply(vector: Float64Array, result: Float64Array): void;
};
type Ordering = Pick<PrimalFactor, 'globals' | 'order' | 'permutation'>;
const baseOrderings = new WeakMap<Energy['system'], Ordering & { shape: number }>();

/** Exact minimum-degree elimination; bitsets perform each fill clique as row unions. */
function minimumDegreeOrder(adjacency: Set<number>[], checkpoint?: () => void) {
  const count = adjacency.length, words = Math.ceil(count / 32), bits = new Uint32Array(count * words);
  const degree = Int32Array.from(adjacency, neighbors => neighbors.size), removed = new Uint8Array(count), order: number[] = [];
  adjacency.forEach((neighbors, node) => { for (const other of neighbors) bits[node * words + (other >>> 5)] |= 1 << (other & 31); });
  const population = (value: number) => {
    value -= (value >>> 1) & 0x55555555;
    value = (value & 0x33333333) + ((value >>> 2) & 0x33333333);
    return Math.imul((value + (value >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
  };
  while (order.length < count) {
    if (order.length % 32 === 0) checkpoint?.();
    let node = -1;
    for (let index = 0; index < count; index++) if (!removed[index] && (node < 0 || degree[index] < degree[node])) node = index;
    const start = node * words;
    removed[node] = 1; order.push(node);
    for (let word = 0; word < words; word++) {
      let remaining = bits[start + word];
      while (remaining) {
        const flag = remaining & -remaining, neighbor = word * 32 + 31 - Math.clz32(flag), at = neighbor * words;
        remaining = (remaining ^ flag) >>> 0;
        bits[at + (node >>> 5)] &= ~(1 << (node & 31));
        degree[neighbor]--;
        for (let other = 0; other < words; other++) {
          let added = (bits[start + other] & ~bits[at + other]) >>> 0;
          if (other === word) added = (added & ~flag) >>> 0;
          if (added) { bits[at + other] |= added; degree[neighbor] += population(added); }
        }
      }
    }
    bits.fill(0, start, start + words);
  }
  return order;
}

/** Sparse LDLᵀ of one active-set metric. Symbolic ordering is reused while multipliers change. */
export function factorPelvicPrimal(model: Energy, hard: PelvicSparseRow[], rho: Float64Array, active: Uint8Array,
  checkpoint?: () => void, previous?: PrimalFactor): PrimalFactor | undefined {
  const globals = [...model.mass.keys()].filter(index => model.mass[index] > 0);
  let shape = 2166136261;
  if (hard.length === 0) for (const row of model.rows) {
    shape = Math.imul(shape ^ row.indices.length, 16777619);
    for (const index of row.indices) shape = Math.imul(shape ^ index, 16777619);
  }
  const cached = hard.length === 0 ? baseOrderings.get(model.system) : undefined;
  // A rest-state ordering can create much more fill after tensile fibers activate.
  // Coefficients may change freely, but reuse the base ordering only for the same row topology.
  const candidate = previous?.metric === model ? previous : cached?.shape === shape ? cached : undefined;
  // An ordering remains valid when numerical coefficients or spring activity change.
  // Reuse only with the identical free coordinate set; guided rod nodes can enter or leave it.
  const reuse = candidate?.globals.length === globals.length && candidate.globals.every((value, index) => value === globals[index]) ? candidate : undefined;
  const count = globals.length;
  if (!count || count > 2000) return undefined;
  // Bounded dense assembly avoids millions of duplicate hash insertions from overlapping
  // embedded contact rows. Factorization and triangular solves below remain sparse.
  const local = new Int32Array(model.mass.length).fill(-1), assembled = new Float64Array(count * count);
  globals.forEach((index, slot) => { local[index] = slot; assembled[slot * count + slot] = model.mass[index]; });
  const assemble = (row: PelvicSparseRow, weight: number) => {
    for (let a = 0; a < row.indices.length; a++) {
      const first = local[row.indices[a]];
      if (first < 0) continue;
      for (let b = 0; b <= a; b++) {
        const second = local[row.indices[b]];
        if (second < 0) continue;
        const value = weight * row.gradient[a] * row.gradient[b];
        assembled[first * count + second] += value;
        if (first !== second) assembled[second * count + first] += value;
      }
    }
  };
  model.rows.forEach(row => assemble(row, row.weight));
  hard.forEach((row, index) => { if (active[index]) assemble(row, rho[index]); });
  let order = reuse?.order, permutation = reuse?.permutation;
  if (!order || !permutation) {
    const adjacency = Array.from({ length: count }, () => new Set<number>());
    for (let first = 0; first < count; first++) for (let second = 0; second < first; second++) if (assembled[first * count + second] !== 0) {
      adjacency[first].add(second); adjacency[second].add(first);
    }
    order = minimumDegreeOrder(adjacency, checkpoint); permutation = new Int32Array(model.mass.length).fill(-1);
    order.forEach((slot, index) => { permutation![globals[slot]] = index; });
    if (hard.length === 0) baseOrderings.set(model.system, { globals, order, permutation, shape });
  }
  const orderedGlobals = order.map(slot => globals[slot]);
  let bandwidth = 0;
  const pointers = new Int32Array(count + 1), indices: number[] = [], values: number[] = [];
  for (let column = 0; column < count; column++) {
    pointers[column] = indices.length;
    for (let row = 0; row <= column; row++) {
      const value = assembled[order[column] * count + order[row]];
      if (value === 0) continue;
      indices.push(row); values.push(value); bandwidth = Math.max(bandwidth, column - row);
    }
  }
  pointers[count] = indices.length;
  const parent = new Int32Array(count).fill(-1), marks = new Int32Array(count).fill(-1), lengths = new Int32Array(count);
  for (let col = 0; col < count; col++) {
    marks[col] = col;
    for (let at = pointers[col]; at < pointers[col + 1]; at++) {
      let row = indices[at];
      if (row >= col) continue;
      while (marks[row] !== col) {
        if (parent[row] < 0) parent[row] = col;
        lengths[row]++; marks[row] = col; row = parent[row];
      }
    }
  }
  const starts = new Int32Array(count + 1);
  for (let col = 0; col < count; col++) starts[col + 1] = starts[col] + lengths[col];
  if (starts[count] > 4_000_000) return undefined;
  const lowerRows = new Int32Array(starts[count]), lowerValues = new Float64Array(starts[count]);
  const diagonal = new Float64Array(count), scatter = new Float64Array(count), pattern = new Int32Array(count);
  lengths.fill(0); marks.fill(-1);
  for (let col = 0; col < count; col++) {
    if (col % 16 === 0) checkpoint?.();
    marks[col] = col;
    let top = count;
    for (let at = pointers[col]; at < pointers[col + 1]; at++) {
      let row = indices[at]; scatter[row] += values[at];
      const path: number[] = [];
      while (marks[row] !== col) { path.push(row); marks[row] = col; row = parent[row]; }
      for (let slot = path.length - 1; slot >= 0; slot--) pattern[--top] = path[slot];
    }
    diagonal[col] = scatter[col]; scatter[col] = 0;
    for (; top < count; top++) {
      const row = pattern[top], value = scatter[row]; scatter[row] = 0;
      const end = starts[row] + lengths[row];
      for (let at = starts[row]; at < end; at++) scatter[lowerRows[at]] -= lowerValues[at] * value;
      const coefficient = value / diagonal[row];
      diagonal[col] -= coefficient * value;
      lowerRows[end] = col; lowerValues[end] = coefficient; lengths[row]++;
    }
    if (!(diagonal[col] > 0) || !Number.isFinite(diagonal[col])) return undefined;
  }
  const work = new Float64Array(count), metricRows = Int32Array.from(indices), metricValues = Float64Array.from(values);
  return {
    metric: model, globals, order, permutation, bandwidth, nonzeros: starts[count],
    multiply(vector, result) {
      result.fill(0);
      for (let col = 0; col < count; col++) {
        const global = orderedGlobals[col], value = vector[global];
        let sum = 0;
        for (let at = pointers[col]; at < pointers[col + 1]; at++) {
          const row = metricRows[at], other = orderedGlobals[row], coefficient = metricValues[at];
          sum += coefficient * vector[other];
          if (row !== col) result[other] += coefficient * value;
        }
        result[global] += sum;
      }
    },
    solve(rhs, result) {
      for (let col = 0; col < count; col++) work[col] = rhs[orderedGlobals[col]];
      for (let col = 0; col < count; col++) for (let at = starts[col]; at < starts[col + 1]; at++) work[lowerRows[at]] -= lowerValues[at] * work[col];
      for (let col = 0; col < count; col++) work[col] /= diagonal[col];
      for (let col = count - 1; col >= 0; col--) for (let at = starts[col]; at < starts[col + 1]; at++) work[col] -= lowerValues[at] * work[lowerRows[at]];
      result.fill(0);
      for (let col = 0; col < count; col++) result[orderedGlobals[col]] = work[col];
    },
  };
}
