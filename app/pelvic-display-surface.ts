import { add, mul } from './contact-math.ts';
import {
  pelvicCapNormal, pelvicWallDirector, pelvicWallGeometry, pelvicWallFaces, PELVIC_ROWS, PELVIC_SIDES,
} from './pelvic-wall-geometry.ts';
import type { ContactPart, ContactStation, PelvicFornix, V3 } from './contact-types.ts';

/**
 * Display resolution of the vaginal wall. The solver keeps its 19 x 12 sheet; the rendered surface is an
 * interpolating refinement of the same nodes, so every solved vertex still lies on the displayed surface.
 * Smoothness is a presentation property and must not be bought with a larger physics mesh.
 */
export const PELVIC_DISPLAY_STEP = 4;
export const PELVIC_DISPLAY_ROWS = (PELVIC_ROWS - 1) * PELVIC_DISPLAY_STEP + 1;
export const PELVIC_DISPLAY_SIDES = PELVIC_SIDES * PELVIC_DISPLAY_STEP;

/** Periodic cubic spline interpolation matrix: value(side) = sum over solver sides. */
const sideWeights = (() => {
  const count = PELVIC_SIDES;
  // Second-derivative system for a uniform periodic cubic spline: S[i-1] + 4S[i] + S[i+1] = 6 * D[i].
  const system = Array.from({ length: count }, (_value, row) => Array.from({ length: count }, (_entry, col) =>
    (col === (row + count - 1) % count || col === (row + 1) % count ? 1 : 0) + (col === row ? 4 : 0)));
  const inverse = invert(system);
  const second = Array.from({ length: count }, (_value, row) => Array.from({ length: count }, (_entry, col) => {
    const difference = (index: number) => (index === (row + 1) % count ? 1 : 0) - 2 * (index === row ? 1 : 0) + (index === (row + count - 1) % count ? 1 : 0);
    let value = 0;
    for (let index = 0; index < count; index++) value += inverse[index][col] * difference(index);
    return 6 * value;
  }));
  const derivative = Array.from({ length: count }, (_value, row) => Array.from({ length: count }, (_entry, col) => {
    const chord = (index: number) => (index === (row + 1) % count ? 1 : 0) - (index === (row + count - 1) % count ? 1 : 0);
    return chord(col) / 2 - (second[(row + 1) % count][col] - second[(row + count - 1) % count][col]) / 6;
  }));
  return Array.from({ length: PELVIC_DISPLAY_SIDES }, (_value, target) => {
    const segment = Math.floor(target / PELVIC_DISPLAY_STEP), t = (target % PELVIC_DISPLAY_STEP) / PELVIC_DISPLAY_STEP;
    const next = (segment + 1) % count, t2 = t * t, t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
    return Array.from({ length: count }, (_entry, col) => h00 * (col === segment ? 1 : 0) + h01 * (col === next ? 1 : 0) +
      h10 * derivative[segment][col] + h11 * derivative[next][col]);
  });
})();

function invert(matrix: number[][]) {
  const count = matrix.length, work = matrix.map((row, index) => [...row, ...Array.from({ length: count }, (_value, col) => col === index ? 1 : 0)]);
  for (let col = 0; col < count; col++) {
    let pivot = col;
    for (let row = col + 1; row < count; row++) if (Math.abs(work[row][col]) > Math.abs(work[pivot][col])) pivot = row;
    if (Math.abs(work[pivot][col]) < 1e-12) throw new Error('Degenerate pelvic display spline');
    [work[col], work[pivot]] = [work[pivot], work[col]];
    const scale = work[col][col];
    for (let at = 0; at < count * 2; at++) work[col][at] /= scale;
    for (let row = 0; row < count; row++) if (row !== col) {
      const factor = work[row][col];
      if (!factor) continue;
      for (let at = 0; at < count * 2; at++) work[row][at] -= factor * work[col][at];
    }
  }
  return work.map(row => row.slice(count));
}

/** Uniform Catmull-Rom interpolation of the 19 station rows; the ends are duplicated, not extrapolated. */
function rowWeights(row: number) {
  const count = PELVIC_ROWS, segment = Math.min(count - 2, Math.floor(row / PELVIC_DISPLAY_STEP));
  const t = (row - segment * PELVIC_DISPLAY_STEP) / PELVIC_DISPLAY_STEP, t2 = t * t, t3 = t2 * t;
  return [
    { index: Math.max(0, segment - 1), weight: (-t3 + 2 * t2 - t) / 2 },
    { index: segment, weight: (3 * t3 - 5 * t2 + 2) / 2 },
    { index: Math.min(count - 1, segment + 1), weight: (-3 * t3 + 4 * t2 + t) / 2 },
    { index: Math.min(count - 1, segment + 2), weight: (t3 - t2) / 2 },
  ];
}

/** Exact coarse-node coefficients of a displayed inner vertex, shared by contact and rendering. */
export function pelvicDisplayStencil(index: number) {
  const row = Math.floor(index / PELVIC_DISPLAY_SIDES), side = index % PELVIC_DISPLAY_SIDES;
  const weights = new Map<number, number>();
  for (const blend of rowWeights(row)) for (let source = 0; source < PELVIC_SIDES; source++) {
    const node = blend.index * PELVIC_SIDES + source;
    weights.set(node, (weights.get(node) ?? 0) + blend.weight * sideWeights[side][source]);
  }
  return [...weights].filter(([, weight]) => Math.abs(weight) > 1e-14).map(([node, weight]) => ({ node, weight }));
}

function displayThickness(row: number, rows: ContactStation[]) {
  const segment = Math.min(rows.length - 2, Math.floor(row / PELVIC_DISPLAY_STEP)), t = (row - segment * PELVIC_DISPLAY_STEP) / PELVIC_DISPLAY_STEP;
  return rows[segment].thickness * (1 - t) + rows[segment + 1].thickness * t;
}

/** Interpolating refinement of the solved luminal sheet: solved nodes remain exactly on the display surface. */
export function pelvicDisplayInner(inner: V3[]): V3[] {
  const points: V3[] = [];
  for (let row = 0; row < PELVIC_DISPLAY_ROWS; row++) {
    const blend = rowWeights(row), blended: V3[] = [];
    for (let side = 0; side < PELVIC_SIDES; side++) {
      const point: V3 = [0, 0, 0];
      for (const { index, weight } of blend) {
        const source = inner[index * PELVIC_SIDES + side];
        point[0] += source[0] * weight; point[1] += source[1] * weight; point[2] += source[2] * weight;
      }
      blended.push(point);
    }
    for (let side = 0; side < PELVIC_DISPLAY_SIDES; side++) {
      const weights = sideWeights[side], point: V3 = [0, 0, 0];
      for (let source = 0; source < PELVIC_SIDES; source++) {
        point[0] += blended[source][0] * weights[source];
        point[1] += blended[source][1] * weights[source];
        point[2] += blended[source][2] * weights[source];
      }
      points.push(point);
    }
  }
  return points;
}

/** Complete displayed sheet: refined inner surface, thickness offset and the closed cervical cap. */
export function pelvicDisplayPoints(inner: V3[], rows: ContactStation[], closedCap = true): V3[] {
  const refined = pelvicDisplayInner(inner), sides = PELVIC_DISPLAY_SIDES;
  const centers = Array.from({ length: PELVIC_DISPLAY_ROWS }, (_value, row) => {
    const sum: V3 = [0, 0, 0];
    for (let side = 0; side < sides; side++) for (let axis = 0; axis < 3; axis++) sum[axis] += refined[row * sides + side][axis] / sides;
    return sum;
  });
  const points = refined.map(point => [...point] as V3);
  const read = (node: number): V3 => refined[node];
  refined.forEach((point, index) => {
    const row = Math.floor(index / sides), thickness = displayThickness(row, rows);
    const director = pelvicWallDirector(read, rows, index, sides, thickness,
      row === 0 ? rows[0].tangent : undefined, PELVIC_DISPLAY_ROWS);
    points.push(add(point, mul(director.normal, thickness)));
  });
  const top = centers.at(-1)!, axis = pelvicCapNormal(refined.slice(-sides), top, rows.at(-1)!.tangent);
  if (closedCap) points.push(top, add(top, mul(axis, rows.at(-1)!.thickness)));
  return points;
}

/** Display topology of the refined wall: 73 rows x 48 sides plus thickness and the two cap centres. */
export function createPelvicWall(part: ContactPart, source: ContactStation[], sections: [number, number][], fornix?: PelvicFornix, closedCap = true): ContactPart {
  const { rows, inner } = pelvicWallGeometry(source, sections, fornix), points = pelvicDisplayPoints(inner, rows, closedCap);
  const faces = pelvicWallFaces(PELVIC_DISPLAY_ROWS, PELVIC_DISPLAY_SIDES, closedCap);
  return { ...part, elasticWall: true, points, faces };
}
