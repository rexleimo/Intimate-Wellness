import type { pelvicElasticEnergy } from './pelvic-elastic-energy.ts';
import { addPelvicRow, pelvicRowDot, type PelvicSparseRow } from './pelvic-constraint-system.ts';
import { factorPelvicPrimal } from './pelvic-primal-factor.ts';

/** Woodbury solve of H + Gᵀ R G; positive 1/R keeps redundant contact rows nonsingular. */
export function factorPelvicSchur(model: ReturnType<typeof pelvicElasticEnergy>, hard: PelvicSparseRow[], checkpoint?: () => void) {
  // Dense contact-space algebra is bounded; larger working sets use the sparse primal solve.
  const base = factorPelvicPrimal(model, [], new Float64Array(), new Uint8Array(), checkpoint);
  if (!base) return undefined;
  const count = model.mass.length, rhs = new Float64Array(count);
  const free = new Float64Array(count), responses = new Map<number, Float64Array>();
  const schur = new Map<number, Map<number, number>>();
  base.solve(Float64Array.from(model.gradient, value => -value), free);
  const gaps = Float64Array.from(hard, row => row.value + pelvicRowDot(row, free));
  let previous: number[] = [], previousRho: number[] = [], lower = new Float64Array();
  let factorizations = 1;
  return {
    get factorizations() { return factorizations; }, bandwidth: base.bandwidth, nonzeros: base.nonzeros,
    solve(active: Uint8Array, lambda: Float64Array, rho: Float64Array, movement: Float64Array) {
      const working = [...active.keys()].filter(index => active[index]), length = working.length;
      if (length > 512) return false;
      const changed = length !== previous.length || working.some((index, slot) => index !== previous[slot] || rho[index] !== previousRho[slot]);
      if (changed) {
        if (responses.size + working.filter(index => !responses.has(index)).length > 768) {
          for (const index of responses.keys()) if (!active[index]) { responses.delete(index); schur.delete(index); }
          for (const column of schur.values()) for (const index of column.keys()) if (!responses.has(index)) column.delete(index);
        }
        for (const index of working) if (!responses.has(index)) {
          checkpoint?.();
          rhs.fill(0); addPelvicRow(rhs, hard[index], 1);
          const response = new Float64Array(count); base.solve(rhs, response);
          const column = new Map<number, number>();
          for (const [other] of responses) {
            const value = pelvicRowDot(hard[other], response);
            column.set(other, value); schur.get(other)!.set(index, value);
          }
          column.set(index, pelvicRowDot(hard[index], response));
          responses.set(index, response); schur.set(index, column);
        }
        lower = new Float64Array(length * length);
        for (let a = 0; a < length; a++) {
          if (a % 16 === 0) checkpoint?.();
          for (let b = 0; b <= a; b++) {
            let value = schur.get(working[a])!.get(working[b])! + (a === b ? 1 / rho[working[a]] : 0);
            for (let k = 0; k < b; k++) value -= lower[a * length + k] * lower[b * length + k];
            if (a === b && (!(value > 0) || !Number.isFinite(value))) return false;
            lower[a * length + b] = a === b ? Math.sqrt(value) : value / lower[b * length + b];
          }
        }
        previous = working; previousRho = working.map(index => rho[index]); factorizations++;
      }
      const dual = Float64Array.from(working, index => lambda[index] / rho[index] - gaps[index]);
      for (let a = 0; a < length; a++) {
        for (let b = 0; b < a; b++) dual[a] -= lower[a * length + b] * dual[b];
        dual[a] /= lower[a * length + a];
      }
      for (let a = length - 1; a >= 0; a--) {
        for (let b = a + 1; b < length; b++) dual[a] -= lower[b * length + a] * dual[b];
        dual[a] /= lower[a * length + a];
      }
      movement.set(free);
      working.forEach((index, slot) => {
        const response = responses.get(index)!, scale = dual[slot];
        for (let at = 0; at < count; at++) movement[at] += response[at] * scale;
      });
      return movement.every(Number.isFinite);
    },
  };
}
