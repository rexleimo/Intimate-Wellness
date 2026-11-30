import { CatmullRomCurve3, Vector3 } from 'three';
import type { Reference } from './pelvic-reference.ts';
import type { Vec } from './pelvic-solver.ts';

export const BOWEL_ROUTE = [
  { id: 'anal', organ: '肛管（估计）' },
  { id: '0524', organ: '直肠' },
  { id: '0525', organ: '乙状结肠' },
  { id: '0521', organ: '降结肠' },
  { id: '0518', organ: '横结肠' },
  { id: '0519', organ: '升结肠' },
  { id: '0523', organ: '盲肠与回盲部' },
  { id: '0514', organ: '回肠末端' },
] as const;

export type SegmentId = typeof BOWEL_ROUTE[number]['id'];
export type RouteSegment = typeof BOWEL_ROUTE[number] & { start: number; end: number };
export type Station = { point: Vector3; normal: Vector3; binormal: Vector3; arc: number; radius: number; curvature: number };
export type Route = { stations: Station[]; segments: RouteSegment[]; length: number };

export const TERMINAL_ILEUM: SegmentId = '0514';
export const ILEOCECAL_REGION: SegmentId = '0523';

export function ileocecalBoundary(route: Route) {
  return route.segments.find(segment => segment.id === TERMINAL_ILEUM)!.start;
}

export function smoothStep(t: number) {
  const u = Math.min(1, Math.max(0, t));
  return u * u * (3 - 2 * u);
}

// Distal rectum and shared cut planes of the staged HRA assembly, in metres.
// The left/right flexure meshes overlap adjacent segments in this assembly.
const joints: Vec[] = [
  [0.069, -0.002, 0.042], [0.028, -0.014, 0.128], [-0.0415, 0.004, 0.107],
  [-0.0215, -0.091, 0.309], [-0.0045, 0.081, 0.292], [-0.019, 0.090, 0.203],
  [-0.041, 0.080, 0.157], [-0.023, 0.004, 0.150],
];

type Part = Reference['parts'][number];
type Slice = { point: Vector3; radius: number };

const quantile = (values: number[], fraction: number) => {
  values.sort((a, b) => a - b);
  return values[Math.floor((values.length - 1) * fraction)];
};

export function meshSections(part: Part, start: Vector3, end: Vector3,
  openings?: { start: number[]; end: number[] }): Slice[] {
  const points = part.points.map(point => new Vector3(...point));
  const neighbors = points.map(() => new Map<number, number>());
  for (const [a, b, c] of part.faces) {
    for (const [i, j] of [[a, b], [b, c], [c, a]]) {
      const distance = points[i].distanceTo(points[j]);
      neighbors[i].set(j, distance);
      neighbors[j].set(i, distance);
    }
  }

  // Relative surface distances keep opposite sides of a bend in separate sections.
  function distances(anchor: Vector3, opening?: number[]) {
    const direct = points.map(point => point.distanceTo(anchor));
    const threshold = opening ? 0 : quantile([...direct], 0.035);
    const seeds = opening && new Set(opening);
    const distance = direct.map((value, index) => (seeds ? seeds.has(index) : value <= threshold) ? 0 : Infinity);
    const visited = new Uint8Array(points.length);
    for (let count = 0; count < points.length; count++) {
      let nearest = -1;
      for (let i = 0; i < distance.length; i++) {
        if (!visited[i] && Number.isFinite(distance[i]) && (nearest < 0 || distance[i] < distance[nearest])) nearest = i;
      }
      if (nearest < 0) break;
      visited[nearest] = 1;
      for (const [i, span] of neighbors[nearest]) distance[i] = Math.min(distance[i], distance[nearest] + span);
    }
    return distance;
  }

  // Most reference parts have two disconnected surface layers. Seed both at each end.
  function progress(from: number[], to: number[]) {
    return points.map((point, i) => {
      const a = from[i], b = to[i];
      if (Number.isFinite(a + b) && a + b > 0) return a / (a + b);
      const direct = point.distanceTo(start);
      return direct / Math.max(1e-9, direct + point.distanceTo(end));
    });
  }
  const fromStart = distances(start, openings?.start);
  const outletDistances = openings?.end.map(index => fromStart[index]).filter(Number.isFinite);
  if (outletDistances?.length === 0) return [];
  const parameter = progress(fromStart, distances(end, openings?.end));
  const span = outletDistances ? quantile(outletDistances, 0.5) : start.distanceTo(end);
  const count = Math.max(7, Math.ceil(span / (openings ? 0.005 : 0.011)));
  const slices: Slice[] = [];
  for (let k = 1; k < count; k++) {
    const t = k / count;
    const ring: Vector3[] = [];
    neighbors.forEach((links, i) => {
      for (const j of links.keys()) {
        if (i >= j || (openings && !Number.isFinite(fromStart[i] + fromStart[j])) || (parameter[i] < t) === (parameter[j] < t)) continue;
        ring.push(points[i].clone().lerp(points[j], (t - parameter[i]) / (parameter[j] - parameter[i])));
      }
    });
    if (ring.length < 3) continue;
    const center = ring.reduce((sum, point) => sum.add(point), new Vector3()).divideScalar(ring.length);
    const radius = quantile(ring.map(point => center.distanceTo(point)), 0.38);
    slices.push({ point: center, radius });
  }
  if (!slices.length) {
    if (openings) return [];
    throw new Error(`Missing surface sections for ${part.id}`);
  }
  const caps = [{ point: start, radius: slices[0].radius }, { point: end, radius: slices.at(-1)!.radius }];
  return [caps[0], ...slices, caps[1]];
}

export function buildRoute(reference: Reference): Route {
  const entry = new Vector3(...reference.perineum.landmark);
  const sections: Slice[] = [
    { point: entry, radius: 0.006 },
    { point: entry.clone().add(new Vector3(0, 0, 0.012)), radius: 0.007 },
  ];
  const boundaries = [0];
  for (let i = 1; i < BOWEL_ROUTE.length; i++) {
    const segment = BOWEL_ROUTE[i];
    const part = reference.parts.find(item => item.id === `HRAF${segment.id}`);
    if (!part) throw new Error(`Missing reference mesh ${segment.id}`);
    const slices = meshSections(part, new Vector3(...joints[i - 1]), new Vector3(...joints[i]));
    boundaries.push(i === 1 ? sections.length : sections.length - 1);
    sections.push(...(i === 1 ? slices : slices.slice(1)));
  }
  boundaries.push(sections.length - 1);

  const anchors = new Set(boundaries);
  // Smooth millimetre-scale variations in the decimated reference surfaces.
  for (let pass = 0; pass < 2; pass++) {
    const smoothed = sections.map((slice, i) => {
      if (anchors.has(i)) return slice.point;
      return slice.point.clone().multiplyScalar(0.6)
        .addScaledVector(sections[i - 1].point, 0.2).addScaledVector(sections[i + 1].point, 0.2);
    });
    sections.forEach((slice, i) => { slice.point = smoothed[i]; });
  }
  const curve = new CatmullRomCurve3(sections.map(slice => slice.point));
  const stations: Station[] = [];
  const arcs = [0];
  let normal = new Vector3(1, 0, 0);
  for (let i = 0; i < sections.length - 1; i++) {
    const count = Math.max(4, Math.ceil(sections[i].point.distanceTo(sections[i + 1].point) / 0.001));
    for (let k = i ? 1 : 0; k <= count; k++) {
      const fraction = k / count;
      const t = (i + fraction) / (sections.length - 1);
      const point = curve.getPoint(t);
      const tangent = curve.getTangent(t);
      normal = normal.clone().addScaledVector(tangent, -normal.dot(tangent)).normalize();
      const previous = stations.at(-1);
      const arc = previous ? previous.arc + point.distanceTo(previous.point) : 0;
      const radius = sections[i].radius * (1 - fraction) + sections[i + 1].radius * fraction;
      stations.push({ point, normal, binormal: tangent.clone().cross(normal), arc, radius, curvature: 0 });
    }
    arcs.push(stations.at(-1)!.arc);
  }
  measureCurvature(stations);
  const segments = BOWEL_ROUTE.map((segment, i) => ({ ...segment, start: arcs[boundaries[i]], end: arcs[boundaries[i + 1]] }));
  return { stations, segments, length: stations.at(-1)!.arc };
}

export function analCanalStations(route: Route) {
  const end = route.segments[0].end;
  return route.stations.slice(0, route.stations.findIndex(station => station.arc === end) + 1);
}

export function packStationFrames(stations: Station[]) {
  const pose = new Float32Array(stations.length * 9);
  stations.forEach(({ point, normal, binormal }, i) => {
    point.toArray(pose, i * 9);
    normal.toArray(pose, i * 9 + 3);
    binormal.toArray(pose, i * 9 + 6);
  });
  return pose;
}

function measureCurvature(stations: Station[]) {
  stations.forEach((station, i) => {
    const before = stations[Math.max(0, i - 5)], after = stations[Math.min(stations.length - 1, i + 5)];
    const a = before.normal.clone().cross(before.binormal), b = after.normal.clone().cross(after.binormal);
    station.curvature = a.angleTo(b) / (after.arc - before.arc);
  });
}

export function stationAt(route: Pick<Route, 'stations'>, arc: number): Station {
  let low = 0, high = route.stations.length - 1;
  if (arc < 0) {
    const entry = route.stations[0];
    return { ...entry, arc, curvature: 0, point: entry.point.clone().addScaledVector(entry.normal.clone().cross(entry.binormal), arc) };
  }
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (route.stations[mid].arc <= arc) low = mid;
    else high = mid;
  }
  const a = route.stations[low], b = route.stations[high];
  const t = Math.min(1, (arc - a.arc) / (b.arc - a.arc));
  const tangent = a.normal.clone().cross(a.binormal).lerp(b.normal.clone().cross(b.binormal), t).normalize();
  const normal = a.normal.clone().lerp(b.normal, t);
  normal.addScaledVector(tangent, -normal.dot(tangent)).normalize();
  return {
    point: a.point.clone().lerp(b.point, t), normal, binormal: tangent.cross(normal), arc,
    radius: a.radius + (b.radius - a.radius) * t, curvature: a.curvature + (b.curvature - a.curvature) * t,
  };
}

/** Replace the shape of a path while keeping its cross-sections and anatomical boundaries registered. */
export function reshapeRoute(route: Route, points: Vector3[]): Route {
  const stations: Station[] = [];
  let normal = route.stations[0].normal;
  for (let i = 0; i < points.length; i++) {
    const point = points[i];
    const tangent = points[Math.min(i + 1, points.length - 1)].clone()
      .sub(points[Math.max(i - 1, 0)]).normalize();
    normal = normal.clone().addScaledVector(tangent, -normal.dot(tangent)).normalize();
    const previous = stations.at(-1);
    const arc = previous ? previous.arc + point.distanceTo(previous.point) : 0;
    stations.push({ ...route.stations[i], point, normal, binormal: tangent.cross(normal), arc, curvature: 0 });
  }
  measureCurvature(stations);
  const arcAt = (arc: number) => stations[route.stations.findIndex(station => station.arc === arc)].arc;
  const segments = route.segments.map(segment => ({ ...segment, start: arcAt(segment.start), end: arcAt(segment.end) }));
  return { stations, segments, length: stations.at(-1)!.arc };
}

/** Gaussian average sampled by arc length, including the straight exterior approach. */
export function relaxedCenters(route: Route, width: number, end: number) {
  const offsets = Array.from({ length: 17 }, (_, i) => (i - 8) * width / 4);
  const weights = offsets.map(offset => Math.exp(-0.5 * (offset / width) ** 2));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return route.stations.map(station => {
    const blend = smoothStep((station.arc - 0.016) / 0.048) * (1 - smoothStep((station.arc - end) / 0.12));
    if (blend === 0) return station.point;
    const center = new Vector3();
    offsets.forEach((offset, i) => center.addScaledVector(stationAt(route, station.arc + offset).point, weights[i] / total));
    return station.point.clone().lerp(center, blend);
  });
}
