import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { BufferGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, OrthographicCamera, Raycaster, Vector3 } from 'three';
import { abdominalEdges, abdominalSurface } from '../app/pelvic-abdomen.ts';
import { createAnalCanalView } from '../app/pelvic-anal-canal-view.ts';
import { buildDistanceRoute } from '../app/pelvic-distance-route.ts';
import { createLengthTimeline } from '../app/pelvic-length-animation.ts';
import { reuseStationaryBuffers } from '../app/pelvic-stationary-buffers.ts';
import { studyText } from '../app/pelvic-i18n.ts';
import { HIGH_EXPANSION_RATIO, solveInsertionTimeline } from '../app/pelvic-insertion.ts';
import { createMoldView, parseMolds } from '../app/pelvic-mold.ts';
import { createBeadMolds } from '../app/pelvic-bead-mold.ts';
import { createGradientMolds } from '../app/pelvic-gradient-mold.ts';
import { createMoldCatalog } from '../app/pelvic-mold-catalog.ts';
import { createTexturedMolds } from '../app/pelvic-textured-mold.ts';
import { buildRoute, ILEOCECAL_REGION, stationAt, TERMINAL_ILEUM } from '../app/pelvic-route.ts';
import { STEPS } from '../app/pelvic-solver.ts';
import { CONTACT_CLEARANCE, createTissueResponse } from '../app/pelvic-tissue-response.ts';
import { playbackRenderScale, playbackStep } from '../app/pelvic-playback.ts';
import { RECIPROCATION_PARTIAL_PEAK } from '../app/pelvic-reciprocation.ts';
import { anatomyFraming, createKneelingGuide, moldFramingPoints, orientPelvicAnatomy, SIDE_EYE, UPRIGHT_EYE } from '../app/pelvic-view-posture.ts';
import { partOrgan, segmentColor } from '../app/pelvic-reference.ts';

const reference = JSON.parse(await readFile(new URL('../public/models/pelvic-reference.json', import.meta.url)));
const glb = await readFile(new URL('../public/models/pelvic-molds.glb', import.meta.url));
const molds = await parseMolds(Uint8Array.from(glb).buffer);
const route = buildRoute(reference);
const simulations = new Map([...molds].map(([size, mold]) => [size, solveInsertionTimeline(reference, route, mold)]));
const near = (actual, expected, tolerance = 1e-8) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} vs ${expected}`);

test('route follows shared anatomical junctions from the estimated entry to the terminal ileum', () => {
  assert.deepEqual(route.segments.map(segment => segment.id), ['anal','0524','0525','0521','0518','0519','0523','0514']);
  assert.deepEqual(stationAt(route, 0).point.toArray(), reference.perineum.landmark);
  assert.ok(stationAt(route, -0.018).point.z < reference.perineum.landmark[2]);
  assert.ok(route.segments[0].end > 0.025 && route.segments[0].end < 0.05);
  route.segments.forEach((segment, i) => {
    assert.equal(segment.start, route.segments[i - 1]?.end ?? 0);
    assert.ok(segment.end > segment.start);
  });
  assert.equal(route.segments.at(-1).end, route.length);
  assert.ok(route.stations.every(s => s.radius > 0 && Number.isFinite(s.curvature)));
  assert.ok(route.stations.slice(1).every((s, i) => s.arc > route.stations[i].arc));
});

test('reference distance follows matched bowel openings and places the 1.5 m point inside the original ileum mesh', () => {
  const distanceRoute = buildDistanceRoute(reference, route);
  const ileum = distanceRoute.segments.find(segment => segment.id === '0513');
  assert.equal(ileum.start, route.length);
  assert.equal(distanceRoute.segments.at(-1).id, '0512');
  assert.equal(distanceRoute.locate(1.05).segment.id, ileum.id);
  assert.deepEqual(distanceRoute.locate(0).point, reference.perineum.landmark);
  assert.equal(distanceRoute.locate(distanceRoute.length + 0.001), undefined);
  const truncated = buildDistanceRoute({ ...reference, parts: reference.parts.filter(part => part.id !== 'HRAF0513') }, route);
  assert.equal(truncated.length, route.length);
  assert.equal(truncated.locate(1.5), undefined);

  const target = distanceRoute.locate(1.5);
  assert.equal(target.segment.id, ileum.id);
  const part = reference.parts.find(part => part.id === 'HRAF0513');
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(part.points.flat(), 3));
  geometry.setIndex(part.faces.flat());
  const mesh = new Mesh(geometry, new MeshBasicMaterial({ side: DoubleSide }));
  const tangent = new Vector3(...distanceRoute.locate(1.501).point).sub(new Vector3(...distanceRoute.locate(1.499).point)).normalize();
  const normal = new Vector3(1, 0, 0).cross(tangent).normalize();
  const binormal = new Vector3().crossVectors(tangent, normal);
  for (const axis of [normal, normal.clone().negate(), binormal, binormal.clone().negate()]) {
    const hits = new Raycaster(new Vector3(...target.point), axis, 0, 0.016).intersectObject(mesh);
    assert.equal(hits.length, 2);
    assert.ok(hits[0].distance > 0.003 && hits[0].distance < 0.01);
  }
  mesh.material.dispose();
  geometry.dispose();
});

test('the eight visible route labels share the scene colors and neighboring colon segments stay distinct', () => {
  const colors = route.segments.map(segment => segmentColor(segment.id));
  assert.ok(colors.every(Boolean));
  assert.equal(colors[0], colors[1]);
  assert.equal(new Set(colors.slice(1)).size, 7);
  assert.equal(partOrgan('HRAF0526').color, segmentColor('0521'));
  assert.equal(partOrgan('HRAF0517').color, segmentColor('0519'));
});

test('the visible anal canal joins the entrance rim to the rectal junction and follows the live opening', () => {
  const view = createAnalCanalView(route, '#c2645d');
  const { frames } = simulations.get('XL');
  const rest = frames[0];
  const active = frames.find(frame => frame.analOpening[0] > rest.analOpening[0] + 0.003);
  assert.ok(active);
  const display = { xray: true, touring: false, highlighted: false, inspected: false };
  const surface = view.wall.geometry.getAttribute('position');
  const rim = view.rim.geometry.getAttribute('position');
  const coordinates = index => [surface.getX(index), surface.getY(index), surface.getZ(index)];

  for (const frame of [rest, active, frames.at(-1)]) {
    view.update(frame, display);
    const stationCount = frame.analOpening.length;
    assert.equal(surface.count, rim.count * stationCount);
    assert.equal(view.wall.geometry.getIndex().count, (stationCount - 1) * rim.count * 6);
    assert.deepEqual(rim.array, surface.array.slice(0, rim.count * 3));
    const end = stationAt(route, frame.segments[1].start).point.toArray();
    reference.perineum.landmark.forEach((component, axis) => near(frame.analPose[axis], component, 1e-7));
    end.forEach((component, axis) => near(frame.analPose[(stationCount - 1) * 9 + axis], component, 1e-7));
    for (let row = 0; row < stationCount; row++) {
      const opposite = coordinates(row * rim.count + rim.count / 2);
      const edge = coordinates(row * rim.count);
      edge.forEach((component, axis) => near((component + opposite[axis]) / 2, frame.analPose[row * 9 + axis], 1e-7));
      near(Math.hypot(...edge.map((component, axis) => component - opposite[axis])) / 2, frame.analOpening[row], 1e-7);
    }
  }
  view.update(active, { ...display, touring: true, highlighted: true });
  near(Math.hypot(...coordinates(0).map((component, axis) => component - reference.perineum.landmark[axis])),
    route.stations[0].radius, 1e-7);
  view.wall.geometry.dispose();
  view.wall.material.dispose();
  view.rim.geometry.dispose();
  view.rim.material.dispose();
});

test('the kneeling silhouette meets both sides of the live entrance without drawing across it', () => {
  const anatomy = new Group();
  orientPelvicAnatomy(anatomy, 'kneeling', route.stations[0].point);
  const guide = createKneelingGuide();
  const upper = guide.group.getObjectByName('Contour from hip to entrance').geometry.getAttribute('position');
  const lower = guide.group.getObjectByName('Contour from entrance to thigh').geometry.getAttribute('position');
  const point = new Vector3();

  for (const { frames } of simulations.values()) {
    for (const frame of frames) {
      const radius = frame.analOpening[0];
      guide.updateOpening(frame.analPose, radius);
      const axis = new Vector3().fromArray(frame.analPose, 6).cross(new Vector3().fromArray(frame.analPose, 3))
        .applyQuaternion(anatomy.quaternion);
      const across = new Vector3(-axis.z, 0, axis.x).normalize();
      for (const [line, end, side] of [[upper, upper.count - 1, 1], [lower, 0, -1]]) {
        point.fromBufferAttribute(line, end);
        near(point.length(), radius, 1e-7);
        near(point.dot(axis), 0, 1e-7);
        near(point.y, 0, 1e-7);
        for (let i = 0; i < line.count; i++) {
          point.fromBufferAttribute(line, i);
          assert.ok(side * across.dot(point) >= radius - 1e-7);
        }
      }
    }
  }
  guide.group.traverse(object => {
    if (object.isLine) {
      object.geometry.dispose();
      object.material.dispose();
    }
  });
});

test('the sacrum and coccyx project inside the back line in the default side view', () => {
  const anatomy = new Group();
  const entry = route.stations[0];
  orientPelvicAnatomy(anatomy, 'kneeling', entry.point);
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.005, 4);
  camera.up.set(0, 0, 1);
  camera.position.copy(SIDE_EYE);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const guide = createKneelingGuide();
  guide.updateOpening(simulations.get('M').frames[0].analPose, entry.radius);
  const edges = guide.group.children.flatMap(line => {
    const vertices = line.geometry.getAttribute('position');
    const points = Array.from({ length: vertices.count }, (_, i) => new Vector3().fromBufferAttribute(vertices, i).project(camera));
    return points.slice(1).map((point, i) => [points[i], point]);
  });
  const bones = reference.parts.filter(part => partOrgan(part.id)?.id === 'bone');
  assert.deepEqual(bones.map(part => part.name).sort(), ['Coccyx', 'Sacrum']);
  for (const bone of bones) {
    for (const point of bone.points) {
      const { x, y } = anatomy.localToWorld(new Vector3(...point)).project(camera);
      const intersections = edges.flatMap(([a, b]) => (x >= Math.min(a.x, b.x) && x < Math.max(a.x, b.x)) ?
        [a.y + (b.y - a.y) * (x - a.x) / (b.x - a.x)] : []);
      assert.ok(Math.max(...intersections) - y > 0.004, `${bone.name} crossed the back line`);
      assert.ok(Math.min(...intersections) < y, `${bone.name} fell below the outline`);
    }
  }
  guide.group.children.forEach(line => { line.geometry.dispose(); line.material.dispose(); });
});

test('the abdomen framing centers the displayed anatomy with margins in both posture presets', () => {
  const points = [...reference.parts.filter(part => partOrgan(part.id)).flatMap(part => part.points),
    ...abdominalSurface(reference).points, route.stations[0].point.toArray()];
  const group = new Group();
  for (const [posture, eye] of [['kneeling', SIDE_EYE], ['upright', UPRIGHT_EYE]]) {
    orientPelvicAnatomy(group, posture, route.stations[0].point);
    const frame = anatomyFraming(points, group.matrixWorld, eye);
    for (const aspect of [1.13, 1.25]) {
      const height = Math.max(frame.halfHeight, frame.halfWidth / aspect);
      const width = height * aspect;
      const camera = new OrthographicCamera(-width, width, height, -height, 0.005, 4);
      camera.up.set(0, 0, 1);
      camera.position.copy(frame.center).add(eye);
      camera.lookAt(frame.center);
      camera.updateMatrixWorld();
      const projection = points.map(point => new Vector3(...point).applyMatrix4(group.matrixWorld).project(camera));
      for (const axis of ['x', 'y']) {
        const low = Math.min(...projection.map(point => point[axis]));
        const high = Math.max(...projection.map(point => point[axis]));
        near(low + high, 0);
        assert.ok(low > -0.95 && high < 0.95);
      }
      assert.ok(projection.some(point => Math.max(Math.abs(point.x), Math.abs(point.y)) > 0.7));
    }
  }
});

test('all four Blender meshes retain dimensions, pigment, and base and tip vertices', () => {
  assert.deepEqual([...molds.keys()], ['S','M','L','XL']);
  assert.deepEqual([...molds.values()].map(mold => mold.length), [0.22, 0.29, 0.36, 0.44]);
  assert.deepEqual([...molds.values()].map(mold => mold.gaugeMM), [30,42,55,65]);
  assert.deepEqual([...molds.values()].map(mold => mold.diametersMM), [[30,25,20],[42,35,28],[55,42,35],[65,52,42]]);
  for (const mold of molds.values()) {
    assert.equal(mold.geometry.getAttribute('position').count, 22658);
    assert.equal(mold.geometry.getAttribute('color').count, 22658);
    assert.equal(mold.material.vertexColors, true);
    assert.equal(mold.rings[0].height, 0);
    assert.equal(mold.rings.at(-1).height, mold.length);
    assert.ok(mold.rings[0].radius > 0.015);
    assert.equal(mold.rings.at(-1).radius, 0);
  }
});

test('the textured models use the photographed dimensions and retain the model bend constraints', () => {
  const textured = createTexturedMolds();
  const expected = [
    ['S', 190, 175, [45, 38.5, 32], 248, 0.25, 0.89],
    ['M', 285, 260, [66, 56, 46], 790, 0.175, 0.914],
    ['L', 380, 350, [90, 77.5, 65], 1840, 0.201, 0.895],
  ];
  assert.deepEqual([...textured.keys()], ['S', 'M', 'L']);
  for (const [size, length, body, diameters, mass, lower, upper] of expected) {
    const mold = textured.get(size);
    near(mold.length * 1000, length);
    assert.equal(mold.bodyLengthMM, body);
    assert.deepEqual(mold.diametersMM, diameters);
    assert.equal(mold.massG, mass);
    [lower, (lower + upper) / 2, upper].forEach((mark, index) => {
      const section = mold.rings.find(ring => Math.abs(ring.height - mold.length * mark) < 1e-8);
      near(section.radius * 2000, diameters[index], 0.0001);
    });
    const { frames, holdStart, bendLimited } = solveInsertionTimeline(reference, route, mold,
      { scenario: 'reciprocating', response: 'firm' });
    const hold = frames[holdStart];
    assert.ok(frames.some(frame => frame.bendOffset > 0));
    assert.ok(frames[0].segments.every(segment => segment.expansionRatio === 0));
    assert.ok(hold.segments.some(segment => segment.expansionRatio >= HIGH_EXPANSION_RATIO));
    assert.equal(bendLimited, size === 'L');
    assert.equal(hold.fullyInside, !bendLimited);
    near(hold.inside + hold.outside, mold.length);
  }
});

test('bead molds match the chart and move through the existing simulation', () => {
  const beads = createBeadMolds();
  const expected = [
    ['S', 250, 39, 195, 5], ['M', 300, 49, 370, 5],
    ['L', 400, 59, 635, 5], ['XL', 500, 69, 1215, 6],
  ];
  assert.deepEqual([...beads.keys()], expected.map(([size]) => size));
  for (const [size, length, diameter, mass, count] of expected) {
    const mold = beads.get(size);
    near(mold.length * 1000, length);
    assert.deepEqual(mold.beads, { count, diameterMM: diameter });
    assert.equal(mold.massG, mass);
    assert.equal(mold.diametersMM, undefined);
    const peakRings = mold.rings.filter((ring, i, rings) =>
      ring.radius * 2000 > diameter - 0.01 && ring.radius >= (rings[i - 1]?.radius ?? 0) &&
      ring.radius > (rings[i + 1]?.radius ?? 0));
    assert.equal(peakRings.length, count);
    peakRings.forEach(ring => near(ring.radius * 2000, diameter, 0.0001));
    const { frames, loopStart, holdStart } = solveInsertionTimeline(reference, route, mold, { scenario: 'reciprocating', response: 'flexible' });
    const hold = frames[holdStart];
    assert.ok(frames[loopStart].inside > 0 && hold.inside > frames[loopStart].inside);
    assert.ok(hold.segments.some(segment => segment.expansionRatio >= HIGH_EXPANSION_RATIO));
    near(hold.inside + hold.outside, mold.length);
    assert.deepEqual(frames[loopStart].tip, frames.at(-1).tip);
  }
});

test('gradient molds match the two marked shaft diameters and the separate base width', () => {
  const gradients = createGradientMolds();
  const expected = [['S', 310, [28, 25], 70], ['M', 405, [38, 32], 95], ['L', 530, [48, 40], 120]];
  assert.deepEqual([...gradients.keys()], expected.map(([size]) => size));
  for (const [size, length, diameters, baseWidth] of expected) {
    const mold = gradients.get(size);
    near(mold.length * 1000, length);
    assert.deepEqual(mold.diametersMM, diameters);
    assert.equal(mold.baseWidthMM, baseWidth);
    assert.equal(mold.gaugeMM, diameters[0]);
    const sectionAt = fraction => mold.rings.find(ring => Math.abs(ring.height - mold.length * fraction) < 1e-8);
    [0.125, 0.49].forEach((mark, index) => near(sectionAt(mark).radius * 2000, diameters[index], 0.0001));
    const base = sectionAt(0.021);
    const positions = mold.geometry.getAttribute('position');
    near((Math.max(...base.indices.map(i => positions.getX(i))) - Math.min(...base.indices.map(i => positions.getX(i)))) * 1000,
      baseWidth, 0.0001);
    assert.ok(Math.max(...base.indices.map(i => Math.abs(positions.getY(i)))) * 2000 < baseWidth * 0.4);
    const colors = mold.geometry.getAttribute('color');
    const tip = mold.rings.at(-1).indices[0];
    assert.ok(colors.getX(base.indices[0]) > colors.getZ(base.indices[0]));
    assert.ok(colors.getZ(tip) > colors.getX(tip));
    const { frames, holdStart, loopStart } = solveInsertionTimeline(reference, route, mold,
      { scenario: 'reciprocating', response: 'flexible' });
    assert.ok(frames[holdStart].inside > frames[loopStart].inside);
    near(frames[holdStart].inside + frames[holdStart].outside, mold.length);
    assert.deepEqual(frames[loopStart].tip, frames.at(-1).tip);
  }
});

test('the extended catalog matches the ten photographed options and keeps unknown measurements empty', () => {
  const catalog = createMoldCatalog(molds);
  const expected = {
    silver: [['standard', 1500, [40], 140, 2650]],
    clear: [['S', 111, [43], 59, 94], ['M', 135, [53], 72, 176], ['L', 161, [65], 83, 286], ['XL', 186, [73], 96, 444]],
    straight: [['sand', 1000, [30]], ['black', 1000, [30]]],
    red: [['S', 800, [36, 26, 16], undefined, 365], ['M', 900, [41, 29, 19], undefined, 510],
      ['L', 1000, [45, 32, 21], undefined, 690]],
  };
  const gaugeStations = { silver: [0.061], clear: [0.64], straight: [0.046], red: [0.084, 0.50, 0.95] };
  for (const [family, rows] of Object.entries(expected)) {
    const models = catalog[family]();
    assert.equal(models, catalog[family]());
    assert.deepEqual([...models.keys()], rows.map(([size]) => size));
    for (const [size, length, diameters, base, mass] of rows) {
      const mold = models.get(size);
      near(mold.length * 1000, length);
      assert.deepEqual(mold.diametersMM, diameters);
      assert.equal(mold.baseDiameterMM, base);
      assert.equal(mold.massG, mass);
      gaugeStations[family].forEach((fraction, index) => {
        const ring = mold.rings.find(ring => Math.abs(ring.height - fraction * mold.length) < 1e-7);
        near(ring.radius * 2000, diameters[index], 0.0001);
      });
      if (base) near(Math.max(...mold.rings.map(ring => ring.radius)) * 2000, base, 0.0001);
    }
  }
  assert.equal(catalog.silver().get('standard').referenceMaterial, '液态硅胶');
  assert.equal(catalog.straight().get('sand').estimatedBaseDiameterMM, 100);
  assert.equal(catalog.straight().get('sand').baseDiameterMM, undefined);
  assert.equal(catalog.clear().get('M').material.transparent, true);
  assert.notEqual(catalog.straight().get('sand').geometry.getAttribute('color').getX(0),
    catalog.straight().get('black').geometry.getAttribute('color').getX(0));
});

test('extended total lengths and the route constraint stay consistent throughout playback', () => {
  const catalog = createMoldCatalog(molds);
  for (const [family, size] of [['silver', 'standard'], ['clear', 'M'], ['straight', 'black']]) {
    const mold = catalog[family]().get(size);
    const { frames, holdStart, loopStart, bendLimited, routeLength, maxAdvance } = solveInsertionTimeline(reference, route, mold,
      { scenario: 'reciprocating', response: 'flexible' });
    const hold = frames[holdStart];
    assert.equal(hold.fullyInside, false);
    assert.equal(bendLimited, true);
    assert.ok(maxAdvance < routeLength);
    if (family === 'silver') assert.ok(routeLength < mold.length);
    assert.deepEqual(frames[loopStart].tip, frames.at(-1).tip);
    for (const frame of frames) {
      assert.ok(frame.advance <= route.length);
      assert.ok(frame.pose.every(Number.isFinite));
      near(frame.inside + frame.outside, mold.length);
      near(frame.segments.reduce((sum, segment) => sum + segment.occupied, 0), frame.inside);
    }
  }
});

test('the silver rod follows the reference anatomy to its travel limit and returns to its starting pose', () => {
  const mold = createMoldCatalog(molds).silver().get('standard');
  const { frames, holdStart, withdrawStart, maxAdvance, modeledTravel, bendLimited, loopStart } =
    solveInsertionTimeline(reference, route, mold, { scenario: 'full', response: 'flexible' });
  const hold = frames[holdStart];
  assert.equal(bendLimited, true);
  assert.ok(maxAdvance < modeledTravel && modeledTravel < mold.length);
  assert.equal(hold.inside, maxAdvance);
  near(hold.outside, mold.length - maxAdvance);
  assert.equal(hold.fullyInside, false);
  assert.equal(hold.tipSegment.id, ILEOCECAL_REGION);
  assert.equal(hold.segments[0].id, 'anal');
  assert.ok(hold.segments[0].occupied > 0);
  assert.ok(frames.slice(holdStart, withdrawStart + 1).every(frame => frame.advance === maxAdvance));
  assert.ok(hold.points.has('0524') && hold.points.has('0526') && hold.points.has('0517'));
  for (const [id, points] of hold.points) {
    const original = reference.parts.find(part => part.id === `HRAF${id}`);
    assert.equal(points.length, original.points.length * 3);
  }
  assert.ok(frames.every(frame => frame.tipSegment?.id !== TERMINAL_ILEUM));
  assert.equal(loopStart, 0);
  assert.equal(frames.at(-1).outside, mold.length);
  assert.deepEqual(frames.at(-1).pose, frames[loopStart].pose);
  assert.deepEqual(frames.at(-1).analOpening, frames[loopStart].analOpening);
  const center = new Vector3(), previous = new Vector3().fromArray(hold.pose);
  let length = 0;
  for (let i = 9; i < hold.pose.length; i += 9) {
    center.fromArray(hold.pose, i);
    length += center.distanceTo(previous);
    previous.copy(center);
  }
  near(length, mold.length, 0.001);
});

const fullLengthRoute = buildDistanceRoute(reference, route);
const fullLengthCatalog = createMoldCatalog(molds);
test('full-length catalogue retains all 24 original profiles', () => {
  assert.equal(Object.values(fullLengthCatalog).flatMap(load => [...load().values()]).length, 24);
});
for (const [family, load] of Object.entries(fullLengthCatalog)) test(`full-length playback ${family} reaches the base and loops along the unchanged atlas`, () => {
  const measured = fullLengthRoute;
  for (const mold of load().values()) {
    const { frames, holdStart, withdrawStart, loopStart } = createLengthTimeline(reference, route, measured, mold);
    assert.equal(frames[0].inside, 0);
    assert.ok(frames.slice(1, holdStart + 1).every((frame, index) => frame.inside >= frames[index].inside));
    const hold = frames[holdStart];
    assert.equal(hold.inside, mold.length);
    assert.equal(hold.outside, 0);
    assert.ok(frames.slice(holdStart, withdrawStart + 1).every(frame => frame.fullyInside));
    assert.deepEqual(frames.at(-1).pose, frames[loopStart].pose);
    assert.equal(frames[0].points.size, 0);
    assert.equal(frames[0].bulge, 0);
    assert.ok(hold.expansion.size > 0 && hold.points.size > 0);
    assert.ok(hold.segments.some(segment => segment.wallShift > 0));
    assert.ok(frames.some(frame => frame.bulge > 0));
    const released = frames.at(-1);
    assert.ok(Math.max(...released.segments.map(segment => segment.wallShift)) < 0.00005);
    assert.ok(released.bulge < hold.bulge);
    near(hold.segments.reduce((sum, segment) => sum + segment.occupied, 0), mold.length);
    assert.ok(frames.every(frame => frame.pose.every(Number.isFinite)));
    assert.ok(frames.every(frame => frame.scales.every(scale => scale === 1)));
    for (const frame of frames) {
      near(frame.segments.reduce((sum, segment) => sum + segment.occupied, 0), frame.inside);
    }
    const view = createMoldView(mold);
    const source = mold.geometry.getAttribute('position');
    const position = view.mesh.geometry.getAttribute('position');
    const center = new Vector3();
    const point = new Vector3();
    for (const frame of [frames[0], frames[Math.round(holdStart * 0.6)], hold, frames[withdrawStart + 20]]) {
      view.update(frame.pose, frame.scales);
      mold.rings.forEach((ring, index) => {
        center.fromArray(frame.pose, index * 9);
        for (const vertex of ring.indices) {
          point.fromBufferAttribute(position, vertex);
          near(point.distanceTo(center), Math.hypot(source.getX(vertex), source.getY(vertex)), 2e-7);
        }
      });
      if (mold.rigid) {
        const base = new Vector3().fromArray(frame.pose);
        const tip = new Vector3().fromArray(frame.pose, frame.pose.length - 9);
        near(base.distanceTo(tip), mold.length, 1e-7);
        const a = 0, b = mold.rings[Math.floor(mold.rings.length * 0.65)].indices[0];
        near(new Vector3().fromBufferAttribute(position, a).distanceTo(new Vector3().fromBufferAttribute(position, b)),
          new Vector3().fromBufferAttribute(source, a).distanceTo(new Vector3().fromBufferAttribute(source, b)), 2e-7);
      }
    }
    view.update(hold.pose, hold.scales);
    const entry = route.stations[0];
    const inward = entry.normal.clone().cross(entry.binormal);
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i).sub(entry.point);
      assert.ok(point.dot(inward) >= 0.0019);
    }
    view.mesh.geometry.dispose();
    view.mesh.material.dispose();
    if (mold.length >= 1.5) assert.equal(hold.tipSegment.id, '0513');
  }
});

test('clear molds preserve the entire rigid shape and stop when their geometry cannot follow the modeled bend', () => {
  const catalog = createMoldCatalog(molds);
  let previousMax = Infinity;
  for (const [size, mold] of catalog.clear()) {
    const { frames, holdStart, bendLimited, maxAdvance } = solveInsertionTimeline(reference, route, mold,
      { scenario: 'reciprocating', response: 'flexible' });
    assert.ok(bendLimited && maxAdvance < previousMax, size);
    previousMax = maxAdvance;
    for (const frame of frames) {
      assert.ok(frame.scales.every(scale => scale === 1));
      if (frame.entryWidth) assert.equal(frame.entryWidth[0], frame.entryWidth[1]);
      const normal = new Vector3().fromArray(frame.pose, 3);
      const binormal = new Vector3().fromArray(frame.pose, 6);
      const axis = normal.clone().cross(binormal);
      const base = new Vector3().fromArray(frame.pose);
      near(axis.length(), 1, 1e-7);
      mold.rings.forEach((ring, index) => {
        const offset = index * 9;
        near(new Vector3().fromArray(frame.pose, offset).distanceTo(base.clone().addScaledVector(axis, ring.height)), 0, 1e-7);
        near(new Vector3().fromArray(frame.pose, offset + 3).distanceTo(normal), 0);
        near(new Vector3().fromArray(frame.pose, offset + 6).distanceTo(binormal), 0);
      });
      near(frame.segments.reduce((sum, segment) => sum + segment.occupied, 0), frame.inside);
    }
    const hold = frames[holdStart];
    assert.equal(hold.fullyInside, false);
    assert.ok(hold.outside > 0);
    assert.equal(hold.tipSegment.id, '0524');
    assert.equal(hold.atIleocecalBoundary, false);
  }
});

test('the full-entry scenario checks entrance clearance for rigid geometry', () => {
  const mold = { length: 0.02, rigid: true, rings: [{ height: 0, radius: 0.002 }, { height: 0.02, radius: 0 }] };
  const { frames, holdStart, bendLimited } = solveInsertionTimeline(reference, route, mold,
    { scenario: 'full', response: 'firm' });
  assert.equal(bendLimited, false);
  assert.equal(frames[0].fullyInside, false);
  assert.equal(frames[holdStart].fullyInside, true);
  assert.equal(frames[holdStart].baseCrossesEntry, false);
  assert.equal(frames[holdStart].inside, mold.length);
  assert.equal(frames[holdStart].segments[0].occupied, mold.length);
});

test('close-up framing keeps the clear XL base and tip inside both camera presets throughout playback', () => {
  const mold = createMoldCatalog(molds).clear().get('XL');
  const { frames, holdStart } = solveInsertionTimeline(reference, route, mold, { scenario: 'full', response: 'flexible' });
  const { mesh, update } = createMoldView(mold);
  const anatomy = new Group();
  const corners = moldFramingPoints(mold, frames);
  const points = [...reference.parts.filter(part => partOrgan(part.id)).flatMap(part => part.points),
    ...abdominalSurface(reference).points, ...corners];
  const position = mesh.geometry.getAttribute('position');
  const point = new Vector3();
  for (const [posture, eye] of [['kneeling', SIDE_EYE], ['upright', UPRIGHT_EYE]]) {
    orientPelvicAnatomy(anatomy, posture, route.stations[0].point);
    const bounds = anatomyFraming(points, anatomy.matrixWorld, eye);
    for (const aspect of [0.9, 1.56]) {
      const height = Math.max(bounds.halfHeight, bounds.halfWidth / aspect);
      const width = height * aspect;
      const camera = new OrthographicCamera(-width, width, height, -height, 0.005, 4);
      camera.up.set(0, 0, 1);
      camera.position.copy(bounds.center).add(eye);
      camera.lookAt(bounds.center);
      camera.updateMatrixWorld();
      for (const frame of [frames[0], frames[Math.round(holdStart / 2)], frames[holdStart]]) {
        update(frame.pose, frame.scales);
        for (let i = 0; i < position.count; i++) {
          point.fromBufferAttribute(position, i).applyMatrix4(anatomy.matrixWorld).project(camera);
          assert.ok(Math.abs(point.x) < 0.95 && Math.abs(point.y) < 0.95);
        }
      }
    }
  }
  mesh.geometry.dispose();
  mesh.material.dispose();
});

test('the ileocecal boundary stops advance without assigning the tip or contact to the small bowel', () => {
  const mold = createMoldCatalog(molds).red().get('L');
  const { frames, holdStart, maxAdvance, bendLimited, junctionLimited, modeledTravel, routeLength } =
    solveInsertionTimeline(reference, route, mold, { scenario: 'reciprocating', response: 'flexible' });
  assert.equal(bendLimited, false);
  assert.equal(junctionLimited, true);
  assert.ok(modeledTravel < routeLength);
  assert.equal(maxAdvance, modeledTravel);
  const hold = frames[holdStart];
  assert.equal(hold.fullyInside, false);
  assert.equal(hold.atIleocecalBoundary, true);
  assert.equal(hold.tipSegment.id, ILEOCECAL_REGION);
  assert.equal(hold.advance, hold.tipSegment.end);
  assert.ok(frames.some(frame => frame.tipSegment?.id === ILEOCECAL_REGION && !frame.atIleocecalBoundary));
  for (const frame of frames) {
    const ileum = frame.segments.find(segment => segment.id === TERMINAL_ILEUM);
    assert.ok(frame.advance <= ileum.start);
    assert.equal(ileum.occupied, 0);
    assert.equal(ileum.wallShift, 0);
  }
});

test('fast dynamic mold normals match Three.js on a deformed indexed mesh', () => {
  const view = createMoldView(molds.get('XL'));
  const frame = simulations.get('XL').frames[190];
  view.update(frame.pose, frame.scales);
  const mesh = view.mesh.geometry;
  const expected = mesh.clone();
  expected.computeVertexNormals();
  const actual = mesh.getAttribute('normal').array;
  const normals = expected.getAttribute('normal').array;
  actual.forEach((component, i) => near(component, normals[i], 1e-6));
  expected.dispose();
  mesh.dispose();
  view.mesh.material.dispose();
});

test('every frame accounts for length, keeps the base out and tracks each segment continuously', () => {
  for (const [size, { frames, maxAdvance }] of simulations) {
    const { length } = molds.get(size);
    assert.equal(frames.length, STEPS + 1);
    assert.equal(frames[0].inside, 0);
    assert.equal(frames[190].inside, maxAdvance);
    assert.equal(frames[210].inside, maxAdvance);
    assert.equal(frames[STEPS].inside, 0);
    assert.ok(maxAdvance >= route.segments[2].start && maxAdvance < route.segments[4].start);
    for (const [i, frame] of frames.entries()) {
      near(frame.inside + frame.outside, length);
      near(frame.segments.reduce((sum, segment) => sum + segment.occupied, 0), frame.inside);
      assert.ok(frame.outside >= 0.022 - 1e-8);
      assert.ok(frame.tip.every(Number.isFinite));
      if (i > 0) {
        const previous = frames[i - 1];
        assert.ok(frame.trail >= previous.trail);
        if (i <= 190) assert.ok(frame.advance >= previous.advance);
        if (i > 210) assert.ok(frame.advance <= previous.advance);
        assert.ok(Math.hypot(...frame.tip.map((n, axis) => n - previous.tip[axis])) < 0.006);
      }
    }
  }
});

test('local compression, radial displacement and rebound agree with the display', () => {
  for (const [size, { frames }] of simulations) {
    const mold = molds.get(size);
    const open = frames[0], peak = frames[190], released = frames[STEPS];
    assert.ok(peak.entryWidth[1] < peak.entryWidth[0]);
    assert.ok(peak.segments.find(segment => segment.id === '0524').wallShift > 0.002);
    assert.ok(frames.some(frame => frame.inside === 0 && frame.segments[0].wallShift > 0.0001));
    assert.deepEqual(released.analOpening, open.analOpening);
    assert.equal(released.bulge, 0);
    assert.equal(released.trailOpacity, 0);
    assert.equal(released.points.size, 0);
    for (const frame of frames) {
      assert.ok(frame.scales.every(scale => scale >= 0.579 && scale <= 1));
      assert.ok(frame.segments.slice(4).every(segment => segment.occupied === 0 && segment.wallShift === 0));
      assert.ok(!frame.points.has('0514'));
      for (const points of frame.points.values()) assert.ok(points.every(Number.isFinite));
    }
    const view = createMoldView(mold);
    view.update(peak.pose, peak.scales);
    const position = view.mesh.geometry.getAttribute('position');
    const source = mold.geometry.getAttribute('position');
    const tip = mold.rings.at(-1).indices[0];
    for (let k = 0; k < 3; k++) near(position.array[tip * 3 + k], peak.tip[k], 1e-7);
    for (const [r, ring] of mold.rings.entries()) {
      const center = stationAt(route, peak.advance - mold.length + ring.height).point;
      for (const i of ring.indices) {
        const radius = Math.hypot(position.getX(i) - center.x, position.getY(i) - center.y, position.getZ(i) - center.z);
        near(radius, Math.hypot(source.getX(i), source.getY(i)) * peak.scales[r], 1e-7);
      }
    }
    view.mesh.geometry.dispose();
    view.mesh.material.dispose();
  }
  assert.ok(simulations.get('XL').frames[190].bulge > simulations.get('M').frames[190].bulge);
});

test('a shared tissue point at a colon bend stays aligned and clears contact before the rebound catches up', () => {
  const junction = route.segments.find(segment => segment.id === '0521').end;
  const { point, normal } = stationAt(route, junction);
  const restRadius = 0.004;
  const contactRadius = 0.019;
  const shared = point.clone().addScaledVector(normal, restRadius).toArray();
  const adjacent = ['0521', '0518', '0526'];
  const testReference = { ...reference, parts: reference.parts.map(part => adjacent.includes(part.id.slice(4)) ?
    { ...part, points: [...part.points, shared] } : part) };
  const deform = createTissueResponse(testReference, route);
  const wall = new Float64Array(route.stations.length);
  const envelope = Float64Array.from(route.stations, ({ arc }) => Math.abs(arc - junction) < 0.012 ?
    contactRadius + CONTACT_CLEARANCE : 0);
  const { points, expansion } = deform(route, wall, envelope);
  const first = points.get(adjacent[0]);
  const sharedPosition = new Vector3().fromArray(first, first.length - 3);
  for (const id of adjacent) {
    const coordinates = points.get(id);
    const result = new Vector3().fromArray(coordinates, coordinates.length - 3);
    assert.ok(result.distanceTo(sharedPosition) < 0.0001, `${id}: ${result.toArray()} vs ${sharedPosition.toArray()}`);
    assert.ok(expansion.get(id).at(-1) >= contactRadius + CONTACT_CLEARANCE - restRadius - 1e-6);
  }
  assert.equal(deform(route, wall, new Float64Array(envelope.length)).points.size, 0);
});

function assertMeshClearsEntrance(mold, frame) {
  const entry = route.stations[0];
  const inward = entry.normal.clone().cross(entry.binormal);
  const view = createMoldView(mold);
  view.update(frame.pose, frame.scales);
  const position = view.mesh.geometry.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    const planeDistance = (position.getX(i) - entry.point.x) * inward.x
      + (position.getY(i) - entry.point.y) * inward.y + (position.getZ(i) - entry.point.z) * inward.z;
    assert.ok(planeDistance > 0.007, `${mold.length}: ${planeDistance}`);
  }
  view.mesh.geometry.dispose();
  view.mesh.material.dispose();
}

test('full entry accounts for the entire original model and the base clears the entrance plane', () => {
  for (const mold of molds.values()) {
    for (const response of ['flexible', 'firm']) {
      const { frames, holdStart, withdrawStart } = solveInsertionTimeline(reference, route, mold, { scenario: 'full', response });
      const hold = frames[holdStart];
      assert.equal(hold.inside, mold.length);
      assert.equal(hold.outside, 0);
      assert.ok(frames.slice(holdStart, withdrawStart + 1).every(frame => frame.fullyInside));
      assert.equal(hold.entryWidth, undefined);
      assert.equal(frames.at(-1).inside, 0);
      assert.ok(frames.at(-1).segments.every(segment => segment.wallShift === 0));
      for (const frame of frames) {
        near(frame.segments.reduce((sum, segment) => sum + segment.occupied, 0), frame.inside);
        assert.ok(frame.scales.every(scale => scale >= 0.489 && scale <= 1));
        assert.equal(frame.segments.at(-1).occupied, 0);
        assert.equal(frame.segments.at(-1).wallShift, 0);
      }
      let chordLength = 0;
      for (let i = 9; i < hold.pose.length; i += 9) {
        chordLength += Math.hypot(hold.pose[i] - hold.pose[i - 9], hold.pose[i + 1] - hold.pose[i - 8],
          hold.pose[i + 2] - hold.pose[i - 7]);
      }
      near(chordLength, mold.length, 0.001);

      assertMeshClearsEntrance(mold, hold);
    }
  }
});

test('firm bends lag and settle during the fully inserted hold', () => {
  const mold = molds.get('XL');
  const flexible = solveInsertionTimeline(reference, route, mold, { scenario: 'full', response: 'flexible' });
  const firm = solveInsertionTimeline(reference, route, mold, { scenario: 'full', response: 'firm' });
  assert.ok(firm.holdStart > flexible.holdStart);
  assert.equal(flexible.frames[125].bendOffset, 0);
  assert.ok(firm.frames.slice(60, 170).some(frame => frame.bendOffset > 0.004));
  assert.ok(firm.frames[firm.withdrawStart].bendOffset < firm.frames[firm.holdStart].bendOffset);
  assert.notDeepEqual(firm.frames[125].pose, flexible.frames[125].pose);
});

test('reciprocation includes partial and full entry and returns to the same shallow position', () => {
  for (const mold of molds.values()) {
    for (const response of ['flexible', 'firm']) {
      const { frames, loopStart, maxAdvance, holdStart, withdrawStart } = solveInsertionTimeline(reference, route, mold,
        { scenario: 'reciprocating', response });
      const first = frames[loopStart], last = frames.at(-1);
      const partial = frames[RECIPROCATION_PARTIAL_PEAK];
      const hold = frames[holdStart];
      assert.equal(frames[0].inside, 0);
      assert.equal(first.advance, last.advance);
      near(hold.advance, maxAdvance);
      assert.ok(first.inside > 0 && first.inside < partial.inside && partial.inside < mold.length);
      assert.equal(partial.fullyInside, false);
      assert.equal(hold.inside, mold.length);
      assert.equal(hold.outside, 0);
      assert.equal(hold.entryWidth, undefined);
      assert.ok(frames.slice(holdStart, withdrawStart + 1).every(frame => frame.fullyInside));
      assertMeshClearsEntrance(mold, hold);
      assertMeshClearsEntrance(mold, frames[withdrawStart]);
      near(first.bulge, last.bulge, 0.00005);
      first.tip.forEach((value, axis) => near(value, last.tip[axis], 0.0001));
      const cycle = frames.slice(loopStart);
      const directions = cycle.slice(1).map((frame, i) => Math.sign(frame.advance - cycle[i].advance)).filter(Boolean);
      assert.equal(directions.filter((sign, i) => i > 0 && sign !== directions[i - 1]).length, 5);
      const entries = cycle.filter((frame, i) => frame.fullyInside && !cycle[i - 1]?.fullyInside);
      assert.equal(entries.length, 1);
      const shallow = Math.min(...cycle.map(frame => frame.inside));
      near(shallow, first.advance);
      for (const frame of cycle) {
        near(frame.inside + frame.outside, mold.length);
        near(frame.segments.reduce((sum, segment) => sum + segment.occupied, 0), frame.inside);
      }
    }
  }
});

test('existing organ keyframes keep their value, support full entry, and close the reciprocation seam', () => {
  const track = [{ frame: 56, offset: [2, 1, 3] }, { frame: 160, offset: [10, -4, 5] },
    { frame: 218, offset: [-6, 3, -8] }];
  const mold = molds.get('M');
  const { frames, loopStart } = solveInsertionTimeline(reference, route, mold,
    { scenario: 'reciprocating', response: 'flexible', tracks: { '0524': track } });
  const start = frames[loopStart];
  const end = frames.at(-1);
  assert.deepEqual(start.organOffsets.get('0524'), end.organOffsets.get('0524'));
  assert.deepEqual(start.organCenters.get('0524'), end.organCenters.get('0524'));
  assert.equal(frames[218].fullyInside, true);
  assertMeshClearsEntrance(mold, frames[218]);
  for (const { frame, offset } of track) {
    frames[frame].organOffsets.get('0524').forEach((value, axis) => near(value, offset[axis] * frames[frame].motionFraction));
  }
});

test('the skin surface bulges locally, lags the tool, and relaxes after withdrawal', () => {
  const surface = abdominalSurface(reference);
  assert.ok(surface.points.length > 1000 && surface.points.length % surface.columns === 0);
  const { frames } = solveInsertionTimeline(reference, route, molds.get('XL'), { scenario: 'full', response: 'flexible' });
  const peak = frames[190];
  assert.ok(peak.bulge > 0.003 && peak.bulge < 0.01);
  assert.ok(peak.abdomenPeak[2] < 0.15);
  assert.equal(peak.abdomen.length, surface.points.length);
  near(peak.bulge, Math.max(...peak.abdomen));
  assert.ok(peak.abdomen.some((offset, i) => offset === 0 && abdominalEdges(surface, i) === 0));
  assert.ok(peak.bulge > frames[245].bulge && frames[245].bulge > frames[280].bulge);
  assert.equal(frames[280].inside, 0);
  assert.ok(frames[280].bulge > 0);
  assert.deepEqual(frames[0].abdomen, frames[STEPS].abdomen);
  const fallback = abdominalSurface({ ...reference, abdominalWall: undefined });
  assert.ok(fallback.points.length % fallback.columns === 0);
});

test('authored keyframes move the selected center and connected mesh with smooth and constrained interpolation', () => {
  const mold = molds.get('M');
  const settings = { scenario: 'full', response: 'flexible' };
  const baseline = solveInsertionTimeline(reference, route, mold, settings);
  const edited = solveInsertionTimeline(reference, route, mold, {
    ...settings, tracks: { '0525': [{ frame: 140, offset: [10, -4, 5] }] },
  });
  const hold = edited.frames[140];
  assert.ok(hold.motionFraction > 0.5);
  [10, -4, 5].forEach((value, axis) => near(hold.organOffsets.get('0525')[axis], hold.motionFraction * value));
  near(edited.frames[70].organOffsets.get('0525')[0], edited.frames[70].motionFraction * 5);
  assert.notDeepEqual(hold.organCenters.get('0525'), baseline.frames[140].organCenters.get('0525'));
  assert.notDeepEqual(hold.points.get('0525'), baseline.frames[140].points.get('0525'));
  assert.notDeepEqual(hold.pose, baseline.frames[140].pose);
  assert.deepEqual(edited.frames[0].organCenters, edited.frames[STEPS].organCenters);
  assert.ok(edited.frames.every(frame => frame.scales.every(scale => scale >= 0.489 && scale <= 1)));
});

test('playback wraps when looping and stops when it is off', () => {
  assert.equal(playbackStep(0,1000,5000,2),STEPS);
  assert.equal(playbackStep(STEPS-2,1000,2000,1,true),46);
  assert.equal(playbackStep(0,1000,10000,1,true),132);
  assert.equal(playbackStep(298, 0, 42, 1, true, 84), 84);
  assert.equal(playbackStep(298, 0, 84, 1, true, 84), 86);
  assert.equal(playbackStep(298, 0, 42, 1, false, 84), STEPS);
});

test('stationary frame reuse preserves every simulated value while sharing repeated poses', () => {
  const { frames, holdStart, withdrawStart } = solveInsertionTimeline(reference, route, molds.get('M'),
    {scenario:'full',response:'flexible'});
  function digest() {
    const hash = createHash('sha256');
    for (const frame of frames) for (const array of [frame.pose, frame.scales, frame.analPose, frame.analOpening, frame.abdomen,
      ...frame.points.values(), ...frame.expansion.values()]) hash.update(new Uint8Array(array.buffer, array.byteOffset, array.byteLength));
    return hash.digest('hex');
  }
  const before = digest();
  assert.notEqual(frames[holdStart].pose, frames[withdrawStart].pose);
  reuseStationaryBuffers(frames);
  assert.equal(digest(), before);
  assert.equal(frames[holdStart].pose, frames[withdrawStart].pose);
});

test('playback quality resumes at its last scale and recovers after sustained fast frames', () => {
  const scale = playbackRenderScale(0.5);
  assert.equal(scale(0), 0.5);
  for (let i = 1; i <= 90; i++) scale(i * 16.67);
  assert.equal(scale(1517), 0.64);
});

test('study translations cover labels, anatomy and parameterized content in both languages', () => {
  assert.equal(studyText('en','盆腔与肠段学习'),'Pelvic & bowel study');
  assert.equal(studyText('en','回肠'),'Ileum');
  assert.equal(studyText('zh-CN','回肠'),'回肠');
  const phrase = '受弯曲约束，当前帧应用 {percent}% 的设定位移。';
  assert.ok(studyText('en',phrase,{percent:75}).includes('75%'));
  assert.ok(studyText('zh-CN',phrase,{percent:75}).includes('75%'));
  assert.equal(studyText('en','1500 mm'),'1500 mm');
});

test('every catalog option has a static WebP preview', async () => {
  for (const [family, load] of Object.entries(createMoldCatalog(molds))) {
    for (const size of load().keys()) {
      const preview = await readFile(new URL(`../public/images/props/${family}-${size}.webp`, import.meta.url));
      assert.equal(preview.toString('ascii',0,4),'RIFF');
      assert.equal(preview.toString('ascii',8,12),'WEBP');
      assert.ok(preview.length > 1000 && preview.length < 100000);
    }
  }
});

test('playback resolution stays sharp at normal cadence and steps down under sustained load', () => {
  const smooth = playbackRenderScale();
  for (let i = 0; i < 120; i++) assert.equal(smooth(i * 16.67), 1);
  const slow = playbackRenderScale();
  const scales = new Set(Array.from({ length: 120 }, (_, i) => slow(i * 33.33)));
  assert.deepEqual([...scales], [1, 0.8, 0.64, 0.5]);
  const verySlow = playbackRenderScale();
  assert.equal(verySlow(0), 1);
  assert.equal(verySlow(480), 0.5);
  assert.equal(playbackRenderScale()(5000), 1);
});
