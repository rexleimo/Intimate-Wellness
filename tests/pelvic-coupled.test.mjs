import assert from 'node:assert/strict';
import test from 'node:test';
import { PelvicElasticSystem } from '../app/pelvic-elastic-system.ts';
import { pelvicElasticEnergy } from '../app/pelvic-elastic-energy.ts';
import { solvePelvicCoupled } from '../app/pelvic-coupled-solve.ts';
import { pelvicConstraintLimit } from '../app/pelvic-contact-solver.ts';
import { pelvicPlanarityConstraints } from '../app/pelvic-kinematic-constraints.ts';
import { pelvicDisplayContactSamples, PelvicDisplayContactSample, PelvicDisplayContactSurface } from '../app/pelvic-display-contact.ts';
import { pelvicDisplayPoints, PELVIC_DISPLAY_ROWS, PELVIC_DISPLAY_SIDES } from '../app/pelvic-display-surface.ts';
import { pelvicWallGeometry, PELVIC_ROWS } from '../app/pelvic-wall-geometry.ts';
import { profileRadius, profileSlope } from '../app/contact-profile.ts';
import { factorPelvicPrimal } from '../app/pelvic-primal-factor.ts';
import { factorPelvicSchur } from '../app/pelvic-schur-factor.ts';
import { createBoneField } from '../app/pelvic-bone-query.ts';
import { solvePelvicQuadratic } from '../app/pelvic-quadratic-solve.ts';
import { PelvicRodQuery } from '../app/pelvic-rod-query.ts';
import { pelvicRigidClearance } from '../app/pelvic-rigid-clearance.ts';

test('physical acceptance rejects penetration, rod stretch and material overflow independently', () => {
  const valid = { finite: true, volume: 1, residual: 0, rodResidual: 0, strainRatio: 0.5, boneClearance: 0 };
  assert.equal(pelvicConstraintLimit(valid), null);
  assert.equal(pelvicConstraintLimit({ ...valid, residual: 0.000101 }), 'solver');
  assert.equal(pelvicConstraintLimit({ ...valid, rodResidual: 0.00101 }), 'solver');
  assert.equal(pelvicConstraintLimit({ ...valid, boneClearance: -0.000101 }), 'solver');
  assert.equal(pelvicConstraintLimit({ ...valid, boneClearance: -0.000001 }), 'solver');
  assert.equal(pelvicConstraintLimit({ ...valid, volume: NaN }), 'solver');
  assert.equal(pelvicConstraintLimit({ ...valid, strainRatio: 1.00001 }), 'strain');
});

test('contact derivative keeps the correct profile segment beside a sharp shoulder', () => {
  const profile = { length: 0.051, rings: [{ height: 0, radius: 0.01 }, { height: 0.05, radius: 0.02 }, { height: 0.051, radius: 0 }] };
  for (const height of [0.04998, 0.05002]) {
    const epsilon = 1e-8;
    const numerical = (profileRadius(profile, height + epsilon) - profileRadius(profile, height - epsilon)) / (2 * epsilon);
    assert.ok(Math.abs(profileSlope(profile, height) - numerical) < 1e-7);
  }
  assert.ok(Math.abs(profileSlope(profile, 0.04998) - 0.2) < 1e-12);
  assert.ok(Math.abs(profileSlope(profile, 0.05002) + 20) < 1e-10);
});

test('cached bone clearance never culls interior or near-surface samples against exhaustive distance', () => {
  const cube = [[0, 0, 0], [0.01, 0, 0], [0.01, 0.01, 0], [0, 0.01, 0],
    [0, 0, 0.01], [0.01, 0, 0.01], [0.01, 0.01, 0.01], [0, 0.01, 0.01]];
  const triangles = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4],
    [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  const field = createBoneField([{ id: 'pubis', points: [...cube, ...cube.map(point => [point[0] + 0.03, point[1], point[2]])],
    faces: [...triangles, ...triangles.map(face => face.map(index => index + 8))] }]);
  let seed = 19, culled = 0;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const boxDistance = (point, from) => {
    const minimum = [from, 0, 0], maximum = [from + 0.01, 0.01, 0.01];
    const outside = point.map((value, axis) => Math.max(0, minimum[axis] - value, value - maximum[axis]));
    return outside.some(value => value > 0) ? Math.hypot(...outside) :
      -Math.min(...point.flatMap((value, axis) => [value - minimum[axis], maximum[axis] - value]));
  };
  for (let index = 0; index < 500; index++) {
    const point = [-0.002 + random() * 0.044, -0.002 + random() * 0.014, -0.002 + random() * 0.014];
    const exhaustive = field.query(point, Infinity)[0], bounded = field.query(point, 0.002)[0];
    const analytic = Math.min(boxDistance(point, 0), boxDistance(point, 0.03));
    assert.ok(Math.abs(exhaustive.gap - analytic) < 2e-9, 'BVH nearest distance must agree with the analytic union of boxes');
    if (!bounded) { culled++; assert.ok(exhaustive.gap > 0.002, JSON.stringify({ point, exhaustive })); }
    else assert.ok(Math.abs(bounded.gap - exhaustive.gap) < 1e-12);
  }
  assert.ok(culled > 0);
  const thickBone = createBoneField([{ id: 'sacrum', points: cube.map(point => point.map(value => value * 5)), faces: triangles }]);
  assert.ok(Math.abs(thickBone.query([0.025, 0.025, 0.025], 0.002)[0].gap + 0.025) < 2e-9,
    'a point deeper than 12 mm inside a bone must retain negative signed distance');
});

test('tapered flexible rod contact differentiates projection, segment stretch and rotation at both ends', () => {
  const positions = [[0.003, 0.012, 0.004], [0, 0, 0], [0.001, 0.023, -0.002]];
  const profile = { length: 0.025, rings: [{ height: 0, radius: 0.01 }, { height: 0.025, radius: 0.004 }] };
  const query = new PelvicRodQuery(positions.slice(1), profile.length), hit = query.closest(positions[0]);
  const gradients = query.gradients(positions[0], hit, profileSlope(profile, hit.height)), epsilon = 1e-8;
  const gap = () => {
    query.rebuild(); const nearest = query.closest(positions[0]);
    return Math.hypot(...positions[0].map((value, axis) => value - nearest.point[axis])) - profileRadius(profile, nearest.height);
  };
  positions.forEach((point, node) => point.forEach((value, axis) => {
    point[axis] = value + epsilon; const plus = gap();
    point[axis] = value - epsilon; const minus = gap(); point[axis] = value;
    assert.ok(Math.abs(gradients[node][axis] - (plus - minus) / (2 * epsilon)) < 1e-8);
  }));
  for (let axis = 0; axis < 3; axis++) assert.ok(Math.abs(gradients.reduce((sum, normal) => sum + normal[axis], 0)) < 1e-12);
  const torque = positions.reduce((sum, point, node) => sum + point[0] * gradients[node][1] - point[1] * gradients[node][0], 0);
  assert.ok(Math.abs(torque) < 1e-12, 'internal contact must conserve angular momentum');
});

test('rigid bone clearance distinguishes a fixed-thickness obstruction from free space and the open entrance', () => {
  const faces = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4],
    [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  const field = (near, y = 0) => createBoneField([{ id: 'pubis', faces,
    points: [[near, y, -0.02], [0.04, y, -0.02], [0.04, y + 0.04, -0.02], [near, y + 0.04, -0.02],
      [near, y, 0.02], [0.04, y, 0.02], [0.04, y + 0.04, 0.02], [near, y + 0.04, 0.02]] }]);
  const profile = { rigid: true, length: 0.04, rings: [{ height: 0, radius: 0.01 }, { height: 0.04, radius: 0.01 }] };
  const entry = { point: [0, 0, 0], tangent: [0, 1, 0] }, direction = [0, 1, 0], normal = [1, 0, 0];
  const input = { profile, depth: 0.02, entry, direction, normal, thickness: 0.002 };
  assert.equal(pelvicRigidClearance({ ...input, bones: field(0.013) }), undefined);
  const witness = pelvicRigidClearance({ ...input, bones: field(0.0115) });
  assert.ok(witness && Math.abs(witness.gap - 0.0015) < 1e-9);
  assert.equal(pelvicRigidClearance({ ...input, depth: -0.01, bones: field(0.0115, -0.04) }), undefined);
});

test('implicit energy gradient agrees with finite differences for coupled spring and volume', () => {
  const system = new PelvicElasticSystem();
  const nodes = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]].map(point => system.add(point, 1));
  system.edge(nodes[0], nodes[1], 100);
  system.bend(nodes[0], nodes[1], nodes[2], 30);
  system.volume(nodes, 100);
  system.couple(nodes[3], { nodes: nodes.slice(0, 3), weights: [0.2, 0.3, 0.5] }, [20, 30, 40]);
  const predicted = [...system.positions];
  system.positions.forEach((value, index) => { system.positions[index] = value + 0.01 * Math.sin(index); });
  const model = pelvicElasticEnergy(system, predicted, 0.05), epsilon = 1e-6;
  for (let index = 0; index < system.positions.length; index++) {
    const before = system.positions[index];
    system.positions[index] = before + epsilon;
    const plus = pelvicElasticEnergy(system, predicted, 0.05).energy;
    system.positions[index] = before - epsilon;
    const minus = pelvicElasticEnergy(system, predicted, 0.05).energy;
    system.positions[index] = before;
    assert.ok(Math.abs(model.gradient[index] - (plus - minus) / (2 * epsilon)) < 1e-8);
  }
});

test('reused primal factor solves the independently assembled mass and spring metric', () => {
  const system = new PelvicElasticSystem();
  const nodes = [1, 2, 3].map((mass, index) => system.add([index, 0, 0], mass));
  system.edge(nodes[0], nodes[1], 100); system.edge(nodes[1], nodes[2], 50);
  const model = pelvicElasticEnergy(system, [...system.positions], 0.1);
  const factor = factorPelvicPrimal(model, [], new Float64Array(), new Uint8Array());
  assert.ok(factor);
  const rhs = Float64Array.from([0.8, 0.1, 0, -1.2, 0.4, 0, 1.5, 0.9, 0]), result = new Float64Array(9);
  factor.solve(rhs, result);
  const expected = [0.3, 0.1, 0, -0.2, 0.2, 0, 0.4, 0.3, 0];
  expected.forEach((value, index) => assert.ok(Math.abs(result[index] - value) < 1e-12));
  factor.solve(Float64Array.from(rhs, value => value * 2), result);
  expected.forEach((value, index) => assert.ok(Math.abs(result[index] - value * 2) < 1e-12));
  for (const pinned of [false, true]) {
    system.positions[3] = 1.1;
    if (pinned) system.inverseMass[nodes[0]] = 0;
    const changed = pelvicElasticEnergy(system, [...system.positions], 0.04);
    const next = factorPelvicPrimal(changed, [], new Float64Array(), new Uint8Array());
    assert.ok(next); next.solve(rhs, result);
    const applied = Float64Array.from(changed.mass, (mass, index) => mass * result[index]);
    for (const row of changed.rows) {
      const projection = row.indices.reduce((sum, index, slot) => sum + row.gradient[slot] * result[index], 0);
      row.indices.forEach((index, slot) => { applied[index] += row.weight * row.gradient[slot] * projection; });
    }
    applied.forEach((value, index) => assert.ok(Math.abs(value - (changed.mass[index] > 0 ? rhs[index] : 0)) < 1e-12));
    const multiplied = new Float64Array(result.length);
    next.multiply(result, multiplied);
    applied.forEach((value, index) => assert.ok(Math.abs(multiplied[index] - value) < 1e-12));
  }
});

test('sparse factor ordering handles disconnected components and fill across bitset word boundaries', () => {
  const system = new PelvicElasticSystem();
  const nodes = Array.from({ length: 71 }, (_, index) => system.add([0.01 * index, 0.01 * Math.sin(index), 0.01 * Math.cos(index)], 1 + index % 3));
  for (const offset of [1, 3, 7]) nodes.forEach((node, index) => {
    if (index % 29 >= offset) system.edge(nodes[index - offset], node, 500);
  });
  system.positions.forEach((value, index) => { system.positions[index] = value + 0.0001 * Math.sin(index); });
  const model = pelvicElasticEnergy(system, [...system.positions], 0.01);
  const factor = factorPelvicPrimal(model, [], new Float64Array(), new Uint8Array());
  const rhs = Float64Array.from(system.positions, (_, index) => Math.sin(index * 0.7)), solution = new Float64Array(rhs.length);
  assert.equal(new Set(factor.order).size, rhs.length);
  factor.solve(rhs, solution);
  const applied = Float64Array.from(model.mass, (mass, index) => mass * solution[index]);
  for (const row of model.rows) {
    const value = row.weight * row.indices.reduce((sum, index, slot) => sum + row.gradient[slot] * solution[index], 0);
    row.indices.forEach((index, slot) => { applied[index] += row.gradient[slot] * value; });
  }
  assert.ok(Math.max(...applied.map((value, index) => Math.abs(value - rhs[index]))) < 1e-12);
});

test('changing Schur working sets solve the full primal equations through removal, reinsertion and penalty changes', () => {
  const system = new PelvicElasticSystem();
  const nodes = Array.from({ length: 6 }, (_, index) => system.add([index * 0.01, 0, 0], 1 + index));
  nodes.slice(1).forEach((node, index) => system.edge(nodes[index], node, 500));
  const predicted = system.positions.map((value, index) => value + 0.002 * Math.sin(index));
  const model = pelvicElasticEnergy(system, predicted, 0.01), count = system.positions.length;
  const hard = Array.from({ length: 37 }, (_, row) => ({
    indices: Array.from({ length: count }, (_, at) => at),
    gradient: Array.from({ length: count }, (_, at) => Math.sin(row * 2.1 + at * 0.7)),
    value: 0.003 * Math.sin(row), weight: 0,
  }));
  const factor = factorPelvicSchur(model, hard), result = new Float64Array(count);
  const lambda = Float64Array.from(hard, (_, index) => 0.1 * Math.cos(index));
  const rho = Float64Array.from(hard, (_, index) => 50 + index * 2);
  for (let step = 0; step < 20; step++) {
    const active = Uint8Array.from(hard, (_, index) => step === 7 ? 0 : (index + step) % 5 !== 0 ? 1 : 0);
    if (step === 12) rho[3] *= 4;
    assert.equal(factor.solve(active, lambda, rho, result), true);
    const residual = Float64Array.from(model.mass, (mass, index) => mass * result[index] + model.gradient[index]);
    const add = (row, scale) => row.indices.forEach((at, slot) => { residual[at] += scale * row.gradient[slot]; });
    const dot = row => row.indices.reduce((sum, at, slot) => sum + row.gradient[slot] * result[at], 0);
    for (const row of model.rows) add(row, row.weight * dot(row));
    hard.forEach((row, index) => { if (active[index]) add(row, rho[index] * (row.value + dot(row)) - lambda[index]); });
    assert.ok(Math.max(...residual.map(Math.abs)) < 1e-10, `working set ${step} has an incorrect primal balance`);
  }
});

test('tension metric includes the exact transverse curvature of the spring potential', () => {
  const system = new PelvicElasticSystem(), a = system.add([0, 0, 0], 1), b = system.add([1, 0, 0], 2);
  system.edge(a, b, 100);
  system.positions[b * 3] = 1.2; system.positions[b * 3 + 1] = 0.3;
  const predicted = [...system.positions], epsilon = 1e-6, velocity = [0.1, 0.2, -0.3, 0.4, 0.5, 0.6];
  const model = pelvicElasticEnergy(system, predicted, 0.1), applied = Float64Array.from(model.mass, (mass, index) => mass * velocity[index]);
  for (const row of model.rows) {
    const projection = row.indices.reduce((sum, index, slot) => sum + row.gradient[slot] * velocity[index], 0);
    row.indices.forEach((index, slot) => { applied[index] += row.weight * row.gradient[slot] * projection; });
  }
  system.positions.forEach((_value, index) => { system.positions[index] = predicted[index] + epsilon * velocity[index]; });
  const plus = pelvicElasticEnergy(system, predicted, 0.1).gradient;
  system.positions.forEach((_value, index) => { system.positions[index] = predicted[index] - epsilon * velocity[index]; });
  const minus = pelvicElasticEnergy(system, predicted, 0.1).gradient;
  applied.forEach((value, index) => assert.ok(Math.abs(value - (plus[index] - minus[index]) / (2 * epsilon)) < 1e-9));
});

test('joint solve balances elastic reaction against two opposing contact boundaries and releases on withdrawal', () => {
  const system = new PelvicElasticSystem(), node = system.add([0, 0, 0], 1);
  system.anchor(node, 100);
  let lower = 0.003, upper = 0.004, lowerLambda = 0, upperLambda = 0;
  const constraints = () => [
    { nodes: [node], gradients: [[1, 0, 0]], gap: system.positions[0] - lower, lambda: lowerLambda, unilateral: true,
      commit: value => { lowerLambda = value; } },
    { nodes: [node], gradients: [[-1, 0, 0]], gap: upper - system.positions[0], lambda: upperLambda, unilateral: true,
      commit: value => { upperLambda = value; } },
  ];
  let result = solvePelvicCoupled({ system, predicted: [...system.positions], dt: 0.1, constraints });
  assert.equal(result.converged, true);
  assert.ok(Math.abs(system.positions[0] - lower) < 2e-6);
  assert.ok(lowerLambda > 0 && upperLambda === 0);
  lower = -0.004; upper = 0.004;
  result = solvePelvicCoupled({ system, predicted: [...system.positions], dt: 0.1, constraints });
  assert.equal(result.converged, true);
  assert.ok(system.positions[0] < 0.002, 'released tissue relaxes under its spring and inertia');
  assert.equal(lowerLambda, 0);
  assert.equal(upperLambda, 0);
});

test('joint quadratic solve handles redundant contacts, equality coupling and release of a stale reaction', () => {
  const system = new PelvicElasticSystem(), a = system.add([0, 0, 0], 1), b = system.add([1, 0, 0], 2);
  system.edge(a, b, 100);
  const model = pelvicElasticEnergy(system, [...system.positions], 0.1);
  const constraints = [
    { nodes: [a], gradients: [[1, 0, 0]], gap: -0.003, lambda: 0, unilateral: true },
    { nodes: [a], gradients: [[2, 0, 0]], gap: -0.006, lambda: 0, unilateral: true },
    { nodes: [b], gradients: [[1, 0, 0]], gap: -0.002, lambda: 0, unilateral: true },
    { nodes: [b], gradients: [[-1, 0, 0]], gap: 0.01, lambda: 0.1, unilateral: true },
    { nodes: [a, b], gradients: [[0, 1, 0], [0, -1, 0]], gap: -0.001, lambda: 0, unilateral: false },
    ...Array.from({ length: 600 }, () => ({ nodes: [a], gradients: [[1, 0, 0]], gap: 1, lambda: 0, unilateral: true })),
  ];
  const result = solvePelvicQuadratic(system, model, constraints);
  assert.equal(result.converged, true);
  [0.003, 0.002 / 3, 0, 0.002, -0.001 / 3, 0].forEach((value, index) =>
    assert.ok(Math.abs(result.movement[index] - value) < 2e-9));
  assert.ok(Math.abs(result.lambda[0] + 2 * result.lambda[1] - 0.004) < 4e-9);
  assert.ok(Math.abs(result.lambda[2] - 0.003) < 4e-9);
  assert.equal(result.lambda[3], 0);
  assert.ok(result.primal <= 1e-9 && result.dualMovement <= 1e-9);
});

test('feasible initial iterate retains the original inertial target and its contact reaction', () => {
  const system = new PelvicElasticSystem(), node = system.add([0.003, 0, 0], 2);
  const predicted = [0.01, 0, 0];
  let lambda = 0;
  const constraints = () => [{ nodes: [node], gradients: [[-1, 0, 0]], gap: 0.004 - system.positions[0],
    lambda, unilateral: true, commit: value => { lambda = value; } }];
  const result = solvePelvicCoupled({ system, predicted, dt: 0.01, constraints });
  assert.equal(result.converged, true);
  assert.ok(Math.abs(system.positions[0] - 0.004) < 1e-9);
  assert.ok(Math.abs(lambda - 2 * (0.01 - 0.004)) < 1e-9);
});

test('quadratic active-set changes match independent nearest-point solutions on a bounded polygon', () => {
  // Counterclockwise polygon: x >= 0, y >= 0, x+y >= 6 mm, x <= 4 mm, y <= 6 mm.
  const vertices = [[0, 0.006], [0.004, 0.002], [0.004, 0.006]];
  const planes = [[1, 0, 0], [0, 1, 0], [1, 1, -0.006], [-1, 0, 0.004], [0, -1, 0.006]];
  for (const duplicateCount of [0, 520]) for (const target of [[-0.003, 0], [0.009, 0.009], [0.003, 0.005], [0.002, -0.005]]) {
    const system = new PelvicElasticSystem(), node = system.add([0, 0, 0], 1);
    const constraints = planes.map(([x, y, gap], index) => ({ nodes: [node], gradients: [[x, y, 0]], gap,
      lambda: index === 4 ? 0.05 : 0, unilateral: true }));
    constraints.push(...Array.from({ length: duplicateCount }, () => ({ ...constraints[2], lambda: 0.001 })));
    const model = pelvicElasticEnergy(system, [...target, 0], 0.01), result = solvePelvicQuadratic(system, model, constraints);
    assert.equal(result.converged, true);
    let candidates = [];
    if (planes.every(([x, y, gap]) => x * target[0] + y * target[1] + gap >= 0)) candidates.push(target);
    for (let index = 0; index < vertices.length; index++) {
      const a = vertices[index], b = vertices[(index + 1) % vertices.length], dx = b[0] - a[0], dy = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((target[0] - a[0]) * dx + (target[1] - a[1]) * dy) / (dx * dx + dy * dy)));
      candidates.push([a[0] + t * dx, a[1] + t * dy]);
    }
    candidates.sort((a, b) => Math.hypot(a[0] - target[0], a[1] - target[1]) - Math.hypot(b[0] - target[0], b[1] - target[1]));
    assert.ok(Math.hypot(result.movement[0] - candidates[0][0], result.movement[1] - candidates[0][1]) < 3e-9);
    assert.ok(result.primal <= 1e-9 && result.dualMovement <= 1e-9);
  }
});

test('infeasible simultaneous contacts fail without non-finite corrections or claiming convergence', () => {
  const system = new PelvicElasticSystem(), node = system.add([0, 0, 0], 1);
  const constraints = () => [
    { nodes: [node], gradients: [[1, 0, 0]], gap: system.positions[0] - 0.002, lambda: 0, unilateral: true },
    { nodes: [node], gradients: [[-1, 0, 0]], gap: -0.002 - system.positions[0], lambda: 0, unilateral: true },
  ];
  const result = solvePelvicCoupled({ system, predicted: [...system.positions], dt: 0.01, constraints });
  assert.equal(result.converged, false);
  assert.ok(system.positions.every(Number.isFinite));
  assert.ok(result.residual >= 0.002);
});

test('energy commit retains the inextensible rod multiplier and its held-root reaction', () => {
  const system = new PelvicElasticSystem(), a = system.add([0, 0, 0], 0), b = system.add([1, 0, 0], 1);
  system.edge(a, b);
  system.positions[b * 3] = 1.0005;
  const edge = system.edges[0], dt = 0.1;
  const result = solvePelvicCoupled({ system, predicted: [...system.positions], dt, constraints: () => [{
    nodes: [a, b], gradients: [[-1, 0, 0], [1, 0, 0]], gap: system.positions[b * 3] - edge.rest,
    lambda: edge.lambda, unilateral: false, commit: value => { edge.lambda = value; },
  }] });
  assert.equal(result.converged, true);
  assert.ok(Math.abs(system.positions[b * 3] - 1) < 1e-8);
  assert.ok(Math.abs(edge.lambda + 0.0005) < 1e-8, 'the hard rod reaction must survive elastic multiplier updates');
  assert.ok(Math.abs(edge.lambda / (dt * dt) + 0.05) < 1e-6);
});

test('cervical coplanarity has exact derivatives and allows rigid rotation instead of locking face tilt', () => {
  const system = new PelvicElasticSystem();
  const ring = Array.from({ length: 12 }, (_value, side) => system.add([Math.cos(side * Math.PI / 6), Math.sin(side * Math.PI / 6), 0], 1));
  system.positions[5 * 3 + 2] += 0.01;
  const row = pelvicPlanarityConstraints(system, ring).find(value => value.nodes.at(-1) === 5);
  const epsilon = 1e-6;
  row.nodes.forEach((node, slot) => {
    for (let axis = 0; axis < 3; axis++) {
      const at = node * 3 + axis, before = system.positions[at];
      system.positions[at] = before + epsilon;
      const plus = pelvicPlanarityConstraints(system, ring).find(value => value.nodes.at(-1) === 5).gap;
      system.positions[at] = before - epsilon;
      const minus = pelvicPlanarityConstraints(system, ring).find(value => value.nodes.at(-1) === 5).gap;
      system.positions[at] = before;
      assert.ok(Math.abs(row.gradients[slot][axis] - (plus - minus) / (2 * epsilon)) < 1e-8);
    }
  });
  system.positions[5 * 3 + 2] -= 0.01;
  const rotating = pelvicPlanarityConstraints(system, ring);
  for (const constraint of rotating) {
    const work = constraint.nodes.reduce((sum, node, slot) => sum + constraint.gradients[slot][2] * system.point(node)[1], 0);
    assert.ok(Math.abs(work) < 1e-12, 'rotation around x must remain a free rigid motion');
  }
});

test('display vertex, edge and face contact uses exact rendered thickness and coarse-node virtual work', () => {
  const rows = Array.from({ length: PELVIC_ROWS }, (_value, row) => ({
    point: [0, row * 0.005, 0], tangent: [0, 1, 0], normal: [1, 0, 0], binormal: [0, 0, -1],
    arc: row * 0.005, organ: 'vagina', radius: 0.01, thickness: 0.002, young: 20000, strainLimit: 1.2,
  }));
  const { inner } = pelvicWallGeometry(rows, rows.map(() => [0.01, 0.007]));
  const positions = inner.flat().map((value, index) => value + 0.00001 * Math.sin(index));
  const surface = new PelvicDisplayContactSurface(rows), count = PELVIC_DISPLAY_ROWS * PELVIC_DISPLAY_SIDES;
  surface.update(positions);
  const rendered = pelvicDisplayPoints(Array.from({ length: inner.length }, (_value, index) => positions.slice(index * 3, index * 3 + 3)), rows);
  for (const vertex of [200, count + 200, count + 248, count + 21 * PELVIC_DISPLAY_SIDES + 7,
    count + 50 * PELVIC_DISPLAY_SIDES + 11, count * 2 - 1]) {
    assert.deepEqual(surface.point(vertex), rendered[vertex]);
  }
  for (const vertex of [count * 2, count * 2 + 1]) {
    assert.ok(Math.hypot(...surface.point(vertex).map((value, axis) => value - rendered[vertex][axis])) < 1e-14);
  }
  for (const vertices of [[count + 200], [count + 200, count + 201], [count + 200, count + 201, count + 248],
    [count + 50 * PELVIC_DISPLAY_SIDES + 11, count + 50 * PELVIC_DISPLAY_SIDES + 12, count + 51 * PELVIC_DISPLAY_SIDES + 12],
    [count * 2], [count * 2 + 1], [count - 1, count * 2, count - 2], [count * 2 - 1, count * 2 + 1, count * 2 - 2]]) {
    const sample = new PelvicDisplayContactSample(surface, vertices, vertices.map(() => 1 / vertices.length));
    const normal = [0.3, -0.7, 0.4], velocity = positions.map((_value, index) => Math.sin(index * 0.3));
    surface.update(positions); sample.point(positions); sample.projectGradient(normal, true);
    const point = sample.point(positions), force = [0, 0, 0], moment = [0, 0, 0];
    sample.tissueNodes.forEach((node, slot) => {
      const p = positions.slice(node * 3, node * 3 + 3), g = sample.gradients[slot];
      const torque = [p[1] * g[2] - p[2] * g[1], p[2] * g[0] - p[0] * g[2], p[0] * g[1] - p[1] * g[0]];
      for (let axis = 0; axis < 3; axis++) { force[axis] += g[axis]; moment[axis] += torque[axis]; }
    });
    const expectedMoment = [point[1] * normal[2] - point[2] * normal[1], point[2] * normal[0] - point[0] * normal[2], point[0] * normal[1] - point[1] * normal[0]];
    for (let axis = 0; axis < 3; axis++) {
      assert.ok(Math.abs(force[axis] - normal[axis]) < 1e-12);
      assert.ok(Math.abs(moment[axis] - expectedMoment[axis]) < 1e-12);
    }
    const work = sample.tissueNodes.reduce((sum, node, slot) => sum + sample.gradients[slot].reduce((part, value, axis) => part + value * velocity[node * 3 + axis], 0), 0);
    const epsilon = 1e-8;
    surface.update(positions.map((value, index) => value + epsilon * velocity[index]));
    const plus = sample.point(positions).reduce((sum, value, axis) => sum + value * normal[axis], 0);
    surface.update(positions.map((value, index) => value - epsilon * velocity[index]));
    const minus = sample.point(positions).reduce((sum, value, axis) => sum + value * normal[axis], 0);
    assert.ok(Math.abs(work - (plus - minus) / (2 * epsilon)) < 1e-7);
  }
});

test('displayed cervical closure remains continuous as a prop moves across its back edge', () => {
  const rows = Array.from({ length: PELVIC_ROWS }, (_value, row) => ({
    point: [0, row * 0.005, 0], tangent: [0, 1, 0], normal: [1, 0, 0], binormal: [0, 0, -1],
    arc: row * 0.005, organ: 'vagina', radius: 0.01, thickness: 0.002, young: 20000, strainLimit: 1.2,
  }));
  const { inner } = pelvicWallGeometry(rows, rows.map(() => [0.01, 0.01]));
  const surface = new PelvicDisplayContactSurface(rows), positions = inner.flat(), count = PELVIC_DISPLAY_ROWS * PELVIC_DISPLAY_SIDES;
  surface.update(positions);
  const samples = pelvicDisplayContactSamples(surface).filter(sample => sample.vertices.includes(count * 2));
  assert.ok(samples.length > PELVIC_DISPLAY_SIDES * 3, 'long cap fans contain interior samples');
  const profile = { length: 0.008, rings: [{ height: 0, radius: 0.001 }, { height: 0.004, radius: 0.001 }, { height: 0.008, radius: 0.001 }] };
  const points = [[0.01, 0.087, 0], [0.01, 0.091, 0], [0.01, 0.095, 0]], query = new PelvicRodQuery(points, 0.004);
  let previous;
  for (let step = -10; step <= 10; step++) {
    const x = 0.01 + step * 1e-6;
    points.forEach(point => { point[0] = x; }); query.rebuild();
    let residual = 0;
    for (const sample of samples) {
      const point = sample.point(positions), hit = query.contact(point, profile);
      const expected = Math.hypot(point[0] - x, point[2]) - 0.001;
      assert.ok(hit && Math.abs(hit.gap - expected) < 1e-12, 'cap clearance agrees with an independent finite cylinder cross-section');
      residual = Math.max(residual, -hit.gap);
    }
    assert.ok(residual <= 0.001 + 1e-12, 'a back-edge crossing cannot invent more penetration than the cylinder radius');
    if (previous !== undefined) assert.ok(Math.abs(residual - previous) <= 1e-6 + 1e-12, 'penetration changes continuously with lateral travel');
    previous = residual;
  }
});
