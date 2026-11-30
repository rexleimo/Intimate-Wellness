import { CatmullRomCurve3, Vector3 } from 'three';
import type { Reference } from './pelvic-reference.ts';
import { meshSections, type Route, type SegmentId, type Station } from './pelvic-route.ts';
import type { Vec } from './pelvic-solver.ts';

type Part = Reference['parts'][number];
type Sample = Pick<Station, 'point' | 'arc' | 'radius'>;
const smallBowel = [{ id: '0513', organ: '回肠' }, { id: '0512', organ: '空肠' }] as const;
export type DistanceSegmentId = SegmentId | typeof smallBowel[number]['id'];
export type DistanceSegment = { id: DistanceSegmentId; organ: string; start: number; end: number };
export type DistanceLocation = { distance: number; point: Vec; segment: DistanceSegment };
export type DistanceRoute = ReturnType<typeof buildDistanceRoute>;
const junctionTolerance = 0.003;

function findOpenings(part: Part) {
  const edges = new Map<number, number>();
  const width = part.points.length;
  for (const [a, b, c] of part.faces) {
    for (const [from, to] of [[a, b], [b, c], [c, a]]) {
      const key = Math.min(from, to) * width + Math.max(from, to);
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }
  const links = new Map<number, number[]>();
  for (const [key, count] of edges) {
    if (count !== 1) continue;
    const a = Math.floor(key / width), b = key % width;
    if (!links.has(a)) links.set(a, []);
    if (!links.has(b)) links.set(b, []);
    links.get(a)!.push(b);
    links.get(b)!.push(a);
  }

  const openings: { center: Vector3; vertices: number[] }[] = [];
  while (links.size) {
    const queue = [links.keys().next().value!];
    const vertices: number[] = [];
    const center = new Vector3();
    const point = new Vector3();
    for (const index of queue) {
      const neighbors = links.get(index);
      if (!neighbors) continue;
      links.delete(index);
      queue.push(...neighbors);
      vertices.push(index);
      center.add(point.fromArray(part.points[index]));
    }
    if (vertices.length < 8) continue;
    center.divideScalar(vertices.length);
    // The inner and outer surfaces have separate vertex loops at the same cut plane.
    const twin = openings.find(opening => opening.center.distanceTo(center) < junctionTolerance);
    if (twin) twin.vertices.push(...vertices);
    else openings.push({ center, vertices });
  }
  return openings;
}

export function buildDistanceRoute(reference: Reference, route: Route) {
  const stations: Sample[] = [...route.stations];
  const segments: DistanceSegment[] = [...route.segments];
  for (const segment of smallBowel) {
    const part = reference.parts.find(value => value.id === `HRAF${segment.id}`);
    if (!part) break;
    const previous = stations.at(-1)!;
    const openings = findOpenings(part);
    const inlet = openings.find(opening => opening.center.distanceTo(previous.point) < junctionTolerance);
    const outlet = openings.find(opening => opening !== inlet);
    if (openings.length !== 2 || !inlet || !outlet) break;

    const sections = meshSections(part, previous.point, outlet.center, { start: inlet.vertices, end: outlet.vertices });
    if (sections.length === 0) break;
    const centers = sections.map(({ point }, i) => i === 0 || i === sections.length - 1 ? point :
      point.clone().multiplyScalar(0.6).addScaledVector(sections[i - 1].point, 0.2).addScaledVector(sections[i + 1].point, 0.2));
    const curve = new CatmullRomCurve3(centers);
    const count = (sections.length - 1) * 3;
    for (let i = 1; i <= count; i++) {
      const point = curve.getPoint(i / count);
      const before = stations.at(-1)!;
      const index = Math.floor(i / 3);
      const fraction = (i % 3) / 3;
      const a = sections[index].radius, b = sections[Math.min(index + 1, sections.length - 1)].radius;
      stations.push({ point, arc: before.arc + point.distanceTo(before.point), radius: a + (b - a) * fraction });
    }
    segments.push({ ...segment, start: previous.arc, end: stations.at(-1)!.arc });
  }
  const framed = [...route.stations];
  for (let i = framed.length; i < stations.length; i++) {
    const { point, arc, radius } = stations[i];
    const tangent = stations[Math.min(i + 1, stations.length - 1)].point.clone().sub(stations[i - 1].point).normalize();
    const normal = framed[i - 1].normal.clone();
    normal.addScaledVector(tangent, -normal.dot(tangent)).normalize();
    framed.push({ point, arc, radius, normal, binormal: tangent.cross(normal), curvature: 0 });
  }
  const length = framed.at(-1)!.arc;
  return {
    length, segments, stations: framed,
    locate(distance: number): DistanceLocation | undefined {
      if (!Number.isFinite(distance) || distance < 0 || distance > length) return;
      const segment = segments.find(value => distance < value.end) ?? segments.at(-1)!;
      const upper = stations.findIndex(station => station.arc >= distance);
      const b = stations[upper], a = stations[Math.max(0, upper - 1)];
      const weight = a === b ? 0 : (distance - a.arc) / (b.arc - a.arc);
      const point = a.point.clone().lerp(b.point, weight).toArray();
      return { distance, point, segment };
    },
  };
}
