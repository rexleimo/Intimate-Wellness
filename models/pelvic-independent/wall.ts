import { add, cross, dot, length, mul, sub, unit, type V3 } from './math.ts';

export const ROWS = 25, SIDES = 24;
export type Entry = { point: V3; tangent: V3; normal: V3; binormal: V3; thickness: number };
export type Vault = { origin: V3; axis: V3; lateral: V3; anterior: V3; cervicalOffset: number; cervicalRadii: [number, number]; outerRadii: [number, number] };

/** Independent reference surface, authored from dimensions in the model's own coordinate system. */
export function authoredWall({ entry, entranceRadii, fornix, rows = ROWS, sides = SIDES }: { entry: Entry; entranceRadii: [number, number]; fornix: Vault; rows?: number; sides?: number }): V3[] {
  const shoulder = Math.round((rows - 1) * 2 / 3), roofRows = rows - 1 - shoulder;
  const roofHeight = 0.004 - fornix.cervicalOffset;
  const base = add(fornix.origin, mul(fornix.axis, fornix.cervicalOffset));
  const collarRadii = [fornix.cervicalRadii[0] * 0.9, fornix.cervicalRadii[1] * 0.85];
  const startTangent = mul(entry.tangent, length(sub(base, entry.point)));
  const endTangent = mul(fornix.axis, roofHeight * Math.PI / 2 * shoulder / roofRows);
  const points: V3[] = [];
  for (let row = 0; row < rows; row++) for (let side = 0; side < sides; side++) {
    const angle = side / sides * Math.PI * 2, cosine = Math.cos(angle), sine = Math.sin(angle);
    const radial = (radii: [number, number]) => add(mul(fornix.lateral, radii[0] * cosine), mul(fornix.anterior, -radii[1] * sine));
    if (row <= shoulder) {
      const start = add(entry.point, add(mul(entry.normal, entranceRadii[0] * cosine), mul(entry.binormal, entranceRadii[1] * sine)));
      const end = add(base, radial(fornix.outerRadii)), u = row / shoulder, u2 = u * u, u3 = u2 * u;
      points.push([0, 1, 2].map(at => (2 * u3 - 3 * u2 + 1) * start[at] + (u3 - 2 * u2 + u) * startTangent[at] +
        (-2 * u3 + 3 * u2) * end[at] + (u3 - u2) * endTangent[at]) as V3);
    } else {
      const angle = (row - shoulder) / roofRows * Math.PI / 2;
      const radii = fornix.outerRadii.map((value, at) => collarRadii[at] + (value - collarRadii[at]) * Math.cos(angle)) as [number, number];
      points.push(add(add(base, mul(fornix.axis, roofHeight * Math.sin(angle))), radial(radii)));
    }
  }
  return points;
}

/** Used only to author the rest volume; both layers become independent solved volume nodes. */
export function wallNormal(points: V3[], node: number, entryTangent?: V3, rows = ROWS, sides = SIDES): V3 {
  const row = Math.floor(node / sides), side = node % sides;
  const around = sub(points[row * sides + (side + 1) % sides], points[row * sides + (side + sides - 1) % sides]);
  const along = sub(points[Math.min(rows - 1, row + 1) * sides + side], points[Math.max(0, row - 1) * sides + side]);
  const raw = cross(around, along);
  return unit(entryTangent ? sub(raw, mul(entryTangent, dot(raw, entryTangent))) : raw);
}
