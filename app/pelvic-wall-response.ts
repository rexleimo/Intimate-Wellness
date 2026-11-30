import type { Route } from './pelvic-route.ts';
import { CONTACT_CLEARANCE } from './pelvic-tissue-response.ts';

/** Geometric contact opens the wall immediately; a damped response controls release. */
export function createWallResponse(route: Pick<Route, 'stations'>) {
  const count = route.stations.length;
  const damped = new Float64Array(count);
  const velocity = new Float64Array(count);
  const wall = new Float64Array(count);
  const envelope = new Float64Array(count);
  const opening = new Float64Array(count);
  return (contact: Float64Array) => {
    route.stations.forEach(({ radius }, i) => {
      const target = Math.max(0, contact[i] - radius);
      const rate = target >= damped[i] ? 1.24 : 0.49;
      const delta = damped[i] - target;
      const decay = Math.exp(-rate);
      const slope = velocity[i] + rate * delta;
      damped[i] = Math.max(0, target + (delta + slope) * decay);
      velocity[i] = (velocity[i] - rate * slope) * decay;
      if (target === 0 && damped[i] < 0.000025) { damped[i] = 0; velocity[i] = 0; }
      wall[i] = Math.max(target, damped[i]);
      envelope[i] = contact[i] > 0 ? contact[i] + CONTACT_CLEARANCE : 0;
      opening[i] = Math.max(radius + wall[i], envelope[i]);
    });
    return { wall, envelope, opening };
  };
}
