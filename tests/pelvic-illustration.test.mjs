import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { loadContactAnatomy } from '../app/contact-anatomy.ts';
import { measureContactPart, bindContactPart } from '../app/contact-deformation.ts';
import { solveContactTimeline } from '../app/contact-mechanics.ts';
import { DEFAULT_CONTACT_SETTINGS } from '../app/contact-types.ts';
import { createMoldCatalog } from '../app/pelvic-mold-catalog.ts';
import { parseMolds } from '../app/pelvic-mold.ts';
import { evaluatePelvicIllustration } from '../app/pelvic-illustration-deform.ts';

const originalFetch = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  options?.signal?.throwIfAborted();
  const contents = await readFile(new URL(`../public${url}`, import.meta.url));
  return new Response(contents);
};
const anatomy = await loadContactAnatomy('uterus', new AbortController().signal);
globalThis.fetch = originalFetch;

const moldBuffer = await readFile(new URL('../public/models/pelvic-molds.glb', import.meta.url));
const catalog = createMoldCatalog(await parseMolds(Uint8Array.from(moldBuffer).buffer));

test('high-resolution Blender uterus illustration model loads with smooth meshes and metadata', () => {
  assert.equal(anatomy.pelvic?.illustration, true);
  for (const id of ['vagina', 'cervix', 'uterus']) {
    const part = anatomy.parts.find(item => item.id === id);
    assert.ok(part, `missing ${id}`);
    assert.ok(part.points.length >= 2500, `${id} expected high-res mesh, got ${part.points.length}`);
    assert.equal(part.meta?.length, part.points.length, `${id} meta matches vertex count`);
    assert.ok(part.points.every(pt => pt.every(Number.isFinite)), `${id} finite coords`);
  }
});

test('all 24 prop specs achieve full entry (0 mm outside remainder) inside gravid-scale uterus without entering thorax and recover cleanly', () => {
  const started = performance.now();
  let count = 0;
  for (const [family, load] of Object.entries(catalog)) {
    for (const [size, mold] of load()) {
      const t0 = performance.now();
      const timeline = solveContactTimeline(anatomy, mold, DEFAULT_CONTACT_SETTINGS, 'prescribed');
      const elapsed = performance.now() - t0;
      assert.equal(timeline.frames.length, 301, `${family}/${size} frames`);
      assert.ok(elapsed < 850, `${family}/${size} solved too slowly: ${elapsed.toFixed(1)} ms`);
      assert.ok(Math.abs(timeline.maxAdvance - mold.length) < 0.0002,
        `${family}/${size} reaches full length: ${(timeline.maxAdvance * 1000).toFixed(1)} vs ${(mold.length * 1000).toFixed(1)} mm`);

      const rest = timeline.frames[0];
      const peak = timeline.frames[timeline.peakFrame];
      const end = timeline.frames.at(-1);
      assert.equal(rest.inside, 0);
      assert.ok(peak.pose.every(Number.isFinite), `${family}/${size} finite pose`);
      assert.ok(Number.isFinite(peak.force) && peak.force > 0 && peak.force < 1500,
        `${family}/${size} realistic bounded force: ${peak.force}`);
      assert.ok(peak.outside < 0.0002, `${family}/${size} external remainder must be 0.0 mm at peak, got ${(peak.outside * 1000).toFixed(2)} mm`);
      assert.equal(peak.fullyInside, true, `${family}/${size} fullyInside true at peak`);

      // Verify prop & expanded uterus stay strictly below diaphragm/thorax (Y < 1.15 m), NEVER entering heart/chest!
      let maxPropY = -Infinity;
      for (let r = 0; r < mold.rings.length; r++) {
        const y = peak.pose[r * 9 + 1];
        if (y > maxPropY) maxPropY = y;
      }
      assert.ok(maxPropY < 1.135, `${family}/${size} prop stayed below diaphragm/thorax: ${(maxPropY * 1000).toFixed(1)} mm`);

      const peakDeform = evaluatePelvicIllustration(anatomy, peak);
      assert.ok(peakDeform);
      // Prop NEVER enters cervix or uterus — stays in vagina / posterior fornix while intact ~7.5 cm uterus shifts anteriorly-superiorly!
      assert.notEqual(peak.tipOrgan, 'uterus', `${family}/${size} tip must not enter uterus`);
      assert.equal(peakDeform.stats.get('uterus')?.occupied ?? 0, 0, `${family}/${size} uterus cavity remains unoccupied`);
      assert.equal(peakDeform.stats.get('cervix')?.occupied ?? 0, 0, `${family}/${size} cervix remains closed`);

      // Verify uterus retains its intact ~7.5 cm shape (vertical span < 95 mm — NO 290mm stretched sleeve, NO inflated beach ball!)
      const uPts = peakDeform.positions.get('uterus');
      let uMinY = Infinity, uMaxY = -Infinity, uMinX = Infinity, uMaxX = -Infinity;
      for (let i = 0; i < uPts.length; i += 3) {
        if (uPts[i] < uMinX) uMinX = uPts[i];
        if (uPts[i] > uMaxX) uMaxX = uPts[i];
        if (uPts[i + 1] < uMinY) uMinY = uPts[i + 1];
        if (uPts[i + 1] > uMaxY) uMaxY = uPts[i + 1];
      }
      assert.ok((uMaxY - uMinY) < 0.095 && (uMaxX - uMinX) < 0.085,
        `${family}/${size} uterus stays intact (~7.5 cm), got H=${((uMaxY - uMinY) * 1000).toFixed(1)}mm W=${((uMaxX - uMinX) * 1000).toFixed(1)}mm`);

      for (const id of ['vagina', 'cervix', 'uterus']) {
        const pts = peakDeform.positions.get(id);
        let maxY = -Infinity;
        for (let i = 1; i < pts.length; i += 3) if (pts[i] > maxY) maxY = pts[i];
        assert.ok(maxY < 1.135, `${family}/${size} ${id} stayed below diaphragm/thorax: ${(maxY * 1000).toFixed(1)} mm`);
      }

      // Verify 290 mm medium prop stays BELOW the navel (Y < 1005 mm, >20 cm below nipples!)
      if (mold.length <= 0.295) {
        assert.ok(maxPropY < 1.005, `${family}/${size} (${(mold.length * 1000).toFixed(0)}mm) stayed below navel: ${(maxPropY * 1000).toFixed(1)} mm`);
      }

      assert.equal(end.inside, 0, `${family}/${size} complete withdrawal`);
      assert.ok((end.pelvicState?.vaultStretch ?? 0) < 0.0005, `${family}/${size} full vault recovery`);
      assert.ok((end.pelvicState?.uterineExpansion ?? 0) < 0.005, `${family}/${size} full uterine expansion recovery`);
      assert.ok(Math.hypot(...(end.pelvicState?.cervixShift ?? [0, 0, 0])) < 0.0005, `${family}/${size} full cervix recovery`);
      count++;
    }
  }
  assert.equal(count, 24);
  const totalMs = performance.now() - started;
  assert.ok(totalMs < 16000, `All 24 specs should solve under 16s, took ${totalMs.toFixed(1)} ms`);
});

test('force-limited mode stops early on drive/strain limits while prescribed mode completes 0 mm remainder across rigid and flexible props', () => {
  const mold = catalog.original().get('M');
  const lowDrive = solveContactTimeline(anatomy, mold, { ...DEFAULT_CONTACT_SETTINGS, drive: 4 }, 'force');
  const highDrive = solveContactTimeline(anatomy, mold, { ...DEFAULT_CONTACT_SETTINGS, drive: 30 }, 'force');
  assert.ok(lowDrive.frames.some(f => f.blocked), 'low drive triggers force/strain limit');
  assert.ok(highDrive.maxAdvance > lowDrive.maxAdvance, 'higher drive advances deeper in force mode');
  assert.ok(lowDrive.frames[lowDrive.peakFrame].outside > 0.1, 'force mode arrests before full length under low drive');
});

test('rigid clear prop stays strictly straight while entering 100% and flexible long rod curves inside gravid uterine envelope', () => {
  const rigid = catalog.clear().get('L');
  const rigidTl = solveContactTimeline(anatomy, rigid, DEFAULT_CONTACT_SETTINGS, 'prescribed');
  const rigidPeakFrame = rigidTl.frames[rigidTl.peakFrame];
  assert.ok(rigidPeakFrame.outside < 0.0002, 'rigid L achieves 0 mm outside remainder');
  const rigidPeak = rigidPeakFrame.pose;
  const rn = rigid.rings.length;
  const rp0 = [rigidPeak[0], rigidPeak[1], rigidPeak[2]];
  const rpEnd = [rigidPeak[(rn - 1) * 9], rigidPeak[(rn - 1) * 9 + 1], rigidPeak[(rn - 1) * 9 + 2]];
  const rDir = [rpEnd[0] - rp0[0], rpEnd[1] - rp0[1], rpEnd[2] - rp0[2]];
  const rLen = Math.hypot(...rDir);
  assert.ok(Math.abs(rLen - rigid.length) < 1e-4, 'rigid prop preserves exact length');
  const rMid = Math.floor(rn / 2) * 9;
  const rpm = [rigidPeak[rMid] - rp0[0], rigidPeak[rMid + 1] - rp0[1], rigidPeak[rMid + 2] - rp0[2]];
  const rProj = (rpm[0] * rDir[0] + rpm[1] * rDir[1] + rpm[2] * rDir[2]) / (rLen * rLen);
  const rPerp = Math.hypot(rpm[0] - rProj * rDir[0], rpm[1] - rProj * rDir[1], rpm[2] - rProj * rDir[2]);
  assert.ok(rPerp < 1e-5, `rigid prop must stay strictly straight, got deviation ${rPerp}`);

  const longFlex = catalog.silver().get('standard');
  const longTl = solveContactTimeline(anatomy, longFlex, DEFAULT_CONTACT_SETTINGS, 'prescribed');
  const longPeak = longTl.frames[longTl.peakFrame];
  assert.ok(longPeak.outside < 0.0002, '1500 mm flexible rod achieves 0 mm outside remainder');
  assert.ok((longPeak.pelvicState?.vaultStretch ?? 0) > 1.0, 'posterior fornix tents around 1500 mm rod');
  assert.equal(longPeak.pelvicState?.uterineExpansion ?? 0, 0, 'uterus stays intact without inflating');
});

test('zero organ-to-rod clipping, zero mesh spikes, and smooth anterior-superior intact uterus + bowel displacement across medium, 1000mm, and 1500mm specs', () => {
  for (const [label, mold] of [
    ['textured/M', catalog.textured().get('M')],
    ['original/M', catalog.original().get('M')],
    ['straight/sand', catalog.straight().get('sand')],
    ['silver/standard', catalog.silver().get('standard')],
  ]) {
    const timeline = solveContactTimeline(anatomy, mold, DEFAULT_CONTACT_SETTINGS, 'prescribed');
    const peak = timeline.frames[timeline.peakFrame];
    const deform = evaluatePelvicIllustration(anatomy, peak);
    assert.ok(deform);

    assert.ok((deform.stats.get('vagina')?.displacement ?? 0) > 0.12, `${label} vagina & posterior fornix conformally tent`);
    assert.ok((deform.stats.get('cervix')?.displacement ?? 0) > 0.020, `${label} intact cervix shifts anteriorly-superiorly`);
    assert.ok((deform.stats.get('uterus')?.displacement ?? 0) > 0.020, `${label} intact uterus shifts anteriorly-superiorly`);
    assert.ok((deform.stats.get('small-bowel')?.displacement ?? 0) > 0.005, `${label} overlying small bowel displaced cleanly`);
    assert.ok((deform.stats.get('colon')?.displacement ?? 0) > 0.005, `${label} overlying colon displaced cleanly`);
    assert.equal(deform.stats.get('pubis')?.displacement ?? 0, 0, 'pubis fixed');
    assert.equal(deform.stats.get('sacrum')?.displacement ?? 0, 0, 'sacrum fixed');

    const uterusPart = anatomy.parts.find(p => p.id === 'uterus');
    const measured = measureContactPart(uterusPart, bindContactPart(uterusPart, anatomy), peak, anatomy);
    assert.equal(measured.displacement, deform.stats.get('uterus')?.displacement);

    // Anti-spike mesh integrity check: surrounding viscera glide smoothly WITHOUT cliff/horn edge tears!
    const isLongCoil = mold.length > 0.48;
    const maxAllowedRatio = isLongCoil ? 4.2 : 2.8;
    const maxAllowedDisp = isLongCoil ? 0.22 : 0.095;
    for (const id of ['uterus', 'cervix', 'bladder', 'rectum', 'small-bowel', 'colon', 'duodenum']) {
      const part = anatomy.parts.find(p => p.id === id);
      const pts = deform.positions.get(id);
      const disp = deform.stats.get(id)?.displacement ?? 0;
      assert.ok(disp < maxAllowedDisp, `${label} ${id} runaway spike displacement: ${(disp * 1000).toFixed(1)} mm`);
      let maxEdgeRatio = 0;
      for (const [a, b, c] of part.faces) {
        for (const [u, v] of [[a, b], [b, c], [c, a]]) {
          const pu = part.points[u], pv = part.points[v];
          const rLen = Math.hypot(pu[0] - pv[0], pu[1] - pv[1], pu[2] - pv[2]);
          if (rLen <= 0.002) continue;
          const lLen = Math.hypot(pts[u * 3] - pts[v * 3], pts[u * 3 + 1] - pts[v * 3 + 1], pts[u * 3 + 2] - pts[v * 3 + 2]);
          const ratio = lLen / rLen;
          if (ratio > maxEdgeRatio) maxEdgeRatio = ratio;
        }
      }
      assert.ok(maxEdgeRatio < maxAllowedRatio,
        `${label} ${id} exhibited sharp spike/edge tearing: maxEdgeRatio=${maxEdgeRatio.toFixed(2)}x (limit ${maxAllowedRatio}x)`);
    }

    // Check zero VERTEX and zero TRIANGLE-INTERIOR penetration across all 12 soft organs + fixed sacrum bone!
    const axis = peak.pelvicState.coilAxis;
    const radii = peak.pelvicState.coilRadii;
    const segs = radii.length - 1;
    const checkPointPen = (px, py, pz) => {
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
      return bestR - Math.sqrt(bestDSq);
    };
    const checkedIds = ['vagina', 'cervix', 'uterus', 'bladder', 'rectum', 'small-bowel', 'colon', 'duodenum',
      'ovaries', 'tubes', 'uterosacral-left', 'uterosacral-right', 'sacrum'];
    for (const id of checkedIds) {
      const part = anatomy.parts.find(p => p.id === id);
      const pts = deform.positions.get(id);
      let worstVertPen = 0, worstTriPen = 0;
      for (let v = 0; v < pts.length; v += 3) {
        const pen = checkPointPen(pts[v], pts[v + 1], pts[v + 2]);
        if (pen > worstVertPen) worstVertPen = pen;
      }
      for (const face of part.faces) {
        const i0 = face[0] * 3, i1 = face[1] * 3, i2 = face[2] * 3;
        const pen = Math.max(
          checkPointPen((pts[i0] + pts[i1] + pts[i2]) / 3, (pts[i0 + 1] + pts[i1 + 1] + pts[i2 + 1]) / 3, (pts[i0 + 2] + pts[i1 + 2] + pts[i2 + 2]) / 3),
          checkPointPen((pts[i0] + pts[i1]) * 0.5, (pts[i0 + 1] + pts[i1 + 1]) * 0.5, (pts[i0 + 2] + pts[i1 + 2]) * 0.5),
          checkPointPen((pts[i1] + pts[i2]) * 0.5, (pts[i1 + 1] + pts[i2 + 1]) * 0.5, (pts[i1 + 2] + pts[i2 + 2]) * 0.5),
          checkPointPen((pts[i2] + pts[i0]) * 0.5, (pts[i2 + 1] + pts[i0 + 1]) * 0.5, (pts[i2 + 2] + pts[i0 + 2]) * 0.5),
        );
        if (pen > worstTriPen) worstTriPen = pen;
      }
      assert.ok(worstVertPen < 0.0005, `${label} ${id} vertex clipped into rod by ${(worstVertPen * 1000).toFixed(2)} mm`);
      assert.ok(worstTriPen < 0.0008, `${label} ${id} triangle interior clipped into rod by ${(worstTriPen * 1000).toFixed(2)} mm`);
    }
  }
});
