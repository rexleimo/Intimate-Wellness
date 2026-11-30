import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { gunzipSync } from 'node:zlib';
import { loadContactAnatomy } from '../app/contact-anatomy.ts';
import { decodePelvicTimeline } from '../app/pelvic-timeline-file.ts';

const input = process.argv[2];
if (!input?.endsWith('.json')) throw new Error('Usage: audit-pelvic-trajectory.mjs <cycle-report.json> [frame ...]');
const report = JSON.parse(await readFile(input, 'utf8'));
if (!report.trajectory) throw new Error('Report has no saved trajectory');
// The saved points need exactly the topology that generated them; material edits are recorded separately.
for (const file of ['pelvic-authored-wall.ts', 'pelvic-authored-solid.ts', 'pelvic-display-surface.ts', 'pelvic-wall-geometry.ts']) {
  const actual = createHash('sha256').update(await readFile(`app/${file}`)).digest('hex');
  if (actual !== report.sourceHashes[file]) throw new Error(`Cannot audit changed trajectory topology: ${file}`);
}
const sourceMismatches = [];
for (const [file, expected] of Object.entries(report.sourceHashes)) {
  const actual = createHash('sha256').update(await readFile(`app/${file}`)).digest('hex');
  if (actual !== expected) sourceMismatches.push(file);
}
const packed = gunzipSync(await readFile(report.trajectory.file));
const timeline = decodePelvicTimeline(packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.byteLength));
const previousFetch = globalThis.fetch;
let anatomy;
try {
  globalThis.fetch = async url => new Response(await readFile(`public${url}`));
  anatomy = await loadContactAnatomy('uterus', new AbortController().signal);
} finally { globalThis.fetch = previousFetch; }
const indices = process.argv.length > 3 ? process.argv.slice(3).map(Number) : [0, timeline.frames.length - 1];
const frames = indices.map(index => {
  const frame = timeline.frames[index];
  if (!frame) throw new Error(`Trajectory has no frame ${index}`);
  return { index, advance: frame.advance, parts: anatomy.parts.filter(part => part.elasticWall || ['cervix', 'uterus'].includes(part.id)).map(part => {
    const positions = frame.surfacePoints?.get(part.id);
    if (positions && positions.length !== part.points.length * 3) throw new Error(`Invalid saved surface: ${part.id}`);
    return { id: part.id, faces: part.faces, points: positions ? part.points.map((_point, at) => Array.from(positions.subarray(at * 3, at * 3 + 3))) : part.points };
  }) };
});
const geometry = input.replace(/\.json$/, '-surfaces.json'), output = input.replace(/\.json$/, '-triangles.json');
await writeFile(geometry, JSON.stringify({ input, sourceMismatches, completeCycle: report.numericalCycleComplete, frames }));
const result = spawnSync('C:/Program Files/Blender Foundation/Blender 4.2/blender.exe',
  ['--background', '--factory-startup', '--python-exit-code', '1', '--python', 'scripts/blender/audit-authored-pelvic-model.py',
    '--', '--input', geometry, '--output', output], { stdio: 'inherit' });
if (result.error) throw result.error;
console.log(JSON.stringify({ geometry, output, sourceMismatches, complete: false }));
process.exitCode = result.status ?? 1;
