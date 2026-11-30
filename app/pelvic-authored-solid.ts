import { add, cross, dot, length, mix, mul, sub } from './contact-math.ts';
import type { ContactPart, PelvicFornix, V3 } from './contact-types.ts';
import { PELVIC_SIDES } from './pelvic-wall-geometry.ts';

export type PelvicSolidElement = { nodes: [number, number, number, number]; region: 'cervix' | 'uterus' };
export type PelvicSolidSurface = { id: 'cervix' | 'uterus'; nodes: number[]; faces: V3[] };
export type PelvicAuthoredSolid = {
  version: 'authored-pelvic-solid-v1'; points: V3[]; elements: PelvicSolidElement[];
  surfaces: PelvicSolidSurface[]; base: number[]; centers: { point: V3; nodes: number[] }[];
};

/** Conforming thick tissue, including a canal entrance and a closed fundal wall. */
export function createPelvicAuthoredSolid(fornix: PelvicFornix, internal: V3, fundus: V3,
  references: ContactPart[]): PelvicAuthoredSolid {
  const points: V3[] = [], elements: PelvicSolidElement[] = [], sides = PELVIC_SIDES;
  const { axis, lateral, anterior } = fornix;
  const base = add(fornix.origin, mul(axis, fornix.cervicalOffset));
  const uterus = references.find(part => part.id === 'uterus');
  if (!uterus) throw new Error('Uterine registration surface unavailable');
  const extent = [lateral, anterior].map(direction => Math.max(...uterus.points.map(point => Math.abs(dot(sub(point, mix(internal, fundus, 0.5)), direction)))));
  const outer: [number, number][] = [fornix.cervicalRadii,
    [fornix.cervicalRadii[0] * 0.9, fornix.cervicalRadii[1] * 0.85],
    [fornix.cervicalRadii[0] * 0.78, fornix.cervicalRadii[1] * 0.7],
    [extent[0] * 0.78, extent[1] * 0.82], [extent[0], extent[1]],
    [extent[0] * 0.88, extent[1] * 0.83], [extent[0] * 0.5, extent[1] * 0.5]];
  const origins = [base, mix(base, internal, 0.5), internal,
    mix(internal, fundus, 0.22), mix(internal, fundus, 0.5), mix(internal, fundus, 0.78), mix(internal, fundus, 0.94)];
  const inner: [number, number][] = [[0.0015, 0.0015], [0.0015, 0.0015], [0.0018, 0.0015],
    [outer[3][0] * 0.35, 0.002], [outer[4][0] * 0.48, 0.0025], [outer[5][0] * 0.4, 0.002], [0.002, 0.001]];
  const index = (row: number, radial: number, side: number) => (row * 2 + radial) * sides + (side + sides) % sides;
  origins.forEach((origin, row) => {
    for (const radii of [inner[row], outer[row]]) for (let side = 0; side < sides; side++) {
      const angle = side / sides * Math.PI * 2;
      points.push(add(origin, add(mul(lateral, radii[0] * Math.cos(angle)), mul(anterior, -radii[1] * Math.sin(angle)))));
    }
  });
  const addTetra = (nodes: number[], region: PelvicSolidElement['region']) => {
    const [a, b, c, d] = nodes.map(node => points[node]);
    const determinant = dot(sub(b, a), cross(sub(c, a), sub(d, a)));
    if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-15) throw new Error('Degenerate authored tissue element');
    const ordered = [...nodes] as PelvicSolidElement['nodes'];
    if (determinant < 0) [ordered[1], ordered[2]] = [ordered[2], ordered[1]];
    elements.push({ nodes: ordered, region });
  };
  // A global-index pulling triangulation chooses the same diagonal on every shared cell face.
  const cell = (faces: number[][], region: PelvicSolidElement['region']) => {
    const root = Math.min(...faces.flat());
    for (const face of faces) {
      if (face.includes(root)) continue;
      const first = face.indexOf(Math.min(...face)), ordered = face.map((_node, at) => face[(first + at) % face.length]);
      for (let at = 1; at < ordered.length - 1; at++) addTetra([root, ordered[0], ordered[at], ordered[at + 1]], region);
    }
  };
  for (let row = 0; row < origins.length - 1; row++) for (let side = 0; side < sides; side++) {
    const a = index(row, 0, side), b = index(row, 0, side + 1), c = index(row, 1, side), d = index(row, 1, side + 1);
    const e = index(row + 1, 0, side), f = index(row + 1, 0, side + 1), g = index(row + 1, 1, side), h = index(row + 1, 1, side + 1);
    cell([[a, b, d, c], [e, g, h, f], [a, e, f, b], [c, d, h, g], [a, c, g, e], [b, f, h, d]], row < 2 ? 'cervix' : 'uterus');
  }
  const innerTip = points.length; points.push(add(fundus, mul(axis, 0.001)));
  const outerTip = points.length; points.push(add(fundus, mul(axis, 0.007)));
  for (let side = 0; side < sides; side++) {
    const a = index(origins.length - 1, 0, side), b = index(origins.length - 1, 0, side + 1);
    const c = index(origins.length - 1, 1, side), d = index(origins.length - 1, 1, side + 1);
    cell([[a, b, innerTip], [c, outerTip, d], [a, c, d, b], [a, innerTip, outerTip, c], [b, d, outerTip, innerTip]], 'uterus');
  }
  const boundary = new Map<string, { face: V3; region: PelvicSolidElement['region']; count: number }>();
  for (const { nodes, region } of elements) for (let opposite = 0; opposite < 4; opposite++) {
    const face = nodes.filter((_node, at) => at !== opposite) as V3, [a, b, c] = face.map(node => points[node]);
    if (dot(cross(sub(b, a), sub(c, a)), sub(points[nodes[opposite]], a)) > 0) [face[1], face[2]] = [face[2], face[1]];
    const key = [...face].sort((a, b) => a - b).join('/'), prior = boundary.get(key);
    if (prior) { if (++prior.count > 2) throw new Error('Non-manifold authored tissue'); }
    else boundary.set(key, { face, region, count: 1 });
  }
  const surfaces = (['cervix', 'uterus'] as const).map(id => {
    const faces = [...boundary.values()].filter(face => face.count === 1 && face.region === id).map(face => face.face);
    const nodes = [...new Set(faces.flat())], local = new Map(nodes.map((node, at) => [node, at]));
    return { id, nodes, faces: faces.map(face => face.map(node => local.get(node)!) as V3) };
  });
  if (points.some(point => !point.every(Number.isFinite)) || length(sub(points[outerTip], base)) <= 0) {
    throw new Error('Invalid authored anatomical coordinates');
  }
  return { version: 'authored-pelvic-solid-v1', points, elements, surfaces,
    base: Array.from({ length: sides }, (_, side) => index(0, 1, side)),
    centers: origins.map((point, row) => ({ point, nodes: Array.from({ length: sides }, (_, side) => index(row, 0, side)) })) };
}

export function pelvicAuthoredParts(solid: PelvicAuthoredSolid, references: ContactPart[]) {
  return solid.surfaces.map(surface => ({ ...references.find(part => part.id === surface.id)!,
    points: surface.nodes.map(node => [...solid.points[node]] as V3), faces: surface.faces.map(face => [...face] as V3), radialCoupling: 0 }));
}
