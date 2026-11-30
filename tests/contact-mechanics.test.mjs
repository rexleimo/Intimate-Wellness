import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { loadContactAnatomy } from '../app/contact-anatomy.ts';
import { annularDisplacement, bindContactPart, deformContactPart, measureContactPart } from '../app/contact-deformation.ts';
import { createContactSolver, membraneEnergy, membraneForce, radialStiffness, relaxContact, solveContactTimeline } from '../app/contact-mechanics.ts';
import { contactPose, profileRadius, stationContact } from '../app/contact-profile.ts';
import { DEFAULT_CONTACT_LOADING, DEFAULT_CONTACT_SETTINGS } from '../app/contact-types.ts';
import { createMoldCatalog } from '../app/pelvic-mold-catalog.ts';
import { parseMolds } from '../app/pelvic-mold.ts';
import { createAbdomenView } from '../app/pelvic-abdomen-view.ts';
import { buildRoute } from '../app/pelvic-route.ts';
import { buildDistanceRoute } from '../app/pelvic-distance-route.ts';
import { createLengthTimeline } from '../app/pelvic-length-animation.ts';
import { uterineCavityReference } from '../app/uterine-contact-anatomy.ts';
import { contactShapeMetrics } from '../app/contact-shape-metrics.ts';

const originalFetch = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  options?.signal?.throwIfAborted();
  const contents = await readFile(new URL(`../public${url}`, import.meta.url));
  return new Response(contents);
};
const vaginal = await loadContactAnatomy('uterus', new AbortController().signal);
// Retain the original thin-probe/fundal regressions against the separate anatomical reference.
const uterus = uterineCavityReference(vaginal);
const bowel = await loadContactAnatomy('bowel', new AbortController().signal);
globalThis.fetch = originalFetch;
const buffer = await readFile(new URL('../public/models/pelvic-molds.glb', import.meta.url));
const catalog = createMoldCatalog(await parseMolds(Uint8Array.from(buffer).buffer));
const reference = JSON.parse(await readFile(new URL('../public/models/pelvic-reference.json', import.meta.url)));
const originalRoute = buildRoute(reference), distanceRoute = buildDistanceRoute(reference, originalRoute);

test('vaginal prop path ends in the posterior vault while the cervical and fundal reference stays separate', () => {
  assert.ok(vaginal.stations.every(station => station.organ === 'vagina'));
  assert.ok(vaginal.pelvic.cervical.some(station => station.organ === 'cervix'));
  assert.equal(vaginal.pelvic.cervical.at(-1).organ, 'uterus');
  const end = vaginal.stations.at(-1).point;
  const external = vaginal.pelvic.markers.find(marker => marker.id === 'external').point;
  assert.ok(end[2] < external[2], 'vault recess lies posterior to the cervical os');
  assert.ok(vaginal.length > 0.06 && vaginal.length < 0.11);
  assert.ok(vaginal.parts.some(part => part.id === 'cervix' && !part.context));
  assert.ok(vaginal.parts.some(part => part.id === 'uterus' && !part.context));
});

// The former prescribed 24/60 mm lift regressions were withdrawn with that rejected behavior.
// Contact causality and elastic constraints are covered in pelvic-contact.test.mjs.

test('vaginal shape metrics distinguish a global axis turn from a local tight bend', () => {
  const profile = { length: 0.06, rings: [{ height: 0, radius: 0.01 }, { height: 0.02, radius: 0.01 }, { height: 0.04, radius: 0.01 }, { height: 0.06, radius: 0.01 }] };
  const pose = new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0.02, 0, 1, 0, 0, 0, 0, 1,
    0.02, 0.02, 0, 1, 0, 0, 0, 0, 1, 0.02, 0.04, 0, 1, 0, 0, 0, 0, 1]);
  const metric = contactShapeMetrics(profile, pose, 0.06);
  assert.ok(Math.abs(metric.turnDegrees - 90) < 1e-5);
  assert.ok(metric.minimumRadius > profile.rings[0].radius);
  const thick = { ...profile, rings: profile.rings.map(ring => ({ ...ring, radius: 0.02 })) };
  assert.equal(contactShapeMetrics(thick, pose, 0.06).sectionFold, true);
});

test('uterine channel crosses actual vaginal, external-os and internal-os landmarks and ends inside the fundus', () => {
  assert.equal(uterus.stations[0].organ, 'vagina');
  assert.ok(uterus.stations.some(station => station.organ === 'cervix'));
  assert.equal(uterus.stations.at(-1).organ, 'uterus');
  assert.ok(uterus.length > 0.08 && uterus.length < 0.16);
  assert.ok(uterus.stations.every(station => station.radius > 0 && Number.isFinite(station.curvature)));
  assert.ok(bowel.illustrationFrom > 0.7 && bowel.illustrationFrom < 1.2);
  assert.ok(bowel.length > 2.4 && bowel.length < 2.6);
  assert.ok(bowel.stations.some(station => station.organ === '0513'));
  assert.ok(bowel.stations.some(station => station.organ === '0512'));
  assert.ok(bowel.abdomen.points.length > 1000);
});

test('membrane reaction is the derivative of elastic potential energy in SI units', () => {
  const u = 0.003, r = 0.008, stiffness = 100, delta = 1e-8;
  const derivative = (membraneEnergy(u + delta, r, stiffness) - membraneEnergy(u - delta, r, stiffness)) / (2 * delta);
  assert.ok(Math.abs(derivative - membraneForce(u, r, stiffness)) < 1e-7);
  const shift = annularDisplacement(0.012, 0.008, u);
  assert.ok(Math.abs((0.012 + shift) ** 2 - 0.012 ** 2 - ((r + u) ** 2 - r ** 2)) < 1e-12);
});

test('contact projection prevents penetration and damped free response returns tissue to rest', () => {
  const loaded = relaxContact(0, 0, 100, 0.001, 0.004, 1 / 48);
  assert.equal(loaded.displacement, 0.004);
  let state = loaded;
  for (let i = 0; i < 200; i++) state = relaxContact(state.displacement, state.velocity, 100, 0.001, 0, 1 / 48);
  assert.equal(state.displacement, 0);
  assert.equal(state.velocity, 0);
});

test('all 24 original profiles use bounded uterine contact without shrinking or crossing the fundal boundary', () => {
  let count = 0;
  for (const [family, load] of Object.entries(catalog)) for (const [size, mold] of load()) {
    const timeline = solveContactTimeline(uterus, mold, DEFAULT_CONTACT_SETTINGS);
    assert.equal(timeline.frames.length, 301);
    assert.ok(timeline.maxAdvance > 0 && timeline.maxAdvance < mold.length, `${family}/${size}: ${timeline.maxAdvance}`);
    for (const frame of timeline.frames) {
      assert.ok(frame.advance <= uterus.length + 1e-8);
      assert.ok(frame.residual < 1e-6);
      assert.ok(Math.abs(frame.inside + frame.outside - mold.length) < 1e-9);
      assert.ok(frame.pose.every(Number.isFinite));
      for (let i = 0; i < uterus.stations.length; i++) {
        assert.ok(frame.field[i * 4] + frame.field[i * 4 + 2] >= frame.field[i * 4 + 1] - 1e-7);
      }
    }
    assert.ok(timeline.frames.some(frame => frame.blocked));
    assert.ok(timeline.frames.at(-1).inside < 0.001, `${family}/${size}: withdrawal`);
    count++;
  }
  assert.equal(count, 24);
});

test('drive force, friction, stiffness and entry angle change the computed state', () => {
  const mold = catalog.original().get('M');
  const drive = settings => {
    const solver = createContactSolver(uterus, mold, { ...DEFAULT_CONTACT_SETTINGS, ...settings });
    return solver.step(uterus.length);
  };
  const low = drive({ drive: 2 }), high = drive({ drive: 20 });
  assert.ok(high.inside >= low.inside);
  assert.ok(drive({ friction: 0.5 }).inside <= drive({ friction: 0 }).inside);
  assert.ok(drive({ stiffness: 2 }).inside <= drive({ stiffness: 0.5 }).inside);
  assert.ok(drive({ rodYoung: 1000000 }).inside <= drive({ rodYoung: 300000 }).inside);
  assert.ok(Math.abs(drive({ angle: 12 }).advance - drive({ angle: 0 }).advance) > 0.00001);
});

test('rigid clear geometry uses a single orthonormal transform at every ring', () => {
  const mold = catalog.clear().get('XL');
  const { pose } = contactPose(uterus.stations, mold, 0.04, 8);
  for (let i = 1; i < mold.rings.length; i++) {
    const span = Math.hypot(...[0, 1, 2].map(axis => pose[i * 9 + axis] - pose[axis]));
    assert.ok(Math.abs(span - mold.rings[i].height + mold.rings[0].height) < 2e-7);
    for (let axis = 3; axis < 9; axis++) assert.equal(pose[i * 9 + axis], pose[axis]);
  }
});

test('an unobstructed thin validation profile reaches the closed fundal boundary and cannot cross it', () => {
  const profile = { length: 0.2, rings: [{ height: 0, radius: 0.0005 }, { height: 0.199, radius: 0.0005 }, { height: 0.2, radius: 0 }] };
  const state = createContactSolver(uterus, profile, { ...DEFAULT_CONTACT_SETTINGS, friction: 0 }).step(uterus.length + 0.02);
  assert.ok(Math.abs(state.advance - uterus.length) < 1e-8);
  assert.equal(state.limit, 'boundary');
  assert.equal(state.blocked, true);
  assert.equal(state.fullyInside, false);
});

test('uncontacted uterine tissue stays at rest while a loaded vaginal wall displaces the nearby bladder', () => {
  const timeline = solveContactTimeline(uterus, catalog.original().get('M'), DEFAULT_CONTACT_SETTINGS);
  const frame = timeline.frames[timeline.peakFrame];
  const readout = id => {
    const part = uterus.parts.find(part => part.id === id);
    return measureContactPart(part, bindContactPart(part, uterus), frame, uterus);
  };
  assert.ok(readout('vagina').displacement > 0.001);
  assert.ok(readout('bladder').displacement > 0);
  assert.equal(readout('uterus').displacement, 0);
  assert.equal(readout('sacrum').displacement, 0);
});

test('bowel shares the same solver, while neighboring tissue and fixed bone use distinct coupling', () => {
  const mold = catalog.original().get('M'), timeline = solveContactTimeline(bowel, mold, DEFAULT_CONTACT_SETTINGS);
  assert.ok(timeline.maxAdvance > 0);
  const peak = timeline.frames[timeline.peakFrame];
  assert.ok(peak.residual < 1e-6);
  const rectum = bowel.parts.find(part => part.id === '0524');
  const response = measureContactPart(rectum, bindContactPart(rectum, bowel), peak, bowel);
  assert.ok(Number.isFinite(response.pressure) && Number.isFinite(response.displacement));
  const bone = uterus.parts.find(part => part.fixed);
  const binding = bindContactPart(bone, uterus);
  assert.ok(binding.coupling.every(value => value === 0));
});

test('all 24 bowel profiles keep contact constraints, finite energy and complete withdrawal', () => {
  let count = 0;
  for (const load of Object.values(catalog)) for (const mold of load().values()) {
    const timeline = solveContactTimeline(bowel, mold, DEFAULT_CONTACT_SETTINGS);
    for (const frame of timeline.frames) {
      assert.ok(frame.residual < 1e-6);
      assert.ok(Number.isFinite(frame.force + frame.elasticEnergy + frame.bendingEnergy));
      assert.ok(frame.advance <= bowel.illustrationFrom + 1e-8);
      assert.ok(frame.outside >= 0);
    }
    assert.ok(timeline.frames.at(-1).inside < 0.001);
    count++;
  }
  assert.equal(count, 24);
  assert.ok(bowel.parts.some(part => part.id === 'anal' && part.faces.length > 0));
});

test('a 30 mm one-metre prop follows the illustrated route into the small bowel and drives abdominal recoil', () => {
  const mold = catalog.straight().get('sand');
  assert.equal(mold.length, 1);
  assert.deepEqual(mold.diametersMM, [30]);
  const timeline = solveContactTimeline(bowel, mold, DEFAULT_CONTACT_SETTINGS, 'prescribed');
  const peak = timeline.frames[timeline.peakFrame];
  assert.ok(peak.advance > bowel.illustrationFrom);
  assert.ok(['0514', '0513', '0512'].includes(peak.tipOrgan));
  assert.equal(peak.inside, mold.length);
  assert.equal(peak.fullyInside, true);
  const ileum = bowel.parts.find(part => part.id === peak.tipOrgan);
  const response = measureContactPart(ileum, bindContactPart(ileum, bowel), peak, bowel);
  assert.ok(response.occupied > 0);
  assert.ok(response.displacement > 0);
  assert.equal(timeline.frames[0].bulge, 0);
  assert.ok(peak.bulge > 0.0001);
  assert.equal(peak.abdomen.length, bowel.abdomen.points.length);
  assert.ok(Math.abs(peak.bulge - Math.max(...peak.abdomen)) < 1e-7);
  assert.ok(timeline.frames.at(-1).bulge < peak.bulge * 0.05);
  assert.ok(timeline.frames.every(frame => frame.abdomen.every(Number.isFinite)));
});

test('force-limited contact retains the ileocecal boundary while the small bowel continuation remains illustrative', () => {
  const profile = { length: 3, rings: [{ height: 0, radius: 0.0001 }, { height: 2.999, radius: 0.0001 }, { height: 3, radius: 0 }] };
  const frame = createContactSolver(bowel, profile, { ...DEFAULT_CONTACT_SETTINGS, friction: 0, rodYoung: 0 }, 'force').step(bowel.length);
  assert.ok(Math.abs(frame.advance - bowel.illustrationFrom) < 1e-8);
  assert.equal(frame.limit, 'boundary');
  assert.equal(frame.blocked, true);
  assert.ok(!['0514', '0513', '0512'].includes(frame.tipOrgan));
});

test('stored tissue energy follows the rendered wall during unloading and resistance components reconstruct reaction', () => {
  const solver = createContactSolver(uterus, catalog.original().get('M'), DEFAULT_CONTACT_SETTINGS);
  const loaded = solver.step(0.05), released = solver.step(-0.018);
  assert.ok(loaded.elasticEnergy > 0);
  assert.equal(released.inside, 0);
  assert.ok(released.elasticEnergy > 0, 'wall retains energy during recoil after the prop leaves');
  assert.ok(released.field.every((value, index) => index % 4 !== 3 || value === 0), 'separated tissue has no prop contact pressure');
  for (const frame of [loaded, released]) {
    const energy = uterus.stations.reduce((sum, station, index) => {
      const span = (uterus.stations[Math.min(index + 1, uterus.stations.length - 1)].arc - uterus.stations[Math.max(0, index - 1)].arc) / 2;
      return sum + membraneEnergy(frame.field[index * 4], station.radius, radialStiffness(station, span));
    }, 0);
    assert.ok(Math.abs(energy - frame.elasticEnergy) < 1e-7);
    assert.ok(Math.abs(frame.force - Math.max(0, frame.elasticForce + frame.bendingForce) - frame.frictionForce) < 1e-9);
  }
  assert.ok(uterus.stations.some(station => station.organ === loaded.dominantOrgan));
});

test('a rigid shaft tests its actual axis against curved sections beyond the flexible arc cutoff', () => {
  const entry = { ...uterus.stations[0], point: [0, 0, 0], tangent: [1, 0, 0], normal: [0, 1, 0] };
  const station = { ...entry, point: [0.02, 0.01, 0], arc: 0.08 };
  const profile = { length: 0.1, rigid: true, rings: [{ height: 0, radius: 0.005 }, { height: 0.1, radius: 0.005 }] };
  const contact = stationContact([entry, station], station, profile, 0.04, 0);
  assert.equal(contact.radius, 0.005);
  assert.ok(Math.abs(contact.offset - 0.01) < 1e-12);
});

test('rigid axial overlap alone cannot contact a distant bowel section', () => {
  const entry = { ...uterus.stations[0], point: [0, 0, 0], tangent: [1, 0, 0], normal: [0, 1, 0] };
  const remote = { ...entry, point: [0.02, 0.2, 0], arc: 0.5 };
  const profile = { length: 0.135, rigid: true, rings: [{ height: 0, radius: 0.0265 }, { height: 0.135, radius: 0.0265 }] };
  const contact = stationContact([entry, remote], remote, profile, 0.1, 0);
  assert.equal(contact.radius, 0);
  assert.equal(contact.offset, 0);
});

test('all four short rigid props preserve their length and only contact sections within their finite volume', () => {
  for (const [size, mold] of catalog.clear()) {
    const timeline = solveContactTimeline(bowel, mold, DEFAULT_CONTACT_SETTINGS, 'prescribed');
    for (const frame of timeline.frames) {
      const first = frame.pose.subarray(0, 3), last = frame.pose.subarray(frame.pose.length - 9, frame.pose.length - 6);
      assert.ok(Math.abs(Math.hypot(...last.map((value, axis) => value - first[axis])) - mold.length) < 2e-7, `${size}: axial length`);
      const minimum = [Infinity, Infinity, Infinity], maximum = [-Infinity, -Infinity, -Infinity];
      mold.rings.forEach((ring, index) => {
        for (let axis = 0; axis < 3; axis++) {
          const radius = ring.radius * Math.hypot(frame.pose[index * 9 + 3 + axis], frame.pose[index * 9 + 6 + axis]);
          minimum[axis] = Math.min(minimum[axis], frame.pose[index * 9 + axis] - radius);
          maximum[axis] = Math.max(maximum[axis], frame.pose[index * 9 + axis] + radius);
        }
      });
      bowel.stations.forEach((station, index) => {
        if (frame.field[index * 4 + 1] > 0) {
          const distance = Math.hypot(...station.point.map((value, axis) => Math.max(0, minimum[axis] - value, value - maximum[axis])));
          assert.ok(distance <= station.radius + station.thickness + 1e-6, `${size}: section cannot contact a disjoint finite body`);
        }
        if (size === 'M' && ['0521', '0518', '0519', '0523', '0514', '0513', '0512'].includes(station.organ)) {
          assert.equal(frame.field[index * 4], 0, '135 mm fixture does not deform distant colon/small bowel');
          assert.equal(frame.field[index * 4 + 1], 0, '135 mm fixture has no distant contact envelope');
        }
      });
    }
  }
});

test('abdominal rendering uses explicit scale without changing model offsets and keeps the legacy default', () => {
  const surface = { columns: 2, points: [[0, -0.1, 0], [0, 0.1, 0], [0, -0.1, 0.2], [0, 0.1, 0.2]] };
  const view = createAbdomenView(surface), offsets = new Float32Array(4).fill(0.002);
  const position = view.group.children.find(object => object.isMesh).geometry.getAttribute('position');
  const displacement = () => Math.hypot(...[0, 1, 2].map(axis => position.getComponent(0, axis) - surface.points[0][axis]));
  view.update(offsets, 0.002, true, true, 1);
  assert.ok(Math.abs(displacement() - 0.002) < 1e-7);
  view.update(offsets, 0.002, true, true, 5);
  assert.ok(Math.abs(displacement() - 0.01) < 1e-7);
  view.update(offsets, 0.002, true, true, 1);
  assert.ok(Math.abs(displacement() - 0.002) < 1e-7);
  view.update(offsets, 0.002, true, true);
  assert.ok(Math.abs(displacement() - 0.01) < 1e-7);
  assert.ok(offsets.every(value => Math.abs(value - 0.002) < 1e-9));
  view.group.traverse(object => { object.geometry?.dispose(); object.material?.dispose(); });
});

test('full-length rigid playback shares exact trajectories, tissue positions and abdominal response with contact mode', () => {
  const cases = [...catalog.clear().values()].map(mold => ({ mold, settings: DEFAULT_CONTACT_SETTINGS }));
  cases.push({ mold: catalog.clear().get('M'), settings: { ...DEFAULT_CONTACT_SETTINGS, angle: 8, stiffness: 1.7 } });
  const rectum = bowel.parts.find(part => part.id === '0524'), binding = bindContactPart(rectum, bowel);
  for (const { mold, settings } of cases) {
    const contact = solveContactTimeline(bowel, mold, settings, 'prescribed');
    const full = createLengthTimeline(reference, originalRoute, distanceRoute, mold, settings);
    assert.equal(full.frames.length, contact.frames.length);
    assert.equal(full.maxAdvance, contact.maxAdvance);
    full.frames.forEach((frame, index) => {
      const expected = contact.frames[index];
      assert.equal(frame.advance, expected.advance);
      assert.equal(frame.inside, expected.inside);
      assert.equal(frame.fullyInside, expected.fullyInside);
      assert.equal(frame.bulge, expected.bulge);
      assert.deepEqual(frame.abdomen, expected.abdomen);
      for (let i = 0; i < frame.pose.length; i += 3) {
        assert.equal(frame.pose[i], expected.pose[i + 2]);
        assert.equal(frame.pose[i + 1], expected.pose[i]);
        assert.equal(frame.pose[i + 2], expected.pose[i + 1]);
      }
      assert.equal(frame.tipSegment?.id, expected.tipOrgan === 'outside' ? undefined : expected.tipOrgan);
      assert.equal(frame.points.has('0521'), false, 'no distant descending-colon deformation');
      if ([0, 100, full.holdStart, full.withdrawStart, 250, 300].includes(index)) {
        const moved = deformContactPart(rectum, binding, expected, bowel)?.points;
        const actual = frame.points.get('0524');
        assert.equal(Boolean(actual), Boolean(moved));
        if (actual && moved) for (let i = 0; i < actual.length; i += 3) {
          assert.equal(actual[i], moved[i + 2]); assert.equal(actual[i + 1], moved[i]); assert.equal(actual[i + 2], moved[i + 1]);
        }
      }
    });
  }
});

test('full-length long flexible rods retain the same small-bowel route and abdominal recoil as contact mode', () => {
  for (const mold of [catalog.straight().get('sand'), catalog.silver().get('standard')]) {
    const contact = solveContactTimeline(bowel, mold, DEFAULT_CONTACT_SETTINGS, 'prescribed');
    const full = createLengthTimeline(reference, originalRoute, distanceRoute, mold);
    const hold = full.frames[full.holdStart], corresponding = contact.frames[full.holdStart];
    assert.equal(hold.inside, mold.length);
    assert.equal(hold.fullyInside, true);
    assert.ok(['0514', '0513'].includes(hold.tipSegment.id));
    assert.equal(hold.tipSegment.id, corresponding.tipOrgan);
    assert.deepEqual(hold.abdomen, corresponding.abdomen);
    assert.equal(hold.bulge, corresponding.bulge);
    assert.ok(hold.bulge > 0);
    assert.equal(full.frames.at(-1).inside, 0);
    assert.ok(full.frames.at(-1).bulge < hold.bulge);
    assert.ok(full.frames.every(frame => frame.scales.every(scale => scale === 1)));
  }
});

test('energy gradient uses the actual one-sided interval at the closed route endpoint', () => {
  const stations = Array.from({ length: 5 }, (_, index) => ({ ...uterus.stations[0], point: [0, index * 0.01, 0],
    tangent: [0, 1, 0], normal: [1, 0, 0], arc: index * 0.01, radius: 0.004, curvature: 0, strainLimit: 10 }));
  const route = { module: 'uterus', stations, length: 0.04 };
  const profile = { length: 0.08, rings: [{ height: 0, radius: 0.02 }, { height: 0.08, radius: 0 }] };
  const energy = depth => stations.reduce((sum, station, index) => {
    const span = index === 0 || index === 4 ? 0.005 : 0.01;
    return sum + membraneEnergy(Math.max(0, profileRadius(profile, profile.length - depth + station.arc) - station.radius), station.radius, radialStiffness(station, span));
  }, 0);
  const frame = createContactSolver(route, profile, { ...DEFAULT_CONTACT_SETTINGS, drive: 1e6, friction: 0, rodYoung: 0 }).step(route.length);
  const expected = (energy(0.04) - energy(0.04 - 0.00002)) / 0.00002;
  assert.ok(Math.abs(frame.elasticForce - expected) < 1e-5);
});

test('entry angle changes bending energy even for a thin non-contacting validation profile', () => {
  const profile = { length: 0.2, rings: [{ height: 0, radius: 0.0005 }, { height: 0.199, radius: 0.0005 }, { height: 0.2, radius: 0 }] };
  const solve = angle => createContactSolver(uterus, profile, { ...DEFAULT_CONTACT_SETTINGS, angle, friction: 0, drive: 1e6 }).step(0.04);
  const straight = solve(0), angled = solve(12);
  assert.ok(straight.field.every((value, index) => index % 4 !== 3 || value === 0));
  assert.ok(angled.field.every((value, index) => index % 4 !== 3 || value === 0));
  assert.ok(Math.abs(straight.bendingEnergy - angled.bendingEnergy) > 1e-12);
});

test('prescribed advance continues beyond the force stop and treats drive as a reference', () => {
  assert.equal(DEFAULT_CONTACT_LOADING, 'prescribed');
  const mold = catalog.original().get('M');
  const limited = createContactSolver(bowel, mold, DEFAULT_CONTACT_SETTINGS, 'force').step(0.1);
  const advance = drive => createContactSolver(bowel, mold, { ...DEFAULT_CONTACT_SETTINGS, drive }, 'prescribed').step(0.1);
  const low = advance(1), high = advance(30);
  assert.ok(limited.inside < 0.05);
  assert.ok(Math.abs(low.advance - 0.1) < 1e-8);
  assert.equal(low.advance, high.advance);
  assert.equal(low.blocked, false);
  assert.equal(low.limit, null);
  assert.ok(low.force > 1);
  assert.ok(low.exceeded === 'force' || low.exceeded === 'both');
});

test('repeated force targets keep a stable stop while reversing still releases the prop', () => {
  const solver = createContactSolver(bowel, catalog.original().get('M'), DEFAULT_CONTACT_SETTINGS, 'force');
  const first = solver.step(0.1);
  assert.equal(first.limit, 'force');
  for (const target of [0.2, 0.3, 0.2]) {
    const frame = solver.step(target);
    assert.equal(frame.advance, first.advance);
    assert.equal(frame.force, first.force);
    assert.equal(frame.blocked, true);
  }
  assert.equal(solver.step(-0.018).inside, 0);
});

for (const anatomy of [bowel, uterus]) test(`prescribed ${anatomy.module} playback advances all 24 original profiles to the requested depth and withdraws`, () => {
  let count = 0;
  for (const [family, load] of Object.entries(catalog)) for (const [size, mold] of load()) {
    const timeline = solveContactTimeline(anatomy, mold, DEFAULT_CONTACT_SETTINGS, DEFAULT_CONTACT_LOADING);
    const target = Math.min(mold.length + 0.008, anatomy.length);
    assert.ok(Math.abs(timeline.maxAdvance - target) < 1e-7, `${family}/${size}: reaches displacement target`);
    const peak = timeline.frames[timeline.peakFrame];
    if (mold.length + 0.008 < anatomy.length) assert.equal(peak.inside, mold.length);
    if (mold.length + 0.008 > anatomy.length) {
      assert.equal(peak.limit, 'boundary');
      assert.equal(peak.blocked, true);
    }
    if (anatomy.module === 'bowel' && family === 'original' && size === 'M') assert.equal(peak.fullyInside, true);
    assert.ok(timeline.frames.some(frame => frame.exceeded !== null), 'extrapolated/reference-force states are explicit');
    for (const frame of timeline.frames) {
      assert.ok(frame.advance <= anatomy.length + 1e-8);
      assert.ok(frame.residual < 1e-6);
      assert.ok(frame.pose.every(Number.isFinite) && frame.field.every(Number.isFinite));
      assert.ok(Number.isFinite(frame.force + frame.elasticEnergy + frame.bendingEnergy));
      assert.ok(Math.abs(frame.inside + frame.outside - mold.length) < 1e-9);
      assert.ok(!frame.blocked || frame.limit === 'boundary');
    }
    assert.equal(timeline.frames.at(-1).inside, 0);
    count++;
  }
  assert.equal(count, 24);
});
