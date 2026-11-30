import { readFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { loadContactAnatomy } from '../../../../app/contact-anatomy.ts';
import { createContactSolver } from '../../../../app/contact-mechanics.ts';
import { DEFAULT_CONTACT_SETTINGS } from '../../../../app/contact-types.ts';
import { parseMolds } from '../../../../app/pelvic-mold.ts';
import { createMoldCatalog } from '../../../../app/pelvic-mold-catalog.ts';
import { pelvicRimRadiusLimit, PELVIC_SIDES } from '../../../../app/pelvic-wall-geometry.ts';
import { pelvicSurfaceGap } from '../../../../tests/helpers/pelvic-surface-gap.mjs';

const root = new URL('../../../../', import.meta.url);
const originalFetch = globalThis.fetch;
globalThis.fetch = async url => {
  const path = String(url).startsWith('/') ? `public${url}` : `public/${url}`;
  return new Response(await readFile(new URL(path, root)));
};
const anatomy = await loadContactAnatomy('uterus', new AbortController().signal);
globalThis.fetch = originalFetch;
const buffer = await readFile(new URL('public/models/pelvic-molds.glb', root));
const catalog = createMoldCatalog(await parseMolds(Uint8Array.from(buffer).buffer));
const family = process.argv[2] ?? 'clear';
const size = process.argv[3] ?? 'M';
const maximumDepth = Number(process.argv[4] ?? 0.09);
const mold = catalog[family]().get(size);
const solver = createContactSolver(anatomy, mold, DEFAULT_CONTACT_SETTINGS, 'prescribed');
const started = performance.now();
const maximumPerimeter = anatomy.pelvic.materialPerimeters[0] * (1 + anatomy.stations[0].strainLimit);
const summary = {
  family,
  size,
  length: mold.length,
  rigid: mold.rigid,
  routeLength: anatomy.length,
  materialPerimeter: anatomy.pelvic.materialPerimeter,
  entranceMaterialPerimeter: anatomy.pelvic.materialPerimeters[0],
  entranceRadiusLimit: pelvicRimRadiusLimit(maximumPerimeter, PELVIC_SIDES),
  maximumRadius: Math.max(...mold.rings.map(ring => ring.radius)),
  frames: [],
};
let peak = -Infinity;
for (let depth = -0.018, index = 0; depth <= maximumDepth + 1e-12; depth += 0.0005, index++) {
  const frame = solver.step(depth);
  peak = Math.max(peak, frame.advance);
  const row = {
    index,
    requested: depth,
    advance: frame.advance,
    inside: frame.inside,
    residual: frame.residual,
    strain: frame.strain,
    limit: frame.limit,
    blocked: frame.blocked,
    bulge: frame.bulge,
    vaultLoad: frame.vaultLoad,
    seconds: (performance.now() - started) / 1000,
  };
  if (index % 10 === 0 || frame.limit || Math.abs(frame.advance - depth) > 1e-7) {
    row.wallGap = pelvicSurfaceGap(anatomy.parts.find(part => part.id === 'vagina'), frame, mold);
    row.cervixGap = pelvicSurfaceGap(anatomy.parts.find(part => part.id === 'cervix'), frame, mold);
    row.uterusGap = pelvicSurfaceGap(anatomy.parts.find(part => part.id === 'uterus'), frame, mold);
  }
  summary.frames.push(row);
  if (index % 20 === 0 || frame.limit) console.log(JSON.stringify(row));
  if (frame.limit && Math.abs(frame.advance - depth) > 1e-7) {
    const hold = solver.step(depth);
    summary.firstBlocked = {
      index,
      frame: row,
      hold: { advance: hold.advance, residual: hold.residual, limit: hold.limit },
    };
    break;
  }
}
summary.peakAdvance = peak;
summary.seconds = (performance.now() - started) / 1000;
summary.limits = [...new Set(summary.frames.map(frame => frame.limit).filter(Boolean))];
summary.status = summary.firstBlocked ? 'FAIL' : 'PASS';
console.log('SUMMARY ' + JSON.stringify(summary));
