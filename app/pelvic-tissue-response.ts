import { Vector3 } from 'three';
import type { Reference } from './pelvic-reference.ts';
import type { DistanceSegment } from './pelvic-distance-route.ts';
import { TERMINAL_ILEUM, type Route, type Station } from './pelvic-route.ts';

export const BOWEL_FLEXURES = [
  { id: '0526', junction: '0521' },
  { id: '0517', junction: '0518' },
] as const;

// A small display clearance keeps coincident prop and wall surfaces from flickering.
export const CONTACT_CLEARANCE = 0.0006;

type TissueRoute = Pick<Route, 'stations'> & { segments: DistanceSegment[] };

export function createTissueResponse(reference: Reference, rest: TissueRoute) {
  const parts: { id: string; start: number; end: number }[] = rest.segments.slice(1).map(({ id, start, end }) => ({
    id, start: id === TERMINAL_ILEUM ? start : start - 0.007, end: end + 0.007,
  }));
  for (const { id, junction } of BOWEL_FLEXURES) {
    const { end } = rest.segments.find(segment => segment.id === junction)!;
    parts.push({ id, start: end - 0.045, end: end + 0.045 });
  }
  const axis = new Vector3();
  const fromStart = new Vector3();
  const offset = new Vector3();
  const origin = new Vector3();
  const tangent = new Vector3();
  const normal = new Vector3();
  const binormal = new Vector3();
  function interpolateAxes(a: Station, b: Station, weight: number) {
    normal.copy(a.normal).lerp(b.normal, weight).normalize();
    binormal.copy(a.binormal).lerp(b.binormal, weight);
    tangent.crossVectors(normal, binormal).normalize();
    binormal.crossVectors(tangent, normal);
  }

  const mapped = parts.map(({ id, start, end }) => {
    const part = reference.parts.find(item => item.id === `HRAF${id}`)!;
    const first = rest.stations.findIndex(station => station.arc >= start);
    const after = rest.stations.findIndex(station => station.arc > end);
    const last = after === -1 ? rest.stations.length - 1 : after - 1;
    const vertices = part.points.map(point => {
      origin.fromArray(point);
      let index = first, weight = 0, distance = Infinity;
      for (let i = first; i < last; i++) {
        const left = rest.stations[i].point;
        axis.subVectors(rest.stations[i + 1].point, left);
        fromStart.subVectors(origin, left);
        const t = Math.max(0, Math.min(1, fromStart.dot(axis) / axis.lengthSq()));
        const squared = offset.copy(fromStart).addScaledVector(axis, -t).lengthSq();
        if (squared < distance) { index = i; weight = t; distance = squared; }
      }
      const a = rest.stations[index], b = rest.stations[index + 1];
      offset.copy(origin).sub(a.point).addScaledVector(axis.subVectors(b.point, a.point), -weight);
      interpolateAxes(a, b, weight);
      const x = offset.dot(normal), y = offset.dot(binormal);
      return { point, index, weight, x, y, z: offset.dot(tangent), radius: Math.hypot(x, y) };
    });
    return { id, vertices };
  });

  const moved = new Uint8Array(rest.stations.length);
  const sample = new Vector3();
  return function deform(live: TissueRoute, wall: Float64Array, envelope: Float64Array) {
    live.stations.forEach((station, i) => {
      const fixed = rest.stations[i];
      moved[i] = Number(station.point.distanceToSquared(fixed.point) > 1e-12 ||
        station.normal.distanceToSquared(fixed.normal) > 1e-8 || station.binormal.distanceToSquared(fixed.binormal) > 1e-8);
    });
    const points = new Map<string, Float32Array>();
    const expansion = new Map<string, Float32Array>();
    for (const { id, vertices } of mapped) {
      if (!vertices.some(({ index }) => moved[index] || moved[index + 1] || wall[index] || wall[index + 1] ||
        envelope[index] || envelope[index + 1])) continue;
      const coordinates = new Float32Array(vertices.length * 3);
      const radialShift = new Float32Array(vertices.length);
      let expanded = false;
      vertices.forEach(({ point, index, weight, x, y, z, radius }, vertex) => {
        const growth = wall[index] * (1 - weight) + wall[index + 1] * weight;
        const minimum = envelope[index] * (1 - weight) + envelope[index + 1] * weight;
        const displacement = radius > 1e-6 ? Math.max(growth, minimum - radius) : 0;
        if (displacement === 0 && !moved[index] && !moved[index + 1]) {
          coordinates.set(point, vertex * 3);
          return;
        }
        radialShift[vertex] = displacement;
        expanded ||= displacement > 0;
        const scale = displacement > 0 ? 1 + displacement / radius : 1;
        const a = live.stations[index], b = live.stations[index + 1];
        interpolateAxes(a, b, weight);
        sample.copy(a.point).lerp(b.point, weight).addScaledVector(normal, x * scale)
          .addScaledVector(binormal, y * scale).addScaledVector(tangent, z).toArray(coordinates, vertex * 3);
      });
      points.set(id, coordinates);
      if (expanded) expansion.set(id, radialShift);
    }
    return { points, expansion };
  };
}
