import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { loadContactAnatomy } from 'file:///E:/coding/nswt/app/contact-anatomy.ts';
import { DEFAULT_CONTACT_SETTINGS } from 'file:///E:/coding/nswt/app/contact-types.ts';
import { parseMolds } from 'file:///E:/coding/nswt/app/pelvic-mold.ts';
import { createMoldCatalog } from 'file:///E:/coding/nswt/app/pelvic-mold-catalog.ts';
import { createPelvicContactSolver as currentSolver } from './nswt-solver-landmark-preview.ts';
import { createPelvicContactSolver as previousSolver } from './nswt-app-preview-force-clock.ts';

const folder = 'C:/Users/Administrator/AppData/Local/Temp/opencode';
globalThis.fetch = async url => new Response(await readFile(`E:/coding/nswt/public${url}`));
const anatomy = await loadContactAnatomy('uterus', new AbortController().signal);
const data = await readFile('E:/coding/nswt/public/models/pelvic-molds.glb');
const profile = createMoldCatalog(await parseMolds(Uint8Array.from(data).buffer)).original().get('M');
const saved = JSON.parse(await readFile(`${folder}/nswt-v16-stationary-peak.json`, 'utf8'));
for (const key of ['wallLambda', 'capLambda', 'embeddedLambda']) saved[key] = Float64Array.from(Object.values(saved[key]));
let controls;
globalThis.__pelvicDiagnostic = value => controls = value;
const frames = [];
for (const create of [previousSolver, currentSolver]) {
  create(anatomy, profile, DEFAULT_CONTACT_SETTINGS, 'prescribed');
  controls.restore(saved);
  const before = controls.snapshot(), frame = controls.preview();
  assert.deepEqual(controls.snapshot(), before, 'Packing must preserve positions, velocities, masses, clock and multipliers.');
  frames.push(frame);
}
const [old, frame] = frames;
for (const key of ['pose', 'field', 'abdomen', 'abdomenPoints', 'channelCenters', 'contactOutline', 'surfacePoints', 'force', 'vaultLoad']) {
  assert.deepEqual(frame[key], old[key], `${key}: reference binding must not modify physics or organ geometry`);
}
const displaced = (point, id) => {
  const part = anatomy.parts.find(part => part.id === id), moved = frame.surfacePoints?.get(id);
  if (!part || !moved) return point;
  let nearest = 0, distance = Infinity;
  part.points.forEach((candidate, index) => {
    const squared = candidate.reduce((sum, value, axis) => sum + (value - point[axis]) ** 2, 0);
    if (squared < distance) { nearest = index; distance = squared; }
  });
  return point.map((value, axis) => value + moved[nearest * 3 + axis] - part.points[nearest][axis]);
};
const markerCorrections = anatomy.pelvic.markers.map((marker, index) => {
  const previous = marker.id === 'entry' ? marker.point : displaced(marker.point,
    marker.id.includes('fornix') ? 'vagina' : ['external', 'internal'].includes(marker.id) ? 'cervix' : 'uterus');
  const current = Array.from(frame.pelvicLandmarks.subarray(index * 3, index * 3 + 3));
  assert.ok(current.every(Number.isFinite));
  return { id: marker.id, previous, current, correction: Math.hypot(...current.map((value, axis) => value - previous[axis])) };
});
const pathCorrections = anatomy.pelvic.cervical.filter(station => station.organ !== 'vagina').map((station, index) => {
  const previous = displaced(station.point, station.organ);
  return Math.hypot(...previous.map((value, axis) => value - frame.cervicalReference[index * 3 + axis]));
});
const packed = { ...frame };
for (const [key, value] of Object.entries(packed)) if (ArrayBuffer.isView(value)) packed[key] = Array.from(value);
packed.surfacePoints = [...frame.surfacePoints].map(([id, points]) => [id, Array.from(points)]);
await writeFile(`${folder}/nswt-landmark-preview-frame.json`, JSON.stringify(packed));
const report = { status: 'PASS', scope: 'Read-only packing of the rejected v16 stationary state; not cycle or effect acceptance.',
  complete: false, physicsAndSurfacesUnchanged: true, readOnly: true, markerCorrections,
  maximumReferencePathCorrection: Math.max(...pathCorrections), cervicalReferencePoints: pathCorrections.length };
await writeFile(`${folder}/nswt-landmark-preview-check.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report));
