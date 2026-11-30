import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { loadContactAnatomy } from 'file:///E:/coding/nswt/app/contact-anatomy.ts';
import { solveContactTimeline } from 'file:///E:/coding/nswt/app/contact-mechanics.ts';
import { DEFAULT_CONTACT_SETTINGS } from 'file:///E:/coding/nswt/app/contact-types.ts';
import { parseMolds } from 'file:///E:/coding/nswt/app/pelvic-mold.ts';
import { createMoldCatalog } from 'file:///E:/coding/nswt/app/pelvic-mold-catalog.ts';

globalThis.fetch = async url => new Response(await readFile(`E:/coding/nswt/public${url}`));
const anatomy = await loadContactAnatomy('uterus', new AbortController().signal);
const buffer = await readFile('E:/coding/nswt/public/models/pelvic-molds.glb');
const catalog = createMoldCatalog(await parseMolds(Uint8Array.from(buffer).buffer));
const label = process.argv[2] ?? 'baseline', family = process.argv[3] ?? 'original';
const mold = catalog[family]().get('M');
const start = performance.now();
const timeline = solveContactTimeline(anatomy, mold, DEFAULT_CONTACT_SETTINGS, 'prescribed');
const elapsedMs = performance.now() - start;
const hash = createHash('sha256');
const metrics = timeline.frames.map(frame => {
  for (const values of [frame.pose, frame.field, frame.channelCenters, frame.contactOutline, ...frame.surfacePoints.values()]) hash.update(new Uint8Array(values.buffer, values.byteOffset, values.byteLength));
  return { advance: frame.advance, inside: frame.inside, force: frame.force, elasticEnergy: frame.elasticEnergy, strain: frame.strain, residual: frame.residual, limit: frame.limit, blocked: frame.blocked };
});
const result = { label, family, elapsedMs, maxAdvance: timeline.maxAdvance, peakFrame: timeline.peakFrame, hash: hash.digest('hex'), metrics };
const folder = 'C:/Users/Administrator/AppData/Local/Temp/opencode/contact-performance';
await mkdir(folder, { recursive: true });
await writeFile(`${folder}/${label}-${family}.json`, JSON.stringify(result, null, 2));
console.log(JSON.stringify({ label, family, elapsedMs, maxAdvance: result.maxAdvance, hash: result.hash }));
