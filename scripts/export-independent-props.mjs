import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { parseMolds } from '../app/pelvic-mold.ts';
import { createMoldCatalog } from '../app/pelvic-mold-catalog.ts';

const source = await readFile('public/models/pelvic-molds.glb');
const catalog = createMoldCatalog(await parseMolds(Uint8Array.from(source).buffer));
const profiles = [];
for (const [family, create] of Object.entries(catalog)) for (const [size, mold] of create()) {
  const positions = Array.from(mold.geometry.getAttribute('position').array), index = mold.geometry.getIndex();
  profiles.push({ family, size, length: mold.length, rigid: Boolean(mold.rigid),
    rings: mold.rings.map(({ height, radius, indices }) => ({ height, radius, indices })),
    positions, triangles: index ? Array.from(index.array) : positions.map((_value, index) => index).filter(index => index < positions.length / 3),
    dimensions: { gaugeMM: mold.gaugeMM, diametersMM: mold.diametersMM, bodyLengthMM: mold.bodyLengthMM, baseWidthMM: mold.baseWidthMM },
    geometryHash: createHash('sha256').update(Buffer.from(mold.geometry.getAttribute('position').array.buffer)).digest('hex') });
}
if (profiles.length !== 24 || profiles.find(profile => profile.family === 'original' && profile.size === 'S')?.length !== 0.22) throw new Error('Original catalogue dimensions changed');
const folder = 'models/pelvic-independent/inputs';
await mkdir(folder, { recursive: true });
await writeFile(`${folder}/props.json`, JSON.stringify({ source: 'Original unscaled catalogue geometry; no anatomy data', sourceHash: createHash('sha256').update(source).digest('hex'), profiles }));
console.log(JSON.stringify(profiles.map(({ family, size, length, rings, positions }) => ({ family, size, length, rings: rings.length, vertices: positions.length / 3 }))));
