import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createPelvicTissueVolume } from './geometry.ts';
import { add, cross, dot, mul, sub, unit } from './math.ts';
import { ROWS, SIDES } from './wall.ts';

const folder = new URL('./', import.meta.url), specification = await readFile(new URL('dimensions.json', folder));
const coarse = process.argv.includes('--coarse'), grid = coarse ? { rows: 13, sides: 12 } : { rows: ROWS, sides: SIDES };
const output = new URL(coarse ? 'output/coarse/' : 'output/', folder);
const dimensions = JSON.parse(specification), axis = unit(dimensions.cervicalAxis), lateral = [1, 0, 0];
const tangent = unit(dimensions.entryDirection), normal = [1, 0, 0], binormal = cross(tangent, normal);
const entry = { point: dimensions.entry, tangent, normal, binormal, thickness: dimensions.wallThickness };
const fornix = { origin: dimensions.externalOs, axis, lateral, anterior: unit(cross(lateral, axis)),
  cervicalRadii: dimensions.cervicalRadii, cervicalOffset: dimensions.cervicalOffset, outerRadii: dimensions.vaultRadii };
const internal = add(dimensions.externalOs, mul(axis, dimensions.cervicalLength));
const fundus = add(internal, mul(unit(dimensions.uterineDirection), dimensions.uterusLength));
const solid = createPelvicTissueVolume({ entry, entranceRadii: dimensions.entranceRadii, fornix, internal, fundus, uterusRadii: dimensions.uterusRadii, grid });
const parts = solid.surfaces.map(surface => ({ id: surface.id, nodes: surface.nodes, faces: surface.faces, points: surface.nodes.map(node => solid.points[node]) }));
const volumes = solid.elements.map(element => {
  const [a, b, c, d] = element.nodes.map(node => solid.points[node]);
  return dot(sub(b, a), cross(sub(c, a), sub(d, a))) / 6;
});
const edgeCounts = new Map(), adjacency = solid.points.map(() => new Set());
for (const element of solid.elements) for (const a of element.nodes) for (const b of element.nodes) adjacency[a].add(b);
const visited = new Set([0]), pending = [0];
while (pending.length) for (const node of adjacency[pending.pop()]) if (!visited.has(node)) { visited.add(node); pending.push(node); }
for (const surface of solid.surfaces) for (const face of surface.faces) for (let side = 0; side < 3; side++) {
  const a = surface.nodes[face[side]], b = surface.nodes[face[(side + 1) % 3]], key = [Math.min(a, b), Math.max(a, b)].join('/');
  const record = edgeCounts.get(key) ?? { count: 0, orientation: 0 };
  record.count++; record.orientation += a < b ? 1 : -1; edgeCounts.set(key, record);
}
const markers = [{ id: 'entry', point: dimensions.entry }, { id: 'external', point: dimensions.externalOs },
  { id: 'internal', point: internal }, { id: 'fundus', point: fundus }];
const quality = { model: dimensions.id, nodes: solid.points.length, tetrahedra: solid.elements.length,
  connectedNodes: visited.size, minimumElementVolume: Math.min(...volumes), tissueVolumeML: volumes.reduce((a, b) => a + b, 0) * 1e6,
  boundaryTriangles: parts.reduce((sum, part) => sum + part.faces.length, 0),
  invalidBoundaryEdges: [...edgeCounts.values()].filter(edge => edge.count !== 2 || edge.orientation !== 0).length,
  sharedJunctionNodes: solid.collar.length, fullLoadingAccepted: false };
quality.meshAccepted = quality.connectedNodes === quality.nodes && quality.minimumElementVolume > 0 && quality.invalidBoundaryEdges === 0;
const sourceHashes = {};
for (const name of ['dimensions.json', 'geometry.ts', 'wall.ts', 'math.ts', 'build.mjs']) sourceHashes[name] = createHash('sha256').update(await readFile(new URL(name, folder))).digest('hex');
const model = { id: dimensions.id, provenance: dimensions.provenance, units: 'metres', axes: { x: 'lateral', y: 'superior', z: 'anterior' },
  sourceHashes, dimensions, entry, solid, parts, markers, grid };
await mkdir(output, { recursive: true });
await writeFile(new URL('model.json', output), JSON.stringify(model));
await writeFile(new URL('quality.json', output), JSON.stringify(quality, null, 2));
console.log(JSON.stringify(quality, null, 2));
if (!quality.meshAccepted) process.exitCode = 1;
