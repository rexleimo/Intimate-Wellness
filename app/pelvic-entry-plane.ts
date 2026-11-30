import type { MoldProfile } from './pelvic-mold.ts';
import type { Station } from './pelvic-route.ts';

/** Evaluate the entire mold surface against the fixed entrance plane. */
export function moldEntrySpan(mold: MoldProfile, stations: Station[], scales: Float32Array, entry: Station) {
  const axis = entry.normal.clone().cross(entry.binormal);
  let minimum = Infinity;
  let baseNear = 0, baseFar = 0;
  mold.rings.forEach(({ radius }, index) => {
    const station = stations[index];
    const center = station.point.clone().sub(entry.point).dot(axis);
    const across = radius * scales[index] * Math.hypot(station.normal.dot(axis), station.binormal.dot(axis));
    minimum = Math.min(minimum, center - across);
    if (index === 0) { baseNear = center - across; baseFar = center + across; }
  });
  return { minimum, baseCrossesEntry: baseNear <= 0 && baseFar >= 0 };
}
