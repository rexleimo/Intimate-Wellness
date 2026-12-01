import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { loadContactAnatomy } from '../app/contact-anatomy.ts';
import { parseMolds } from '../app/pelvic-mold.ts';
import { createMoldCatalog } from '../app/pelvic-mold-catalog.ts';
import { DEFAULT_CONTACT_SETTINGS } from '../app/contact-types.ts';
import { createPelvicSurfaceCheck } from '../app/pelvic-wasm-surface-query.ts';
import { createPelvicWasmExperiment, PelvicWasmValidationError } from '../app/pelvic-wasm-experiment.ts';
import { pelvicSurfaceGap } from './helpers/pelvic-surface-gap.mjs';

test('accelerated native acceptance matches independent exhaustive surface penetration checks', () => {
  const profile = { length: 0.08, rings: [{ height: 0, radius: 0.012 }, { height: 0.04, radius: 0.008 }, { height: 0.08, radius: 0 }] };
  const pose = Float32Array.from(profile.rings.flatMap(ring => [0, ring.height, 0, 1, 0, 0, 0, 0, -1]));
  const points = Array.from({ length: 30 }, (_value, index) => [Math.sin(index * 2.3) * 0.018, -0.02 + index * 0.004, Math.cos(index * 1.7) * 0.009]);
  const part = { id: 'vagina', elasticWall: true, points, faces: Array.from({ length: 10 }, (_value, index) => [index * 3, index * 3 + 1, index * 3 + 2]) };
  const check = createPelvicSurfaceCheck({ parts: [part] }, profile);
  for (const shift of [0, 0.003, 0.02, 0.1]) {
    const positions = Float32Array.from(points.flatMap(([x, y, z]) => [x + shift, y, z]));
    const surfaces = new Map([[part.id, positions]]), exhaustive = pelvicSurfaceGap(part, { pose, surfacePoints: surfaces }, profile);
    assert.ok(Math.abs(check(pose, surfaces).residual - Math.max(0, -exhaustive)) < 1e-12);
  }
});

test('native acceptance respects finite profile ends', () => {
  const profile = { length: 0.02, rings: [{ height: 0, radius: 0.01 }, { height: 0.02, radius: 0.01 }] };
  const pose = Float32Array.from([0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0.02, 0, 1, 0, 0, 0, 0, -1]);
  const part = { id: 'vagina', elasticWall: true, points: [[0, -0.001, 0], [0, 0.021, 0]], faces: [] };
  assert.equal(createPelvicSurfaceCheck({ parts: [part] }, profile)(pose, new Map()).residual, 0);
});

const savedFetch = globalThis.fetch;
let anatomy;
try {
  globalThis.fetch = async url => new Response(await readFile(new URL(`../public${url}`, import.meta.url)));
  anatomy = await loadContactAnatomy('uterus', new AbortController().signal, { illustration: false });
} finally { globalThis.fetch = savedFetch; }
const buffer = await readFile(new URL('../public/models/pelvic-molds.glb', import.meta.url));
const profile = createMoldCatalog(await parseMolds(Uint8Array.from(buffer).buffer)).original().get('M');

test('experimental native model rejects invalid physical inputs before allocation', async () => {
  for (const settings of [{ ...DEFAULT_CONTACT_SETTINGS, stiffness: 0 }, { ...DEFAULT_CONTACT_SETTINGS, rodYoung: NaN }, { ...DEFAULT_CONTACT_SETTINGS, friction: -1 }]) {
    await assert.rejects(createPelvicWasmExperiment(anatomy, profile, settings, 'prescribed'), /Invalid experimental WASM pelvic model/);
  }
  await assert.rejects(createPelvicWasmExperiment(anatomy, { ...profile, rings: profile.rings.slice(1) }, DEFAULT_CONTACT_SETTINGS, 'prescribed'), /Invalid experimental WASM pelvic model/);
});

test('experimental states retain geometry after disposal and expose no unverified UI forces', async () => {
  const experiment = await createPelvicWasmExperiment(anatomy, profile, DEFAULT_CONTACT_SETTINGS, 'prescribed');
  try {
    assert.throws(() => experiment.step(-0.018, 10), /Invalid experimental WASM step/);
    assert.equal(experiment.metrics.nativeSteps, 0);
    const state = experiment.step(-0.018), wall = state.surfacePoints.get('vagina');
    assert.ok(state.finite && state.volume > 0 && state.residual <= 0.0001);
    assert.ok(state.rodResidual <= 0.001 && state.strainRatio <= 1);
    assert.equal(state.pose.length, profile.rings.length * 9);
    assert.equal(wall.length, anatomy.parts.find(part => part.elasticWall).points.length * 3);
    assert.equal('force' in state, false);
    const retained = Array.from(wall);
    experiment.dispose(); experiment.dispose();
    assert.deepEqual(Array.from(wall), retained);
    assert.throws(() => experiment.step(-0.018), /disposed/);
  } finally { experiment.dispose(); }
});

test('native loading either passes geometry checks or rejects explicitly without repeating a frozen state', async () => {
  const experiment = await createPelvicWasmExperiment(anatomy, profile, DEFAULT_CONTACT_SETTINGS, 'prescribed');
  try {
    for (let index = 0; index < 48; index++) {
      try {
        const state = experiment.step(-0.018 + index * 0.001);
        assert.ok(state.residual <= 0.0001 && state.rodResidual <= 0.001 && state.strainRatio <= 1 && state.volume > 0 && state.finite);
      } catch (cause) {
        assert.ok(cause instanceof PelvicWasmValidationError, String(cause));
        const state = cause.state;
        if (state.residual > 0.0001) {
          const independent = Math.max(...anatomy.parts.filter(part => part.elasticWall || ['cervix', 'uterus'].includes(part.id))
            .map(part => Math.max(0, -pelvicSurfaceGap(part, state, profile))));
          assert.ok(Math.abs(independent - state.residual) < 1e-9);
        }
        assert.throws(() => experiment.step(0.03), /rejected/);
        assert.equal(experiment.metrics.completedStates, index);
        return;
      }
    }
    assert.equal(experiment.metrics.completedStates, 48);
  } finally { experiment.dispose(); }
});
