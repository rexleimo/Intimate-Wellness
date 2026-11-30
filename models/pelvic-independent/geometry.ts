import { add, cross, dot, length, mix, mul, sub, unit, type V3 } from './math.ts';
import { authoredWall, wallNormal, ROWS, SIDES, type Entry, type Vault } from './wall.ts';

type Region = 'vagina' | 'cervix' | 'uterus';
export type PelvicTissueVolume = {
  version: 'authored-pelvic-volume-v2'; points: V3[];
  elements: { nodes: [number, number, number, number]; region: Region }[];
  surfaces: { id: Region; nodes: number[]; faces: V3[] }[];
  wallInner: number[]; wallOuter: number[]; collar: number[];
};

/** One conforming tissue volume: the vaginal roof joins a two-ring cervical interface. */
export function createPelvicTissueVolume({ entry, entranceRadii, fornix, internal, fundus, uterusRadii, grid }: {
  entry: Entry; entranceRadii: [number, number]; fornix: Vault;
  internal: V3; fundus: V3; uterusRadii: [number, number];
  grid?: { rows: number; sides: number };
}): PelvicTissueVolume {
  const points: V3[] = [], elements: PelvicTissueVolume['elements'] = [];
  const rows = grid?.rows ?? ROWS, sides = grid?.sides ?? SIDES, thickness = entry.thickness;
  const { axis, lateral, anterior } = fornix;
  const base = add(fornix.origin, mul(axis, fornix.cervicalOffset));
  const collarCenter = add(fornix.origin, mul(axis, 0.004));
  const collarUpper = add(collarCenter, mul(axis, thickness));
  if (dot(sub(internal, collarUpper), axis) <= 0.001) throw new Error('Cervical registration leaves no room for a thick wall junction');
  const collarRadii: [number, number] = [fornix.cervicalRadii[0] * 0.9, fornix.cervicalRadii[1] * 0.85];
  const radial = (radii: [number, number], side: number) => {
    const angle = side / sides * Math.PI * 2;
    return add(mul(lateral, radii[0] * Math.cos(angle)), mul(anterior, -radii[1] * Math.sin(angle)));
  };
  points.push(...authoredWall({ entry, entranceRadii, fornix, rows, sides }));
  const wallInner = points.map((_point, index) => index), innerCount = points.length;
  for (const node of wallInner) {
    const row = Math.floor(node / sides);
    const normal = row === rows - 1 ? axis : wallNormal(points, node, row === 0 ? entry.tangent : undefined, rows, sides);
    points.push(add(points[node], mul(normal, thickness)));
  }
  const wallOuter = wallInner.map(node => node + innerCount);
  const tetra = (nodes: number[], region: Region) => {
    const [a, b, c, d] = nodes.map(node => points[node]);
    const determinant = dot(sub(b, a), cross(sub(c, a), sub(d, a)));
    if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-12) throw new Error(`Degenerate ${region} volume element`);
    const ordered = [...nodes] as [number, number, number, number];
    if (determinant < 0) [ordered[1], ordered[2]] = [ordered[2], ordered[1]];
    elements.push({ nodes: ordered, region });
  };
  const cell = (faces: number[][], region: Region) => {
    const root = Math.min(...faces.flat());
    for (const face of faces) {
      if (face.includes(root)) continue;
      const first = face.indexOf(Math.min(...face)), ordered = face.map((_node, at) => face[(first + at) % face.length]);
      for (let at = 1; at < ordered.length - 1; at++) tetra([root, ordered[0], ordered[at], ordered[at + 1]], region);
    }
  };
  const hexa = ([a, b, c, d, e, f, g, h]: number[], region: Region) =>
    cell([[a, b, d, c], [e, g, h, f], [a, e, f, b], [c, d, h, g], [a, c, g, e], [b, f, h, d]], region);
  for (let row = 0; row < rows - 1; row++) for (let side = 0; side < sides; side++) {
    const a = row * sides + side, b = row * sides + (side + 1) % sides;
    hexa([a, b, a + innerCount, b + innerCount, a + sides, b + sides, a + sides + innerCount, b + sides + innerCount], 'vagina');
  }
  const extent = uterusRadii;
  const bodyRows = [[0.12, 0.55], [0.28, 0.76], [0.46, 0.94], [0.64, 1], [0.78, 0.96], [0.88, 0.82], [0.95, 0.59], [0.985, 0.31], [0.997, 0.12]];
  const origins = [base, collarCenter, collarUpper, internal, ...bodyRows.map(([height]) => mix(internal, fundus, height))];
  const outer: [number, number][] = [fornix.cervicalRadii, collarRadii, collarRadii,
    [fornix.cervicalRadii[0] * 0.78, fornix.cervicalRadii[1] * 0.7],
    ...bodyRows.map(([, width]): [number, number] => [extent[0] * width, extent[1] * width])];
  const inner: [number, number][] = [[0.0015, 0.0015], [0.0015, 0.0015], [0.0015, 0.0015], [0.0018, 0.0015],
    ...bodyRows.map(([height, width]): [number, number] => [extent[0] * width * (0.22 + 0.24 * Math.sin(height * Math.PI)), 0.0006 + 0.0017 * width])];
  const cervical: number[][][] = [];
  origins.forEach((origin, row) => {
    cervical[row] = [[], []];
    [inner[row], outer[row]].forEach((radii, layer) => {
      for (let side = 0; side < sides; side++) {
        const shared = layer === 1 && (row === 1 || row === 2) ? (row === 1 ? wallInner : wallOuter)[innerCount - sides + side] : undefined;
        const layerOrigin = layer === 0 && row >= 4 ? mix(internal, fundus, bodyRows[row - 4][0] * 0.84) : origin;
        const point = add(layerOrigin, radial(radii, side));
        if (shared !== undefined && length(sub(point, points[shared])) > 1e-10) throw new Error('Nonconforming wall/cervix junction');
        cervical[row][layer].push(shared ?? points.length);
        if (shared === undefined) points.push(point);
      }
    });
  });
  for (let row = 0; row < origins.length - 1; row++) for (let side = 0; side < sides; side++) {
    const next = (side + 1) % sides, lower = cervical[row], upper = cervical[row + 1];
    hexa([lower[0][side], lower[0][next], lower[1][side], lower[1][next], upper[0][side], upper[0][next], upper[1][side], upper[1][next]], row < 3 ? 'cervix' : 'uterus');
  }
  const uterineAxis = unit(sub(fundus, internal));
  const innerTip = points.length; points.push(mix(internal, fundus, 0.84));
  const outerTip = points.length; points.push(add(fundus, mul(uterineAxis, 0.0015)));
  const last = cervical.at(-1)!;
  for (let side = 0; side < sides; side++) {
    const next = (side + 1) % sides, a = last[0][side], b = last[0][next], c = last[1][side], d = last[1][next];
    cell([[a, b, innerTip], [c, outerTip, d], [a, c, d, b], [a, innerTip, outerTip, c], [b, d, outerTip, innerTip]], 'uterus');
  }
  const boundary = new Map<string, { face: V3; region: Region; count: number; orientation: number }>();
  for (const { nodes, region } of elements) for (let opposite = 0; opposite < 4; opposite++) {
    const face = nodes.filter((_node, at) => at !== opposite) as V3, [a, b, c] = face.map(node => points[node]);
    if (dot(cross(sub(b, a), sub(c, a)), sub(points[nodes[opposite]], a)) > 0) [face[1], face[2]] = [face[2], face[1]];
    const sorted = [...face].sort((a, b) => a - b), key = sorted.join('/'), first = face.indexOf(sorted[0]);
    const orientation = face[(first + 1) % 3] === sorted[1] ? 1 : -1, prior = boundary.get(key);
    if (prior) {
      prior.count++; prior.orientation += orientation;
      if (prior.count > 2 || prior.orientation !== 0) throw new Error('Nonconforming or overlapping tissue cells');
    } else boundary.set(key, { face, region, count: 1, orientation });
  }
  const surfaces = (['vagina', 'cervix', 'uterus'] as const).map(id => {
    const faces = [...boundary.values()].filter(face => face.count === 1 && face.region === id).map(face => face.face);
    const nodes = [...new Set(faces.flat())], local = new Map(nodes.map((node, at) => [node, at]));
    return { id, nodes, faces: faces.map(face => face.map(node => local.get(node)!) as V3) };
  });
  return { version: 'authored-pelvic-volume-v2', points, elements, surfaces, wallInner, wallOuter,
    collar: [...wallInner.slice(-sides), ...wallOuter.slice(-sides)] };
}
