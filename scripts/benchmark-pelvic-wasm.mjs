import { parseArgs } from 'node:util';
import { readFile, writeFile } from 'node:fs/promises';
import { loadContactAnatomy } from '../app/contact-anatomy.ts';
import { parseMolds } from '../app/pelvic-mold.ts';
import { createMoldCatalog } from '../app/pelvic-mold-catalog.ts';
import { DEFAULT_CONTACT_SETTINGS } from '../app/contact-types.ts';
import { CONTACT_DT, CONTACT_STEPS, CONTACT_WITHDRAW_START } from '../app/contact-mechanics.ts';
import { smooth } from '../app/contact-math.ts';
import { createPelvicWasmExperiment, PelvicWasmValidationError } from '../app/pelvic-wasm-experiment.ts';
import { probeNativeSoftContact } from './helpers/rapier-soft-contact-probe.mjs';
import { pelvicSurfaceGap } from '../tests/helpers/pelvic-surface-gap.mjs';

const { values } = parseArgs({ options: { minimal: { type: 'boolean' }, suite: { type: 'boolean' },
  family: { type: 'string', default: 'original' }, size: { type: 'string', default: 'M' }, output: { type: 'string' } } });
const compactState = state => ({ requested: state.requested, advance: state.advance, elapsed: state.elapsed,
  residual: state.residual, gaps: state.gaps, rodResidual: state.rodResidual, strain: state.strain,
  strainRatio: state.strainRatio, volume: state.volume, finite: state.finite });

async function cycle(anatomy, profile, family, size) {
  const started = performance.now(), experiment = await createPelvicWasmExperiment(anatomy, profile, DEFAULT_CONTACT_SETTINGS, 'prescribed');
  let completedStates = 0, withdrawalFrom = profile.length + 0.008, last, failure;
  try {
    for (let index = 0; index <= CONTACT_STEPS; index++) {
      const incoming = -0.018 + (profile.length + 0.026) * smooth((index - 20) / 140);
      const requested = index <= CONTACT_WITHDRAW_START ? incoming : withdrawalFrom + (-0.018 - withdrawalFrom) * smooth((index - CONTACT_WITHDRAW_START) / 50);
      try { last = experiment.step(requested, CONTACT_DT); }
      catch (cause) {
        if (!(cause instanceof PelvicWasmValidationError)) throw cause;
        const state = cause.state;
        failure = { frame: index, message: cause.message, limit: cause.limit, state: compactState(state),
          independentGaps: Object.fromEntries(anatomy.parts.filter(part => part.elasticWall || ['cervix', 'uterus'].includes(part.id))
            .map(part => [part.id, pelvicSurfaceGap(part, state, profile)])) };
        break;
      }
      completedStates++;
      if (index === CONTACT_WITHDRAW_START) withdrawalFrom = last.advance;
    }
    return { family, size, result: failure ? 'REJECTED' : 'NUMERICAL_CYCLE_COMPLETED', completeCycle: completedStates === CONTACT_STEPS + 1,
      plannedStates: CONTACT_STEPS + 1, completedStates, milliseconds: performance.now() - started,
      lastAccepted: last && compactState(last), failure, metrics: experiment.metrics,
      productionReady: false, unverified: ['drive reaction and energy', 'material calibration', 'browser integration', 'whole-cycle performance target'] };
  } finally { experiment.dispose(); }
}

let report;
if (values.minimal) {
  const scenarios = [];
  for (const shape of ['ball', 'hull', 'capsule', 'cone']) scenarios.push(await probeNativeSoftContact(shape));
  report = { engine: '@dimforge/rapier3d-compat@0.21.0', contactTolerance: 0.0001,
    result: scenarios.every(item => item.maximumPenetration <= 0.0001) ? 'PASS' : 'REJECTED', scenarios };
} else {
  const savedFetch = globalThis.fetch;
  let anatomy;
  try {
    globalThis.fetch = async url => new Response(await readFile(new URL(`../public${url}`, import.meta.url)));
    anatomy = await loadContactAnatomy('uterus', new AbortController().signal);
  } finally { globalThis.fetch = savedFetch; }
  const buffer = await readFile(new URL('../public/models/pelvic-molds.glb', import.meta.url));
  const catalog = createMoldCatalog(await parseMolds(Uint8Array.from(buffer).buffer));
  const cases = values.suite ? [['original', 'M'], ['original', 'L'], ['clear', 'M']] : [[values.family, values.size]];
  const scenarios = [];
  for (const [family, size] of cases) {
    if (typeof catalog[family] !== 'function') throw new Error(`Unknown mold family: ${family}`);
    const profile = catalog[family]().get(size);
    if (!profile) throw new Error(`Unknown mold size: ${family}/${size}`);
    scenarios.push(await cycle(anatomy, profile, family, size));
  }
  report = { engine: '@dimforge/rapier3d-compat@0.21.0', result: scenarios.every(item => item.completeCycle) ? 'NUMERICAL_CYCLES_COMPLETED' : 'REJECTED', scenarios };
}
const json = JSON.stringify(report, (_key, value) => typeof value === 'number' && !Number.isFinite(value) ? String(value) : value, 2);
if (values.output) await writeFile(values.output, `${json}\n`);
console.log(json);
if (report.result === 'REJECTED') process.exitCode = 1;
