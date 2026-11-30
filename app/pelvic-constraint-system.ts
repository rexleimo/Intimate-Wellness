import type { PelvicElasticSystem } from './pelvic-elastic-system.ts';
import type { V3 } from './contact-types.ts';

/** Positive-distance working set; every nonlinear trial still checks the complete surface. */
export const PELVIC_ACTIVE_CONTACT_HALO = 0.00002;

/** g(x) >= 0 for contact/material, g(x) = 0 for kinematic constraints. */
export type PelvicConstraint = {
  nodes: number[]; gradients: V3[]; gap: number; lambda: number;
  unilateral: boolean; commit?: (lambda: number) => void;
};
export type PelvicConstraintSink = (row: PelvicConstraint) => void;
export type PelvicSparseRow = {
  indices: number[]; gradient: number[]; value: number; weight: number;
  commit?: (lambda: number) => void;
};

export function pelvicSparseRow(system: PelvicElasticSystem, nodes: number[], gradients: V3[], value: number,
  weight = 0, commit?: (lambda: number) => void): PelvicSparseRow {
  const combined = new Map<number, number>();
  nodes.forEach((node, slot) => {
    if (system.inverseMass[node] === 0) return;
    for (let axis = 0; axis < 3; axis++) {
      const index = node * 3 + axis;
      combined.set(index, (combined.get(index) ?? 0) + gradients[slot][axis]);
    }
  });
  const entries = [...combined].filter(([, component]) => component !== 0);
  return { indices: entries.map(([index]) => index), gradient: entries.map(([, component]) => component), value, weight, commit };
}

export function pelvicRowDot(row: PelvicSparseRow, vector: ArrayLike<number>) {
  let value = 0;
  for (let slot = 0; slot < row.indices.length; slot++) value += row.gradient[slot] * vector[row.indices[slot]];
  return value;
}

export function addPelvicRow(target: Float64Array, row: PelvicSparseRow, value: number) {
  for (let slot = 0; slot < row.indices.length; slot++) target[row.indices[slot]] += row.gradient[slot] * value;
}

export function pelvicConstraintError(rows: PelvicConstraint[]) {
  return rows.reduce((maximum, row) => Math.max(maximum, row.unilateral ? Math.max(0, -row.gap) : Math.abs(row.gap)), 0);
}
