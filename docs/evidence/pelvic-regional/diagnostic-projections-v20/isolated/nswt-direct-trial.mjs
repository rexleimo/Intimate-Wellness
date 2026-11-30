import { readFile, writeFile } from 'node:fs/promises';
import { loadContactAnatomy } from 'file:///E:/coding/nswt/app/contact-anatomy.ts';
import { DEFAULT_CONTACT_SETTINGS } from 'file:///E:/coding/nswt/app/contact-types.ts';
import { parseMolds } from 'file:///E:/coding/nswt/app/pelvic-mold.ts';
import { createMoldCatalog } from 'file:///E:/coding/nswt/app/pelvic-mold-catalog.ts';
import { createBoneQuery } from './nswt-bone-query-candidate.ts';

const folder = 'C:/Users/Administrator/AppData/Local/Temp/opencode';
const variant = process.argv[2] ?? 'batch-diagnostic';
const { createPelvicContactSolver } = await import(`./nswt-solver-v10-${variant}.ts`);
globalThis.fetch = async url => new Response(await readFile(`E:/coding/nswt/public${url}`));
const anatomy = await loadContactAnatomy('uterus', new AbortController().signal);
const data = await readFile('E:/coding/nswt/public/models/pelvic-molds.glb');
const profile = createMoldCatalog(await parseMolds(Uint8Array.from(data).buffer)).original().get('M');
const boneQuery = await createBoneQuery(anatomy.parts);
globalThis.__pelvicBoneQuery = boneQuery;
let controls;
const projections = [], repairs = [], iterations = [], trials = [];
globalThis.__pelvicDiagnostic = value => controls = value;
globalThis.__pelvicProjection = value => projections.push(value);
globalThis.__pelvicRepair = value => repairs.push(value);
globalThis.__pelvicIteration = value => iterations.push(value);
globalThis.__pelvicTrial = value => trials.push(value);
createPelvicContactSolver(anatomy, profile, DEFAULT_CONTACT_SETTINGS, 'prescribed');
const source = JSON.parse(await readFile(`${folder}/nswt-v16-stationary-peak.json`, 'utf8'));
for (const key of ['wallLambda', 'capLambda', 'embeddedLambda']) source[key] = Float64Array.from(Object.values(source[key]));
source.timeStep = 1 / 240;
controls.restore(source);
const requested = 0.16563606570400002;
const next = source.command + (requested - source.command) / 5;
const started = performance.now();
try { controls.advance(next); } finally { boneQuery.dispose(); }
const report = { variant, source: 'nswt-v16-stationary-peak.json', complete: false, directTrial: true,
  initial: source.command, requested, trialDepth: next, milliseconds: performance.now() - started, projections, repairs, iterations, trials };
await writeFile(`${folder}/nswt-direct-trial-${variant}.json`, JSON.stringify(report, null, 2));
await writeFile(`${folder}/nswt-direct-trial-${variant}-state.json`, JSON.stringify(controls.snapshot()));
console.log(JSON.stringify({ variant, milliseconds: report.milliseconds, first: projections[0], last: projections.at(-1),
  firstRepair: repairs[0], lastRepair: repairs.at(-1), trials }));
