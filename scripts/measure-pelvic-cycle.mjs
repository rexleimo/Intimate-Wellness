import { readFile, writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { loadContactAnatomy } from '../app/contact-anatomy.ts';
import { CONTACT_STEPS, CONTACT_WITHDRAW_START, createContactSolver } from '../app/contact-mechanics.ts';
import { DEFAULT_CONTACT_SETTINGS } from '../app/contact-types.ts';
import { smooth, sub, length } from '../app/contact-math.ts';
import { parseMolds } from '../app/pelvic-mold.ts';
import { createMoldCatalog } from '../app/pelvic-mold-catalog.ts';
import { createBoneField } from '../app/pelvic-bone-query.ts';
import { pelvicSurfaceGap } from '../tests/helpers/pelvic-surface-gap.mjs';

const root = new URL('../', import.meta.url);
const originalFetch = globalThis.fetch;
globalThis.fetch = async url => {
  const path = String(url).startsWith('/') ? `public${url}` : `public/${url}`;
  return new Response(await readFile(new URL(path, root)));
};
const anatomy = await loadContactAnatomy('uterus', new AbortController().signal);
globalThis.fetch = originalFetch;
const catalog = createMoldCatalog(await parseMolds(Uint8Array.from(await readFile(new URL('public/models/pelvic-molds.glb', root))).buffer));
const family = process.argv[2] ?? 'clear', size = process.argv[3] ?? 'M';
const output = process.argv[4] ?? new URL(`docs/evidence/pelvic-regional/contact-guard-v23/measure-${family}-${size}.json`, root).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const mold = catalog[family]().get(size);
const solver = createContactSolver(anatomy, mold, DEFAULT_CONTACT_SETTINGS, 'prescribed');
const target = mold.length + 0.008;
const frames = [], milliseconds = [];
let withdrawalFrom = target, maxAdvance = -Infinity, peakFrame = 0;
const started = performance.now();
for (let index = 0; index <= CONTACT_STEPS; index++) {
  const incoming = -0.018 + (target + 0.018) * smooth((index - 20) / 140);
  const requested = index <= CONTACT_WITHDRAW_START ? incoming : withdrawalFrom + (-0.018 - withdrawalFrom) * smooth((index - CONTACT_WITHDRAW_START) / 50);
  const at = performance.now();
  const frame = solver.step(requested);
  milliseconds.push(performance.now() - at);
  if (index === CONTACT_WITHDRAW_START) withdrawalFrom = frame.advance;
  if (frame.advance > maxAdvance) { maxAdvance = frame.advance; peakFrame = index; }
  frames.push(frame);
  if (index % 20 === 0 || index === CONTACT_STEPS) console.log(JSON.stringify({ index, seconds: (performance.now() - started) / 1000,
    advance: frame.advance, residual: frame.residual, bone: frame.boneClearance, limit: frame.limit }));
}
const sorted = [...milliseconds].sort((a, b) => a - b);
const percentile = fraction => sorted[Math.min(sorted.length - 1, Math.floor(fraction * sorted.length))];
const peak = frames[peakFrame], part = anatomy.parts.find(part => part.id === 'vagina');
const centroid = (part, frame) => {
  const points = frame.surfacePoints?.get(part.id);
  const source = points ? Array.from({ length: part.points.length }, (_value, index) => [points[index * 3], points[index * 3 + 1], points[index * 3 + 2]]) : part.points;
  return source.reduce((sum, point) => sum.map((value, axis) => value + point[axis] / source.length), [0, 0, 0]);
};
const organs = ['cervix', 'uterus', 'bladder', 'rectum'].map(id => {
  const organ = anatomy.parts.find(part => part.id === id);
  const rest = centroid(organ, { surfacePoints: undefined }), loaded = centroid(organ, peak);
  return { id, displacement: length(sub(loaded, rest)), present: peak.surfacePoints?.has(id) ?? false };
});
const boneField = createBoneField(anatomy.parts);
const displayed = peak.surfacePoints?.get('vagina');
let boneSamples = 0, boneInside = 0, boneDepth = 0;
if (displayed) {
  const vertices = part.points.map((_point, index) => [displayed[index * 3], displayed[index * 3 + 1], displayed[index * 3 + 2]]);
  const samples = [...vertices];
  const edges = new Set();
  for (const face of part.faces) {
    samples.push([0, 1, 2].map(axis => face.reduce((sum, vertex) => sum + vertices[vertex][axis] / 3, 0)));
    for (let at = 0; at < 3; at++) {
      const a = face[at], b = face[(at + 1) % 3], key = a < b ? `${a}/${b}` : `${b}/${a}`;
      if (edges.has(key)) continue;
      edges.add(key);
      samples.push([0, 1, 2].map(axis => (vertices[a][axis] + vertices[b][axis]) / 2));
    }
  }
  for (const point of samples) {
    const hit = boneField.query(point, 0.002)[0];
    if (!hit) continue;
    boneSamples++;
    if (hit.gap < -2e-7) { boneInside++; boneDepth = Math.max(boneDepth, -hit.gap); }
  }
}
const last = frames.at(-1), lastWall = last.surfacePoints?.get('vagina');
const finalWallDisplacement = lastWall ? Math.max(...part.points.map((point, index) =>
  Math.hypot(...point.map((value, axis) => lastWall[index * 3 + axis] - value)))) : 0;
const surfaceChecks = [...new Set([50, 60, 70, peakFrame, 160, 191, 215, 240, 300])].map(index => {
  const frame = frames[index];
  return { index, advance: frame.advance, residual: frame.residual, boneClearance: frame.boneClearance,
    wallGap: pelvicSurfaceGap(part, frame, mold) };
});
const report = {
  family, size, length: mold.length, rigid: mold.rigid,
  scopes: 'Mechanism illustration readings, not human measurements or acceptance.',
  seconds: (performance.now() - started) / 1000,
  milliseconds: { median: percentile(0.5), p95: percentile(0.95), maximum: sorted.at(-1) },
  maxAdvance, peakFrame,
  solverFrames: frames.flatMap((frame, index) => frame.limit === 'solver' ? [index] : []),
  maximumResidual: Math.max(...frames.map(frame => frame.residual)),
  maximumRodResidual: Math.max(...frames.map(frame => frame.rodResidual ?? 0)),
  minimumBoneClearance: Math.min(...frames.map(frame => frame.boneClearance ?? Infinity)),
  maximumStrain: Math.max(...frames.map(frame => frame.strain)),
  minimumVolumeRatio: Math.min(...frames.map(frame => frame.volumeRatio ?? 1)),
  peakOrganContacts: peak.organContacts,
  organs, bone: { samples: boneSamples, inside: boneInside, maximumDepth: boneDepth },
  surfaceChecks,
  finalInside: frames.at(-1).inside,
  finalWallDisplacement,
  wallRebound: !frames.at(-1).surfacePoints.has('vagina'),
};
await writeFile(output, JSON.stringify(report, null, 2));
console.log('SUMMARY ' + JSON.stringify({ ...report, surfaceChecks }, null, 2));
process.exit(0);
