import { readFile, writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { loadContactAnatomy } from 'file:///E:/coding/nswt/app/contact-anatomy.ts';
import { DEFAULT_CONTACT_SETTINGS } from 'file:///E:/coding/nswt/app/contact-types.ts';
import { smooth } from 'file:///E:/coding/nswt/app/contact-math.ts';
import { parseMolds } from 'file:///E:/coding/nswt/app/pelvic-mold.ts';
import { createMoldCatalog } from 'file:///E:/coding/nswt/app/pelvic-mold-catalog.ts';
import { createPelvicBoneQuery } from 'file:///E:/coding/nswt/app/pelvic-bone-query.ts';
import { createPelvicContactSolver } from './nswt-solver-v23-preview.ts';

const root = new URL('file:///E:/coding/nswt/');
const originalFetch = globalThis.fetch;
globalThis.fetch = async url => {
  const path = String(url).startsWith('/') ? `public${url}` : `public/${url}`;
  return new Response(await readFile(new URL(path, root)));
};
const anatomy = await loadContactAnatomy('uterus', new AbortController().signal);
globalThis.fetch = originalFetch;
const buffer = await readFile(new URL('public/models/pelvic-molds.glb', root));
const profile = createMoldCatalog(await parseMolds(Uint8Array.from(buffer).buffer)).clear().get('M');
let controls;
globalThis.__pelvicDiagnostic = value => controls = value;
const boneQuery = await createPelvicBoneQuery(anatomy.parts);
const solver = createPelvicContactSolver(anatomy, profile, DEFAULT_CONTACT_SETTINGS, 'prescribed', undefined, boneQuery);
const target = Math.min(profile.length + 0.008, solver.end + 0.001);
const started = performance.now();
let maxAdvance = -Infinity, peakFrame = 0, peak, state, withdrawalFrom = target, lastReported = -10;
for (let index = 0; index <= 160; index++) {
  const incoming = -0.018 + (target + 0.018) * smooth((index - 20) / 140);
  const requested = index <= 190 ? incoming : withdrawalFrom + (-0.018 - withdrawalFrom) * smooth((index - 190) / 50);
  const frame = solver.step(requested);
  if (index === 190) withdrawalFrom = frame.advance;
  if (frame.advance > maxAdvance) {
    maxAdvance = frame.advance;
    peakFrame = index;
    peak = frame;
    state = controls.snapshot();
  }
  if (index === 160 || index - lastReported >= 10) {
    lastReported = index;
    console.log(JSON.stringify({ index, maxAdvance, peakFrame, limit: frame.limit, seconds: (performance.now() - started) / 1000 }));
  }
}
const packed = { ...peak };
for (const [key, value] of Object.entries(packed)) if (ArrayBuffer.isView(value)) packed[key] = Array.from(value);
packed.surfacePoints = [...peak.surfacePoints].map(([id, points]) => [id, Array.from(points)]);
const folder = new URL('docs/evidence/pelvic-regional/contact-guard-v23/', root);
await writeFile(new URL('clear-bone-prefix-frame.json', folder), JSON.stringify(packed));
await writeFile(new URL('clear-bone-prefix-state.json', folder), JSON.stringify(state));
const report = { status: 'CAPTURED', family: 'clear', size: 'M', peakFrame, maxAdvance, inside: peak.inside,
  residual: peak.residual, limit: peak.limit, bulge: peak.bulge, seconds: (performance.now() - started) / 1000,
  scope: 'Current v23 plus wall/bone contact saved prefix for read-only viewport and bone diagnostics; not effect acceptance.' };
await writeFile(new URL('clear-bone-prefix-capture.json', folder), JSON.stringify(report, null, 2));
console.log('SUMMARY ' + JSON.stringify(report));
boneQuery.dispose();
process.exit(0);
