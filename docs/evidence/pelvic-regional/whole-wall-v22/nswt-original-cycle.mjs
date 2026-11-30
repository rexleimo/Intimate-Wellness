import { readFile, writeFile } from 'node:fs/promises';
import { loadContactAnatomy } from 'file:///E:/coding/nswt/app/contact-anatomy.ts';
import { solveContactTimeline } from 'file:///E:/coding/nswt/app/contact-mechanics.ts';
import { DEFAULT_CONTACT_SETTINGS } from 'file:///E:/coding/nswt/app/contact-types.ts';
import { parseMolds } from 'file:///E:/coding/nswt/app/pelvic-mold.ts';
import { createMoldCatalog } from 'file:///E:/coding/nswt/app/pelvic-mold-catalog.ts';
import { pelvicSurfaceGap } from 'file:///E:/coding/nswt/tests/helpers/pelvic-surface-gap.mjs';

const originalFetch = globalThis.fetch;
globalThis.fetch = async url => {
  const pathname = decodeURIComponent((url instanceof URL ? url.pathname : String(url)).replace(/^\//, ''));
  return new Response(await readFile(`E:/coding/nswt/public/${pathname}`));
};
const anatomy = await loadContactAnatomy('uterus', new AbortController().signal);
globalThis.fetch = originalFetch;
const buffer = await readFile('E:/coding/nswt/public/models/pelvic-molds.glb');
const catalog = createMoldCatalog(await parseMolds(Uint8Array.from(buffer).buffer));
const mold = catalog.original().get('M');
const started = performance.now();
const result = solveContactTimeline(anatomy, mold, DEFAULT_CONTACT_SETTINGS, 'prescribed', (completed, total, partial) => {
  if (completed % 25 === 0 || completed === total) console.log(JSON.stringify({ completed, total, peak: partial.maxAdvance,
    seconds: (performance.now() - started) / 1000 }));
});
const failures = result.frames.map((frame, index) => ({ index, limit: frame.limit, residual: frame.residual, strain: frame.strain }))
  .filter(frame => frame.limit === 'solver' || frame.residual > 0.0001 || frame.strain > 1.2 + 1e-7);
const surfaceChecks = [...new Set([50, 75, 100, 125, result.peakFrame, 160, 215])].map(index => {
  const frame = result.frames[index];
  return { index, advance: frame.advance, wall: pelvicSurfaceGap(anatomy.parts.find(part => part.id === 'vagina'), frame, mold),
    cervix: pelvicSurfaceGap(anatomy.parts.find(part => part.id === 'cervix'), frame, mold),
    uterus: pelvicSurfaceGap(anatomy.parts.find(part => part.id === 'uterus'), frame, mold) };
});
const abdomenPeak = result.frames.reduce((maximum, frame) => Math.max(maximum, ...frame.abdomen.map(value => Math.abs(value))), 0);
const bulgePeak = result.frames.reduce((maximum, frame) => Math.max(maximum, frame.bulge), 0);
const final = result.frames.at(-1);
const summary = { family: 'original', size: 'M', status: failures.length || surfaceChecks.some(check => Math.min(check.wall, check.cervix, check.uterus) < -0.00015) || final.inside !== 0 || final.surfacePoints.has('vagina') ? 'FAIL' : 'PASS',
  seconds: (performance.now() - started) / 1000, frames: result.frames.length, maxAdvance: result.maxAdvance, peakFrame: result.peakFrame,
  peakStrain: Math.max(...result.frames.map(frame => frame.strain)), peakResidual: Math.max(...result.frames.map(frame => frame.residual)),
  abdomenPeak, bulgePeak, finalInside: final.inside, finalWallAtRest: !final.surfacePoints.has('vagina'), failures, surfaceChecks,
  foldCircumference: anatomy.pelvic.materialPerimeters[0], materialPerimeter: anatomy.pelvic.materialPerimeter };
console.log(JSON.stringify(summary, null, 2));
await writeFile('C:/Users/Administrator/AppData/Local/Temp/opencode/pelvic-original-cycle.json', JSON.stringify(summary, null, 2));
process.exitCode = summary.status === 'PASS' ? 0 : 1;
