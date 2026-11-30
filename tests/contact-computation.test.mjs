import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Worker } from 'node:worker_threads';
import { ContactComputationError, createContactComputation } from '../app/contact-computation.ts';
import { createContactSolver, solveContactTimeline } from '../app/contact-mechanics.ts';
import { loadContactAnatomy } from '../app/contact-anatomy.ts';
import { DEFAULT_CONTACT_SETTINGS } from '../app/contact-types.ts';

test('contact computation interrupts an over-budget frame and remains failed', () => {
  let time = 0;
  const control = createContactComputation({ now: () => time });
  control.beginFrame(190); time = 2001;
  assert.throws(control.checkpoint, error => error instanceof ContactComputationError && error.code === 'step-timeout' && error.frame === 190);
  time = 0;
  assert.throws(control.checkpoint, /step-timeout/, 'an aborted numerical world cannot resume as a successful run');
});

test('contact computation caps total work even when individual frames finish quickly', () => {
  let time = 0;
  const control = createContactComputation({ stepMilliseconds: 100, runMilliseconds: 250, now: () => time });
  for (let index = 0; index < 3; index++) { control.beginFrame(index); time += 80; control.acceptFrame({ limit: null }); }
  control.beginFrame(3); time += 20;
  assert.throws(control.checkpoint, error => error.code === 'run-timeout' && error.milliseconds === 260);
});

test('nonconvergence is a computation failure while physical material and force limits remain valid results', () => {
  const control = createContactComputation({ now: () => 0 });
  control.beginFrame(77);
  for (const limit of [null, 'strain', 'force', 'boundary']) control.acceptFrame({ limit });
  assert.throws(() => control.acceptFrame({ limit: 'solver' }), error => error.code === 'nonconvergence' && error.frame === 77);
});

const savedFetch = globalThis.fetch;
let anatomy;
try {
  globalThis.fetch = async url => new Response(await readFile(new URL(`../public${url}`, import.meta.url)));
  anatomy = await loadContactAnatomy('uterus', new AbortController().signal);
} finally { globalThis.fetch = savedFetch; }
const profile = { length: 0.025, rings: [{ height: 0, radius: 0.0005 }, { height: 0.025, radius: 0 }] };

test('pelvic iteration checkpoints interrupt numerical work inside a frame', () => {
  const sentinel = new Error('controlled numerical interruption');
  let checks = 0, armed = false;
  const solver = createContactSolver(anatomy, profile, DEFAULT_CONTACT_SETTINGS, 'prescribed', () => { if (armed && ++checks === 5) throw sentinel; });
  for (let index = 0; index < 5; index++) solver.step(-0.001);
  armed = true;
  assert.throws(() => solver.step(0.005), error => error === sentinel);
  assert.equal(checks, 5);
});

test('timeline never publishes a frame rejected by its computation control', () => {
  let published = 0;
  const sentinel = new ContactComputationError('nonconvergence', 0, 0);
  assert.throws(() => solveContactTimeline(anatomy, profile, DEFAULT_CONTACT_SETTINGS, 'prescribed', () => published++, {
    beginFrame() {}, checkpoint() {}, acceptFrame() { throw sentinel; },
  }), error => error === sentinel);
  assert.equal(published, 0);
});

test('actual worker reports a time-budget error without publishing a completed timeline', { timeout: 10000 }, async t => {
  const worker = new Worker(new URL('./helpers/contact-worker.mjs', import.meta.url), { workerData: { clockTickMilliseconds: 2001 } });
  t.after(() => worker.terminate());
  const messages = [];
  const reply = await new Promise((resolve, reject) => {
    worker.on('error', reject);
    worker.on('message', data => { messages.push(data); if ('error' in data) resolve(data); });
    worker.postMessage({ anatomy });
    worker.postMessage({ id: 19, profile, settings: DEFAULT_CONTACT_SETTINGS, loading: 'prescribed' });
  });
  assert.equal(reply.id, 19);
  assert.equal(reply.reason, 'step-timeout');
  assert.ok(reply.milliseconds > 60000);
  assert.equal(messages.some(data => 'timeline' in data), false);
});
