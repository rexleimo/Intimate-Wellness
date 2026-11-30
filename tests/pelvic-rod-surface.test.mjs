import assert from 'node:assert/strict';
import test from 'node:test';
import { PelvicRodQuery } from '../app/pelvic-rod-query.ts';
import { PelvicRodSurface } from '../app/pelvic-rod-surface.ts';
import { createBoneField } from '../app/pelvic-bone-query.ts';
import { PelvicElasticSystem } from '../app/pelvic-elastic-system.ts';
import { solvePelvicCoupled } from '../app/pelvic-coupled-solve.ts';
import { PelvicFeatureReactions } from '../app/pelvic-feature-reactions.ts';

test('continuous rod surface has no internal end-plane hole and preserves the straight material profile', () => {
  const points = [[0, 0, 0], [0, 0.02, 0], [0, 0.04, 0]];
  const profile = { length: 0.04, rings: [{ height: 0, radius: 0.01 }, { height: 0.02, radius: 0.01 }, { height: 0.04, radius: 0.01 }] };
  const query = new PelvicRodQuery(points, 0.02);
  for (const offset of [-1e-7, 0, 1e-7]) {
    assert.ok(Math.abs(query.contact([0.004, 0.02 + offset, 0], profile).gap + 0.006) < 1e-10);
  }
  const tapered = { length: 0.04, rings: [{ height: 0, radius: 0.01 }, { height: 0.02, radius: 0.007 }, { height: 0.04, radius: 0 }] };
  for (const [height, radius] of [[0.01, 0.0085], [0.02, 0.007], [0.03, 0.0035], [0.039, 0.00035]]) {
    assert.ok(Math.abs(query.contact([radius + 0.0002, height, 0], tapered).gap - 0.0002) < 1e-10);
  }
});

test('bent rod contact follows displayed rings and remains continuous across a shared cross-section', () => {
  const points = [[0, 0, 0], [0.001, 0.02, 0], [0.003, 0.04, 0.001]];
  const profile = { length: 0.04, rings: Array.from({ length: 9 }, (_, index) => ({ height: index * 0.005, radius: 0.003 })) };
  const surface = new PelvicRodSurface(points, 0.02, profile, [1, 0, 0]);
  for (const interval of [2, 3, 4, 5]) for (const theta of [0, 0.7, 1.8, 3.9]) {
    const vertex = (ring, factor) => [0, 1, 2].map(axis => surface.pose[ring * 9 + axis] + factor * 0.003 * (
      Math.cos(theta) * surface.pose[ring * 9 + 3 + axis] + Math.sin(theta) * surface.pose[ring * 9 + 6 + axis]));
    const point = vertex(interval, 1).map((value, axis) => value * 0.4 + vertex(interval + 1, 1)[axis] * 0.6);
    assert.ok(Math.abs(surface.contact(point).gap) < 1e-10);
    const inner = vertex(interval, 0.98).map((value, axis) => value * 0.4 + vertex(interval + 1, 0.98)[axis] * 0.6);
    assert.ok(surface.contact(inner).gap < -0.00005);
  }
  const ring = 4, point = [0, 1, 2].map(axis => surface.pose[ring * 9 + axis] + 0.0025 * surface.pose[ring * 9 + 3 + axis]);
  const values = [-1e-8, 0, 1e-8].map(shift => surface.contact([point[0], point[1] + shift, point[2]])?.gap);
  assert.ok(values.every(Number.isFinite));
  assert.ok(Math.max(...values) - Math.min(...values) < 1e-8);
});

test('displayed rod contact derivatives include every transported frame and conserve translation', () => {
  const points = [[0, 0, 0], [0.001, 0.02, 0], [0.003, 0.04, 0.001]];
  const profile = { length: 0.04, rings: Array.from({ length: 9 }, (_, index) => ({ height: index * 0.005, radius: 0.004 - index * 0.0002 })) };
  const point = [0.004, 0.027, 0.002], query = new PelvicRodQuery(points, 0.02), hit = query.contact(point, profile);
  const gradients = [hit.gradients[0], ...points.map((_, node) => {
    const index = hit.nodes.indexOf(node);
    return index < 0 ? [0, 0, 0] : hit.gradients[index + 1];
  })];
  const epsilon = 1e-7;
  [point, ...points].forEach((position, node) => position.forEach((value, axis) => {
    position[axis] = value + epsilon; query.rebuild(); const plus = query.contact(point, profile).gap;
    position[axis] = value - epsilon; query.rebuild(); const minus = query.contact(point, profile).gap;
    position[axis] = value;
    assert.ok(Math.abs(gradients[node][axis] - (plus - minus) / (2 * epsilon)) < 1e-7,
      `${node}/${axis}: ${gradients[node][axis]} vs ${(plus - minus) / (2 * epsilon)}`);
  }));
  for (let axis = 0; axis < 3; axis++) assert.ok(Math.abs(gradients.reduce((sum, g) => sum + g[axis], 0)) < 1e-10);
});

test('ruled-surface spatial bounds retain the exhaustive closest gap across tight bends and profile changes', () => {
  const points = Array.from({ length: 12 }, (_, index) => {
    const angle = index * 0.24;
    return [0.035 * Math.sin(angle), 0.035 * (1 - Math.cos(angle)), 0.004 * Math.sin(angle * 2)];
  });
  const profile = { length: 0.11, rings: Array.from({ length: 101 }, (_, index) => ({ height: index * 0.0011,
    radius: index === 100 ? 0 : 0.005 + 0.002 * Math.sin(index * 0.4) })) };
  const surface = new PelvicRodSurface(points, 0.01, profile, [1, 0, 0]);
  let randomState = 83;
  const random = () => { randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0; return randomState / 4294967296; };
  for (let sample = 0; sample < 700; sample++) {
    const point = [-0.02 + random() * 0.08, -0.02 + random() * 0.1, -0.02 + random() * 0.04];
    const expected = profile.rings.slice(1).map((_, interval) => surface.interval(point, interval)).filter(Boolean)
      .reduce((closest, hit) => Math.min(closest, hit.gap), Infinity);
    const actual = surface.contact(point, sample % 100)?.gap ?? Infinity;
    assert.ok(actual === expected || Math.abs(actual - expected) < 1e-12, JSON.stringify({ point, actual, expected }));
    for (const maximumGap of [0, 0.00002]) {
      const bounded = surface.contact(point, sample % 100, maximumGap);
      if (expected > maximumGap) assert.equal(bounded, undefined);
      else assert.deepEqual(bounded, surface.contact(point, sample % 100));
    }
  }
});

test('bone signed gap keeps its derivative through subnanometre contact instead of snapping to zero', () => {
  const points = [[0, 0, 0], [0.01, 0, 0], [0.01, 0.01, 0], [0, 0.01, 0],
    [0, 0, 0.01], [0.01, 0, 0.01], [0.01, 0.01, 0.01], [0, 0.01, 0.01]];
  const faces = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4],
    [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  const field = createBoneField([{ id: 'pubis', points, faces }]);
  for (const gap of [-2e-10, -1e-10, 0, 1e-10, 2e-10]) {
    const hit = field.query([-gap, 0.003, 0.004])[0];
    assert.ok(Math.abs(hit.gap - gap) < 1e-14);
    assert.ok(Math.abs(hit.normal[0] + 1) < 1e-10);
  }
});

test('concave material crease retains exact profile clearance and balances both contact normals', () => {
  const points = [[0, 0, 0], [0, 0.04, 0]];
  const profile = { length: 0.04, rings: [{ height: 0, radius: 0.01 }, { height: 0.02, radius: 0.005 }, { height: 0.04, radius: 0.01 }] };
  const query = new PelvicRodQuery(points, 0.04), reactions = new PelvicFeatureReactions(1);
  for (const y of [0.019, 0.019999, 0.02, 0.020001, 0.021]) {
    const hits = query.contacts([0.006, y, 0], profile);
    assert.equal(hits.length, 2);
    assert.ok(Math.abs(Math.min(...hits.map(hit => hit.gap)) - (0.001 - 0.25 * Math.abs(y - 0.02))) < 1e-12,
      'supporting cones must preserve the original piecewise-linear radius exactly');
  }
  const system = new PelvicElasticSystem(), node = system.add([0.0052, 0.021, 0], 1), predicted = [0.004, 0.02, 0];
  const constraints = () => query.contacts(system.point(node), profile).map(hit => ({
    nodes: [node], gradients: [hit.gradients[0]], gap: hit.gap, lambda: reactions.get(0, hit.segment),
    unilateral: true, commit: value => reactions.set(0, hit.segment, value),
  }));
  const result = solvePelvicCoupled({ system, predicted, dt: 0.01, constraints });
  assert.equal(result.converged, true);
  assert.ok(Math.abs(system.point(node)[0] - 0.005) < 1e-8 && Math.abs(system.point(node)[1] - 0.02) < 1e-8,
    'independent nearest-point projection lies at the original crease');
  assert.ok(reactions.get(0, 0) > 0 && reactions.get(0, 1) > 0, 'the two supporting faces both carry reaction');
  const saved = reactions.snapshot();
  reactions.scale(0.25); reactions.restore(saved); reactions.scale(4); reactions.restore(saved);
  assert.deepEqual(reactions.snapshot(), saved, 'repeated rollback cannot mutate saved feature reactions');
});

test('both concave cone derivatives include the transported frame and reciprocal rod motion', () => {
  const points = [[0, 0, 0], [0.001, 0.02, 0], [0.003, 0.04, 0.001]];
  const profile = { length: 0.04, rings: [{ height: 0, radius: 0.005 }, { height: 0.024, radius: 0.005 },
    { height: 0.028, radius: 0.003 }, { height: 0.032, radius: 0.005 }, { height: 0.04, radius: 0.004 }] };
  const surface = new PelvicRodSurface(points, 0.02, profile, [1, 0, 0]);
  const point = [0, 1, 2].map(axis => surface.pose[18 + axis] + 0.00302 * surface.pose[21 + axis]);
  point[1] += 1e-5;
  const query = new PelvicRodQuery(points, 0.02, [1, 0, 0]), hits = query.contacts(point, profile), epsilon = 1e-8;
  assert.equal(hits.length, 2);
  for (const hit of hits) {
    const gradients = [hit.gradients[0], ...points.map((_, node) => {
      const slot = hit.nodes.indexOf(node); return slot < 0 ? [0, 0, 0] : hit.gradients[slot + 1];
    })];
    [point, ...points].forEach((position, node) => position.forEach((value, axis) => {
      position[axis] = value + epsilon; query.rebuild();
      const plus = query.contacts(point, profile).find(next => next.segment === hit.segment).gap;
      position[axis] = value - epsilon; query.rebuild();
      const minus = query.contacts(point, profile).find(next => next.segment === hit.segment).gap;
      position[axis] = value;
      assert.ok(Math.abs(gradients[node][axis] - (plus - minus) / (2 * epsilon)) < 1e-7);
    }));
    for (let axis = 0; axis < 3; axis++) assert.ok(Math.abs(gradients.reduce((sum, g) => sum + g[axis], 0)) < 1e-10);
  }
});
