import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { loadContactAnatomy } from '../app/contact-anatomy.ts';
import { createBoneField } from '../app/pelvic-bone-query.ts';

const folder = 'assets/pelvic-self-built', originalFetch = globalThis.fetch;
let anatomy;
try {
  globalThis.fetch = async url => new Response(await readFile(new URL(`../public${url}`, import.meta.url)));
  anatomy = await loadContactAnatomy('uterus', new AbortController().signal);
} finally { globalThis.fetch = originalFetch; }
const solid = anatomy.pelvic.solid, parts = solid.surfaces.map(surface => anatomy.parts.find(part => part.id === surface.id));
const vagina = anatomy.parts.find(part => part.id === 'vagina');
const faces = parts.flatMap((part, index) => part.faces.map(face => face.map(vertex => solid.surfaces[index].nodes[vertex])));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a, b) => a.map((value, axis) => value - b[axis]);
const dot = (a, b) => a.reduce((sum, value, axis) => sum + value * b[axis], 0);
const volumes = solid.elements.map(({ nodes }) => {
  const [a, b, c, d] = nodes.map(node => solid.points[node]);
  return dot(sub(b, a), cross(sub(c, a), sub(d, a))) / 6;
});
const edges = new Map();
for (const face of faces) for (let at = 0; at < 3; at++) {
  const a = face[at], b = face[(at + 1) % 3], key = [Math.min(a, b), Math.max(a, b)].join('/');
  const value = edges.get(key) ?? { count: 0, orientation: 0 };
  value.count++; value.orientation += a < b ? 1 : -1; edges.set(key, value);
}
const bone = createBoneField(anatomy.parts), collisions = [];
for (const part of [vagina, ...parts]) {
  const samples = part.points.map((_point, vertex) => [vertex]), edgeSamples = new Set();
  for (const face of part.faces) {
    samples.push(face);
    for (let at = 0; at < 3; at++) {
      const edge = [face[at], face[(at + 1) % 3]].sort((a, b) => a - b), key = edge.join('/');
      if (!edgeSamples.has(key)) { samples.push(edge); edgeSamples.add(key); }
    }
  }
  for (const vertices of samples) {
    const point = [0, 1, 2].map(axis => vertices.reduce((sum, vertex) => sum + part.points[vertex][axis] / vertices.length, 0));
    for (const hit of bone.query(point, 0)) if (hit.gap < -2e-7) collisions.push({ part: part.id, vertices, gap: hit.gap });
  }
}
const quality = { points: solid.points.length, tetrahedra: solid.elements.length, boundaryTriangles: faces.length,
  minimumElementVolume: Math.min(...volumes), tissueVolumeML: volumes.reduce((sum, volume) => sum + volume, 0) * 1e6,
  nonmanifoldEdges: [...edges.values()].filter(edge => edge.count !== 2).length,
  inconsistentEdges: [...edges.values()].filter(edge => edge.orientation !== 0).length,
  restBonePenetrations: collisions.slice(0, 20), restBonePenetrationCount: collisions.length };
quality.topologyPassed = quality.minimumElementVolume > 0 && quality.nonmanifoldEdges === 0 && quality.inconsistentEdges === 0;
const model = { version: solid.version, units: 'metres', axes: { x: 'lateral', y: 'superior', z: 'anterior' },
  description: 'Authored cervical/uterine thick tissue with canal and cavity; dynamics pending validation',
  solid, parts: [vagina, ...parts], markers: anatomy.pelvic.markers, quality };
await mkdir(folder, { recursive: true });
await writeFile(`${folder}/model.json`, JSON.stringify(model));
await writeFile(`${folder}/quality.json`, JSON.stringify(quality, null, 2));
console.log(JSON.stringify({ output: `${folder}/model.json`, ...quality }, null, 2));
if (!quality.topologyPassed || collisions.length) process.exitCode = 1;
