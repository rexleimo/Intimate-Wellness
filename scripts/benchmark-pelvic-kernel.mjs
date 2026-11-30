import { readFile, writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { createHash } from 'node:crypto';
import { loadContactAnatomy } from '../app/contact-anatomy.ts';
import { parseMolds } from '../app/pelvic-mold.ts';
import { createMoldCatalog } from '../app/pelvic-mold-catalog.ts';
import { DEFAULT_CONTACT_SETTINGS } from '../app/contact-types.ts';
import { entranceDirection } from '../app/contact-profile.ts';
import { unit, sub, mul, dot, smooth } from '../app/contact-math.ts';
import { createPelvicSurfaceCheck } from '../app/pelvic-wasm-surface-query.ts';
import { pelvicSurfaceGap } from '../tests/helpers/pelvic-surface-gap.mjs';

const { values } = parseArgs({ options: { family: { type: 'string', default: 'original' }, size: { type: 'string', default: 'M' },
  frames: { type: 'string', default: '301' }, output: { type: 'string' }, checkpoint: { type: 'string' },
  'checkpoint-frame': { type: 'string', default: '80' }, resume: { type: 'string' }, request: { type: 'string' }, 'model-output': { type: 'string' }, 'log-every': {type:'string',default:'20'} } });
const app = new URL('../app/', import.meta.url), moduleSource = await readFile(new URL('pelvic-contact-solver.ts', app), 'utf8');
const hook = '  let stationary:';
if (!moduleSource.includes(hook)) throw new Error('Reference model instrumentation site changed');
const source = moduleSource.replace(hook, `  globalThis.__kernelModel({system,rod,rows,wallSamples,capSamples,apical,measure:()=>({referenceStrainRatio:strainRatio(),referenceRodResidual:rodLengthResidual(),referenceVolume:system.minimumVolumeRatio()}),preview:()=>({pose:packPose(),surfacePoints:surfaces(rest.map((_p,node)=>system.point(node)))})});\n${hook}`)
  .replaceAll("from './", `from '${app.href}`);
const folder = await mkdtemp(join(process.env.TEMP ?? tmpdir(), 'nswt-kernel-model-'));
await writeFile(join(folder, 'model.ts'), source);
const { createPelvicContactSolver } = await import(pathToFileURL(join(folder, 'model.ts')).href);
const originalFetch = globalThis.fetch;
let anatomy;
try {
  globalThis.fetch = async url => new Response(await readFile(new URL(`../public${url}`, import.meta.url)));
  anatomy = await loadContactAnatomy('uterus', new AbortController().signal);
} finally { globalThis.fetch = originalFetch; }
const glb = await readFile(new URL('../public/models/pelvic-molds.glb', import.meta.url));
const profile = createMoldCatalog(await parseMolds(Uint8Array.from(glb).buffer))[values.family]().get(values.size);
let model;
globalThis.__kernelModel = value => model = value;
createPelvicContactSolver(anatomy, profile, DEFAULT_CONTACT_SETTINGS, 'prescribed');
delete globalThis.__kernelModel;
const { system, rod, rows, wallSamples, capSamples, apical } = model;
console.log(JSON.stringify({particles:system.inverseMass.length,edges:system.edges.length,bends:system.bends.length,volumes:system.volumes.length,limits:system.lengthLimits.length,couplings:system.couplings.length,wallSamples:wallSamples.length,embeddedSamples:apical.contact.samples.length}));
const entry = anatomy.stations[0], direction = entranceDirection(anatomy.stations, 0), normal = unit(sub(entry.normal, mul(direction, dot(entry.normal, direction))));
const binary = [1, system.inverseMass.length, rod[0], rod.length, rows.length, 12, Number(!!profile.rigid),
  ...entry.point, ...entry.tangent, ...direction, ...normal, profile.length, DEFAULT_CONTACT_SETTINGS.friction,
  ...system.positions, ...system.inverseMass, system.edges.length];
for (const e of system.edges) binary.push(e.a, e.b, e.rest, e.compliance, Number(e.tensionOnly));
binary.push(system.bends.length); for (const b of system.bends) binary.push(b.a, b.b, b.c, ...b.rest, b.compliance);
binary.push(system.volumes.length); for (const v of system.volumes) binary.push(...v.nodes, v.rest, v.compliance);
binary.push(system.lengthLimits.length); for (const l of system.lengthLimits) binary.push(l.a, l.b, l.maximum);
binary.push(system.couplings.length); for (const c of system.couplings) binary.push(c.node, c.supports.length, ...c.supports, ...c.weights, ...c.rest, ...c.compliance);
const wallCount = rows.length * 12, capSamplesVisible = [], capEdges = new Set();
const capVertex = index => index >= wallCount * 2 ? { node: wallCount, outer: index > wallCount * 2 } : { node: index % wallCount, outer: index >= wallCount };
for (const center of [wallCount * 2, wallCount * 2 + 1]) capSamplesVisible.push({ vertices: [{ ...capVertex(center), weight: 1 }] });
for (const face of anatomy.parts.find(part => part.elasticWall).faces.filter(face => face.some(index => index >= wallCount * 2))) {
  capSamplesVisible.push({ vertices: face.map(index => ({ ...capVertex(index), weight: 1 / 3 })) });
  for (let side = 0; side < 3; side++) {
    const a = Math.min(face[side], face[(side + 1) % 3]), b = Math.max(face[side], face[(side + 1) % 3]), key = `${a}/${b}`;
    if (!capEdges.has(key)) { capEdges.add(key); capSamplesVisible.push({ vertices: [a, b].map(index => ({ ...capVertex(index), weight: 0.5 })) }); }
  }
}
const allWallSamples = [...wallSamples, ...capSamplesVisible];
binary.push(allWallSamples.length); for (const s of allWallSamples) { binary.push(s.vertices.length); for (const v of s.vertices) binary.push(v.node, Number(v.outer), v.weight); }
binary.push(apical.contact.samples.length); for (const s of apical.contact.samples) binary.push(s.nodes.length, ...s.rest, ...s.nodes, ...s.weights);
binary.push(profile.rings.length); for (const r of profile.rings) binary.push(r.height, r.radius);
binary.push(capSamples.length); for (const s of capSamples) binary.push((s.segment + s.weight) * profile.length / (rod.length - 1), s.radius);
binary.push(...rows.map(row => row.thickness));
const bytes = await readFile(new URL('../simulation/pelvic-contact/target/wasm32-unknown-unknown/release/pelvic_contact.wasm', import.meta.url));
const wasmDigest = createHash('sha256').update(bytes).digest('hex');
const { instance } = await WebAssembly.instantiate(bytes), wasm = instance.exports;
const modelData = Float64Array.from(binary), inputDigest = createHash('sha256').update(new Uint8Array(modelData.buffer)).digest('hex');
if (values['model-output']) await writeFile(values['model-output'], new Uint8Array(modelData.buffer));
const input = wasm.allocate(binary.length); new Float64Array(wasm.memory.buffer, input, binary.length).set(modelData);
const handle = wasm.create(input, binary.length); if (!handle) throw new Error('Rust model rejected reference data');
const check = createPelvicSurfaceCheck(anatomy, profile), started = performance.now();
let withdrawalFrom = profile.length + 0.008, peak = 0, last, failed, completed = 0, kernelMilliseconds = 0, maximumGap = 0;
let startFrame = 0;
if (values.resume) {
  const saved = JSON.parse(await readFile(values.resume, 'utf8'));
  if (saved.inputDigest !== inputDigest) throw new Error('Checkpoint belongs to a different physical model');
  const state = Buffer.from(saved.state, 'base64'), length = state.byteLength / 8, ptr = wasm.allocate(length);
  new Uint8Array(wasm.memory.buffer, ptr, state.byteLength).set(state);
  const restored = wasm.restore_state(handle, ptr, length); wasm.free_buffer(ptr, length);
  if (!restored) throw new Error('Kernel rejected checkpoint');
  startFrame = saved.index + 1; withdrawalFrom = saved.withdrawalFrom; peak = saved.peak;
}
try {
  for (let index = startFrame; index < Number(values.frames); index++) {
    const current = new Float64Array(wasm.memory.buffer, wasm.output(handle), 16)[0];
    const requested = values.request ? current + Number(values.request) : index <= 190 ? -0.018 + (profile.length + 0.026) * smooth((index - 20) / 140) : withdrawalFrom + (-0.018 - withdrawalFrom) * smooth((index - 190) / 50);
    const before = performance.now(), accepted = wasm.step(handle, requested, 1 / 48), frameMilliseconds=performance.now()-before; kernelMilliseconds += frameMilliseconds;
    const out = Array.from(new Float64Array(wasm.memory.buffer, wasm.output(handle), 16));
    const positions = new Float64Array(wasm.memory.buffer, wasm.positions(handle), system.positions.length);
    for (let at = 0; at < positions.length; at++) system.positions[at] = positions[at];
    const state = model.preview(), gap = check(state.pose, state.surfacePoints), measured = model.measure();
    last = { index, requested, advance: out[0], limit: out[2], residual: out[3], rodResidual: out[4], strainRatio: out[5], volume: out[6],
      elapsed: out[7], iterations: out[8], visits: out[9], acceptedFraction: out[10], firstTrial:out.slice(11), contactResiduals:Array.from(new Float64Array(wasm.memory.buffer,wasm.diagnostics(handle),3)), frameMilliseconds, displayedResidual: gap.residual, worst: gap.worst, ...measured };
    maximumGap = Math.max(maximumGap, gap.residual);
    if (!accepted || out[2] === 2 || gap.residual > 0.0001 || measured.referenceStrainRatio > 1 || measured.referenceRodResidual > 0.001 || measured.referenceVolume <= 0) { failed = { ...last, exhaustive: Object.fromEntries(anatomy.parts.filter(p => p.elasticWall || ['cervix', 'uterus'].includes(p.id)).map(p => [p.id, pelvicSurfaceGap(p, state, profile)])) }; break; }
    completed++; peak = Math.max(peak, out[0]); if (index === 190) withdrawalFrom = out[0];
    if (values.checkpoint && index === Number(values['checkpoint-frame'])) {
      const length = wasm.state_size(handle), ptr = wasm.allocate(length); if (!wasm.save_state(handle, ptr, length)) throw new Error('Snapshot failed');
      const state = Buffer.from(new Uint8Array(wasm.memory.buffer, ptr, length * 8)).toString('base64'); wasm.free_buffer(ptr, length);
      await writeFile(values.checkpoint, JSON.stringify({ index, inputDigest, wasmDigest, peak, withdrawalFrom, state }));
    }
    if (index % Number(values['log-every']) === 0) console.log(JSON.stringify({ ...last, kernelMilliseconds }));
  }
  const report = { backend: 'custom-rust-wasm-experimental', wasmDigest, inputDigest, family: values.family, size: values.size, resumedFrom: values.resume,
    result: failed ? 'REJECTED' : values.resume ? 'RESUMED_SEGMENT_COMPLETED' : completed === 301 ? 'CYCLE_COMPLETED' : 'PREFIX_ONLY',
    completed, milliseconds: performance.now() - started, kernelMilliseconds, maximumGap, peak, last, failed };
  if (values.output) await writeFile(values.output, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report)); if (failed) process.exitCode = 1;
} finally { wasm.destroy(handle); }
