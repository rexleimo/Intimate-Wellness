import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadContactAnatomy } from '../app/contact-anatomy.ts';
import { DEFAULT_CONTACT_SETTINGS } from '../app/contact-types.ts';
import { parseMolds } from '../app/pelvic-mold.ts';
import { createMoldCatalog } from '../app/pelvic-mold-catalog.ts';

// Compare actual embedded contact calls at a saved loaded state; this is not a cycle benchmark.
const [baselinePath, statePath] = process.argv.slice(2);
assert.ok(baselinePath && statePath, 'Pass the original pelvic-embedded-contact.ts and a saved solver state.');
const root = new URL('../', import.meta.url), app = new URL('app/', root).href;
const temp = await mkdtemp(join(process.env.LOCALAPPDATA, 'Temp/opencode/nswt-query-cache-'));
const absoluteImports = source => source.replaceAll("from './", `from '${app}`);
const baselineModule = join(temp, 'baseline.ts'), solverModule = join(temp, 'solver.ts');
const baselineSource = await readFile(baselinePath, 'utf8');
await writeFile(baselineModule, absoluteImports(baselineSource));
await writeFile(new URL('docs/evidence/contact-loading/pelvic-embedded-contact.before.txt', root), baselineSource);
const source = await readFile(new URL('app/pelvic-contact-solver.ts', root), 'utf8');
await writeFile(solverModule, absoluteImports(source.replace('  let stationary:',
  '  globalThis.__contactQueryBenchmark?.({system, apical, rod, rodPoints, rodQuery, rodContact, refreshRod, snapshot, restore});\n  let stationary:')));
const { PelvicEmbeddedContact: Baseline } = await import(pathToFileURL(baselineModule).href);
const { createPelvicContactSolver } = await import(pathToFileURL(solverModule).href);
const originalFetch = globalThis.fetch;
let anatomy;
try {
  globalThis.fetch = async url => new Response(await readFile(new URL(`public${url}`, root)));
  anatomy = await loadContactAnatomy('uterus', new AbortController().signal);
} finally { globalThis.fetch = originalFetch; }
const data = await readFile(new URL('public/models/pelvic-molds.glb', root));
const profile = createMoldCatalog(await parseMolds(Uint8Array.from(data).buffer)).original().get('M');
let controls;
globalThis.__contactQueryBenchmark = value => controls = value;
createPelvicContactSolver(anatomy, profile, DEFAULT_CONTACT_SETTINGS, 'prescribed');
delete globalThis.__contactQueryBenchmark;
const saved = JSON.parse(await readFile(statePath, 'utf8'));
for (const key of ['wallLambda', 'capLambda', 'embeddedLambda']) saved[key] = Float64Array.from(Object.values(saved[key]));
const current = controls.apical.contact, previous = new Baseline([]);
// Both implementations receive identical independently copied samples and affine bindings.
for (const key of ['samples', 'regions', 'active', 'lambda']) previous[key] = structuredClone(current[key]);
const reset = surface => {
  controls.restore(structuredClone(saved)); controls.refreshRod();
  surface.lambda = saved.embeddedLambda.slice();
};
const query = (surface, solve = false, refresh = false) => surface.query({
  system: controls.system, rod: controls.rod, points: controls.rodPoints, profile,
  query: controls.rodQuery, contact: controls.rodContact, solve, refresh, penetrationsOnly: false,
  updateRod: controls.refreshRod,
});
let comparisons = 0;
for (const solve of [false, true]) for (const refresh of [false, true]) {
  const outputs = [];
  for (const surface of [previous, current]) {
    reset(surface);
    for (let call = 0; call < 8; call++) {
      const result = query(surface, solve, refresh);
      outputs.push({ result, state: { ...controls.snapshot(), embeddedLambda: surface.lambda.slice() } });
    }
  }
  for (let call = 0; call < 8; call++) {
    assert.deepEqual(outputs[call], outputs[call + 8], `solve=${solve}, refresh=${refresh}, call=${call}`);
    comparisons++;
  }
}
const timings = { baseline: [], cached: [] };
for (let round = 0; round < 7; round++) {
  const order = round % 2 ? [['cached', current], ['baseline', previous]] : [['baseline', previous], ['cached', current]];
  for (const [name, surface] of order) {
    reset(surface);
    for (let warmup = 0; warmup < 10; warmup++) query(surface);
    const started = performance.now();
    for (let call = 0; call < 80; call++) query(surface);
    timings[name].push(performance.now() - started);
  }
}
const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const baseline = median(timings.baseline), cached = median(timings.cached);
const report = { status: 'PASS', scope: 'Embedded query only; 80 calls per round, seven alternating rounds. No complete-cycle speed claim.',
  comparisons, exactMechanicalEquality: true, medianMilliseconds: { baseline, cached }, improvementPercent: (1 - cached / baseline) * 100, timings };
await writeFile(new URL('docs/evidence/contact-loading/query-cache.json', root), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report));
