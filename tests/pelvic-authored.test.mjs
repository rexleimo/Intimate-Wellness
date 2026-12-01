import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { loadContactAnatomy } from '../app/contact-anatomy.ts';
import { createPelvicApicalBody } from '../app/pelvic-apical-body.ts';
import { PelvicElasticSystem } from '../app/pelvic-elastic-system.ts';
import { pelvicWallGeometry, pelvicWallLuminalArea, PELVIC_ROWS, PELVIC_SIDES } from '../app/pelvic-wall-geometry.ts';
import { PelvicDisplayContactSurface, pelvicDisplayContactSamples } from '../app/pelvic-display-contact.ts';
import { pelvicDisplayPoints, PELVIC_DISPLAY_STEP, PELVIC_DISPLAY_SIDES } from '../app/pelvic-display-surface.ts';
import { cross, dot, length, sub } from '../app/contact-math.ts';
import { createContactSolver } from '../app/contact-mechanics.ts';
import { DEFAULT_CONTACT_SETTINGS } from '../app/contact-types.ts';

const fetchBefore = globalThis.fetch;
globalThis.fetch = async url => new Response(await readFile(new URL(`../public${url}`, import.meta.url)));
const anatomy = await loadContactAnatomy('uterus', new AbortController().signal, { illustration: false });
globalThis.fetch = fetchBefore;
const solid = anatomy.pelvic.solid;

test('authored tissue has one connected, oriented volume and its display is its exact boundary', () => {
  const faces = new Map(), adjacency = solid.points.map(() => new Set());
  let volume = 0;
  for (const element of solid.elements) {
    const [a, b, c, d] = element.nodes.map(node => solid.points[node]);
    const determinant = dot(sub(b, a), cross(sub(c, a), sub(d, a)));
    assert.ok(determinant > 1e-12, 'positive nondegenerate tetrahedron');
    volume += determinant / 6;
    for (const node of element.nodes) for (const other of element.nodes) adjacency[node].add(other);
    for (let opposite = 0; opposite < 4; opposite++) {
      const face = element.nodes.filter((_node, index) => index !== opposite);
      const [p, q, r] = face.map(node => solid.points[node]);
      if (dot(cross(sub(q, p), sub(r, p)), sub(solid.points[element.nodes[opposite]], p)) > 0) [face[1], face[2]] = [face[2], face[1]];
      const sorted = [...face].sort((a, b) => a - b), key = sorted.join('/');
      const at = face.indexOf(sorted[0]), sign = face[(at + 1) % 3] === sorted[1] ? 1 : -1;
      const record = faces.get(key) ?? { count: 0, sign: 0 }; record.count++; record.sign += sign; faces.set(key, record);
    }
  }
  const visited = new Set([0]), pending = [0];
  while (pending.length) for (const node of adjacency[pending.pop()]) if (!visited.has(node)) { visited.add(node); pending.push(node); }
  assert.equal(visited.size, solid.points.length);
  for (const face of faces.values()) {
    assert.ok(face.count === 1 || face.count === 2);
    if (face.count === 2) assert.equal(face.sign, 0, 'internal faces must oppose, not overlap');
  }
  const boundary = new Set([...faces].filter(([, face]) => face.count === 1).map(([key]) => key));
  for (const surface of solid.surfaces) {
    const part = anatomy.parts.find(part => part.id === surface.id);
    assert.deepEqual(part.points, surface.nodes.map(node => solid.points[node]));
    for (const face of part.faces) assert.ok(boundary.delete(face.map(node => surface.nodes[node]).sort((a, b) => a - b).join('/')));
  }
  assert.equal(boundary.size, 0);
  assert.ok(volume > 0);
});

test('authored cervical collar shares wall nodes and surface displacement has no extrapolation', () => {
  const system = new PelvicElasticSystem(), geometry = pelvicWallGeometry(anatomy.stations, anatomy.pelvic.sections, anatomy.pelvic.fornix);
  const wall = geometry.inner.map(point => system.add(point, 0.001)), collar = wall.slice(-PELVIC_SIDES);
  const apical = createPelvicApicalBody(system, anatomy, collar, 1);
  assert.deepEqual(solid.base.map(node => apical.nodes[node]), collar);
  assert.equal(system.inverseMass.length, wall.length + solid.points.length - collar.length);
  const surface = solid.surfaces.find(surface => surface.id === 'uterus'), vertex = 3, node = apical.nodes[surface.nodes[vertex]];
  system.positions[node * 3] += 0.001;
  const result = apical.surfaces().get('uterus');
  for (let index = 0; index < surface.nodes.length; index++) {
    const expected = system.point(apical.nodes[surface.nodes[index]]);
    assert.ok(length(sub(Array.from(result.slice(index * 3, index * 3 + 3)), expected)) < 1e-7);
  }
});

test('authored vaginal display and contact share an open collar without a legacy disk', () => {
  const { rows, inner } = pelvicWallGeometry(anatomy.stations, anatomy.pelvic.sections, anatomy.pelvic.fornix);
  const display = pelvicDisplayPoints(inner, rows, false), wall = anatomy.parts.find(part => part.elasticWall);
  assert.deepEqual(wall.points, display);
  const surface = new PelvicDisplayContactSurface(rows); surface.update(inner.flat());
  const samples = pelvicDisplayContactSamples(surface, false);
  for (const sample of samples) assert.ok(sample.vertices.every(vertex => vertex < display.length), 'contact cannot retain either removed cap center');
  for (let vertex = 0; vertex < display.length; vertex++) assert.ok(length(sub(surface.point(vertex), display[vertex])) < 1e-12);
});

test('a rest model outside bone contact halos still reports a finite measured separation', () => {
  const profile = { length: 0.22, rigid: true, rings: [{ height: 0, radius: 0.001 }, { height: 0.22, radius: 0 }] };
  const solver = createContactSolver(anatomy, profile, DEFAULT_CONTACT_SETTINGS, 'prescribed');
  const first = solver.step(-0.018), held = solver.step(-0.018);
  assert.ok(Number.isFinite(first.boneClearance) && first.boneClearance > 0.002);
  assert.equal(first.boneClearance, held.boneClearance);
  assert.equal(first.surfacePoints.size, 0);
});

test('remeshing preserves the frozen material reserve independently of the cleaned wall area', async () => {
  const reference = JSON.parse(await readFile(new URL('../assets/pelvic-self-built/reference.json', import.meta.url), 'utf8'));
  const wall = reference.parts.find(part => part.elasticWall);
  const inner = Array.from({ length: PELVIC_ROWS * PELVIC_SIDES }, (_, node) => wall.points[
    Math.floor(node / PELVIC_SIDES) * PELVIC_DISPLAY_STEP * PELVIC_DISPLAY_SIDES + node % PELVIC_SIDES * PELVIC_DISPLAY_STEP]);
  const prior = pelvicWallLuminalArea(inner) / reference.stations.at(-1).arc;
  assert.ok(Math.abs(anatomy.pelvic.materialPerimeters[0] - prior) < 1e-12);
  assert.ok(anatomy.pelvic.materialPerimeters.every(value => value >= prior - 1e-12));
  assert.equal(anatomy.stations[0].strainLimit, 1.2);
});
