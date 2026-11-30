import type { PelvicElasticSystem } from './pelvic-elastic-system.ts';
import { pelvicElasticEnergy } from './pelvic-elastic-energy.ts';
import { addPelvicRow, pelvicConstraintError, pelvicRowDot, pelvicSparseRow, type PelvicConstraint } from './pelvic-constraint-system.ts';
import { solvePelvicQuadratic } from './pelvic-quadratic-solve.ts';

type Problem = {
  system: PelvicElasticSystem; predicted: number[]; dt: number; constraints: () => PelvicConstraint[];
  checkpoint?: () => void;
  trace?: (data: Record<string, number | boolean | string>) => void;
};
// Powell–Hestenes–Rockafellar merit retains the first-order work of contact reactions.
// A smoothed absolute penalty loses that work near g=0 and can reject every feasible Newton step.
const augmented = (rows: PelvicConstraint[], penalty: number) => rows.reduce((sum, row) => {
  const gap = row.unilateral ? Math.min(row.gap, row.lambda / penalty) : row.gap;
  return sum + 0.5 * penalty * gap * gap - row.lambda * gap;
}, 0);

/** Sequential quadratic programming with an augmented-Lagrangian merit search and complete trial rollback. */
export function solvePelvicCoupled({ system, predicted, dt, constraints, checkpoint, trace }: Problem) {
  let penalty = 0, accepted = 0, lastMovement = Infinity;
  let evaluated: { rows: PelvicConstraint[]; model: ReturnType<typeof pelvicElasticEnergy> } | undefined;
  for (let iteration = 0; iteration < 64; iteration++) {
    checkpoint?.();
    const rows = evaluated?.rows ?? constraints(), model = evaluated?.model ?? pelvicElasticEnergy(system, predicted, dt);
    evaluated = undefined;
    const result = solvePelvicQuadratic(system, model, rows, 1e-9, checkpoint);
    const maximum = system.inverseMass.reduce((largest, inverse, node) => inverse === 0 ? largest : Math.max(largest,
      Math.hypot(result.movement[node * 3], result.movement[node * 3 + 1], result.movement[node * 3 + 2])), 0);
    if (!Number.isFinite(maximum) || !result.lambda.every(Number.isFinite)) break;
    const balance = Float64Array.from(model.gradient);
    rows.forEach((row, index) => addPelvicRow(balance, pelvicSparseRow(system, row.nodes, row.gradients, row.gap), -result.lambda[index]));
    const stationarity = balance.reduce((largest, value, index) => Math.max(largest,
      Math.abs(value) / Math.max(1e-30, model.diagonal[index])), 0);
    trace?.({ iteration, maximum, rows: rows.length, primal: result.primal, dual: result.dualMovement,
      stationarity, linearConverged: result.converged, cg: result.cgTotal, factorizations: result.factorizations,
      bandwidth: result.bandwidth, nonzeros: result.nonzeros, innerIterations: result.iterations, energy: model.energy });
    if (!result.converged) {
      trace?.({ reason: 'quadratic-nonconvergence', primal: result.primal, stationarity: result.dualMovement });
      break;
    }
    if (result.converged && stationarity < 1e-6 && pelvicConstraintError(rows) < 2e-6 && system.minimumVolumeRatio() > 0) {
      rows.forEach((row, index) => { row.commit?.(result.lambda[index]); }); model.commit();
      return { converged: true, iterations: iteration + 1, maximum, stationarity, residual: pelvicConstraintError(rows) };
    }
    penalty = Math.max(penalty, ...result.lambda.map(value => Math.abs(value) / 1e-5), 1);
    const proposed = rows.map((row, index) => ({ ...row, lambda: result.lambda[index] }));
    const initialViolation = pelvicConstraintError(rows), initialMerit = model.energy + augmented(proposed, penalty);
    const directional = model.gradient.reduce((sum, value, index) => sum + value * result.movement[index], 0) +
      proposed.reduce((sum, row) => sum + (row.unilateral ? Math.min(0, penalty * row.gap - row.lambda) : penalty * row.gap - row.lambda) *
        pelvicRowDot(pelvicSparseRow(system, row.nodes, row.gradients, row.gap), result.movement), 0);
    // The candidate collection uses the same proposed reactions, including when its active set changes.
    rows.forEach((row, index) => { row.commit?.(result.lambda[index]); });
    const before = [...system.positions];
    let lastMerit = Infinity, lastViolation = Infinity;
    let fraction = Math.min(1, 0.001 / Math.max(1e-30, maximum)), applied = false;
    for (let backtrack = 0; backtrack < 16; backtrack++) {
      for (let index = 0; index < before.length; index++) system.positions[index] = before[index] + fraction * result.movement[index];
      if (system.minimumVolumeRatio() > 0 && system.positions.every(Number.isFinite)) {
        const candidate = constraints(), next = pelvicElasticEnergy(system, predicted, dt);
        const merit = next.energy + augmented(candidate, penalty);
        lastMerit = merit; lastViolation = pelvicConstraintError(candidate);
        if (merit <= initialMerit + 1e-4 * fraction * Math.min(-1e-20, directional) + 1e-18) {
          rows.forEach((row, index) => { row.commit?.(row.lambda + fraction * (result.lambda[index] - row.lambda)); });
          next.commit(); accepted++; lastMovement = fraction * maximum; applied = true;
          // Full steps already evaluated these exact positions with the accepted reactions.
          // Partial steps interpolate reactions, so their next collection must refresh them.
          if (fraction === 1) evaluated = { rows: candidate, model: next };
          trace?.({ iteration, stage: 'accepted', fraction, initialMerit, merit, violation: lastViolation });
          break;
        }
      }
      fraction *= 0.5;
    }
    if (!applied) {
      trace?.({ reason: 'merit-line-search', initialMerit, lastMerit, initialViolation, lastViolation, penalty, fraction });
      rows.forEach(row => { row.commit?.(row.lambda); });
      for (let index = 0; index < before.length; index++) system.positions[index] = before[index];
      break;
    }
    // A stalled merit search fails this trial so the integrator can subdivide it.
    if (fraction < 1e-4 && lastMovement < 1e-9) break;
  }
  return { converged: false, iterations: accepted, maximum: lastMovement, residual: pelvicConstraintError(constraints()) };
}
