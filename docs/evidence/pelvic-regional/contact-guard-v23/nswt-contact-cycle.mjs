import { readFile, writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { loadContactAnatomy } from '../../../../app/contact-anatomy.ts';
import { solveContactTimeline } from '../../../../app/contact-mechanics.ts';
import { DEFAULT_CONTACT_SETTINGS } from '../../../../app/contact-types.ts';
import { parseMolds } from '../../../../app/pelvic-mold.ts';
import { createMoldCatalog } from '../../../../app/pelvic-mold-catalog.ts';
import { pelvicSurfaceGap } from '../../../../tests/helpers/pelvic-surface-gap.mjs';


const root = new URL('../../../../', import.meta.url);
const originalFetch = globalThis.fetch;
globalThis.fetch = async url => {
  const path = String(url).startsWith('/') ? `public${url}` : `public/${url}`;
  return new Response(await readFile(new URL(path, root)));
};
const anatomy = await loadContactAnatomy('uterus', new AbortController().signal);
globalThis.fetch = originalFetch;
const buffer = await readFile(new URL('public/models/pelvic-molds.glb', root));
const catalog = createMoldCatalog(await parseMolds(Uint8Array.from(buffer).buffer));
const family = process.argv[2] ?? 'clear';
const size = process.argv[3] ?? 'M';
const output = process.argv[4] ?? new URL(`cycle-${family}-${size}.json`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const mold = catalog[family]().get(size);
const started = performance.now();
let lastReported = -10;
const timeline = solveContactTimeline(anatomy, mold, DEFAULT_CONTACT_SETTINGS, 'prescribed', (completed, total, partial) => {
  if (completed === total || completed - lastReported >= 10) {
    lastReported = completed;
    const frame = partial.frames.at(-1);
    console.log(JSON.stringify({ completed, total, seconds: (performance.now() - started) / 1000,
      maxAdvance: partial.maxAdvance, limit: frame?.limit ?? null, blocked: frame?.blocked ?? false }));
  }
});
const failures = timeline.frames.flatMap((frame, index) => frame.limit === 'solver' ? [{ frame: index, advance: frame.advance, residual: frame.residual }] : []);
const surfaceChecks = [...new Set([50, 60, 70, timeline.peakFrame, 160, 191, 215, 240, 300])].map(index => {
  const frame = timeline.frames[index];
  return {
    index,
    advance: frame.advance,
    residual: frame.residual,
    limit: frame.limit,
    wallGap: pelvicSurfaceGap(anatomy.parts.find(part => part.id === 'vagina'), frame, mold),
    cervixGap: pelvicSurfaceGap(anatomy.parts.find(part => part.id === 'cervix'), frame, mold),
    uterusGap: pelvicSurfaceGap(anatomy.parts.find(part => part.id === 'uterus'), frame, mold),
  };
});
const final = timeline.frames.at(-1);
const finalAbdomen = final.abdomenPoints ? Math.max(...Array.from({ length: final.abdomenPoints.length / 3 }, (_value, index) =>
  Math.hypot(...[0, 1, 2].map(axis => final.abdomenPoints[index * 3 + axis] - anatomy.abdomen.points[index][axis])))) : 0;
const checks = {
  completeFrameCount: timeline.frames.length === 301,
  noNumericalFailure: failures.length === 0,
  noFirstContactBoundary: timeline.frames.every(frame => frame.limit !== 'boundary'),
  withdrawalMonotonic: timeline.frames.slice(192).every((frame, index) => frame.advance <= timeline.frames[index + 191].advance + 1e-10),
  acceptedContact: timeline.frames.every(frame => frame.residual <= 0.0001),
  acceptedMaterial: timeline.frames.every(frame => frame.strain <= 1.2 + 1e-7),
  finiteFrames: timeline.frames.every(frame => frame.pose.every(Number.isFinite) && frame.field.every(Number.isFinite)),
  actualEntry: timeline.maxAdvance > 0,
  fullWithdrawal: final.inside === 0,
  wallRebound: !final.surfacePoints.has('vagina'),
  abdomenRebound: finalAbdomen < 1e-7,
  displayedSurface: surfaceChecks.every(check => check.wallGap >= -0.00015 && check.cervixGap >= -0.00015 && check.uterusGap >= -0.00015),
};
if (mold.rigid) {
  const peak = timeline.frames[timeline.peakFrame];
  checks.rigidLength = Math.abs(Math.hypot(...[0, 1, 2].map(axis => peak.pose[peak.pose.length - 9 + axis] - peak.pose[axis])) - mold.length) < 2e-7;
  checks.rigidOrientation = Array.from({ length: Math.floor(peak.pose.length / 9) - 1 }, (_value, index) => index).every(index =>
    [3, 4, 5, 6, 7, 8].every(component => peak.pose[(index + 1) * 9 + component] === peak.pose[9 + component]));
}
const report = {
  family,
  size,
  length: mold.length,
  rigid: mold.rigid,
  seconds: (performance.now() - started) / 1000,
  maxAdvance: timeline.maxAdvance,
  peakFrame: timeline.peakFrame,
  finalInside: final.inside,
  finalAbdomenDisplacement: finalAbdomen,
  numericalFailures: failures,
  surfaceChecks,
  checks,
  status: Object.values(checks).every(Boolean) ? 'PASS' : 'FAIL',
};
await writeFile(output, JSON.stringify(report, null, 2));
console.log('SUMMARY ' + JSON.stringify(report));
process.exit(report.status === 'PASS' ? 0 : 1);
