import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { loadContactAnatomy } from '../app/contact-anatomy.ts';

globalThis.fetch = async url => new Response(await readFile(`public${url}`));
const anatomy = await loadContactAnatomy('uterus', new AbortController().signal);
const root = 'assets/pelvic-self-built';
await mkdir(root, { recursive: true });
const bounds = points => ({ minimum: [0, 1, 2].map(axis => Math.min(...points.map(point => point[axis]))),
  maximum: [0, 1, 2].map(axis => Math.max(...points.map(point => point[axis]))) });
const reference = { units: 'metres', axes: { x: 'lateral', y: 'superior', z: 'anterior' },
  source: 'Runtime anatomical registration and surfaces; bone/landmark placement comes from the atlas',
  markers: anatomy.pelvic.markers, fornix: anatomy.pelvic.fornix,
  stations: anatomy.stations, sections: anatomy.pelvic.sections,
  parts: anatomy.parts.map(part => ({ ...part, bounds: bounds(part.points) })), abdomen: anatomy.abdomen };
await writeFile(`${root}/reference.json`, JSON.stringify(reference));
console.log(JSON.stringify({ output: `${root}/reference.json`, markers: reference.markers, fornix: reference.fornix,
  parts: reference.parts.map(part => ({ id: part.id, vertices: part.points.length, faces: part.faces.length, bounds: part.bounds })) }, null, 2));
