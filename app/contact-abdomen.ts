import { createAbdominalResponse } from './pelvic-abdomen.ts';
import type { ContactRoute, V3 } from './contact-types.ts';

/** Reuse the existing shell response after converting contact axes back to pelvic reference axes. */
export function createContactAbdominalResponse(anatomy: ContactRoute) {
  if (!anatomy.abdomen) return;
  const surface = { columns: anatomy.abdomen.columns, points: anatomy.abdomen.points.map(([x, y, z]): V3 => [z, x, y]) };
  const route = { stations: anatomy.stations.map(station => ({ arc: station.arc,
    point: { x: station.point[2], y: station.point[0], z: station.point[1] } })) };
  const respond = createAbdominalResponse(surface, route, anatomy.length);
  return (wall: Float64Array) => {
    const { offsets, bulge } = respond(wall);
    return { abdomen: offsets, bulge };
  };
}
