import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Worker } from 'node:worker_threads';
import { loadContactAnatomy } from '../app/contact-anatomy.ts';
import { solveContactTimeline } from '../app/contact-mechanics.ts';
import { DEFAULT_CONTACT_SETTINGS } from '../app/contact-types.ts';
import { parseMolds } from '../app/pelvic-mold.ts';
import { createMoldCatalog } from '../app/pelvic-mold-catalog.ts';

const settings = DEFAULT_CONTACT_SETTINGS;
const route = { module: 'bowel', length: 0.06, stations: [0, 0.03, 0.06].map(arc => ({
  point: [0, arc, 0], tangent: [0, 1, 0], normal: [1, 0, 0], binormal: [0, 0, -1], arc,
  radius: 0.01, curvature: 0, young: 10000, thickness: 0.002, strainLimit: 1, organ: 'bowel',
})) };
const profile = { length: 0.04, rings: [{ height: 0, radius: 0.008 }, { height: 0.04, radius: 0.008 }] };

test('streamed worker batches preserve every final frame and its retained buffers', { timeout: 10000 }, async t => {
  const expected = solveContactTimeline(route, profile, settings, 'prescribed');
  const worker = new Worker(new URL('./helpers/contact-worker.mjs', import.meta.url));
  t.after(() => worker.terminate());
  const batches = [], received = [];
  const final = await new Promise((resolve, reject) => {
    worker.on('error', reject);
    worker.on('message', data => {
      if ('error' in data) { reject(new Error(data.error)); return; }
      assert.equal(data.id, 7);
      if ('timeline' in data) { resolve(data.timeline); return; }
      batches.push(data); received.push(...data.partial.frames);
      assert.equal(received.length, data.completed, 'batches contain each completed frame once, in order');
      assert.equal(data.total, 301);
      assert.deepEqual(data.partial.frames, expected.frames.slice(data.completed - data.partial.frames.length, data.completed));
    });
    worker.postMessage({ anatomy: route });
    worker.postMessage({ id: 7, profile, settings, loading: 'prescribed' });
  });
  assert.ok(batches.length > 1);
  assert.equal(batches[0].completed, 1, 'first frame arrives before the complete timeline');
  assert.deepEqual(final, expected);
  assert.deepEqual(received, final.frames.slice(0, received.length), 'completion must not detach already delivered geometry');
});

test('uterus worker delivers usable frames before completing its expensive contact cycle', { timeout: 30000 }, async t => {
  const originalFetch = globalThis.fetch;
  let anatomy;
  try {
    globalThis.fetch = async url => new Response(await readFile(new URL(`../public${url}`, import.meta.url)));
    anatomy = await loadContactAnatomy('uterus', new AbortController().signal);
  } finally { globalThis.fetch = originalFetch; }
  const buffer = await readFile(new URL('../public/models/pelvic-molds.glb', import.meta.url));
  const mold = createMoldCatalog(await parseMolds(Uint8Array.from(buffer).buffer)).original().get('M');
  const worker = new Worker(new URL('./helpers/contact-worker.mjs', import.meta.url));
  t.after(() => worker.terminate());
  const started = performance.now();
  const batch = await new Promise((resolve, reject) => {
    worker.on('error', reject);
    worker.on('message', data => {
      if ('error' in data) reject(new Error(data.error));
      else if ('completed' in data && data.completed >= 6) resolve(data);
    });
    worker.postMessage({ anatomy });
    worker.postMessage({ id: 8, profile: { length: mold.length, rigid: mold.rigid, rings: mold.rings }, settings, loading: 'prescribed' });
  });
  assert.ok(batch.completed < batch.total);
  assert.ok(batch.partial.frames.at(-1).pose.length > 0);
  assert.ok(batch.partial.frames.at(-1).contactOutline.length > 0);
  assert.ok(batch.partial.frames.at(-1).contactOutline.every(Number.isFinite));
  t.diagnostic(`Original M initial playable batch: ${(performance.now() - started).toFixed(1)} ms`);
});

test('worker reports invalid inputs against the requested job without publishing partial frames', { timeout: 10000 }, async t => {
  const worker = new Worker(new URL('./helpers/contact-worker.mjs', import.meta.url));
  t.after(() => worker.terminate());
  const reply = await new Promise((resolve, reject) => {
    worker.on('error', reject); worker.once('message', resolve);
    worker.postMessage({ anatomy: route });
    worker.postMessage({ id: 9, profile, settings: { ...settings, stiffness: NaN }, loading: 'prescribed' });
  });
  assert.equal(reply.id, 9);
  assert.match(reply.error, /Invalid mechanical model inputs/);
  assert.equal('partial' in reply, false);
});
