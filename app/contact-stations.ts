import { cross, dot, length, mul, sub, unit } from './contact-math.ts';
import type { ContactStation, V3 } from './contact-types.ts';

export function frameContactStations(points: V3[], properties: (arc: number, index: number) => Pick<ContactStation, 'radius' | 'organ' | 'young' | 'thickness' | 'strainLimit'>) {
  let normal: V3 = [1, 0, 0], arc = 0;
  const stations: ContactStation[] = points.map((point, index) => {
    if (index) arc += length(sub(point, points[index - 1]));
    const tangent = unit(sub(points[Math.min(points.length - 1, index + 1)], points[Math.max(0, index - 1)]));
    normal = unit(sub(normal, mul(tangent, dot(normal, tangent))));
    if (length(normal) < 0.5) normal = unit(cross(tangent, [0, 0, 1]));
    return { point, tangent, normal, binormal: cross(tangent, normal), arc, curvature: 0, ...properties(arc, index) };
  });
  stations.forEach((station, index) => {
    const before = stations[Math.max(0, index - 2)], after = stations[Math.min(stations.length - 1, index + 2)];
    station.curvature = Math.acos(Math.max(-1, Math.min(1, dot(before.tangent, after.tangent)))) / Math.max(1e-8, after.arc - before.arc);
  });
  return stations;
}
