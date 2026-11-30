import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { ORGAN_STUDIES } from '../app/organ-study-catalog.ts';
import { resolveOrganGroups } from '../app/organ-study-anatomy.ts';
import { advanceOrganPhase, createOrganMotion, defaultOrganParameters, organMotion } from '../app/organ-study-motion.ts';
import { studyText } from '../app/pelvic-i18n.ts';

const atlas = JSON.parse(await readFile(new URL('../public/models/atlas-female.json', import.meta.url), 'utf8'));

test('all study groups resolve to real meshes and each part has one owner per module', () => {
  for (const config of Object.values(ORGAN_STUDIES)) {
    const resolved = resolveOrganGroups(atlas, config.groups);
    const owners = new Set();
    for (const { group, parts } of resolved) {
      assert.ok(parts.length, group.id);
      for (const part of parts) {
        assert.ok(!owners.has(part.id), `${config.id}: duplicate ${part.id}`);
        owners.add(part.id);
        assert.ok(part.vertexCount > 0 && part.indexCount > 0);
      }
    }
  }
  const uterus = resolveOrganGroups(atlas, ORGAN_STUDIES.uterus.groups);
  assert.ok(uterus.find(item => item.group.id === 'cervix').parts.some(part => part.name === 'Cervix'));
  const heart = resolveOrganGroups(atlas, ORGAN_STUDIES.heart.groups);
  assert.equal(heart.find(item => item.group.id === 'ra').parts[0].name, 'Right cardiac atrium');
  assert.equal(heart.find(item => item.group.id === 'lv').parts[0].name, 'Left ventricle');
});

test('missing anatomy cannot silently produce an empty organ study', () => {
  assert.throws(() => resolveOrganGroups({ ...atlas, parts: [], concepts: [] }, ORGAN_STUDIES.heart.groups), /Missing anatomy group/);
});

test('uterine loading holds, releases and increases cervical response with contact size', () => {
  const parameters = defaultOrganParameters('uterus');
  const rest = organMotion('uterus', 0, parameters);
  const hold = organMotion('uterus', 0.5, parameters);
  assert.equal(rest.load, 0);
  assert.equal(rest.stage, '静息');
  assert.equal(hold.stage, '受压停留');
  assert.equal(hold.load, parameters.amplitude);
  assert.ok(organMotion('uterus', 0.9, parameters).load < hold.load);
  assert.ok(organMotion('uterus', 0.5, { ...parameters, diameter: 24 }).cervix > hold.cervix);
  assert.ok(organMotion('uterus', 0.5, { ...parameters, angle: 30 }).cavity > hold.cavity);
  const simulate = createOrganMotion('uterus');
  simulate(0, parameters);
  assert.ok(simulate(0.5, parameters, 1 / 60).cervix < hold.cervix);
  for (let i = 0; i < 240; i++) simulate(0.5, parameters, 1 / 60);
  assert.ok(Math.abs(simulate(0.5, parameters, 1 / 60).cervix - hold.cervix) < 0.001);
  for (let i = 0; i < 240; i++) simulate(0, parameters, 1 / 60);
  assert.ok(Math.abs(simulate(0, parameters, 1 / 60).cervix) < 0.001);
});

test('breathing and heartbeat cycles are bounded, phase-correct and close at the seam', () => {
  for (const module of ['uterus', 'abdomen', 'heart']) {
    const parameters = defaultOrganParameters(module);
    assert.deepEqual(organMotion(module, 0, parameters), organMotion(module, 1, parameters));
    for (let i = 0; i <= 100; i++) {
      const frame = organMotion(module, i / 100, parameters);
      for (const key of ['load', 'cervix', 'cavity', 'breath', 'contraction']) assert.ok(frame[key] >= 0 && frame[key] <= 1);
    }
    const still = organMotion(module, 0.45, { ...parameters, amplitude: 0 });
    assert.equal(still.load + still.breath + still.contraction + still.cervix + still.cavity, 0);
  }
  assert.ok(organMotion('abdomen', 0.5, defaultOrganParameters('abdomen')).breath > 0.59);
  assert.equal(organMotion('abdomen', 0.5, defaultOrganParameters('abdomen')).stage, '吸气末');
  assert.equal(organMotion('abdomen', 0, defaultOrganParameters('abdomen')).stage, '呼气末');
  assert.equal(organMotion('heart', 0.4, defaultOrganParameters('heart')).stage, '心室收缩');
  assert.equal(organMotion('heart', 0.8, defaultOrganParameters('heart')).contraction, 0);
  assert.ok(Math.abs(advanceOrganPhase(0.5, 1, 60) - 0.5) < 1e-10);
  assert.equal(advanceOrganPhase(0.5, 0, 72), 0.5);
});

test('module titles, phase labels and all organ descriptions have English translations', () => {
  for (const config of Object.values(ORGAN_STUDIES)) {
    for (const phrase of [config.title, config.subtitle, ...config.stages.map(([label]) => label), ...config.groups.flatMap(group => [group.label, group.note])]) {
      assert.ok(!/[\u3400-\u9fff]/.test(studyText('en', phrase)), phrase);
      assert.equal(studyText('zh-CN', phrase), phrase);
    }
  }
});
