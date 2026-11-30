import { cross, dot, length, mul, sub } from './contact-math.ts';
import type { PelvicElasticSystem } from './pelvic-elastic-system.ts';
import type { V3 } from './contact-types.ts';
import { addPelvicRow, pelvicSparseRow, type PelvicSparseRow } from './pelvic-constraint-system.ts';

/** Existing inertial and elastic potentials, with exact tensile curvature and a positive metric. */
export function pelvicElasticEnergy(system: PelvicElasticSystem, predicted: number[], dt: number) {
  const count = system.positions.length, rows: PelvicSparseRow[] = [];
  const mass = new Float64Array(count), gradient = new Float64Array(count), diagonal = new Float64Array(count);
  let energy = 0;
  system.inverseMass.forEach((inverse, node) => {
    for (let axis = 0; axis < 3; axis++) {
      const index = node * 3 + axis, offset = system.positions[index] - predicted[index];
      mass[index] = inverse > 0 ? 1 / inverse : 0;
      gradient[index] = mass[index] * offset; diagonal[index] = mass[index];
      energy += 0.5 * mass[index] * offset * offset;
    }
  });
  const add = (nodes: number[], normals: V3[], value: number, compliance: number, commit: (lambda: number) => void) => {
    if (!(compliance > 0) || !Number.isFinite(compliance)) return;
    const row = pelvicSparseRow(system, nodes, normals, value, dt * dt / compliance, commit);
    rows.push(row); energy += 0.5 * row.weight * value * value;
    addPelvicRow(gradient, row, row.weight * value);
    row.indices.forEach((index, slot) => { diagonal[index] += row.weight * row.gradient[slot] ** 2; });
  };
  for (const anchor of system.anchors) for (let axis = 0; axis < 3; axis++) {
    const normal: V3 = [0, 0, 0]; normal[axis] = 1;
    add([anchor.node], [normal], system.positions[anchor.node * 3 + axis] - system.rest[anchor.node * 3 + axis],
      anchor.compliance, value => { anchor.lambda[axis] = value; });
  }
  for (const bend of system.bends) for (let axis = 0; axis < 3; axis++) {
    const normals: V3[] = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    [1, -2, 1].forEach((factor, slot) => { normals[slot][axis] = factor; });
    add([bend.a, bend.b, bend.c], normals,
      system.positions[bend.a * 3 + axis] - 2 * system.positions[bend.b * 3 + axis] + system.positions[bend.c * 3 + axis] - bend.rest[axis],
      bend.compliance, value => { bend.lambda[axis] = value; });
  }
  for (const edge of system.edges) {
    if (edge.compliance === 0) continue;
    const offset = sub(system.point(edge.b), system.point(edge.a)), distance = length(offset), value = distance - edge.rest;
    if (edge.tensionOnly && value <= 0) continue;
    const normal = mul(offset, 1 / Math.max(1e-12, distance));
    add([edge.a, edge.b], [mul(normal, -1), normal], value, edge.compliance, next => { edge.lambda = next; });
    if (value > 0 && edge.compliance > 0 && Number.isFinite(edge.compliance)) {
      // Tension contributes positive transverse curvature; omitting it makes Newton converge linearly under load.
      const axis: V3 = Math.abs(normal[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0];
      const first = cross(normal, axis), tangent = mul(first, 1 / length(first));
      for (const transverse of [tangent, cross(normal, tangent)]) {
        const row = pelvicSparseRow(system, [edge.a, edge.b], [mul(transverse, -1), transverse], 0,
          dt * dt / edge.compliance * value / distance);
        rows.push(row);
        row.indices.forEach((index, slot) => { diagonal[index] += row.weight * row.gradient[slot] ** 2; });
      }
    }
  }
  for (const volume of system.volumes) {
    const [a, b, c, d] = volume.nodes.map(node => system.point(node));
    const ab = sub(b, a), ac = sub(c, a), ad = sub(d, a), scale = 1 / volume.rest;
    const gb = mul(cross(ac, ad), scale), gc = mul(cross(ad, ab), scale), gd = mul(cross(ab, ac), scale);
    const ga = mul([gb[0] + gc[0] + gd[0], gb[1] + gc[1] + gd[1], gb[2] + gc[2] + gd[2]], -1);
    add(volume.nodes, [ga, gb, gc, gd], dot(ab, cross(ac, ad)) * scale - 1,
      volume.compliance, next => { volume.lambda = next; });
  }
  for (const coupling of system.couplings) for (let axis = 0; axis < 3; axis++) {
    const nodes = [coupling.node, ...coupling.supports], normals: V3[] = nodes.map(() => [0, 0, 0]);
    normals[0][axis] = 1;
    let value = system.positions[coupling.node * 3 + axis] - coupling.rest[axis];
    coupling.supports.forEach((node, slot) => {
      normals[slot + 1][axis] = -coupling.weights[slot]; value -= coupling.weights[slot] * system.positions[node * 3 + axis];
    });
    add(nodes, normals, value, coupling.compliance[axis], next => { coupling.lambda[axis] = next; });
  }
  return { system, rows, mass, gradient, diagonal, energy, commit() {
    // Slack tension fibers must release old reactions as well as active fibers acquiring new ones.
    system.edges.forEach(edge => { if (edge.tensionOnly && edge.compliance > 0) edge.lambda = 0; });
    rows.forEach(row => { row.commit?.(-row.weight * row.value); });
  } };
}
