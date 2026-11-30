import { Vector3 } from 'three';
import { moldRadius, type MoldProfile } from './pelvic-mold.ts';
import { stationAt, type Route } from './pelvic-route.ts';

const MAX_EXPANDED_BEND_FILL = 0.62;

export function placeRigidMold(route: Pick<Route, 'stations'>, advance: number, length: number) {
  const entry = route.stations[0];
  const inward = entry.normal.clone().cross(entry.binormal);
  const tip = stationAt(route, advance).point;
  const axis = advance > 0 ? tip.clone().sub(stationAt(route, Math.max(0, advance - length)).point).normalize() : inward;
  const base = tip.clone().addScaledVector(axis, -length);
  const normal = entry.normal.clone().addScaledVector(axis, -entry.normal.dot(axis)).normalize();
  const binormal = axis.clone().cross(normal);
  const inlet = entry.point.clone().sub(base).dot(inward) / Math.max(1e-9, axis.dot(inward));
  const entryHeight = Math.max(0, Math.min(length, inlet));
  const offset = new Vector3();

  function heightAt(point: Vector3) {
    return offset.subVectors(point, base).dot(axis);
  }

  function radialOffset(point: Vector3, height: number) {
    return offset.subVectors(point, base).addScaledVector(axis, -height).length();
  }

  function ringAt(height: number) {
    return { ...entry, point: base.clone().addScaledVector(axis, height), normal, binormal };
  }

  return { tip, entryHeight, heightAt, radialOffset, ringAt };
}

export function rigidMoldFits(route: Route, mold: MoldProfile, advance: number) {
  const placement = placeRigidMold(route, advance, mold.length);
  for (const station of route.stations) {
    if (station.arc >= advance) break;
    const height = placement.heightAt(station.point);
    const radius = moldRadius(mold, height);
    if (!radius) continue;
    const offset = placement.radialOffset(station.point, height);
    // Check the axis against the lumen and the swept wall envelope against the modeled bend.
    if (offset > station.radius || (radius + offset) * station.curvature > MAX_EXPANDED_BEND_FILL) return false;
  }
  return true;
}
