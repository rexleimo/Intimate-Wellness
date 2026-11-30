import { readFile, writeFile, copyFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { loadContactAnatomy } from '../app/contact-anatomy.ts';
import { parseMolds } from '../app/pelvic-mold.ts';
import { createMoldCatalog } from '../app/pelvic-mold-catalog.ts';
import { decodePelvicTimeline, PELVIC_TIMELINE_VERSION } from '../app/pelvic-timeline-file.ts';
import { createDisplayedPropQuery } from './helpers/pelvic-displayed-prop.mjs';
import { createBoneField } from '../app/pelvic-bone-query.ts';

const root = new URL('../', import.meta.url), input = process.argv[2];
if (!input) throw new Error('Usage: verify-pelvic-candidate.mjs <cycle-report.json> [--install]');
const report = JSON.parse(await readFile(new URL(input, root), 'utf8'));
if (!report.numericalCycleComplete || !report.candidate) throw new Error('Candidate has no complete accepted numerical cycle');
if (!report.loading?.explained) throw new Error('Candidate has no full loading request with a reached target or an explicit physical stop');
async function verifySources(strict = true) {
  const mismatches = [];
  for (const [name, expected] of Object.entries(report.sourceHashes)) {
    const actual = createHash('sha256').update(await readFile(new URL(`app/${name}`, root))).digest('hex');
    if (actual !== expected) mismatches.push(`app/${name}`);
  }
  if (strict && mismatches.length) throw new Error(`Candidate source changed: ${mismatches.join(', ')}`);
  return mismatches;
}
const sourceMismatches = await verifySources(process.argv.includes('--install'));
const packed = gunzipSync(await readFile(new URL(report.candidate.file, root)));
const timeline = decodePelvicTimeline(packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.byteLength));
const savedFetch = globalThis.fetch;
let anatomy;
try {
  globalThis.fetch = async url => new Response(await readFile(new URL(`public${url}`, root)));
  anatomy = await loadContactAnatomy('uterus', new AbortController().signal);
} finally { globalThis.fetch = savedFetch; }
const catalog = createMoldCatalog(await parseMolds(Uint8Array.from(await readFile(new URL('public/models/pelvic-molds.glb', root))).buffer));
const profile = catalog[report.family]().get(report.size), propQuery = createDisplayedPropQuery(profile), bones = createBoneField(anatomy.parts);
const parts = anatomy.parts.filter(part => part.elasticWall || ['cervix', 'uterus'].includes(part.id));
const sampling = parts.map(part => {
  const samples = part.points.map((_point, index) => [index]), edges = new Set();
  for (const face of part.faces) {
    samples.push(face);
    for (let side = 0; side < 3; side++) {
      const a = Math.min(face[side], face[(side + 1) % 3]), b = Math.max(face[side], face[(side + 1) % 3]), key = `${a}/${b}`;
      if (!edges.has(key)) { edges.add(key); samples.push([a, b]); }
    }
  }
  return { part, samples, rest: Float32Array.from(part.points.flat()), previous: undefined, clearance: Infinity };
});
const checks = [], failures = sourceMismatches.length ? [{ errors: [`source identity differs: ${sourceMismatches.join(', ')}`] }] : [];
let maximumResidual = 0, minimumBoneClearance = Infinity;
for (const [index, frame] of timeline.frames.entries()) {
  propQuery.update(frame.pose);
  const prop = { residual: 0, worst: undefined };
  let boneClearance = Infinity;
  for (const entry of sampling) {
    const points = frame.surfacePoints?.get(entry.part.id) ?? entry.rest;
    if (points.length !== entry.rest.length || !points.every(Number.isFinite)) {
      failures.push({ index, errors: [`invalid displayed surface ${entry.part.id}`] });
      break;
    }
    for (const sample of entry.samples) {
      const point = [0, 0, 0];
      for (const node of sample) for (let axis = 0; axis < 3; axis++) point[axis] += points[node * 3 + axis] / sample.length;
      const gap = propQuery.gap(point, 0.0001);
      if (gap < -prop.residual) { prop.residual = -gap; prop.worst = { part: entry.part.id, point }; }
    }
    if (points !== entry.previous) {
      entry.previous = points; entry.clearance = Infinity;
      const bounds = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
      for (let at = 0; at < points.length; at += 3) for (let axis = 0; axis < 3; axis++) {
        bounds[axis] = Math.min(bounds[axis], points[at + axis]); bounds[axis + 3] = Math.max(bounds[axis + 3], points[at + axis]);
      }
      if (bones.overlapsBounds(bounds, 0.002)) for (const sample of entry.samples) {
        const point = [0, 0, 0];
        for (const node of sample) for (let axis = 0; axis < 3; axis++) point[axis] += points[node * 3 + axis] / sample.length;
        if (!bones.near(point, 0.002)) continue;
        for (const hit of bones.query(point, 0.002)) entry.clearance = Math.min(entry.clearance, hit.gap);
      }
    }
    boneClearance = Math.min(boneClearance, entry.clearance);
  }
  minimumBoneClearance = Math.min(minimumBoneClearance, boneClearance);
  maximumResidual = Math.max(maximumResidual, prop.residual);
  const errors = [];
  if (frame.limit === 'solver') errors.push('numerical nonconvergence');
  if (!Number.isFinite(prop.residual) || prop.residual > 0.0001) errors.push(`displayed prop penetration ${prop.residual} m`);
  if (Number.isNaN(boneClearance) || boneClearance < -2e-7) errors.push(`displayed bone penetration ${-boneClearance} m`);
  if (frame.residual > 0.0001 || !Number.isFinite(frame.residual)) errors.push('contact residual');
  if (!Number.isFinite(frame.rodResidual) || frame.rodResidual > 0.001) errors.push('rod length');
  if (!Number.isFinite(frame.volumeRatio) || frame.volumeRatio <= 0 || !Number.isFinite(frame.strain) || frame.strain > 1.2 + 1e-9) errors.push('material/volume');
  if (![frame.advance, frame.inside, frame.outside, frame.force, frame.elasticEnergy].every(Number.isFinite)) errors.push('nonfinite physical state');
  if (!frame.pose.every(Number.isFinite)) errors.push('nonfinite geometry');
  checks.push({ index, advance: frame.advance, prop: prop.residual, boneClearance, errors });
  if (errors.length) { failures.push({ index, errors, worst: prop.worst }); break; }
  if (index % 25 === 0) console.log(JSON.stringify(checks.at(-1)));
}
const wall = anatomy.parts.find(part => part.elasticWall), final = timeline.frames.at(-1), finalPoints = final.surfacePoints?.get(wall.id);
const hold = timeline.frames[191];
if (!hold || hold.requested < profile.length || hold.advance < hold.requested - 1e-7 &&
  !(hold.blocked && ['force', 'strain', 'boundary'].includes(hold.limit))) failures.push({ errors: ['unexplained loading shortfall'] });
const finalDisplacement = finalPoints ? wall.points.reduce((largest, point, index) => Math.max(largest,
  Math.hypot(...point.map((value, axis) => value - finalPoints[index * 3 + axis]))), 0) : 0;
if (timeline.frames.length !== 301 || !Number.isFinite(final.inside) || final.inside > 1e-7) failures.push({ errors: ['incomplete withdrawal'] });
if (finalDisplacement > 0.0001) failures.push({ errors: [`wall has not recovered within 0.1 mm: ${finalDisplacement} m`] });
if (!Number.isFinite(report.elapsed) || Math.abs(report.elapsed - 301 / 48) > 1e-8) failures.push({ errors: ['incomplete physical clock'] });
const result = { input, family: report.family, size: report.size, checkedFrames: checks.length,
  sourceMismatches,
  maximumResidual, minimumBoneClearance, finalDisplacement, checks, failures,
  geometryAccepted: failures.length === 0, visualAcceptance: 'PENDING', complete: false };
const output = input.replace(/\.json$/, '-geometry.json');
await writeFile(new URL(output, root), JSON.stringify(result, null, 2));
if (!failures.length && process.argv.includes('--install')) {
  await verifySources();
  const spec = `${report.family}-${report.size}`, manifestURL = new URL('public/models/pelvic-timelines.json', root);
  let manifest = { version: PELVIC_TIMELINE_VERSION, specs: {} };
  try { const existing = JSON.parse(await readFile(manifestURL, 'utf8')); if (existing.version === manifest.version) manifest = existing; } catch { /* first candidate */ }
  await copyFile(new URL(report.candidate.file, root), new URL(`public/models/pelvic-timelines/${spec}.plt`, root));
  manifest.specs[spec] = { file: `${spec}.plt`, bytes: report.candidate.bytes, raw: report.candidate.raw,
    seconds: report.seconds, maxAdvance: timeline.maxAdvance, peakFrame: timeline.peakFrame };
  await writeFile(manifestURL, JSON.stringify(manifest, null, 2));
}
console.log(JSON.stringify({ ...result, checks: undefined, output }, null, 2));
if (failures.length) process.exitCode = 1;
