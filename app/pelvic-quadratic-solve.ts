import type { PelvicElasticSystem } from './pelvic-elastic-system.ts';
import type { pelvicElasticEnergy } from './pelvic-elastic-energy.ts';
import { addPelvicRow, pelvicRowDot, pelvicSparseRow, type PelvicConstraint } from './pelvic-constraint-system.ts';
import { factorPelvicPrimal } from './pelvic-primal-factor.ts';
import { factorPelvicSchur } from './pelvic-schur-factor.ts';

type Energy = ReturnType<typeof pelvicElasticEnergy>;
const inner = (a: Float64Array, b: Float64Array) => a.reduce((sum, value, index) => sum + value * b[index], 0);

/** Primal active-set Newton solve of an augmented-Lagrangian quadratic subproblem. */
export function solvePelvicQuadratic(system: PelvicElasticSystem, model: Energy, constraints: PelvicConstraint[],
  tolerance = 1e-9, checkpoint?: () => void) {
  const count = system.positions.length;
  const hard = constraints.map(row => ({ ...pelvicSparseRow(system, row.nodes, row.gradients, row.gap), unilateral: row.unilateral }));
  const mobility = Float64Array.from(hard, row => row.indices.reduce((sum, index, slot) =>
    sum + row.gradient[slot] ** 2 / Math.max(1e-30, model.diagonal[index]), 0));
  const initiallyActive = constraints.filter(row => !row.unilateral || row.gap < 0 || row.lambda > 0).length;
  let schur = initiallyActive <= 512 ? factorPelvicSchur(model, hard, checkpoint) : undefined;
  const rho = Float64Array.from(mobility, value => value > 1e-20 ? 4096 / value : 0);
  const lambda = Float64Array.from(constraints, row => row.lambda);
  const movement = new Float64Array(count), diagonal = new Float64Array(count), rhs = new Float64Array(count);
  const residual = new Float64Array(count), z = new Float64Array(count), direction = new Float64Array(count), product = new Float64Array(count);
  const active = new Uint8Array(hard.length);
  const lineStart = new Float64Array(hard.length), lineSlope = new Float64Array(hard.length), change = new Float64Array(count);
  // Restrict the same piecewise quadratic to the search line once. Backtracking then
  // evaluates scalars instead of repeating every sparse matrix-vector product.
  const searchLine = (before: Float64Array, candidate: Float64Array) => {
    let slope = 0, curvature = 0;
    for (let at = 0; at < count; at++) {
      change[at] = candidate[at] - before[at];
      slope += change[at] * (model.gradient[at] + model.mass[at] * before[at]);
      curvature += model.mass[at] * change[at] ** 2;
    }
    for (const row of model.rows) {
      const delta = pelvicRowDot(row, change);
      slope += row.weight * pelvicRowDot(row, before) * delta; curvature += row.weight * delta * delta;
    }
    hard.forEach((row, index) => {
      lineStart[index] = lambda[index] - rho[index] * (row.value + pelvicRowDot(row, before));
      lineSlope[index] = -rho[index] * pelvicRowDot(row, change);
    });
    return (fraction: number) => {
      let value = fraction * (slope + 0.5 * fraction * curvature);
      hard.forEach((row, index) => {
        if (rho[index] === 0) return;
        const start = row.unilateral ? Math.max(0, lineStart[index]) : lineStart[index];
        const raw = lineStart[index] + fraction * lineSlope[index], next = row.unilateral ? Math.max(0, raw) : raw;
        value += (next - start) * (next + start) / (2 * rho[index]);
      });
      return value;
    };
  };
  let factor: ReturnType<typeof factorPelvicPrimal>, rhoVersion = 0, factoredRhoVersion = -1, factorizations = 0;
  let factoredActive = new Uint8Array(hard.length);
  let refreshFactor = false;
  const multiply = (vector: Float64Array, output: Float64Array) => {
    if (factor && factoredRhoVersion === rhoVersion) {
      factor.multiply(vector, output);
      hard.forEach((row, index) => {
        const difference = active[index] - factoredActive[index];
        if (difference) addPelvicRow(output, row, difference * rho[index] * pelvicRowDot(row, vector));
      });
      return;
    }
    for (let index = 0; index < count; index++) output[index] = model.mass[index] * vector[index];
    for (const row of model.rows) addPelvicRow(output, row, row.weight * pelvicRowDot(row, vector));
    hard.forEach((row, index) => { if (active[index]) addPelvicRow(output, row, rho[index] * pelvicRowDot(row, vector)); });
  };
  let primal = Infinity, dualMovement = Infinity, cgTotal = 0, iteration = 0, previousPrimal = Infinity;
  for (; iteration < 128; iteration++) {
    checkpoint?.();
    // Inactive unilateral rows contribute neither a spring nor an artificial stiffness to the primal metric.
    for (let newton = 0; newton < 16; newton++) {
      checkpoint?.();
      const before = movement.slice();
      hard.forEach((row, index) => {
        active[index] = rho[index] > 0 && (!row.unilateral || lambda[index] - rho[index] * (row.value + pelvicRowDot(row, movement)) > 0) ? 1 : 0;
      });
      if (schur && !schur.solve(active, lambda, rho, movement)) schur = undefined;
      if (!schur) {
        diagonal.set(model.diagonal);
        for (let index = 0; index < count; index++) rhs[index] = -model.gradient[index];
        hard.forEach((row, index) => {
          if (!active[index]) return;
          addPelvicRow(rhs, row, lambda[index] - rho[index] * row.value);
          row.indices.forEach((at, slot) => { diagonal[at] += rho[index] * row.gradient[slot] ** 2; });
        });
        for (let index = 0; index < count; index++) diagonal[index] = Math.max(1e-30, diagonal[index]);
        // Dense contact changes make the old factor an expensive preconditioner.
        // Refactor the current metric before solving; retain PCG residual correction.
        const rebuild = factoredRhoVersion !== rhoVersion || refreshFactor ||
          active.some((value, index) => value !== factoredActive[index]);
        if (rebuild) {
          factor = factorPelvicPrimal(model, hard, rho, active, checkpoint, factor);
          factoredActive = active.slice();
          factorizations++;
          factoredRhoVersion = rhoVersion;
          refreshFactor = false;
        }
        if (rebuild) factor?.solve(rhs, movement);
        multiply(movement, product);
        for (let index = 0; index < count; index++) residual[index] = rhs[index] - product[index];
        // A previous active-set factor is a preconditioner only. Every residual uses the current full metric.
        if (factor) factor.solve(residual, z);
        else for (let index = 0; index < count; index++) z[index] = residual[index] / diagonal[index];
        direction.set(z);
        let rz = inner(residual, z);
        const reference = Math.max(1e-30, rhs.reduce((sum, value, index) => sum + value * value / diagonal[index], 0));
        for (let cg = 0; cg < 256 && rz > reference * 1e-16; cg++) {
          if (cg % 16 === 0) checkpoint?.();
          multiply(direction, product);
          const denominator = inner(direction, product);
          if (!(denominator > 1e-40)) break;
          const alpha = rz / denominator;
          for (let index = 0; index < count; index++) {
            movement[index] += alpha * direction[index]; residual[index] -= alpha * product[index];
          }
          if (factor) factor.solve(residual, z);
          else for (let index = 0; index < count; index++) z[index] = residual[index] / diagonal[index];
          const next = inner(residual, z), beta = next / Math.max(1e-40, rz);
          for (let index = 0; index < count; index++) direction[index] = z[index] + beta * direction[index];
          rz = next; cgTotal++;
          if (cg === 31) refreshFactor = true;
        }
      }
      // Active-set changes cross pieces of the augmented potential. Globalize Newton before updating multipliers.
      const candidate = movement.slice(), energyChange = searchLine(before, candidate);
      let fraction = 1;
      while (energyChange(fraction) > 1e-24 && fraction > 1 / 65536) {
        fraction *= 0.5;
        for (let at = 0; at < count; at++) movement[at] = before[at] + fraction * (candidate[at] - before[at]);
      }
      const changed = hard.some((row, index) => {
        const next = rho[index] > 0 && (!row.unilateral || lambda[index] - rho[index] * (row.value + pelvicRowDot(row, movement)) > 0);
        return next !== Boolean(active[index]);
      });
      if (!changed && fraction === 1) break;
    }
    primal = 0;
    hard.forEach((row, index) => {
      const gap = row.value + pelvicRowDot(row, movement), proposed = lambda[index] - rho[index] * gap;
      lambda[index] = row.unilateral ? Math.max(0, proposed) : proposed;
      primal = Math.max(primal, row.unilateral && lambda[index] === 0 ? Math.max(0, -gap) : Math.abs(gap));
    });
    // KKT stationarity in displacement units, independent of multiplier/slack update size.
    for (let index = 0; index < count; index++) residual[index] = model.mass[index] * movement[index] + model.gradient[index];
    for (const row of model.rows) addPelvicRow(residual, row, row.weight * pelvicRowDot(row, movement));
    hard.forEach((row, index) => addPelvicRow(residual, row, -lambda[index]));
    dualMovement = residual.reduce((maximum, value, index) => Math.max(maximum, Math.abs(value) / Math.max(1e-30, model.diagonal[index])), 0);
    if (primal <= tolerance && dualMovement <= tolerance) break;
    if (iteration % 8 === 7) {
      if (primal > previousPrimal * 0.5) { rho.forEach((value, index) => { rho[index] = Math.min(value * 2, 1e12); }); rhoVersion++; }
      previousPrimal = primal;
    }
  }
  return { movement, lambda, primal, dualMovement, iterations: iteration + 1, cgTotal,
    factorizations: factorizations + (schur?.factorizations ?? 0), bandwidth: schur?.bandwidth ?? factor?.bandwidth ?? 0,
    nonzeros: schur?.nonzeros ?? factor?.nonzeros ?? 0,
    converged: primal <= tolerance && dualMovement <= tolerance };
}
