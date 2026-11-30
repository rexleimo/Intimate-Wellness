import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { performance } from 'node:perf_hooks';
import { loadContactAnatomy } from '../app/contact-anatomy.ts';
import { solveContactTimeline } from '../app/contact-mechanics.ts';
import { createContactComputation } from '../app/contact-computation.ts';
import { DEFAULT_CONTACT_SETTINGS } from '../app/contact-types.ts';
import { encodePelvicTimeline } from '../app/pelvic-timeline-file.ts';
import { parseMolds } from '../app/pelvic-mold.ts';
import { createMoldCatalog } from '../app/pelvic-mold-catalog.ts';

const root = new URL('../', import.meta.url), originalFetch = globalThis.fetch;
globalThis.fetch = async url => new Response(await readFile(new URL(`public${url}`, root)));
const anatomy = await loadContactAnatomy('uterus', new AbortController().signal);
globalThis.fetch = originalFetch;
const catalog = createMoldCatalog(await parseMolds(Uint8Array.from(await readFile(new URL('public/models/pelvic-molds.glb', root))).buffer));
const family = process.argv[2] ?? 'clear', size = process.argv[3] ?? 'M', lastFrame = Number(process.argv[4] ?? 300);
const settings = { ...DEFAULT_CONTACT_SETTINGS, rodYoung: family === 'textured' ? 1000000 : DEFAULT_CONTACT_SETTINGS.rodYoung };
const budgetArgument = process.argv.find(value => value.startsWith('--step-ms='));
const stepMilliseconds = budgetArgument ? Number(budgetArgument.slice('--step-ms='.length)) : 60000;
if (!Number.isFinite(stepMilliseconds) || stepMilliseconds <= 0) throw new Error('Offline frame budget must be positive and finite');
const sourceHashes = {};
for (const path of (await readdir(new URL('app/', root))).filter(name =>
  /^(pelvic-|uterine-contact|contact-mechanics|contact-profile|contact-types)/.test(name) && name.endsWith('.ts'))) {
  sourceHashes[path] = createHash('sha256').update(await readFile(new URL(`app/${path}`, root))).digest('hex');
}
const profile = catalog[family]().get(size), frames = [], started = performance.now(), stop = new Error('Diagnostic prefix complete');
let diagnostic, currentFrame = -1, frameStarted = started, lastTraceOutput = started, failure, timeline;
const budget = createContactComputation({ stepMilliseconds, runMilliseconds: Infinity });
const control = {
  beginFrame(index) {
    if (index > lastFrame) throw stop;
    currentFrame = index; frameStarted = performance.now(); lastTraceOutput = frameStarted;
    budget.beginFrame(index);
  },
  checkpoint() {
    const now = performance.now();
    if (currentFrame >= 0 && now - lastTraceOutput > 10000) {
      lastTraceOutput = now;
      console.log(JSON.stringify({ runningFrame: currentFrame, milliseconds: now - frameStarted, trace: diagnostic?.equilibrium?.() }));
    }
    budget.checkpoint();
  },
  acceptFrame: budget.acceptFrame,
};
globalThis.__pelvicDiagnostic = value => { diagnostic = value; };
try {
  timeline = solveContactTimeline(anatomy, profile, settings, 'prescribed', (_completed, _total, partial) => {
    timeline = partial;
    const frame = partial.frames.at(-1), index = partial.frames.length - 1;
    const entry = { index, requested: frame.requested, advance: frame.advance, inside: frame.inside, outside: frame.outside, blocked: frame.blocked, residual: frame.residual,
      rodResidual: frame.rodResidual, strain: frame.strain, boneClearance: frame.boneClearance, phase: frame.phase,
      limit: frame.limit, milliseconds: performance.now() - frameStarted, volume: frame.volumeRatio,
      obstruction: diagnostic.obstruction?.(), rejected: diagnostic.rejected?.(), equilibrium: diagnostic.equilibrium?.() };
    frames.push(entry);
    if (index % 10 === 0 || entry.milliseconds > 10000) console.log(JSON.stringify({ ...entry, rejected: undefined, equilibrium: undefined }));
  }, control);
} catch (error) {
  if (error !== stop) failure = { index: currentFrame, message: String(error), diagnostic: diagnostic?.equilibrium?.(), trial: diagnostic?.trial?.(),
    frame: diagnostic?.frame?.(), rejected: diagnostic?.rejected?.(),
    state: diagnostic ? { positions: diagnostic.system.positions, previous: diagnostic.system.previous, inverseMass: diagnostic.system.inverseMass } : undefined };
} finally { delete globalThis.__pelvicDiagnostic; }

const run = `${family}-${size}-${lastFrame}-${Date.now()}`, folder = 'docs/evidence/pelvic-coupled-repair/';
await mkdir(new URL(folder, root), { recursive: true });
const numericalCycleComplete = !failure && frames.length === 301 && frames.every(frame => frame.limit !== 'solver');
const loadingFrames = frames.filter(frame => frame.index <= 191), hold = loadingFrames.at(-1);
const loading = { target: profile.length + 0.008, maximumRequested: Math.max(0, ...loadingFrames.map(frame => frame.requested)),
  maximumAdvance: Math.max(0, ...loadingFrames.map(frame => frame.advance)), maximumInside: Math.max(0, ...loadingFrames.map(frame => frame.inside)),
  formerDriveEnd: anatomy.length + 0.008, fullRequestReached: Boolean(hold && hold.requested >= profile.length + 0.008 - 1e-7),
  advanceTargetReached: Boolean(hold && hold.advance >= profile.length + 0.008 - 1e-7),
  targetRemaining: Math.max(0, profile.length + 0.008 - Math.max(0, ...loadingFrames.map(frame => frame.advance))),
  outsideAtMaximumInside: profile.length - Math.max(0, ...loadingFrames.map(frame => frame.inside)),
  shortfall: hold ? Math.max(0, hold.requested - hold.advance) : null, stopReason: hold?.limit ?? null,
  numericalFailure: failure?.message ?? null,
  explained: Boolean(hold && hold.index === 191 && hold.requested >= profile.length + 0.008 - 1e-7 &&
    (hold.advance >= hold.requested - 1e-7 || hold.blocked && ['force', 'strain', 'boundary'].includes(hold.limit))) };
let candidate;
let trajectory;
if (timeline?.frames.length) {
  const raw = encodePelvicTimeline(timeline, { family, size, length: profile.length, rigid: Boolean(profile.rigid) });
  const compressed = gzipSync(raw, { level: 9 });
  trajectory = { file: `${folder}${run}.plt.gz`, bytes: compressed.byteLength, raw: raw.byteLength };
  await writeFile(new URL(trajectory.file, root), compressed);
  if (numericalCycleComplete && loading.explained) candidate = trajectory;
}
const report = { family, size, settings, length: profile.length, sourceHashes, frames, failure, trajectory, candidate, loading, elapsed: diagnostic?.clock?.(),
  computation: { mode: 'offline', stepMilliseconds },
  seconds: (performance.now() - started) / 1000, numericalCycleComplete, acceptance: 'PENDING_DISPLAY_AND_VISUAL_CHECKS', complete: false };
const output = `${folder}${run}.json`;
await writeFile(new URL(output, root), JSON.stringify(report, (_key, value) => ArrayBuffer.isView(value) ? Array.from(value) : value, 2));
console.log(JSON.stringify({ output, ...report, sourceHashes: undefined,
  failure: failure ? { index: failure.index, message: failure.message, diagnostic: failure.diagnostic } : undefined,
  frames: frames.slice(-2).map(frame => ({ ...frame, rejected: undefined, equilibrium: undefined })) }));
if (failure) process.exitCode = 1;
