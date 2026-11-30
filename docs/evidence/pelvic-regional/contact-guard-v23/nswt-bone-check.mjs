import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { Ray, Triangle, Vector3 } from 'file:///E:/coding/nswt/node_modules/three/build/three.module.js';
import { loadContactAnatomy } from 'file:///E:/coding/nswt/app/contact-anatomy.ts';
import { createBoneQuery } from './nswt-bone-query-v23.ts';

globalThis.fetch = async url => new Response(await readFile(new URL(`file:///E:/coding/nswt/public${url}`)));
const anatomy = await loadContactAnatomy('uterus', new AbortController().signal);
const frame = JSON.parse(await readFile('E:/coding/nswt/docs/evidence/pelvic-regional/contact-guard-v23/clear-bone-prefix-frame.json', 'utf8'));
const moved = new Map(frame.surfacePoints), query = await createBoneQuery(anatomy.parts), reports = [];
const directions = [[1, .173, .297], [.231, 1, .317], [.127, .379, 1]].map(point => new Vector3(...point).normalize());
try {
  for (const boneID of ['pubis', 'sacrum']) {
    const bone = anatomy.parts.find(part => part.id === boneID);
    const triangles = bone.faces.map(face => new Triangle(...face.map(index => new Vector3(...bone.points[index]))));
    const inside = point => directions.every(direction => {
      const ray = new Ray(new Vector3(...point), direction), hit = new Vector3(), distances = [];
      for (const triangle of triangles) if (ray.intersectTriangle(triangle.a, triangle.b, triangle.c, false, hit)) {
        const distance = hit.distanceTo(ray.origin);
        if (distance > 1e-8) distances.push(distance); else return false;
      }
      distances.sort((a, b) => a - b);
      let count = 0, last = -Infinity;
      for (const value of distances) if (value - last > 1e-8) { last = value; count++; }
      return count % 2 === 1;
    });
    for (const id of ['vagina', 'cervix', 'uterus']) {
      const part = anatomy.parts.find(part => part.id === id), positions = moved.get(id) || part.points.flat();
      const vertices = part.points.map((_point, index) => positions.slice(index * 3, index * 3 + 3));
      const samples = vertices.map((point, index) => ({ kind: 'vertex', index, point })), edges = new Set();
      part.faces.forEach((face, index) => {
        samples.push({ kind: 'face', index, point: [0, 1, 2].map(axis => face.reduce((sum, vertex) => sum + vertices[vertex][axis] / 3, 0)) });
        for (let at = 0; at < 3; at++) {
          const a = face[at], b = face[(at + 1) % 3], key = a < b ? `${a}/${b}` : `${b}/${a}`;
          if (edges.has(key)) continue;
          edges.add(key);
          samples.push({ kind: 'edge', index: key, point: [0, 1, 2].map(axis => (vertices[a][axis] + vertices[b][axis]) / 2) });
        }
      });
      const negative = [];
      let positiveChecked = 0;
      for (let index = 0; index < samples.length; index++) {
        const sample = samples[index], hit = query.query(sample.point, .002, boneID)[0];
        if (!hit) continue;
        if (hit.gap < -2e-7) {
          assert.equal(inside(sample.point), true, `${boneID}/${id}/${sample.kind}/${sample.index}`);
          negative.push({ ...sample, depth: -hit.gap });
        } else if (index % 101 === 0 && hit.gap > 2e-7) {
          assert.equal(inside(sample.point), false);
          positiveChecked++;
        }
      }
      reports.push({ bone: boneID, part: id, samples: samples.length, inside: negative.length,
        insideVertices: negative.filter(row => row.kind === 'vertex').length,
        insideEdges: negative.filter(row => row.kind === 'edge').length,
        insideFaces: negative.filter(row => row.kind === 'face').length,
        maximumDepth: Math.max(0, ...negative.map(row => row.depth)), independentPositiveChecks: positiveChecked,
        worst: negative.sort((a, b) => b.depth - a.depth).slice(0, 8) });
    }
  }
} finally { query.dispose(); }
const report = { status: 'CHECKED', scope: 'Current v23 clear M saved peak: displayed vertices, unique edge midpoints and face centers against closed bones; native negatives confirmed by three ray directions.', reports };
await writeFile('E:/coding/nswt/docs/evidence/pelvic-regional/contact-guard-v23/clear-bone-prefix-overlap.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(reports.map(({ worst, ...row }) => row)));
process.exit(0);
