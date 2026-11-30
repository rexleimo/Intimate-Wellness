import { add, cross, dot, length, mul, sub, unit } from './contact-math.ts';
import type { ContactStation, PelvicFornix, V3 } from './contact-types.ts';
import { authoredVaginalWall } from './pelvic-authored-wall.ts';

export const PELVIC_ROWS = 19, PELVIC_SIDES = 12;

/** Indexed inner/outer sheet with entrance rim and either a collar rim or the historical cap. */
export function pelvicWallFaces(rows: number, sides: number, closedCap = true): V3[] {
  const count = rows * sides, faces: V3[] = [];
  for (let row = 0; row < rows; row++) for (let side = 0; side < sides; side++) {
    const a = row * sides + side, b = row * sides + (side + 1) % sides;
    if (row) {
      const c = a - sides, d = b - sides;
      faces.push([c, a, b], [c, b, d], [c + count, b + count, a + count], [c + count, d + count, b + count]);
    } else faces.push([a, b, a + count], [b, b + count, a + count]);
    if (row === rows - 1) {
      if (closedCap) faces.push([a, count * 2, b], [a + count, b + count, count * 2 + 1]);
      else faces.push([a, a + count, b], [b, a + count, b + count]);
    }
  }
  return faces;
}

/** Largest circle that any enclosing planar n-gon with this perimeter can contain. */
export function pelvicRimRadiusLimit(perimeter: number, sides: number) {
  return perimeter / (2 * sides * Math.tan(Math.PI / sides));
}

export function pelvicCapNormal(points: V3[], center: V3, reference: V3): V3 {
  const normal = unit(points.reduce((sum, point, index) => add(sum, cross(sub(point, center), sub(points[(index + 1) % points.length], center))), [0, 0, 0] as V3));
  return dot(normal, reference) < 0 ? mul(normal, -1) : normal;
}

/** Tributary surface area of the actual wall, including the finite cervical closure. */
export function pelvicWallAreas(points: V3[], closedCap = true) {
  const areas = new Float64Array(points.length);
  const triangle = (a: number, b: number, c: number) => {
    const area = length(cross(sub(points[b], points[a]), sub(points[c], points[a]))) / 6;
    areas[a] += area; areas[b] += area; areas[c] += area;
  };
  for (let row = 1; row < PELVIC_ROWS; row++) for (let side = 0; side < PELVIC_SIDES; side++) {
    const a = row * PELVIC_SIDES + side, b = row * PELVIC_SIDES + (side + 1) % PELVIC_SIDES;
    triangle(a - PELVIC_SIDES, a, b); triangle(a - PELVIC_SIDES, b, b - PELVIC_SIDES);
  }
  if (!closedCap) return areas;
  const start = (PELVIC_ROWS - 1) * PELVIC_SIDES, center = mul(points.slice(start).reduce((sum, point) => add(sum, point), [0, 0, 0] as V3), 1 / PELVIC_SIDES);
  for (let side = 0; side < PELVIC_SIDES; side++) {
    const a = start + side, b = start + (side + 1) % PELVIC_SIDES;
    const area = length(cross(sub(points[a], center), sub(points[b], center))) / 6;
    areas[a] += area; areas[b] += area;
    for (let node = start; node < points.length; node++) areas[node] += area / PELVIC_SIDES;
  }
  return areas;
}

/** Side-wall area only; the cervical closure is not part of the vaginal material reserve. */
export function pelvicWallLuminalArea(points: V3[]) {
  let area = 0;
  for (let row = 1; row < PELVIC_ROWS; row++) for (let side = 0; side < PELVIC_SIDES; side++) {
    const a = row * PELVIC_SIDES + side, b = row * PELVIC_SIDES + (side + 1) % PELVIC_SIDES;
    for (const face of [[a - PELVIC_SIDES, a, b], [a - PELVIC_SIDES, b, b - PELVIC_SIDES]]) {
      area += length(cross(sub(points[face[1]], points[face[0]]), sub(points[face[2]], points[face[0]]))) / 2;
    }
  }
  return area;
}

export function pelvicWallContacts() {
  const samples: { nodes: number[]; weights: number[] }[] = [];
  for (let row = 0; row < PELVIC_ROWS; row++) for (let side = 0; side < PELVIC_SIDES; side++) {
    const a = row * PELVIC_SIDES + side, b = row * PELVIC_SIDES + (side + 1) % PELVIC_SIDES;
    samples.push({ nodes: [a], weights: [1] }, { nodes: [a, b], weights: [0.5, 0.5] });
    if (row) {
      const c = a - PELVIC_SIDES, d = b - PELVIC_SIDES;
      samples.push({ nodes: [c, a], weights: [0.5, 0.5] }, { nodes: [c, b], weights: [0.5, 0.5] },
        { nodes: [c, a, b], weights: [1 / 3, 1 / 3, 1 / 3] }, { nodes: [c, b, d], weights: [1 / 3, 1 / 3, 1 / 3] });
    }
  }
  // The cervical closure uses a finite-face query against the prop's full cross-section profile.
  // Radial wall projection is unsuitable for the interior of that planar face.
  return samples;
}

/** An open luminal wall derived from atlas sections; solver and display share every inner vertex. */
export function pelvicWallGeometry(source: ContactStation[], sections: [number, number][], fornix?: PelvicFornix) {
  const rows = Array.from({ length: PELVIC_ROWS }, (_, row) => source[Math.round(row * (source.length - 1) / (PELVIC_ROWS - 1))]);
  if (fornix) return { rows, inner: authoredVaginalWall({ entry: source[0], entranceRadii: sections[0], fornix, rows: PELVIC_ROWS, sides: PELVIC_SIDES }) };
  const inner: V3[] = [];
  rows.forEach(station => {
    const axes = sections[source.indexOf(station)];
    const samples = Array.from({ length: 257 }, (_, index) => {
      const angle = index / 256 * Math.PI * 2;
      return [axes[0] * Math.cos(angle), axes[1] * Math.sin(angle)];
    });
    const arcs = [0];
    for (let index = 1; index < samples.length; index++) arcs.push(arcs[index - 1] + Math.hypot(samples[index][0] - samples[index - 1][0], samples[index][1] - samples[index - 1][1]));
    for (let side = 0; side < PELVIC_SIDES; side++) {
      const target = arcs.at(-1)! * side / PELVIC_SIDES, segment = Math.max(1, arcs.findIndex(arc => arc >= target));
      const angle = (segment - 1 + (target - arcs[segment - 1]) / (arcs[segment] - arcs[segment - 1])) / 256 * Math.PI * 2;
      inner.push(add(station.point, add(mul(station.normal, axes[0] * Math.cos(angle)), mul(station.binormal, axes[1] * Math.sin(angle)))));
    }
  });
  return { rows, inner };
}

export function pelvicWallStencil(index: number, rowCount: number, sides = PELVIC_SIDES) {
  const row = Math.floor(index / sides), side = index % sides;
  const aroundNodes = [row * sides + (side + 1) % sides, row * sides + (side + sides - 1) % sides];
  const alongNodes = [Math.min(rowCount - 1, row + 1) * sides + side, Math.max(0, row - 1) * sides + side];
  return { row, aroundNodes, alongNodes };
}

/** Material thickness director and its local stencil on the deformed luminal sheet. */
export function pelvicWallDirector(point: (node: number) => V3, rows: ContactStation[], index: number,
  sides = PELVIC_SIDES, thickness = rows[Math.floor(index / sides)]?.thickness ?? rows.at(-1)!.thickness,
  entryTangent = Math.floor(index / sides) === 0 ? rows[0].tangent : undefined, rowCount = rows.length) {
  const { row, aroundNodes, alongNodes } = pelvicWallStencil(index, rowCount, sides);
  const around = sub(point(aroundNodes[0]), point(aroundNodes[1])), along = sub(point(alongNodes[0]), point(alongNodes[1]));
  const raw = cross(around, along), projected = entryTangent ? sub(raw, mul(entryTangent, dot(raw, entryTangent))) : raw;
  const magnitude = length(projected);
  return { row, aroundNodes, alongNodes, around, along, entryTangent, magnitude, normal: unit(projected), thickness };
}

/** Thickness-offset sheet for any refining grid; the solver keeps the 19 x 12 defaults. */
export function pelvicWallPointsFor(inner: V3[], thickness: number[], sides: number, entryTangent: V3, topTangent: V3) {
  const rows = inner.length / sides;
  if (!Number.isInteger(rows) || thickness.length !== rows) throw new Error('Invalid pelvic wall display grid');
  const centers = Array.from({ length: rows }, (_value, row): V3 => {
    const sum: V3 = [0, 0, 0];
    for (let side = 0; side < sides; side++) for (let axis = 0; axis < 3; axis++) sum[axis] += inner[row * sides + side][axis] / sides;
    return sum;
  });
  const points = inner.map(point => [...point] as V3);
  inner.forEach((point, index) => {
    // Thickness follows the deformed wall, including the bend into the fornices.
    // Project only the entrance normal into its plane so the open rim stays planar.
    const director = pelvicWallDirector(node => inner[node], [], index, sides, thickness[Math.floor(index / sides)],
      Math.floor(index / sides) === 0 ? entryTangent : undefined, rows);
    points.push(add(point, mul(director.normal, director.thickness)));
  });
  const top = centers.at(-1)!, axis = pelvicCapNormal(inner.slice(-sides), top, topTangent);
  points.push(top, add(top, mul(axis, thickness.at(-1)!)));
  return points;
}

export function pelvicWallPoints(inner: V3[], rows: ContactStation[]) {
  return pelvicWallPointsFor(inner, rows.map(station => station.thickness), PELVIC_SIDES, rows[0].tangent, rows.at(-1)!.tangent);
}
