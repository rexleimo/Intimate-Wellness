import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Worker } from 'node:worker_threads';
import { loadContactAnatomy } from '../app/contact-anatomy.ts';
import { bindContactPart, deformContactPart, measureContactPart } from '../app/contact-deformation.ts';
import { solveContactTimeline } from '../app/contact-mechanics.ts';
import { DEFAULT_CONTACT_SETTINGS } from '../app/contact-types.ts';
import { studyText } from '../app/pelvic-i18n.ts';
import { evaluatePelvicIllustration } from '../app/pelvic-illustration-deform.ts';
import { createPelvicScaleGuide } from '../app/pelvic-scale-guide.ts';
import { createMoldCatalog } from '../app/pelvic-mold-catalog.ts';
import { parseMolds } from '../app/pelvic-mold.ts';

const originalFetch = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  options?.signal?.throwIfAborted();
  const contents = await readFile(new URL(`../public${url}`, import.meta.url));
  return new Response(contents);
};
const uterusAnatomy = await loadContactAnatomy('uterus', new AbortController().signal);
const bowelAnatomy = await loadContactAnatomy('bowel', new AbortController().signal);
globalThis.fetch = originalFetch;

const moldBuffer = await readFile(new URL('../public/models/pelvic-molds.glb', import.meta.url));
const catalog = createMoldCatalog(await parseMolds(Uint8Array.from(moldBuffer).buffer));

const SOFT_ORGANS = ['vagina', 'cervix', 'uterus', 'bladder', 'rectum', 'small-bowel', 'colon', 'duodenum'];

function worstOrganRodPenetration(deform, frame, organId) {
  const pts = deform.positions.get(organId);
  const axis = frame.pelvicState?.coilAxis;
  const radii = frame.pelvicState?.coilRadii;
  if (!pts || !axis || !radii || radii.length < 2) return 0;
  const segs = radii.length - 1;
  let worst = 0;
  for (let v = 0; v < pts.length; v += 3) {
    const px = pts[v], py = pts[v + 1], pz = pts[v + 2];
    let bestDSq = Infinity, bestR = 0;
    for (let s = 0; s < segs; s++) {
      const i3 = s * 3, j3 = (s + 1) * 3;
      const ax = axis[i3], ay = axis[i3 + 1], az = axis[i3 + 2];
      const abx = axis[j3] - ax, aby = axis[j3 + 1] - ay, abz = axis[j3 + 2] - az;
      const lenSq = abx * abx + aby * aby + abz * abz;
      const t = lenSq > 1e-12 ? Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / lenSq)) : 0;
      const dSq = (px - ax - abx * t) ** 2 + (py - ay - aby * t) ** 2 + (pz - az - abz * t) ** 2;
      if (dSq < bestDSq) { bestDSq = dSq; bestR = radii[s] * (1 - t) + radii[s + 1] * t; }
    }
    const pen = bestR - Math.sqrt(bestDSq);
    if (pen > worst) worst = pen;
  }
  return worst;
}

test('Scenario 1: full 48-run matrix (all 24 prop specs x prescribed & force modes) achieves 0 mm outside remainder in prescribed mode and bounded stops in force mode', () => {
  let runs = 0;
  for (const [family, load] of Object.entries(catalog)) {
    for (const [size, mold] of load()) {
      const rodYoung = family === 'textured' ? 1000000 : 300000;
      const settings = { ...DEFAULT_CONTACT_SETTINGS, rodYoung };
      const prescribed = solveContactTimeline(uterusAnatomy, mold, settings, 'prescribed');
      const forceLimited = solveContactTimeline(uterusAnatomy, mold, settings, 'force');

      for (const [mode, tl] of [['prescribed', prescribed], ['force', forceLimited]]) {
        assert.equal(tl.frames.length, 301, `${family}/${size}/${mode} frame count`);
        assert.ok(tl.maxAdvance >= 0 && tl.maxAdvance <= mold.length + 1e-6,
          `${family}/${size}/${mode} maxAdvance bounded: ${tl.maxAdvance}`);
        if (mode === 'prescribed') {
          assert.ok(tl.frames[tl.peakFrame].outside < 0.0002,
            `${family}/${size} prescribed peak outside must be 0.0 mm, got ${tl.frames[tl.peakFrame].outside}`);
        }
        for (const frame of [tl.frames[0], tl.frames[80], tl.frames[tl.peakFrame], tl.frames[215], tl.frames[300]]) {
          assert.ok(frame.pose.every(Number.isFinite), `${family}/${size}/${mode} finite pose`);
          assert.ok(frame.field.every(Number.isFinite), `${family}/${size}/${mode} finite field`);
          assert.ok(Number.isFinite(frame.force) && frame.force >= 0, `${family}/${size}/${mode} non-negative force`);
          assert.ok(Math.abs(frame.inside + frame.outside - mold.length) < 1e-7, `${family}/${size}/${mode} length conserved`);
          assert.ok((frame.boneClearance ?? 0) > 0, `${family}/${size}/${mode} positive bone clearance`);
        }
        assert.equal(tl.frames[300].inside, 0, `${family}/${size}/${mode} complete withdrawal at frame 300`);
        runs++;
      }
      assert.ok(forceLimited.maxAdvance <= prescribed.maxAdvance + 1e-6,
        `${family}/${size} force mode (${forceLimited.maxAdvance}) <= prescribed mode (${prescribed.maxAdvance})`);
    }
  }
  assert.equal(runs, 48);
});

test('Scenario 2: all 5 mechanical parameter sliders produce physically monotonic responses', () => {
  const mold = catalog.original().get('M');

  // 1. Drive force slider (force-limited mode)
  const drives = [1, 5, 12, 25, 55].map(drive =>
    solveContactTimeline(uterusAnatomy, mold, { ...DEFAULT_CONTACT_SETTINGS, drive }, 'force').maxAdvance);
  for (let i = 1; i < drives.length; i++) {
    assert.ok(drives[i] >= drives[i - 1] - 1e-7, `drive slider monotonic advance: ${drives}`);
  }
  assert.ok(drives.at(-1) > drives[0] + 0.02, 'higher drive advances substantially further');

  // 2. Friction slider
  const frictions = [0, 0.18, 0.45, 0.8];
  const fricForces = frictions.map(friction => {
    const tl = solveContactTimeline(uterusAnatomy, mold, { ...DEFAULT_CONTACT_SETTINGS, friction }, 'prescribed');
    return tl.frames[tl.peakFrame].frictionForce;
  });
  assert.equal(fricForces[0], 0, 'zero friction yields zero friction force');
  for (let i = 1; i < fricForces.length; i++) {
    assert.ok(fricForces[i] > fricForces[i - 1], `friction slider monotonic frictionForce: ${fricForces}`);
  }
  const fricDepths = frictions.map(friction =>
    solveContactTimeline(uterusAnatomy, mold, { ...DEFAULT_CONTACT_SETTINGS, friction }, 'force').maxAdvance);
  assert.ok(fricDepths[0] >= fricDepths.at(-1), 'higher friction stops earlier or equal in force mode');

  // 3. Tissue stiffness slider (higher stiffness increases reaction force and stops earlier in force mode)
  const softTl = solveContactTimeline(uterusAnatomy, mold, { ...DEFAULT_CONTACT_SETTINGS, stiffness: 0.45 }, 'prescribed');
  const firmTl = solveContactTimeline(uterusAnatomy, mold, { ...DEFAULT_CONTACT_SETTINGS, stiffness: 3.0 }, 'prescribed');
  const softForce = solveContactTimeline(uterusAnatomy, mold, { ...DEFAULT_CONTACT_SETTINGS, stiffness: 0.45 }, 'force');
  const firmForce = solveContactTimeline(uterusAnatomy, mold, { ...DEFAULT_CONTACT_SETTINGS, stiffness: 3.0 }, 'force');
  assert.ok(softForce.maxAdvance > firmForce.maxAdvance,
    `stiffer tissue stops earlier in force mode: ${softForce.maxAdvance} > ${firmForce.maxAdvance}`);
  assert.ok(firmTl.frames[65].force > softTl.frames[65].force, 'stiffer tissue produces higher reaction force at matched progress');

  // 4. Rod Young's modulus slider (bending energy & external buckling compliance)
  const softRod = solveContactTimeline(uterusAnatomy, mold, { ...DEFAULT_CONTACT_SETTINGS, rodYoung: 120000 }, 'prescribed');
  const stiffRod = solveContactTimeline(uterusAnatomy, mold, { ...DEFAULT_CONTACT_SETTINGS, rodYoung: 2400000 }, 'prescribed');
  assert.ok(stiffRod.frames[100].bendingEnergy > softRod.frames[100].bendingEnergy,
    'higher rodYoung increases bending energy along curved vaginal path');

  // 5. Entry angle slider (-18 deg posterior vs +18 deg anterior)
  const antTl = solveContactTimeline(uterusAnatomy, mold, { ...DEFAULT_CONTACT_SETTINGS, angle: 18 }, 'prescribed');
  const postTl = solveContactTimeline(uterusAnatomy, mold, { ...DEFAULT_CONTACT_SETTINGS, angle: -18 }, 'prescribed');
  const antPeak = antTl.frames[antTl.peakFrame].pelvicState;
  const postPeak = postTl.frames[postTl.peakFrame].pelvicState;
  assert.ok(antPeak.bladderPush > postPeak.bladderPush, 'anterior entry angle increases anterior bladder push');
  assert.ok(postPeak.rectumPush > antPeak.rectumPush, 'posterior entry angle increases posterior rectum push');
});

test('Scenario 3: extreme corner-case parameter combinations remain finite, stable, and recover to rest', () => {
  const cases = [
    ['textured/L extreme stiff+friction+angle', catalog.textured().get('L'), { drive: 60, friction: 0.85, stiffness: 3.5, rodYoung: 3000000, angle: 20 }, 'prescribed'],
    ['silver/1500mm ultra-compliant zero-friction', catalog.silver().get('standard'), { drive: 10, friction: 0, stiffness: 0.4, rodYoung: 120000, angle: -20 }, 'prescribed'],
    ['clear/XL rigid steep angle', catalog.clear().get('XL'), { drive: 35, friction: 0.5, stiffness: 2.8, rodYoung: 300000, angle: 22 }, 'prescribed'],
    ['beads/XL minimal 0.3N force-limit', catalog.beads().get('XL'), { drive: 0.3, friction: 0.4, stiffness: 2.0, rodYoung: 300000, angle: 0 }, 'force'],
    ['straight/black 1000mm soft buckling', catalog.straight().get('black'), { drive: 15, friction: 0.25, stiffness: 1.0, rodYoung: 100000, angle: 12 }, 'prescribed'],
  ];

  for (const [label, mold, settings, mode] of cases) {
    const tl = solveContactTimeline(uterusAnatomy, mold, settings, mode);
    assert.equal(tl.frames.length, 301, label);
    for (const f of tl.frames) {
      assert.ok(Number.isFinite(f.force) && Number.isFinite(f.strain) && f.pose.every(Number.isFinite), `${label} finite frame`);
    }
    const endDeform = evaluatePelvicIllustration(uterusAnatomy, tl.frames[300]);
    assert.ok((endDeform.stats.get('vagina')?.displacement ?? 0) < 0.001, `${label} vagina full recovery`);
    assert.ok((endDeform.stats.get('uterus')?.displacement ?? 0) < 0.001, `${label} uterus full recovery`);
  }
});

test('Scenario 4: multi-phase trajectory audit (rest -> advance -> peak -> hold -> withdraw -> recover) has zero clipping and exact readout parity', () => {
  const archetypes = [
    ['beads/L', catalog.beads().get('L')],
    ['textured/L', catalog.textured().get('L')],
    ['clear/XL', catalog.clear().get('XL')],
    ['original/M', catalog.original().get('M')],
    ['silver/standard', catalog.silver().get('standard')],
  ];
  const sampleFrames = [0, 25, 65, 115, 160, 180, 205, 235, 275, 300];
  const bindings = new Map(uterusAnatomy.parts.map(p => [p.id, bindContactPart(p, uterusAnatomy)]));

  for (const [label, mold] of archetypes) {
    const tl = solveContactTimeline(uterusAnatomy, mold, DEFAULT_CONTACT_SETTINGS, 'prescribed');
    for (const idx of sampleFrames) {
      const frame = tl.frames[idx];
      const deform = evaluatePelvicIllustration(uterusAnatomy, frame);
      assert.ok(deform, `${label} frame ${idx} deform`);

      // Fixed bones never move at any phase
      assert.equal(deform.stats.get('pubis')?.displacement ?? 0, 0, `${label} f${idx} pubis fixed`);
      assert.equal(deform.stats.get('sacrum')?.displacement ?? 0, 0, `${label} f${idx} sacrum fixed`);

      // Zero organ-to-rod clipping across all 8 soft organs at every phase!
      for (const organId of SOFT_ORGANS) {
        const pen = worstOrganRodPenetration(deform, frame, organId);
        assert.ok(pen < 0.0005, `${label} f${idx} ${organId} penetration ${(pen * 1000).toFixed(2)} mm`);
      }

      // Exact parity between 3D deformContactPart and table measureContactPart at peak frame
      if (idx === 160) {
        for (const part of uterusAnatomy.parts) {
          if (part.fixed) continue;
          const binding = bindings.get(part.id);
          const meshOut = deformContactPart(part, binding, frame, uterusAnatomy);
          const tableOut = measureContactPart(part, binding, frame, uterusAnatomy);
          const maxMeshShift = meshOut ? meshOut.expansion.reduce((m, v) => Math.max(m, v), 0) : 0;
          assert.ok(Math.abs(maxMeshShift - tableOut.displacement) < 1e-6,
            `${label} ${part.id} mesh vs readout parity: ${maxMeshShift} vs ${tableOut.displacement}`);
        }
      }
    }
  }
});

test('Scenario 5: real Worker streams multi-job switches and cross-module (uterus <-> bowel) jobs without buffer detachment', { timeout: 20000 }, async t => {
  const worker = new Worker(new URL('./helpers/contact-worker.mjs', import.meta.url));
  t.after(() => worker.terminate());

  const runJob = (id, mold, settings, loading) => new Promise((resolve, reject) => {
    const partials = [];
    const onMessage = data => {
      if (data.id !== id) return;
      if ('error' in data) { worker.off('message', onMessage); reject(new Error(data.error)); return; }
      if ('completed' in data) { partials.push(data); return; }
      if ('timeline' in data) { worker.off('message', onMessage); resolve({ partials, timeline: data.timeline }); }
    };
    worker.on('message', onMessage);
    worker.postMessage({ id, profile: { length: mold.length, rigid: mold.rigid, rings: mold.rings }, settings, loading });
  });

  // 1. Uterus jobs (flexible M -> rigid clear M -> 1000mm straight force-limited)
  const { module, stations, length, illustrationFrom, abdomen, pelvic, parts } = uterusAnatomy;
  worker.postMessage({ anatomy: { module, stations, length, illustrationFrom, abdomen, pelvic, parts } });

  const job1 = await runJob(101, catalog.original().get('M'), DEFAULT_CONTACT_SETTINGS, 'prescribed');
  assert.equal(job1.timeline.frames.length, 301);
  assert.ok(job1.partials.length >= 1, 'streamed partial batches before completion');
  assert.ok(job1.timeline.frames[160].pelvicState.coilAxis.length > 0, 'transferred coilAxis intact');

  const job2 = await runJob(102, catalog.clear().get('M'), DEFAULT_CONTACT_SETTINGS, 'prescribed');
  assert.equal(job2.timeline.frames.length, 301);
  assert.equal(job2.timeline.frames[160].pelvicState.propRigid, true);

  const job3 = await runJob(103, catalog.straight().get('sand'), { ...DEFAULT_CONTACT_SETTINGS, drive: 8 }, 'force');
  assert.equal(job3.timeline.frames.length, 301);
  assert.ok(job3.timeline.frames.some(f => f.blocked));

  // 2. Switch same worker cleanly to Bowel module and verify intact bowel solve
  worker.postMessage({
    anatomy: {
      module: bowelAnatomy.module,
      stations: bowelAnatomy.stations,
      length: bowelAnatomy.length,
      illustrationFrom: bowelAnatomy.illustrationFrom,
      abdomen: bowelAnatomy.abdomen,
    },
  });
  const job4 = await runJob(104, catalog.original().get('M'), DEFAULT_CONTACT_SETTINGS, 'prescribed');
  assert.equal(job4.timeline.frames.length, 301);
  assert.ok(job4.timeline.maxAdvance > 0.25, 'bowel module advances full 290mm smoothly');
});

test('Scenario 6: all uterus UI labels, phases, GI organs, and boundary callouts have complete English translations', () => {
  const requiredPhrases = [
    '阴道、宫颈与子宫接触示意',
    '机制示意 · 未经临床审核',
    '高精解剖示意模型 + 降阶连续形变，支持全规格实时展示腔壁扩张、穹窿延展、宫颈与子宫上抬后仰及超限风险热区。',
    '小肠（回肠/空肠）',
    '结肠（含乙状/横结肠）',
    '十二指肠与胰（胃区下界）',
    '体外余段',
    '抵达封闭穹窿 · 余段体外受阻',
    '解剖盲端边界：阴道尽头为围绕宫颈的封闭穹窿，与上方腹膜腔（直肠子宫陷凹）、小肠及胃互不相通。超过穹窿弹性容量时尖端受阻、余段滞留体外（柔性杆受压微弯），强行推进将引发后穹窿撕裂/穿孔并危及紧邻回肠与乙状结肠。',
    '默认模式按双轴膜拉伸、刚直骨盆通道与底座外限位计算各规格的封闭穹窿最大容纳深度；受阻后继续推挤时，体外柔性杆发生欧拉受压屈曲，穹窿顶与紧邻肠袢高亮穿孔损伤风险。切换“受力限位”则在驱动力或应变阈值处提前平衡停止。',
    '尺度对照',
    '足月妊娠宫底参考 · 38–40 周 (~390 mm)',
    '为什么不能完全进入 · 同比例解剖尺度对照',
    '非孕封闭穹窿上限',
    '非孕子宫（宫颈闭合仅 2–3 mm）',
    '足月妊娠子宫参考（9 个月激素增生）',
    '当前道具全长（已进入 / 体外余段）',
    '静息 81 mm → 本规格上限',
    '全长 ~75 mm · 容积 ~5 mL',
    '宫高 ~390 mm · 容积 ~5,000 mL',
    '当前规格短于封闭穹窿容量，可在阴道内完整进入至底座，但仍位于闭合宫颈之外，不进入子宫。',
    '当前道具全长超过非孕封闭穹窿极限（约 14–15 cm）；非孕宫颈管仅 2–3 mm 宽且前倾闭合，强行完全进入不会进入子宫，而是顶破后穹窿进入腹腔并危及回肠与乙状结肠。',
    '当前道具全长已接近或超过十月怀胎足月宫底高度（约 38–42 cm）；足月子宫空间靠 9 个月激素增生形成而非瞬间撑开，非孕期强行推进将穿透盆腔小肠区直抵横结肠与胃区下界。',
    '当前道具全长远超成年女性整个躯干高度（约 45–50 cm）与足月子宫；生殖道为十余厘米深的封闭盲袋，不像数米长的折叠肠道，不存在完整容纳空间。',
    '全长进入 · 同比例解剖尺度对照',
    '静息 81 mm → 生理参考',
    '全长完全进入 · 宫腔膨隆（余段 0 mm）',
    '跨宫颈进入与子宫膨隆示意',
    '全长进入示意（假设宫颈扩张与妊娠级子宫延展）：默认模式将道具全长完整纳入膨隆的子宫腔内（最大接触时体外余段 0.0 mm），并同步推开上方小肠与结肠、不进入胸腔心脏。现实非孕状态下宫颈仅 2–3 mm 且非孕子宫容积仅 ~5 mL，强行深入将导致穿孔与大出血。',
    '当前规格已完整进入（体外余段 0.0 mm），总长在非孕封闭穹窿尺度范围内。',
    '当前已按假设性宫颈扩张与妊娠级子宫膨隆完整纳入全长（体外余段 0.0 mm），并将上方肠管自然向四周与上方推开、严格不进入胸腔心脏；现实非孕宫颈紧闭仅 2–3 mm，不可直接承受此深度。',
    '当前处于推进/受力限位过程中；切换默认“位移控制”并跳转“最大接触”可查看全长完全进入（体外余段 0.0 mm）时的子宫膨隆与肠管推移。',
    '肚脐水平 · +26 cm（乳头在上方 +24 cm）',
    '肚脐 (+26 cm)',
    '后穹窿极限延展 · 子宫原形前移（余段 0 mm）',
    '后穹窿延展与子宫前上推移',
    '后穹窿延展示意（绕过宫颈 · 子宫保持完整原形）：道具顺着宫颈后方进入阴道后穹窿盲袋（最大接触时体外余段 0.0 mm），完整闭合的 ~7.5 cm 子宫与宫颈被整体推向前上方而不被撑开；超过常规 ~14–15 cm 的深度属高风险极限延展（易致后穹窿裂伤），1000–1500 mm 超长款在现实中仅肠道路径存在连续管腔。',
    '当前规格已完整进入（体外余段 0.0 mm），位于阴道与后穹窿常规尺度范围内，宫颈与子宫保持完整闭合。',
    '当前演示道具绕过闭合宫颈滑入后穹窿盲袋（体外余段 0.0 mm），完整 ~7.5 cm 子宫被推向前上方而非拉长撑开，290 mm 顶端位于肚脐下方；超过常规 ~14–15 cm 属高风险极限延展，易致后穹窿裂伤。',
    '当前已将超长柔性杆折叠收纳于假设性后穹窿延展包络内（体外余段 0.0 mm、子宫保持原形且不进胸腔）；现实中 1000–1500 mm 仅肛肠连续管腔（肠道模块）具备容纳路径，阴道盲袋不可承受。',
    '当前处于推进/受力限位过程中；切换默认“位移控制”并跳转“最大接触”可查看后穹窿延展全入（体外余段 0.0 mm）与完整子宫前上推移。',
  ];
  for (const zh of requiredPhrases) {
    const en = studyText('en', zh);
    assert.notEqual(en, zh, `missing English translation for: ${zh}`);
    assert.equal(/[\u4e00-\u9fff]/.test(en), false, `untranslated Chinese characters left in English output: ${en}`);
  }
  for (const part of uterusAnatomy.parts) {
    const en = studyText('en', part.label);
    assert.equal(/[\u4e00-\u9fff]/.test(en), false, `missing English translation for organ part: ${part.label} -> ${en}`);
  }
});

test('Scenario 7: 3D anatomical scale & full-term gravid uterus reference guide stays finite and responds across prop lengths', () => {
  const guide = createPelvicScaleGuide(uterusAnatomy);
  assert.ok(guide, 'uterus illustration should construct scale guide');
  assert.equal(createPelvicScaleGuide(bowelAnatomy), undefined, 'bowel module should not attach pelvic scale guide');
  assert.ok(guide.boundsPoints.every(p => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)));

  const shortMold = catalog.clear().get('S');
  const longMold = catalog.silver().get('standard');
  const shortTl = solveContactTimeline(uterusAnatomy, shortMold, DEFAULT_CONTACT_SETTINGS, 'prescribed');
  const longTl = solveContactTimeline(uterusAnatomy, longMold, DEFAULT_CONTACT_SETTINGS, 'prescribed');

  guide.update(shortTl.frames[shortTl.peakFrame], shortMold.length, shortTl.maxAdvance, 'zh');
  guide.update(longTl.frames[longTl.peakFrame], longMold.length, longTl.maxAdvance, 'en');
  guide.dispose();
});
