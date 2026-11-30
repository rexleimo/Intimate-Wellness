import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test, { after } from 'node:test';
import { setImmediate as yieldToReporter } from 'node:timers/promises';
import { loadContactAnatomy } from '../app/contact-anatomy.ts';
import { PelvicElasticSystem } from '../app/pelvic-elastic-system.ts';
import { createContactSolver, solveContactTimeline } from '../app/contact-mechanics.ts';
import { createContactComputation } from '../app/contact-computation.ts';
import { DEFAULT_CONTACT_SETTINGS } from '../app/contact-types.ts';
import { parseMolds } from '../app/pelvic-mold.ts';
import { createMoldCatalog } from '../app/pelvic-mold-catalog.ts';
import { bindContactPart, measureContactPart } from '../app/contact-deformation.ts';
import { profileRadius, profileVolume } from '../app/contact-profile.ts';
import { PelvicRodQuery, pelvicSegmentRadii } from '../app/pelvic-rod-query.ts';
import { pelvicRimRadiusLimit, pelvicWallAreas, pelvicWallGeometry, pelvicWallLuminalArea, pelvicWallPoints, PELVIC_ROWS, PELVIC_SIDES } from '../app/pelvic-wall-geometry.ts';
import { PELVIC_DISPLAY_SIDES, PELVIC_DISPLAY_STEP } from '../app/pelvic-display-surface.ts';
import { createPelvicRegionalSupport } from '../app/pelvic-regional-support.ts';
import { pelvicCapContact } from '../app/pelvic-cap-contact.ts';
import { createPelvicApicalBody } from '../app/pelvic-apical-body.ts';
import { PelvicRodContact } from '../app/pelvic-rod-contact.ts';
import { PelvicEmbeddedContact } from '../app/pelvic-embedded-contact.ts';
import { PelvicWallContactSample, pelvicWallContactSamples } from '../app/pelvic-wall-contact.ts';
import { PelvicMaterialContact } from '../app/pelvic-material-contact.ts';
import { cross, dot } from '../app/contact-math.ts';
import { pelvicConstraintLimit } from '../app/pelvic-contact-solver.ts';
import { pelvicSurfaceGap } from './helpers/pelvic-surface-gap.mjs';
import { createPelvicBoneQuery } from '../app/pelvic-bone-query.ts';
import { PelvicBoneContact } from '../app/pelvic-bone-contact.ts';
import { createDisplayedPropQuery } from '../scripts/helpers/pelvic-displayed-prop.mjs';

const originalFetch = globalThis.fetch;
globalThis.fetch = async url => new Response(await readFile(new URL(`../public${url}`, import.meta.url)));
const anatomy = await loadContactAnatomy('uterus', new AbortController().signal);
const boneQuery = await createPelvicBoneQuery(anatomy.parts);
after(() => boneQuery.dispose());
globalThis.fetch = originalFetch;
const buffer = await readFile(new URL('../public/models/pelvic-molds.glb', import.meta.url));
const catalog = createMoldCatalog(await parseMolds(Uint8Array.from(buffer).buffer));
const solved = new Map(), failed = new Map();
function timeline(family, size, rodYoung = family === 'textured' ? 1000000 : 300000) {
  const key = `${family}/${size}/${rodYoung}`;
  if (failed.has(key)) throw failed.get(key);
  if (!solved.has(key)) {
    try {
      solved.set(key, solveContactTimeline(anatomy, catalog[family]().get(size), { ...DEFAULT_CONTACT_SETTINGS, rodYoung }, 'prescribed',
        undefined, createContactComputation({ stepMilliseconds: 300000, runMilliseconds: Infinity })));
    } catch (error) { failed.set(key, error); throw error; }
  }
  return solved.get(key);
}

test('pelvic elastic distance constraints conserve center of mass and recover material length', () => {
  const system = new PelvicElasticSystem(), a = system.add([0, 0, 0], 1), b = system.add([1, 0, 0], 3);
  system.edge(a, b); system.positions[b * 3] = 2;
  system.solve(1 / 120);
  assert.ok(Math.abs(system.point(b)[0] - system.point(a)[0] - 1) < 1e-12);
  assert.ok(Math.abs(system.point(a)[0] + 3 * system.point(b)[0] - 6) < 1e-12);
});

test('pelvic elastic constraint forces agree with the implicit spring reaction at both time steps', () => {
  for (const dt of [1 / 120, 1 / 240]) {
    const system = new PelvicElasticSystem(), mass = 2, stiffness = 80, node = system.add([0, 0, 0], mass);
    system.anchor(node, stiffness);
    system.positions[node * 3] = system.previous[node * 3] = 0.1;
    system.predict(dt); system.solve(dt);
    const force = system.constraintForce(system.anchors[0].lambda[0]);
    assert.ok(Math.abs(force + stiffness * system.point(node)[0]) < 1e-10);
    assert.ok(Math.abs(force - mass * (system.point(node)[0] - 0.1) / (dt * dt)) < 1e-10);
  }
});

test('pelvic acceptance rejects non-finite, inverted and infeasible contact states', () => {
  const valid = { finite: true, volume: 0.98, residual: 0, rodResidual: 0, strainRatio: 0, boneClearance: 0 };
  assert.equal(pelvicConstraintLimit(valid), null);
  assert.equal(pelvicConstraintLimit({ ...valid, volume: 0 }), 'solver');
  assert.equal(pelvicConstraintLimit({ ...valid, finite: false }), 'solver');
  assert.equal(pelvicConstraintLimit({ ...valid, residual: 0.001 }), 'solver');
});

test('pelvic unilateral contact has equal and opposite mass-weighted correction and no attraction after release', () => {
  const system = new PelvicElasticSystem(), a = system.add([0, 0, 0], 1), b = system.add([0.5, 0, 0], 3);
  const lambda = system.contact([a, b], [[-1, 0, 0], [1, 0, 0]], -0.5, 0);
  assert.ok(Math.abs(system.point(b)[0] - system.point(a)[0] - 1) < 1e-12);
  assert.ok(Math.abs(system.point(a)[0] + 3 * system.point(b)[0] - 1.5) < 1e-12);
  assert.ok(lambda > 0);
  const before = [...system.positions];
  assert.equal(system.contact([a, b], [[-1, 0, 0], [1, 0, 0]], 0.1, 0), 0);
  assert.deepEqual(system.positions, before);
});

test('pelvic wall bone contact pushes an inside sample out and releases after separation', () => {
  const pubis = anatomy.parts.find(part => part.id === 'pubis');
  let inside;
  for (const point of pubis.points) {
    const hit = boneQuery.query(point, Infinity, 'pubis')[0], candidate = point.map((value, axis) => value - hit.normal[axis] * 0.001);
    if (boneQuery.query(candidate, Infinity, 'pubis')[0].gap < 0) { inside = candidate; break; }
  }
  assert.ok(inside, 'fixture must contain a deterministic point inside pubis');
  const system = new PelvicElasticSystem(), node = system.add(inside, 1);
  const { rows } = pelvicWallGeometry(anatomy.stations, anatomy.pelvic.sections, anatomy.pelvic.fornix);
  const sample = new PelvicWallContactSample([node], [1], rows), contact = new PelvicBoneContact(boneQuery, [sample]);
  const before = contact.query(system).residual;
  assert.ok(before > 0);
  for (let iteration = 0; iteration < 80 && contact.query(system).residual > 1e-7; iteration++) {
    contact.query(system, row => system.contact(row.nodes, row.gradients, row.gap, row.lambda, 1, row.maximumCorrection));
  }
  assert.ok(contact.query(system).residual < before);
  system.positions.splice(0, 3, 10, 10, 10);
  contact.query(system, row => system.contact(row.nodes, row.gradients, row.gap, row.lambda, 1, row.maximumCorrection));
  assert.ok([...contact.lambda].every(value => value === 0), 'separated bone contact must release its multiplier');
});

test('pelvic volume elasticity resists compression without creating net linear momentum', () => {
  const system = new PelvicElasticSystem();
  const nodes = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]].map(point => system.add(point, 1));
  system.volume(nodes, 1000);
  system.positions[11] = 0.7;
  const before = [0, 1, 2].map(axis => nodes.reduce((sum, node) => sum + system.positions[node * 3 + axis], 0));
  const energy = system.energy(), ratio = system.minimumVolumeRatio();
  for (let iteration = 0; iteration < 20; iteration++) system.solve(0.05);
  assert.ok(system.minimumVolumeRatio() > ratio && system.minimumVolumeRatio() < 1);
  assert.ok(system.energy() < energy);
  for (let axis = 0; axis < 3; axis++) assert.ok(Math.abs(nodes.reduce((sum, node) => sum + system.positions[node * 3 + axis], 0) - before[axis]) < 1e-12);
});

test('pelvic embedded support transfers equal and opposite corrections to surrounding tissue', () => {
  const system = new PelvicElasticSystem(), node = system.add([0, 0, 0], 1), a = system.add([1, 0, 0], 2), b = system.add([2, 0, 0], 3);
  system.couple(node, { nodes: [a, b], weights: [0.25, 0.75] }, [100, 100, 100]);
  system.positions[0] = 0.1;
  system.solve(0.05);
  assert.ok(system.point(a)[0] > 1 && system.point(b)[0] > 2);
  assert.ok(system.point(node)[0] < 0.1);
  assert.ok(Math.abs(system.point(node)[0] + 2 * system.point(a)[0] + 3 * system.point(b)[0] - 8.1) < 1e-12);
});

test('pelvic regional bulk transmits wall loading to the atlas abdomen and stays at rest without loading', () => {
  const system = new PelvicElasticSystem(), geometry = pelvicWallGeometry(anatomy.stations, anatomy.pelvic.sections, anatomy.pelvic.fornix);
  const shell = geometry.rows.map((_station, row) => geometry.inner.slice(row * PELVIC_SIDES, (row + 1) * PELVIC_SIDES).map(point => system.add(point, 0.001)));
  const support = createPelvicRegionalSupport(system, anatomy, shell, 1);
  for (let iteration = 0; iteration < 20; iteration++) system.solve(1 / 120);
  assert.ok(support.abdomen().abdomen.every(value => Math.abs(value) < 1e-12));
  for (const node of shell[12]) { system.inverseMass[node] = 0; system.positions[node * 3 + 2] += 0.01; }
  for (let iteration = 0; iteration < 320; iteration++) system.solve(1 / 120);
  const response = support.abdomen();
  assert.ok(response.bulge > 0);
  assert.ok(response.abdomenPoints.every(Number.isFinite));
  assert.ok(system.minimumVolumeRatio() > 0);
  for (let row = 0; row < anatomy.abdomen.points.length / anatomy.abdomen.columns; row++) {
    for (const col of [0, anatomy.abdomen.columns - 1]) assert.equal(response.abdomen[row * anatomy.abdomen.columns + col], 0);
  }
});

test('pelvic fornices surround the cervical collar and share identical rest geometry with the solver', () => {
  const part = anatomy.parts.find(part => part.elasticWall), geometry = pelvicWallGeometry(anatomy.stations, anatomy.pelvic.sections, anatomy.pelvic.fornix);
  geometry.inner.forEach((point, index) => {
    const row = Math.floor(index / PELVIC_SIDES), side = index % PELVIC_SIDES;
    const displayed = part.points[(row * PELVIC_DISPLAY_STEP) * PELVIC_DISPLAY_SIDES + side * PELVIC_DISPLAY_STEP];
    assert.ok(Math.hypot(...point.map((value, axis) => value - displayed[axis])) < 1e-12, 'solved nodes lie on the displayed surface');
  });
  const { cervicalRadii, outerRadii } = anatomy.pelvic.fornix;
  assert.ok(outerRadii.every((radius, index) => radius > cervicalRadii[index]));
  assert.ok(['anterior-fornix', 'posterior-fornix', 'lateral-fornix'].every(id => anatomy.pelvic.markers.some(marker => marker.id === id)));
  assert.ok(anatomy.pelvic.materialPerimeters[0] !== anatomy.pelvic.materialPerimeters[40]);
  assert.ok(anatomy.abdomen.points.every(point => point.every(Number.isFinite)));
  const cervical = anatomy.pelvic.fornix;
  for (const marker of anatomy.pelvic.markers.filter(marker => marker.id.endsWith('-fornix'))) {
    const depth = marker.point.reduce((sum, value, component) => sum + (value - cervical.origin[component]) * cervical.axis[component], 0);
    assert.ok(depth > cervical.cervicalOffset, 'cervix projects into the lumen below its surrounding forniceal roof');
  }
  for (const point of anatomy.parts.find(part => part.id === 'cervix').points) {
    const depth = point.reduce((sum, value, component) => sum + (value - cervical.origin[component]) * cervical.axis[component], 0);
    assert.ok(depth >= cervical.cervicalOffset - 1e-12, 'cervical closure cannot be hidden inside the displayed cervical body');
  }
  const ring = geometry.inner.slice(-PELVIC_SIDES), center = anatomy.pelvic.wallRestCenters.at(-1), axis = anatomy.pelvic.fornix.axis;
  let area = 0;
  for (let side = 0; side < ring.length; side++) {
    const a = ring[side].map((value, index) => value - center[index]), b = ring[(side + 1) % ring.length].map((value, index) => value - center[index]);
    area += (a[1] * b[2] - a[2] * b[1]) * axis[0] + (a[2] * b[0] - a[0] * b[2]) * axis[1] + (a[0] * b[1] - a[1] * b[0]) * axis[2];
  }
  assert.ok(area > 0, 'upper wall preserves the station frame orientation without a half twist');
  const areas = pelvicWallAreas(geometry.inner);
  // The solved sheet keeps its 19 x 12 topology; compare its own triangles with the tributary areas.
  const actual = (() => {
    let sum = 0;
    const area = (a, b, c) => {
      const u = b.map((value, axis) => value - a[axis]), v = c.map((value, axis) => value - a[axis]);
      return Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
    };
    for (let row = 1; row < PELVIC_ROWS; row++) for (let side = 0; side < PELVIC_SIDES; side++) {
      const a = row * PELVIC_SIDES + side, b = row * PELVIC_SIDES + (side + 1) % PELVIC_SIDES;
      sum += area(geometry.inner[a - PELVIC_SIDES], geometry.inner[a], geometry.inner[b]);
      sum += area(geometry.inner[a - PELVIC_SIDES], geometry.inner[b], geometry.inner[b - PELVIC_SIDES]);
    }
    const start = (PELVIC_ROWS - 1) * PELVIC_SIDES, center = Array.from({ length: 3 }, (_value, axis) =>
      geometry.inner.slice(start).reduce((total, point) => total + point[axis] / PELVIC_SIDES, 0));
    for (let side = 0; side < PELVIC_SIDES; side++) sum += area(geometry.inner[start + side], center, geometry.inner[start + (side + 1) % PELVIC_SIDES]);
    return sum;
  })();
  assert.ok(areas.every(value => value > 0));
  assert.ok(Math.abs(areas.reduce((sum, value) => sum + value, 0) - actual) < 1e-12, 'mass and pressure areas use the actual displayed wall and closure');
});

test('pelvic whole-wall fold reserve excludes the cervical closure and bounds every regional material reference', () => {
  const geometry = pelvicWallGeometry(anatomy.stations, anatomy.pelvic.sections, anatomy.pelvic.fornix);
  const sideArea = pelvicWallLuminalArea(geometry.inner), fullArea = [...pelvicWallAreas(geometry.inner)].reduce((sum, value) => sum + value, 0);
  const equivalent = sideArea / anatomy.length;
  assert.ok(sideArea > 0 && fullArea > sideArea, 'closure area is not available to the vaginal wall');
  assert.ok(anatomy.pelvic.materialPerimeters.every(value => value >= equivalent - 1e-12));
  assert.ok(anatomy.pelvic.materialPerimeters.every(value => value <= anatomy.pelvic.materialPerimeter + 1e-12));
});

test('pelvic finite cervical face blocks crossing while its edge permits lateral forniceal contact', () => {
  const ring = Array.from({ length: 12 }, (_, side) => [0.01 * Math.cos(side * Math.PI / 6), 0.01 * Math.sin(side * Math.PI / 6), 0]);
  const before = pelvicCapContact([0, 0, -0.002], ring, [0, 0, 1]);
  const beyond = pelvicCapContact([0, 0, 0.002], ring, [0, 0, 1]);
  const beside = pelvicCapContact([0.012, 0, 0], ring, [0, 0, 1]);
  assert.ok(Math.abs(before.distance - 0.002) < 1e-12 && before.normal[2] < -0.999);
  assert.ok(Math.abs(beyond.distance + 0.002) < 1e-12);
  assert.ok(Math.abs(beside.distance - 0.002) < 1e-12 && beside.normal[0] > 0.999);
  for (const hit of [before, beyond, beside]) assert.ok(Math.abs(hit.weights.reduce((sum, value) => sum + value, 0) - 1) < 1e-12);
});

test('pelvic wall thickness stays outside the prop at the recorded forniceal bend', async () => {
  const fixture = JSON.parse(await readFile(new URL('./fixtures/pelvic-wall-fornix-bend.json', import.meta.url), 'utf8'));
  const inner = Array.from({ length: fixture.inner.length / 3 }, (_value, index) => fixture.inner.slice(index * 3, index * 3 + 3));
  const { rows } = pelvicWallGeometry(anatomy.stations, anatomy.pelvic.sections, anatomy.pelvic.fornix);
  const points = pelvicWallPoints(inner, rows), positions = new Float32Array(points.flat());
  const count = inner.length, faces = [];
  for (let row = 0; row < PELVIC_ROWS; row++) for (let side = 0; side < PELVIC_SIDES; side++) {
    const a = row * PELVIC_SIDES + side, b = row * PELVIC_SIDES + (side + 1) % PELVIC_SIDES;
    if (row) {
      const c = a - PELVIC_SIDES, d = b - PELVIC_SIDES;
      faces.push([c, a, b], [c, b, d], [c + count, b + count, a + count], [c + count, d + count, b + count]);
    } else faces.push([a, b, a + count], [b, b + count, a + count]);
    if (row === PELVIC_ROWS - 1) faces.push([a, count * 2, b], [a + count, b + count, count * 2 + 1]);
  }
  const part = { ...anatomy.parts.find(part => part.id === 'vagina'), points, faces };
  const pose = new Float32Array(fixture.centers.flatMap(center => [...center, 0, 0, 0, 0, 0, 0]));
  const frame = { pose, surfacePoints: new Map([['vagina', positions]]) };
  assert.deepEqual(positions.subarray(0, fixture.inner.length), Float32Array.from(fixture.inner), 'display keeps every solved inner vertex');
  assert.ok(pelvicSurfaceGap(part, frame, catalog.original().get('M')) >= -0.0001, 'outer thickness cannot cut into the prop at the roof bend');
  // The recorded fixture carries the legacy linear-fold rest shape, so a refined surface evaluated on it
  // would cut the old sharp corner; end-to-end display clearance is checked on solved frames instead.
});

test('pelvic wall contact gradients include the deformed thickness and constrained entrance', () => {
  const { rows, inner } = pelvicWallGeometry(anatomy.stations, anatomy.pelvic.sections, anatomy.pelvic.fornix);
  const count = inner.length, positions = inner.flat().map((value, index) => value + 0.0005 * Math.sin(index * 0.7));
  for (const vertices of [[count + 200], [count + 200, count + 188, count + 201], [0, 1, count]]) {
    const sample = new PelvicWallContactSample(vertices, vertices.map(() => 1 / vertices.length), rows), gradient = [0.3, -0.7, 0.4];
    const velocity = positions.map((_value, index) => Math.sin(index * 0.3));
    const rim = Array.from({ length: PELVIC_SIDES }, (_value, node) => velocity.slice(node * 3, node * 3 + 3));
    const mean = [0, 1, 2].map(axis => rim.reduce((sum, vector) => sum + vector[axis] / PELVIC_SIDES, 0));
    rim.forEach((vector, node) => {
      const centered = vector.map((value, axis) => value - mean[axis]), axial = dot(centered, rows[0].tangent);
      for (let axis = 0; axis < 3; axis++) velocity[node * 3 + axis] = centered[axis] - axial * rows[0].tangent[axis];
    });
    sample.point(positions); sample.projectGradient(gradient);
    const broadphase = sample.broadphasePoint(positions), displayed = sample.point(positions);
    assert.ok(Math.hypot(...displayed.map((value, axis) => value - broadphase[axis])) <= sample.thicknessBound + 1e-12,
      'the cheap broadphase center conservatively bounds displayed thickness');
    const projected = sample.tissueNodes.reduce((sum, node, index) => sum + dot(sample.gradients[index], velocity.slice(node * 3, node * 3 + 3)), 0);
    const epsilon = 1e-8;
    const plus = dot(sample.point(positions.map((value, index) => value + epsilon * velocity[index])), gradient);
    const minus = dot(sample.point(positions.map((value, index) => value - epsilon * velocity[index])), gradient);
    assert.ok(Math.abs(projected - (plus - minus) / (2 * epsilon)) < 1e-7, 'virtual work agrees with an independent finite difference');
  }
});

test('pelvic wall broadphase retains every displayed sample inside the contact halo', () => {
  const { rows, inner } = pelvicWallGeometry(anatomy.stations, anatomy.pelvic.sections, anatomy.pelvic.fornix);
  const positions = inner.flat(), centers = rows.map((_station, row) => {
    const ring = inner.slice(row * PELVIC_SIDES, (row + 1) * PELVIC_SIDES);
    return [0, 1, 2].map(axis => ring.reduce((sum, point) => sum + point[axis] / PELVIC_SIDES, 0));
  });
  const spacing = anatomy.length / (centers.length - 1), profile = { length: anatomy.length, rings: [{ height: 0, radius: 0.03 }, { height: anatomy.length, radius: 0.03 }] };
  const query = new PelvicRodQuery(centers, spacing), broadphase = [0, 0, 0];
  query.setRadii(pelvicSegmentRadii(profile, centers.length - 1));
  let candidates = 0;
  const samples = pelvicWallContactSamples(rows);
  for (const sample of samples.filter(sample => sample.broadphaseSource !== undefined)) {
    assert.deepEqual(sample.broadphasePoint(positions), samples[sample.broadphaseSource].broadphasePoint(positions),
      'inner and outer copies must share the same conservative broadphase center');
  }
  for (const sample of samples) {
    const point = sample.point(positions), hit = query.closest(point);
    if (!hit) continue;
    const distance = Math.hypot(...point.map((value, axis) => value - hit.point[axis]));
    if (distance - profileRadius(profile, hit.height) >= 0.002) continue;
    candidates++;
    assert.equal(query.near(sample.broadphasePoint(positions, broadphase), 0.002 + sample.thicknessBound + 1e-12), true,
      'a displayed sample inside the exact halo must survive conservative rejection');
  }
  assert.ok(candidates > 0, 'the fixture must exercise near and overlapping wall samples');
});

test('pelvic wall outer contact preserves force and bending moment on its supporting sheet', () => {
  const { rows, inner } = pelvicWallGeometry(anatomy.stations, anatomy.pelvic.sections, anatomy.pelvic.fornix);
  const positions = inner.flat(), sample = new PelvicWallContactSample([inner.length + 200], [1], rows), gradient = [0.3, -0.7, 0.4];
  const point = sample.point(positions); sample.projectGradient(gradient);
  const force = [0, 0, 0], moment = [0, 0, 0];
  sample.tissueNodes.forEach((node, index) => {
    const torque = cross(positions.slice(node * 3, node * 3 + 3), sample.gradients[index]);
    for (let axis = 0; axis < 3; axis++) { force[axis] += sample.gradients[index][axis]; moment[axis] += torque[axis]; }
  });
  const expectedMoment = cross(point, gradient);
  for (let axis = 0; axis < 3; axis++) {
    assert.ok(Math.abs(force[axis] - gradient[axis]) < 1e-12);
    assert.ok(Math.abs(moment[axis] - expectedMoment[axis]) < 1e-12);
  }
});

test('pelvic apical body carries cervical loading to a deformable uterine surface without prescribing translation', () => {
  const system = new PelvicElasticSystem(), geometry = pelvicWallGeometry(anatomy.stations, anatomy.pelvic.sections, anatomy.pelvic.fornix);
  const wall = geometry.inner.map(point => system.add(point, 0.001)), collar = wall.slice(-PELVIC_SIDES);
  const apical = createPelvicApicalBody(system, anatomy, collar, 1);
  assert.equal(apical.surfaces().size, 0);
  const axis = anatomy.pelvic.fornix.axis, fundus = anatomy.pelvic.markers.find(marker => marker.id === 'fundus').point;
  for (const node of apical.nodes) {
    const projection = system.point(node).reduce((sum, value, component) => sum + (value - fundus[component]) * axis[component], 0);
    if (projection > -0.003) system.anchor(node, 20);
  }
  for (const node of collar) {
    system.inverseMass[node] = 0;
    for (let component = 0; component < 3; component++) system.positions[node * 3 + component] += 0.002 * axis[component];
  }
  for (let iteration = 0; iteration < 320; iteration++) system.solve(1 / 120);
  const positions = apical.surfaces().get('uterus'), part = anatomy.parts.find(part => part.id === 'uterus');
  assert.ok(positions && positions.every(Number.isFinite));
  const shifts = part.points.map((point, vertex) => point.reduce((sum, value, component) => sum + (positions[vertex * 3 + component] - value) * axis[component], 0));
  assert.ok(Math.max(...shifts) > 0.00001);
  assert.ok(Math.max(...shifts) - Math.min(...shifts) > 0.00001, 'uterine vertices have distinct mechanically solved offsets');
  assert.ok(system.minimumVolumeRatio() > 0 && apical.strainRatio() < 1);
});

test('pelvic inertia rescales displacement when integration steps change', () => {
  const system = new PelvicElasticSystem(), node = system.add([0, 0, 0], 1);
  system.previous[node * 3] = -0.001;
  system.previousStep = 0.01;
  system.predict(0.005);
  assert.ok(Math.abs(system.point(node)[0] - 0.0005 * Math.exp(-0.005 / 0.045)) < 1e-12);
});

test('pelvic apical surface and anatomical reference embedding preserves a rigid rotation of its solid cage', () => {
  const system = new PelvicElasticSystem(), geometry = pelvicWallGeometry(anatomy.stations, anatomy.pelvic.sections, anatomy.pelvic.fornix);
  const wall = geometry.inner.map(point => system.add(point, 0.001));
  const apical = createPelvicApicalBody(system, anatomy, wall.slice(-PELVIC_SIDES), 1);
  const origin = anatomy.pelvic.fornix.origin, cosine = Math.cos(0.3), sine = Math.sin(0.3);
  const rotate = point => [point[0], origin[1] + cosine * (point[1] - origin[1]) - sine * (point[2] - origin[2]),
    origin[2] + sine * (point[1] - origin[1]) + cosine * (point[2] - origin[2])];
  for (const node of apical.nodes) system.positions.splice(node * 3, 3, ...rotate(system.point(node)));
  const surfaces = apical.surfaces();
  assert.deepEqual([...surfaces.keys()].sort(), ['cervix', 'uterus']);
  for (const [id, positions] of surfaces) {
    const part = anatomy.parts.find(part => part.id === id);
    const maximum = Math.max(...part.points.map((point, index) => Math.hypot(...rotate(point).map((value, axis) => value - positions[index * 3 + axis]))));
    assert.ok(maximum < 1e-7, `${id}: embedded surface deviates from rigid cage rotation by ${maximum} m`);
  }
  const references = apical.referenceGeometry();
  for (const marker of anatomy.pelvic.markers.filter(marker => ['external', 'internal', 'fundus'].includes(marker.id))) {
    const actual = references.landmarks.get(marker.id), expected = rotate(marker.point);
    assert.ok(Math.hypot(...actual.map((value, axis) => value - expected[axis])) < 1e-10, `${marker.id}: reference must follow the same cage rotation`);
  }
  anatomy.pelvic.cervical.filter(station => station.organ !== 'vagina').forEach((station, index) => {
    const expected = rotate(station.point);
    assert.ok(Math.hypot(...expected.map((value, axis) => value - references.cervicalReference[index * 3 + axis])) < 1e-7, 'cervical reference follows the solid binding');
  });
});

test('pelvic anatomical references preserve atlas rest coordinates and survive frame transfer', () => {
  const solver = createContactSolver(anatomy, catalog.clear().get('M'), DEFAULT_CONTACT_SETTINGS, 'prescribed');
  const frame = solver.step(-0.018);
  assert.equal(frame.pelvicLandmarks.length, anatomy.pelvic.markers.length * 3);
  assert.equal(frame.cervicalReference.length, anatomy.pelvic.cervical.filter(station => station.organ !== 'vagina').length * 3);
  anatomy.pelvic.markers.forEach((marker, index) => {
    assert.ok(Math.hypot(...marker.point.map((value, axis) => value - frame.pelvicLandmarks[index * 3 + axis])) < 1e-7, `${marker.id}: atlas rest position`);
  });
  const landmarks = frame.pelvicLandmarks.slice(), reference = frame.cervicalReference.slice();
  const transferred = structuredClone(frame, { transfer: [frame.pelvicLandmarks.buffer, frame.cervicalReference.buffer] });
  assert.equal(frame.pelvicLandmarks.byteLength, 0);
  assert.equal(frame.cervicalReference.byteLength, 0);
  assert.deepEqual(transferred.pelvicLandmarks, landmarks);
  assert.deepEqual(transferred.cervicalReference, reference);
});

test('pelvic embedded organ contact loads its displayed surface and reciprocal solid bindings', () => {
  const system = new PelvicElasticSystem(), a = system.add([0, 0, 0], 1), b = system.add([1, 0, 0], 2);
  const rod = [system.add([0, 0, 0], 0), system.add([1, 0, 0], 0), system.add([2, 0, 0], 0)];
  system.edge(rod[0], rod[1]); system.edge(rod[1], rod[2]);
  const surface = new PelvicEmbeddedContact([{ part: { points: [[1.5, 0.005, 0]], faces: [] }, vertices: [{ nodes: [a, b], weights: [0.25, 0.75] }] }]);
  const points = rod.map(node => system.point(node)), query = new PelvicRodQuery(points, 1), contact = new PelvicRodContact(system, rod);
  const profile = { length: 2, rings: [{ height: 0, radius: 0.01 }, { height: 2, radius: 0.01 }] };
  const options = { system, rod, points, profile, query, contact, refresh: true, penetrationsOnly: false, dt: 1 / 120, updateRod: () => {} };
  let result = surface.query({ ...options, solve: false });
  assert.ok(Math.abs(result.residual - 0.005) < 1e-12);
  for (let iteration = 0; iteration < 40; iteration++) surface.query({ ...options, solve: true });
  result = surface.query({ ...options, solve: false });
  assert.ok(result.residual < 1e-8, 'displayed embedded point clears the original rod radius');
  assert.ok(system.point(a)[1] > 0 && system.point(b)[1] > 0, 'both solid nodes receive the surface load');
  assert.ok(Math.abs(system.point(b)[1] / system.point(a)[1] - 1.5) < 1e-12, 'binding weights and node masses determine the correction');
  assert.ok(result.root[1] < 0, 'held rod receives the opposite reaction');
});

test('pelvic embedded extrapolation retains signed contact weights and conservative motion bounds', () => {
  const system = new PelvicElasticSystem(), a = system.add([0.5, 0, 0], 1), b = system.add([1, 0.02, 0], 2);
  const rod = [system.add([0, 0, 0], 0), system.add([1, 0, 0], 0), system.add([2, 0, 0], 0)];
  system.edge(rod[0], rod[1]); system.edge(rod[1], rod[2]);
  const surface = new PelvicEmbeddedContact([{ part: { points: [[1.5, 0.04, 0]], faces: [] }, vertices: [{ nodes: [a, b], weights: [-1, 2] }] }]);
  system.positions[a * 3 + 1] = 0.035;
  const points = rod.map(node => system.point(node));
  const options = { system, rod, points, query: new PelvicRodQuery(points, 1), contact: new PelvicRodContact(system, rod),
    profile: { length: 2, rings: [{ height: 0, radius: 0.01 }, { height: 2, radius: 0.01 }] },
    refresh: true, penetrationsOnly: false, dt: 1 / 120, updateRod: () => {} };
  assert.ok(Math.abs(surface.query({ ...options, solve: false }).residual - 0.005) < 1e-12);
  const beforeA = system.point(a)[1], beforeB = system.point(b)[1];
  surface.query({ ...options, solve: true });
  assert.ok(system.point(a)[1] < beforeA && system.point(b)[1] > beforeB, 'signed affine gradients act reciprocally on the solid');
});

test('pelvic embedded queries reuse geometry while honoring in-place profile changes', () => {
  const system = new PelvicElasticSystem(), tissue = system.add([1.5, 0.005, 0], 1);
  const rod = [0, 1, 2].map(x => system.add([x, 0, 0], 0));
  const surface = new PelvicEmbeddedContact([{ part: { points: [[1.5, 0.005, 0]], faces: [] }, vertices: [{ nodes: [tissue], weights: [1] }] }]);
  const points = rod.map(node => system.point(node));
  const profile = { length: 2, rings: [{ height: 0, radius: 0.01 }, { height: 2, radius: 0.01 }] };
  const options = { system, rod, points, profile, query: new PelvicRodQuery(points, 1), contact: new PelvicRodContact(system, rod),
    solve: false, refresh: true, penetrationsOnly: false, updateRod: () => {} };
  assert.equal(surface.query(options).residual, 0.005);
  assert.equal(surface.query(options).residual, 0.005);
  profile.rings[1].radius = 0.03;
  assert.ok(Math.abs(surface.query(options).residual - 0.02) < 1e-12);
  profile.rings.splice(1, 0, { height: 1.5, radius: 0.002 });
  assert.equal(surface.query(options).residual, 0);
  profile.rings[1].radius = 0.02;
  assert.equal(surface.query(options).residual, 0.015);
});

test('pelvic embedded spatial tree preserves exhaustive sample order, coordinates and multipliers', () => {
  const setup = () => {
    const system = new PelvicElasticSystem(), a = system.add([0, 0.01, 0], 1), b = system.add([1, 0.01, 0], 2);
    const points = Array.from({ length: 128 }, (_value, index) => [-1 + index / 32, 0.01 * Math.sin(index * 0.7), 0.01 * Math.cos(index * 0.3)]);
    const vertices = points.map(() => ({ nodes: [a, b], weights: [0.25, 0.75] }));
    const contact = new PelvicEmbeddedContact([{ part: { points, faces: [] }, vertices }]);
    const rod = [0, 1, 2].map(x => system.add([x * 0.5, 0, 0], 0));
    const rodPoints = rod.map(node => system.point(node)), query = new PelvicRodQuery(rodPoints, 0.5), projector = new PelvicRodContact(system, rod);
    const profile = { length: 1, rings: [{ height: 0, radius: 0.02 }, { height: 1, radius: 0.02 }] };
    return { system, contact, rod, points: rodPoints, query, projector, profile };
  };
  const exhaustive = setup(), spatial = setup();
  exhaustive.contact.regions[0].tree = { start: 0, end: exhaustive.contact.lambda.length,
    minimum: [-Infinity, -Infinity, -Infinity], maximum: [Infinity, Infinity, Infinity] };
  for (const state of [exhaustive, spatial]) {
    state.system.positions[1] += 0.004;
    state.system.positions[4] -= 0.002;
    state.query.refreshMany([0, 1, 2]);
  }
  const options = state => ({ system: state.system, rod: state.rod, points: state.points, profile: state.profile,
    query: state.query, contact: state.projector, solve: false, refresh: true, penetrationsOnly: false, updateRod: () => {} });
  assert.deepEqual(spatial.contact.query(options(spatial)), exhaustive.contact.query(options(exhaustive)));
  const solveOptions = state => ({ system: state.system, rod: state.rod, points: state.points, profile: state.profile,
    query: state.query, contact: state.projector, solve: true, refresh: true, penetrationsOnly: false, updateRod: () => {} });
  spatial.contact.query(solveOptions(spatial)); exhaustive.contact.query(solveOptions(exhaustive));
  assert.deepEqual(spatial.system.positions, exhaustive.system.positions);
  assert.deepEqual([...spatial.contact.lambda], [...exhaustive.contact.lambda]);
});

test('pelvic folded membrane has no unloaded expansion and recruits tension after its material length is used', () => {
  const system = new PelvicElasticSystem(), a = system.add([0, 0, 0], 0), b = system.add([1, 0, 0], 1);
  system.edge(a, b, 100, { length: 2, tensionOnly: true });
  system.solve(0.1);
  assert.equal(system.point(b)[0], 1);
  assert.equal(system.energy(), 0);
  system.positions[b * 3] = 3;
  system.solve(0.1);
  assert.ok(system.point(b)[0] >= 2 && system.point(b)[0] < 3);
  assert.ok(system.edges[0].lambda < 0 && system.energy() > 0);
  system.positions[b * 3] = 1; system.predict(0.1); system.positions[b * 3] = 1;
  system.solve(0.1);
  assert.equal(system.point(b)[0], 1);
});

test('pelvic material admissibility boundary preserves its limit and mass center without attraction after release', () => {
  const system = new PelvicElasticSystem(), a = system.add([0, 0, 0], 1), b = system.add([1, 0, 0], 3);
  system.limitLength(a, b, 1.2);
  system.positions[b * 3] = 2;
  system.solveLengthLimits();
  assert.ok(Math.abs(system.point(b)[0] - system.point(a)[0] - 1.2) < 1e-12);
  assert.ok(Math.abs(system.point(a)[0] + 3 * system.point(b)[0] - 6) < 1e-12);
  assert.ok(system.lengthLimits[0].lambda > 0);
  system.positions.splice(0, 6, 0, 0, 0, 0.5, 0, 0); system.predict(1 / 120);
  system.positions.splice(0, 6, 0, 0, 0, 0.5, 0, 0);
  system.solveLengthLimits();
  assert.equal(system.point(a)[0], 0); assert.equal(system.point(b)[0], 0.5);
});

test('pelvic material contact transfers a blocked tissue correction to the mobile prop', () => {
  const system = new PelvicElasticSystem(), a = system.add([0, 0, 0], 0), b = system.add([1, 0, 0], 1), prop = system.add([0.9, 0, 0], 1);
  system.limitLength(a, b, 1);
  const projection = new PelvicMaterialContact(system, prop), mobility = new Float64Array([-1, 0, 0]);
  const result = projection.solve({ nodes: [b, prop], gradients: [[1, 0, 0], [-1, 0, 0]], gap: -0.1, lambda: 0, relaxation: 1, maxCorrection: Infinity }, { movement: mobility, weight: 1 });
  assert.ok(result);
  system.positions[prop * 3] += mobility[0] * result.change;
  assert.ok(Math.abs(system.point(b)[0] - 1) < 1e-12);
  assert.ok(Math.abs(system.point(prop)[0] - 0.8) < 1e-12);
  assert.ok(Math.abs(system.lengthLimits[0].lambda - 0.1) < 1e-12);
});

test('pelvic material contact releases an active material multiplier and permits contraction', () => {
  const system = new PelvicElasticSystem(), a = system.add([0, 0, 0], 0), b = system.add([1, 0, 0], 1), prop = system.add([1.1, 0, 0], 1);
  system.limitLength(a, b, 1); system.lengthLimits[0].lambda = 0.2;
  const projection = new PelvicMaterialContact(system, prop), mobility = new Float64Array([1, 0, 0]);
  const result = projection.solve({ nodes: [b, prop], gradients: [[-1, 0, 0], [1, 0, 0]], gap: -0.5, lambda: 0, relaxation: 1, maxCorrection: Infinity }, { movement: mobility, weight: 1 });
  assert.ok(result);
  assert.equal(system.lengthLimits[0].lambda, 0);
  assert.ok(Math.abs(system.point(b)[0] - 0.85) < 1e-12, 'a previously stretched edge can shorten during reversal');
  assert.ok(Math.abs(result.change - 0.35) < 1e-12);
});

test('pelvic material contact propagates through adjacent limits and retains their internal force balance', () => {
  const system = new PelvicElasticSystem(), nodes = [0, 1, 2].map(x => system.add([x, 0, 0], 1));
  const prop = system.add([0.9, 0, 0], 0);
  system.limitLength(nodes[0], nodes[1], 1); system.limitLength(nodes[1], nodes[2], 1);
  const projection = new PelvicMaterialContact(system, prop);
  const result = projection.solve({ nodes: [nodes[1], prop], gradients: [[1, 0, 0], [-1, 0, 0]], gap: -0.1, lambda: 0, relaxation: 1, maxCorrection: Infinity });
  assert.ok(result);
  assert.ok(Math.abs(system.point(nodes[0])[0] - 0.1) < 1e-12);
  assert.ok(Math.abs(system.point(nodes[1])[0] - 1.1) < 1e-12);
  assert.equal(system.point(nodes[2])[0], 2);
  const totalShift = nodes.reduce((sum, node) => sum + system.point(node)[0] - node, 0);
  assert.ok(Math.abs(totalShift - result.change) < 1e-12, 'only the external contact supplies net impulse');
});

test('pelvic material contact preserves its active bound through the rod projector', () => {
  const system = new PelvicElasticSystem(), a = system.add([0, 0, 0], 0), b = system.add([1, 0, 0], 1);
  const rod = [[0.5, -2, 0], [0.5, -1, 0], [0.5, 0, 0]].map((point, index) => system.add(point, index < 2 ? 0 : 0.1));
  system.edge(rod[0], rod[1]); system.edge(rod[1], rod[2]); system.limitLength(a, b, 1);
  const contact = new PelvicRodContact(system, rod, () => {});
  const lambda = contact.solve([b, rod[2]], [[1, 0, 0], [-1, 0, 0]], -0.00001, 0, 1, 0.0005);
  assert.ok(lambda > 0 && system.lengthLimits[0].lambda > 0);
  assert.ok(Math.abs(system.point(b)[0] - 1) < 1e-14);
  assert.ok(Math.abs(system.point(rod[2])[0] - 0.49999) < 1e-12);
  assert.ok(Math.abs(system.point(rod[2])[1]) < 1e-12, 'transverse contact preserves first-order rod length');
});

test('pelvic global rod projection transmits a tip displacement through the chain without material extension', () => {
  const system = new PelvicElasticSystem();
  for (let index = 0; index < 33; index++) {
    system.add([index * 0.01, 0, 0], index < 2 ? 0 : 1);
    if (index) system.edge(index - 1, index);
  }
  system.positions[32 * 3] += 0.006;
  system.solveChainLengths(1 / 120, 0);
  assert.ok(Math.abs(system.point(32)[0] - 0.32) < 1e-12);
  assert.equal(system.point(1)[0], 0.01);
  for (const edge of system.edges) assert.ok(Math.abs(system.point(edge.b)[0] - system.point(edge.a)[0] - edge.rest) < 1e-12);
});

test('pelvic rod contact transmits axial tip load through a held chain without spending it on tip compression', () => {
  const system = new PelvicElasticSystem(), tissue = system.add([2.5, 0, 0], 1);
  const rod = [system.add([0, 0, 0], 0), system.add([1, 0, 0], 0), system.add([2, 0, 0], 0.000001)];
  system.edge(rod[0], rod[1]); system.edge(rod[1], rod[2]);
  const contact = new PelvicRodContact(system, rod);
  const lambda = contact.solve([tissue, rod[2]], [[1, 0, 0], [-1, 0, 0]], -0.001, 0, 1, Infinity);
  assert.ok(lambda > 0 && system.edges[1].lambda > 0);
  assert.ok(Math.abs(system.point(tissue)[0] - 2.501) < 1e-12);
  assert.deepEqual(system.point(rod[2]), [2, 0, 0]);
});

test('pelvic rod contact preserves transverse mobility and balanced transverse momentum', () => {
  const system = new PelvicElasticSystem(), tissue = system.add([2, 0.1, 0], 1);
  const rod = [system.add([0, 0, 0], 0), system.add([1, 0, 0], 0), system.add([2, 0, 0], 0.01)];
  system.edge(rod[0], rod[1]); system.edge(rod[1], rod[2]);
  const contact = new PelvicRodContact(system, rod);
  contact.solve([tissue, rod[2]], [[0, 1, 0], [0, -1, 0]], -0.001, 0, 1, Infinity);
  assert.ok(system.point(rod[2])[1] < -0.0009);
  assert.ok(Math.abs(system.point(tissue)[1] + 0.01 * system.point(rod[2])[1] - 0.1) < 1e-12);
  assert.equal(system.point(rod[0])[1], 0);
});

test('pelvic rod contact respects every first-order length constraint in a curved held chain', () => {
  const system = new PelvicElasticSystem(), tissue = system.add([2, 2.1, 0.3], 1);
  const rod = [[0, 0, 0], [0.8, 0, 0], [1.4, 0.6, 0], [1.7, 1.4, 0.1], [2, 2, 0.3]].map((point, index) => system.add(point, index < 2 ? 0 : 0.01 * index));
  for (let index = 1; index < rod.length; index++) system.edge(rod[index - 1], rod[index]);
  const before = rod.map(node => system.point(node));
  new PelvicRodContact(system, rod).solve([tissue, rod.at(-1)], [[0, 1, 0], [0, -1, 0]], -0.00001, 0, 1, Infinity);
  for (let index = 1; index < rod.length; index++) {
    const a = system.point(rod[index - 1]), b = system.point(rod[index]);
    const extension = before[index].reduce((sum, value, component) => sum + (value - before[index - 1][component]) *
      (b[component] - before[index][component] - a[component] + before[index - 1][component]), 0);
    assert.ok(Math.abs(extension) < 1e-12);
  }
  assert.deepEqual(system.point(rod[1]), before[1]);
});

test('pelvic rod mass integrates the whole profile and assigns finite mass to a tapered tip', () => {
  const cone = { length: 1, rings: [{ height: 0, radius: 1 }, { height: 1, radius: 0 }] };
  let total = 0;
  for (let node = 0; node <= 100; node++) total += profileVolume(cone, (node - 0.5) / 100, (node + 0.5) / 100);
  assert.ok(Math.abs(total - Math.PI / 3) < 1e-12);
  assert.ok(profileVolume(cone, 0.995, 1) > 0);
});

test('pelvic rod contact relinearizes after an earlier contact changes the chain pose', () => {
  const system = new PelvicElasticSystem(), tissue = system.add([2, 0.1, 0], 1);
  const rod = [[0, 0, 0], [1, 0, 0], [2, 0, 0]].map((point, index) => system.add(point, index < 2 ? 0 : 0.01));
  system.edge(rod[0], rod[1]); system.edge(rod[1], rod[2]);
  const contact = new PelvicRodContact(system, rod);
  contact.solve([tissue, rod[2]], [[0, 1, 0], [0, -1, 0]], -0.001, 0, 1, Infinity);
  const before = rod.map(node => system.point(node));
  contact.solve([tissue, rod[2]], [[0, 1, 0], [0, -1, 0]], -0.001, 0, 1, Infinity);
  const a = system.point(rod[1]), b = system.point(rod[2]);
  const firstOrderExtension = before[2].reduce((sum, value, axis) => sum + (value - before[1][axis]) *
    (b[axis] - before[2][axis] - a[axis] + before[1][axis]), 0);
  assert.ok(Math.abs(firstOrderExtension) < 1e-12, 'each contact must respect the current rod-length Jacobian');
});

test('pelvic accelerated rod query agrees with exhaustive search after particle motion', () => {
  const points = Array.from({ length: 33 }, (_, index) => [Math.sin(index * 0.2) * 0.025, index * 0.007, Math.cos(index * 0.15) * 0.02]);
  const query = new PelvicRodQuery(points, 0.007);
  let random = 17;
  const next = () => ((random = (1664525 * random + 1013904223) >>> 0) / 2 ** 32);
  for (let index = 0; index < 1000; index++) {
    if (index === 500) { points[14][0] += 0.03; query.refresh(14); }
    if (index === 750) { for (const node of [10, 11, 12, 24]) points[node][2] += 0.015; query.refreshMany([10, 11, 12, 24]); }
    const point = [(next() - 0.5) * 0.15, next() * 0.3 - 0.04, (next() - 0.5) * 0.15];
    let expected, best = Infinity;
    for (let segment = 0; segment < points.length - 1; segment++) {
      const a = points[segment], delta = points[segment + 1].map((value, axis) => value - a[axis]);
      const raw = point.reduce((sum, value, axis) => sum + (value - a[axis]) * delta[axis], 0) / Math.max(1e-12, delta.reduce((sum, value) => sum + value * value, 0));
      const weight = Math.max(0, Math.min(1, raw)), candidate = a.map((value, axis) => value + delta[axis] * weight);
      const squared = point.reduce((sum, value, axis) => sum + (value - candidate[axis]) ** 2, 0);
      if (squared < best) { best = squared; expected = { segment, weight, raw }; }
    }
    const actual = query.closest(point, index % (points.length - 1));
    if (expected.segment === 0 && expected.raw < 0 || expected.segment === points.length - 2 && expected.raw > 1) assert.equal(actual, undefined);
    else { assert.equal(actual.segment, expected.segment); assert.ok(Math.abs(actual.weight - expected.weight) < 1e-12); }
    assert.deepEqual(query.closest(point), actual, 'a sample-local seed must not change the exact nearest segment');
  }
});

test('pelvic accelerated radius query agrees with exhaustive capsules after particle and profile changes', () => {
  const points = Array.from({ length: 33 }, (_value, index) => [Math.sin(index * 0.2) * 0.025, index * 0.007, Math.cos(index * 0.15) * 0.02]);
  const query = new PelvicRodQuery(points, 0.007), radii = Float64Array.from({ length: 32 }, (_value, index) => 0.001 + index % 7 * 0.002);
  query.setRadii(radii);
  let random = 19;
  const next = () => ((random = (1664525 * random + 1013904223) >>> 0) / 2 ** 32);
  for (let index = 0; index < 1000; index++) {
    if (index === 500) { points[14][0] += 0.03; query.refresh(14); }
    if (index === 750) { for (const node of [10, 11, 12, 24]) points[node][2] += 0.015; query.refreshMany([10, 11, 12, 24]); radii[23] = 0.025; query.setRadii(radii); }
    const point = [(next() - 0.5) * 0.15, next() * 0.3 - 0.04, (next() - 0.5) * 0.15];
    const expected = radii.some((radius, segment) => {
      const a = points[segment], delta = points[segment + 1].map((value, axis) => value - a[axis]);
      const raw = point.reduce((sum, value, axis) => sum + (value - a[axis]) * delta[axis], 0) / Math.max(1e-12, delta.reduce((sum, value) => sum + value * value, 0));
      const weight = Math.max(0, Math.min(1, raw));
      const distance = point.reduce((sum, value, axis) => sum + (value - (a[axis] + delta[axis] * weight)) ** 2, 0);
      return distance <= (radius + 0.002) ** 2;
    });
    assert.equal(query.near(point, 0.002), expected);
    const box = [...point.map(value => value - 0.001), ...point.map(value => value + 0.001)];
    if (expected) assert.equal(query.overlapsBounds(box, 0.002), true, 'a capsule hit inside a box must survive region rejection');
  }
  assert.equal(query.overlapsBounds([1, 1, 1, 2, 2, 2], 0.002), false);
});

test('pelvic projected wall query agrees with exhaustive valid-segment search', () => {
  const points = Array.from({ length: 33 }, (_value, index) => [Math.sin(index * 0.2) * 0.025, index * 0.007, Math.cos(index * 0.15) * 0.02]);
  const query = new PelvicRodQuery(points, 0.007);
  let random = 23;
  const next = () => ((random = (1664525 * random + 1013904223) >>> 0) / 2 ** 32);
  for (let sample = 0; sample < 1000; sample++) {
    const point = [(next() - 0.5) * 0.15, next() * 0.3 - 0.04, (next() - 0.5) * 0.15];
    let best = Infinity, segment = -1, weight = 0;
    for (let index = 0; index < points.length - 1; index++) {
      const a = points[index], delta = points[index + 1].map((value, axis) => value - a[axis]);
      const raw = point.reduce((sum, value, axis) => sum + (value - a[axis]) * delta[axis], 0) / Math.max(1e-12, delta.reduce((sum, value) => sum + value * value, 0));
      if (raw < 0 || raw > 1) continue;
      const candidate = a.map((value, axis) => value + delta[axis] * raw);
      const distance = point.reduce((sum, value, axis) => sum + (value - candidate[axis]) ** 2, 0);
      if (distance < best || distance === best && index < segment) { best = distance; segment = index; weight = raw; }
    }
    const actual = query.closest(point, undefined, true);
    if (segment < 0) assert.equal(actual, undefined);
    else {
      assert.equal(actual.segment, segment);
      assert.ok(Math.abs(actual.weight - weight) < 1e-12);
    }
  }
});

test('pelvic projected wall query excludes internal endpoint overhang while retaining capsule broadphase', () => {
  const points = [[0, 0, 0], [1, 0, 0], [1, 1, 0]], query = new PelvicRodQuery(points, 1);
  query.setRadii(Float64Array.from([0.2, 0.2]));
  const point = [1.5, -0.01, 0];
  assert.equal(query.closest(point, undefined, true), undefined, 'no finite wall segment projects onto this point at the bend');
  assert.equal(query.near(point, 0.002), false, 'finite capsule broadphase agrees with projected wall contact');
});

test('pelvic conservative segment radii include profile knots inside a segment', () => {
  const profile = { length: 1, rings: [{ height: 0, radius: 0.001 }, { height: 0.33, radius: 0.02 },
    { height: 0.66, radius: 0.001 }, { height: 1, radius: 0.001 }] };
  const radii = pelvicSegmentRadii(profile, 2);
  assert.equal(radii.length, 2);
  assert.ok(radii[0] >= 0.02, 'an interior ring must survive the wall broadphase');
  assert.ok(radii[1] >= 0.001);
  const query = new PelvicRodQuery([[0, 0, 0], [0.5, 0, 0], [1, 0, 0]], 0.5);
  query.setRadii(radii);
  assert.equal(query.near([0.33, 0.021, 0], 0.002), true);
  assert.equal(query.near([0.33, 0.024, 0], 0.002), false);
});

test('pelvic unloaded tissue remains at rest and a short thin original-length prop can fit without moving the uterus', () => {
  const profile = { length: 0.02, rigid: true, rings: [{ height: 0, radius: 0.0005 }, { height: 0.019, radius: 0.0005 }, { height: 0.02, radius: 0 }] };
  const result = solveContactTimeline(anatomy, profile, DEFAULT_CONTACT_SETTINGS, 'prescribed');
  assert.ok(result.frames.some(frame => frame.fullyInside));
  for (const frame of result.frames.slice(0, 21)) assert.equal(frame.surfacePoints.size, 0);
  assert.ok(result.frames.every(frame => !frame.surfacePoints.has('sacrum')));
  const uterusAt160 = result.frames[160].surfacePoints.get('uterus');
  if (uterusAt160) {
    const uterus = anatomy.parts.find(part => part.id === 'uterus');
    const shift = Math.max(...uterus.points.map((point, index) => Math.hypot(...point.map((value, axis) => uterusAt160[index * 3 + axis] - value))));
    // The soft cervical transition may transmit a small load; a thin short prop cannot translate the uterus.
    assert.ok(shift < 0.002, `thin prop uterus displacement ${shift}`);
  }
  assert.equal(result.frames.at(-1).inside, 0);
});

test('pelvic prescribed loading requests the original 220 mm profile beyond the static vault reference', () => {
  const profile = catalog.original().get('S');
  const solver = createContactSolver(anatomy, profile, DEFAULT_CONTACT_SETTINGS, 'prescribed');
  assert.equal(profile.length, 0.22);
  assert.equal(solver.end, profile.length + 0.008);
  assert.ok(solver.end > anatomy.length + 0.13, 'static reference length cannot silently truncate the remaining request');
});

test('pelvic blocked advance still integrates the complete frame time for relaxation', () => {
  const profile = { length: 0.04, rigid: true, rings: [{ height: 0, radius: 0.02 }, { height: 0.039, radius: 0.02 }, { height: 0.04, radius: 0 }] };
  const solver = createContactSolver(anatomy, profile, DEFAULT_CONTACT_SETTINGS, 'prescribed');
  for (let index = 1; index <= 8; index++) {
    solver.step(0.04, 1 / 48);
    assert.ok(Math.abs(solver.elapsed - index / 48) < 1e-10);
  }
});

test('pelvic drive travel respects physical elapsed time when a distant request is subdivided', () => {
  const profile = { length: 0.04, rigid: true, rings: [{ height: 0, radius: 0.001 }, { height: 0.039, radius: 0.001 }, { height: 0.04, radius: 0 }] };
  const whole = createContactSolver(anatomy, profile, DEFAULT_CONTACT_SETTINGS, 'prescribed');
  const split = createContactSolver(anatomy, profile, DEFAULT_CONTACT_SETTINGS, 'prescribed');
  const a = whole.step(0.04, 0.02);
  let b;
  for (let step = 0; step < 4; step++) b = split.step(0.04, 0.005);
  assert.ok(Math.abs(a.advance - b.advance) < 1e-12);
  assert.ok(a.advance < 0 && a.inside === 0, 'a distant target cannot teleport the prop through tissue');
  assert.ok(Math.abs(whole.elapsed - split.elapsed) < 1e-12);
});

const prioritySizes = ['M', 'L', 'S', 'XL'];
for (const [family, load] of Object.entries(catalog)) for (const [size, mold] of [...load()].sort((a, b) => prioritySizes.indexOf(a[0]) - prioritySizes.indexOf(b[0]))) test(`pelvic shell catalogue ${family}/${size} retains original geometry, local contact and complete withdrawal`, async () => {
    await yieldToReporter();
    const result = timeline(family, size);
    assert.equal(result.frames.length, 301);
    const numericalFailure = result.frames.findIndex(frame => frame.limit === 'solver');
    assert.equal(numericalFailure, -1, `${family}/${size}: numerical failure at frame ${numericalFailure}`);
    assert.ok(result.maxAdvance > 0, `${family}/${size}: actual entry`);
    const held = result.frames[191];
    assert.ok(held.requested >= mold.length, `${family}/${size}: full material feed must be requested`);
    assert.ok(held.advance >= held.requested - 1e-7 || held.blocked && ['force', 'strain', 'boundary'].includes(held.limit),
      `${family}/${size}: a loading shortfall needs a physical stop reason; completing the animation is insufficient`);
    for (const frame of result.frames) {
      assert.ok(frame.pose.every(Number.isFinite));
      assert.ok(frame.field.every(Number.isFinite));
      assert.ok(Number.isFinite(frame.force + frame.elasticEnergy));
      assert.ok(Number.isFinite(frame.residual), `${family}/${size}: residual reading`);
      assert.ok(Number.isFinite(frame.strain), `${family}/${size}: strain reading`);
      assert.ok(Number.isFinite(frame.boneClearance ?? 0), `${family}/${size}: bone clearance reading`);
      assert.ok(frame.residual <= 0.0001 && frame.rodResidual <= 0.001, `${family}/${size}: original contact and rod bounds`);
      assert.ok(frame.boneClearance >= -2e-7, `${family}/${size}: original bone bound`);
      assert.ok(frame.volumeRatio > 0 && frame.strain <= 1.2 + 1e-9, `${family}/${size}: positive volume and wall material bound`);
      assert.ok(Math.abs(frame.inside + frame.outside - mold.length) < 1e-9);
      assert.ok(['outside', 'vagina', 'fornix'].includes(frame.tipOrgan));
      assert.equal(frame.surfacePoints.has('sacrum'), false);
      assert.equal('vaultLift' in frame, false);
      if (mold.rigid) {
        const span = Math.hypot(...[0, 1, 2].map(axis => frame.pose[frame.pose.length - 9 + axis] - frame.pose[axis]));
        assert.ok(Math.abs(span - mold.length) < 2e-7);
        for (let i = 9; i < frame.pose.length; i += 9) for (let axis = 3; axis < 9; axis++) assert.equal(frame.pose[i + axis], frame.pose[axis]);
      }
    }
    assert.ok(result.frames.slice(192).every((frame, index) => frame.advance <= result.frames[index + 191].advance + 1e-10), 'withdrawal starts from attained depth');
    assert.equal(result.frames.at(-1).inside, 0);
    const wall = anatomy.parts.find(part => part.elasticWall), final = result.frames.at(-1).surfacePoints.get(wall.id);
    const recovery = final ? wall.points.reduce((maximum, point, vertex) => Math.max(maximum,
      Math.hypot(...point.map((value, axis) => value - final[vertex * 3 + axis]))), 0) : 0;
    // ADR 0014 requires natural recovery within 0.1 mm; exact omission of the
    // surface was a side effect of the removed prescribed snap-to-rest path.
    assert.ok(recovery <= 0.0001, `${family}/${size}: final wall displacement ${recovery} m`);
    if (!(family === 'original' && ['M', 'L'].includes(size) || family === 'clear' && size === 'M')) {
      solved.delete(`${family}/${size}/${family === 'textured' ? 1000000 : 300000}`);
    }
});

test('pelvic local surface displacement equals rendered readout and never becomes prescribed group translation', () => {
  const result = timeline('original', 'M'), frame = result.frames[result.peakFrame];
  const vagina = anatomy.parts.find(part => part.id === 'vagina');
  const readout = measureContactPart(vagina, bindContactPart(vagina, anatomy), frame, anatomy);
  const moved = frame.surfacePoints.get('vagina');
  const maximum = Math.max(...vagina.points.map((point, vertex) => Math.hypot(...point.map((value, axis) => moved[vertex * 3 + axis] - value))));
  assert.ok(Math.abs(readout.displacement - maximum) < 1e-10);
  assert.equal(readout.occupied, frame.inside);
  assert.ok(maximum > 0.001);
  assert.equal(frame.surfacePoints.has('pubis'), false);
  const uterus = anatomy.parts.find(part => part.id === 'uterus'), positions = frame.surfacePoints.get('uterus');
  if (positions) {
    const shifts = uterus.points.map((point, index) => positions[index * 3 + 1] - point[1]);
    assert.ok(Math.max(...shifts) - Math.min(...shifts) > 1e-7, 'local transfer cannot be one shared vertical offset');
  }
});

test('pelvic visible luminal vertices interpolate the solved contact vertices', () => {
  const part = anatomy.parts.find(part => part.id === 'vagina'), result = timeline('original', 'M');
  assert.equal(part.elasticWall, true);
  const frame = result.frames[result.peakFrame], displayed = frame.surfacePoints.get('vagina');
  for (let row = 0; row < PELVIC_ROWS; row++) for (let side = 0; side < PELVIC_SIDES; side++) {
    const at = ((row * PELVIC_DISPLAY_STEP) * PELVIC_DISPLAY_SIDES + side * PELVIC_DISPLAY_STEP) * 3;
    const solved = (row * PELVIC_SIDES + side) * 3;
    for (let axis = 0; axis < 3; axis++) assert.equal(displayed[at + axis], frame.contactOutline[solved + axis]);
  }
});

test('pelvic open entrance preserves a planar rim without triangles covering its center', () => {
  const part = anatomy.parts.find(part => part.id === 'vagina');
  const entry = anatomy.stations[0];
  const rim = part.faces.filter(face => face.every(index => Math.abs(part.points[index].reduce((sum, value, axis) => sum + (value - entry.point[axis]) * entry.tangent[axis], 0)) < 1e-7));
  assert.equal(rim.length, PELVIC_DISPLAY_SIDES * 2);
  for (const face of rim) {
    const points = face.map(index => [entry.normal, entry.binormal].map(axis => part.points[index].reduce((sum, value, component) => sum + (value - entry.point[component]) * axis[component], 0)));
    const signs = points.map((a, index) => { const b = points[(index + 1) % 3]; return (b[0] - a[0]) * -a[1] - (b[1] - a[1]) * -a[0]; });
    assert.ok(!signs.every(sign => sign >= 0) && !signs.every(sign => sign <= 0), 'rim triangles cannot cover the entrance center');
  }
});

test('pelvic open entrance polygon has the geometric inradius implied by its material perimeter', () => {
  for (const sides of [3, 4, 12]) {
    const points = Array.from({ length: sides }, (_value, index) => [Math.cos(index * 2 * Math.PI / sides), Math.sin(index * 2 * Math.PI / sides)]);
    const perimeter = points.reduce((sum, point, index) => sum + Math.hypot(point[0] - points[(index + 1) % sides][0], point[1] - points[(index + 1) % sides][1]), 0);
    const a = points[0], b = points[1], edge = [b[0] - a[0], b[1] - a[1]];
    const distance = Math.abs(a[0] * edge[1] - a[1] * edge[0]) / Math.hypot(...edge);
    assert.ok(Math.abs(pelvicRimRadiusLimit(perimeter, sides) - distance) < 1e-12);
  }
});

test('pelvic whole-wall entrance reserve admits the transparent M circular section without changing its strain bound', () => {
  const mold = catalog.clear().get('M'), limit = anatomy.stations[0].strainLimit;
  const maximumPerimeter = anatomy.pelvic.materialPerimeters[0] * (1 + limit);
  const radiusLimit = pelvicRimRadiusLimit(maximumPerimeter, PELVIC_SIDES);
  const maximumRadius = Math.max(...mold.rings.filter(ring => ring.height >= mold.length - anatomy.length).map(ring => ring.radius));
  assert.ok(maximumRadius - 0.0001 < radiusLimit, 'the former local-only reserve incorrectly rejected the rigid shaft before the fornix');
  assert.equal(limit, 1.2, 'material strain bound remains unchanged');
});

test('pelvic open entrance rejects proven rigid material incompatibility without losing frame time', () => {
  const profile = { length: 0.04, rigid: true, rings: [{ height: 0, radius: 0.05 }, { height: 0.039, radius: 0.05 }, { height: 0.04, radius: 0 }] };
  const solver = createContactSolver(anatomy, profile, DEFAULT_CONTACT_SETTINGS, 'prescribed');
  let frame;
  for (let index = 0; index < 5; index++) frame = solver.step(0.04);
  // ADR 0014 restores the original hard material bound under prescribed loading as well.
  assert.equal(frame.limit, 'strain');
  assert.equal(frame.blocked, true);
  assert.ok(frame.strain <= 1.2 + 1e-9);
  assert.ok(frame.rodResidual <= 0.001 && frame.residual <= 0.0001);
  assert.ok(frame.inside < 0.001, 'only the original 1 mm tapered tip may enter before the incompatible shaft is stopped');
  assert.ok(Math.abs(solver.elapsed - 5 / 48) < 1e-10);
});

for (const size of ['M', 'L']) test(`pelvic loaded vault ${size} continues deforming after first contact and allows reversal`, () => {
  const result = timeline('original', size), first = result.frames.findIndex(frame => frame.vaultLoad > 0.0001);
  assert.ok(first >= 0, 'reaches the forniceal region');
  const frame = result.frames[first], later = result.frames.slice(first + 1, 191);
  assert.ok(later.some(loaded => loaded.advance > frame.advance + 0.001 && loaded.vaultLoad > 0), 'first contact cannot latch the drive');
  assert.ok(later.some(loaded => loaded.channelCenters.some((value, index) => Math.abs(value - frame.channelCenters[index]) > 0.0001)), 'loaded tissue continues to deform');
  assert.ok(result.frames.every(loaded => loaded.limit !== 'boundary'), 'a deformable wall is not a fixed depth endpoint');
  assert.ok(later.some(loaded => loaded.bulge > 0), 'surrounding bulk transmits a response to the anterior boundary');
  assert.equal(result.frames.at(-1).inside, 0);
  assert.ok(result.frames.slice(191).some(released => released.advance < frame.advance && !released.blocked));
});

for (const family of ['original', 'clear']) test(`pelvic rendered surface ${family} opens under contact and stays outside the displayed original-size prop`, () => {
  const result = timeline(family, 'M'), part = anatomy.parts.find(part => part.id === 'vagina'), mold = catalog[family]().get('M');
  assert.ok(result.frames.some(frame => frame.inside > (family === 'original' ? anatomy.length / 2 : 0.01)));
  if (family === 'clear') {
    const first = result.frames.find(frame => frame.normalForce > 0.0001);
    assert.ok(first && result.maxAdvance > first.advance + 0.001, 'first contact cannot latch the drive');
  }
  const query = createDisplayedPropQuery(mold);
  // Inspect the complete first cervical-loading interval as well as the peak and withdrawal.
  const cervicalLoading = family === 'original' ? Array.from({ length: 26 }, (_value, at) => 60 + at) : [];
  for (const index of new Set([50, 60, 70, ...cervicalLoading, result.peakFrame, 160, 215])) {
    const frame = result.frames[index];
    query.update(frame.pose);
    for (const surface of [part, ...anatomy.parts.filter(part => ['cervix', 'uterus'].includes(part.id))]) {
      const positions = frame.surfacePoints.get(surface.id) ?? Float32Array.from(surface.points.flat());
      const samples = [...surface.points.map((_, vertex) => [vertex]), ...surface.faces,
        ...surface.faces.flatMap(face => face.map((vertex, corner) => [vertex, face[(corner + 1) % 3]]))];
      for (const sample of samples) {
        const point = [0, 1, 2].map(axis => sample.reduce((sum, vertex) => sum + positions[vertex * 3 + axis], 0) / sample.length);
        assert.ok(query.gap(point, 0.0001) >= -0.0001, `${family}: displayed ${surface.id} penetrates at frame ${index}`);
      }
    }
  }
});

test('pelvic flexible shape responds to bending stiffness instead of tracing the reference curve', () => {
  const profile = catalog.original().get('M');
  const soft = createContactSolver(anatomy, profile, { ...DEFAULT_CONTACT_SETTINGS, rodYoung: 300000 }, 'prescribed');
  const firm = createContactSolver(anatomy, profile, { ...DEFAULT_CONTACT_SETTINGS, rodYoung: 1000000 }, 'prescribed');
  let comparable = 0, different = false;
  // The full catalogue checks withdrawal. Here isolate material response under the same controlled feed.
  for (let index = 0; index <= 95; index++) {
    const depth = -0.018 + index * 0.001, a = soft.step(depth), b = firm.step(depth);
    if (a.inside <= 0.01 || Math.abs(a.advance - depth) > 1e-10 || Math.abs(a.advance - b.advance) > 1e-10) continue;
    comparable++;
    different ||= a.pose.some((value, component) => Math.abs(value - b.pose[component]) > 1e-5);
  }
  assert.ok(comparable > 0, 'compare the same imposed root position');
  assert.ok(different,
    'stiffness changes the solved geometry at equal root position');
});
