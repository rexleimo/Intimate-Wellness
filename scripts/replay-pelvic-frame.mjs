import { readFile, writeFile } from 'node:fs/promises';
import { loadContactAnatomy } from '../app/contact-anatomy.ts';
import { createContactSolver } from '../app/contact-mechanics.ts';
import { createContactComputation } from '../app/contact-computation.ts';
import { DEFAULT_CONTACT_SETTINGS } from '../app/contact-types.ts';
import { parseMolds } from '../app/pelvic-mold.ts';
import { createMoldCatalog } from '../app/pelvic-mold-catalog.ts';

const root = new URL('../', import.meta.url), input = process.argv[2];
if (!input) throw new Error('Usage: replay-pelvic-frame.mjs <cycle-report.json>');
const report = JSON.parse(await readFile(new URL(input, root), 'utf8')), saved = report.failure?.frame;
if (!saved) throw new Error('Report has no complete frame-start state; partial geometry is not an exact frame replay');
for (const key of ['wallLambda', 'capLambda', 'embeddedLambda', 'boneLambda', 'embeddedBoneLambda']) {
  if (saved.before[key]) saved.before[key] = Float64Array.from(Object.values(saved.before[key]));
}
saved.before.organLambda = saved.before.organLambda.map(values => Float64Array.from(Object.values(values)));
globalThis.fetch = async url => new Response(await readFile(new URL(`public${url}`, root)));
const anatomy = await loadContactAnatomy('uterus', new AbortController().signal);
const catalog = createMoldCatalog(await parseMolds(Uint8Array.from(await readFile(new URL('public/models/pelvic-molds.glb', root))).buffer));
const budget = createContactComputation({ stepMilliseconds: 60000, runMilliseconds: Infinity });
let diagnostic, lastRejected;
const rejected = [];
globalThis.__pelvicDiagnostic = value => { diagnostic = value; };
const solver = createContactSolver(anatomy, catalog[report.family]().get(report.size), report.settings ?? DEFAULT_CONTACT_SETTINGS, 'prescribed', () => {
  const value = diagnostic?.rejected();
  if (value && value !== lastRejected) {
    rejected.push(value); lastRejected = value;
    if (process.argv.includes('--first-rejection')) throw new Error('Diagnostic stop after the first rejected trial');
  }
  budget.checkpoint();
});
diagnostic.restore(saved.before);
budget.beginFrame(report.failure.index);
const start = performance.now();
let frame, failure;
try { frame = solver.step(saved.requested, saved.dt); }
catch (error) { failure = String(error); }
const result = { input, variant: globalThis.__pelvicVariant ?? 'current', index: report.failure.index, seconds: (performance.now() - start) / 1000, failure,
  frame: frame && { advance: frame.advance, inside: frame.inside, residual: frame.residual, rodResidual: frame.rodResidual,
    strain: frame.strain, boneClearance: frame.boneClearance, limit: frame.limit }, obstruction: diagnostic.obstruction?.(), equilibrium: diagnostic.equilibrium(), rejected,
  elapsed: diagnostic.clock() - saved.before.integratedTime, expectedElapsed: saved.dt,
  state: process.argv.includes('--state') ? diagnostic.snapshot() : undefined };
const output = `docs/evidence/pelvic-coupled-repair/replay-${report.family}-${report.size}-${Date.now()}.json`;
await writeFile(new URL(output, root), JSON.stringify(result, (_key, value) => ArrayBuffer.isView(value) ? Array.from(value) : value, 2));
console.log(JSON.stringify({ output, ...result, state: undefined }, null, 2));
if (failure || frame.limit === 'solver' || Math.abs(result.elapsed - saved.dt) > 1e-10) process.exitCode = 1;
