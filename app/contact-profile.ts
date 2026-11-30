import { add, clamp, cross, dot, length, mix, mul, sub, unit } from './contact-math.ts';
import type { ContactProfile, ContactStation, V3 } from './contact-types.ts';

export function profileRadius(profile: ContactProfile, height: number) {
  if (height < 0 || height > profile.length) return 0;
  let low = 0, high = profile.rings.length - 1;
  while (high - low > 1) { const middle = (low + high) >> 1; if (profile.rings[middle].height <= height) low = middle; else high = middle; }
  const a = profile.rings[low], b = profile.rings[high];
  const weight = clamp((height - a.height) / Math.max(1e-12, b.height - a.height));
  return a.radius + (b.radius - a.radius) * weight;
}

/** Exact derivative on the current piece of the rendered, piecewise-linear prop profile. */
export function profileSlope(profile: ContactProfile, height: number) {
  if (height < 0 || height > profile.length) return 0;
  let low = 0, high = profile.rings.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (profile.rings[middle].height <= height) low = middle; else high = middle;
  }
  const a = profile.rings[low], b = profile.rings[high];
  return (b.radius - a.radius) / Math.max(1e-12, b.height - a.height);
}

/** Exact frustum integration of the piecewise-linear radius, including the finite volume around a zero-radius tip. */
export function profileVolume(profile: ContactProfile, from: number, to: number) {
  const low = Math.max(0, from), high = Math.min(profile.length, to);
  if (high <= low) return 0;
  const cuts = [low, ...profile.rings.filter(ring => ring.height > low && ring.height < high).map(ring => ring.height), high];
  let volume = 0;
  for (let index = 1; index < cuts.length; index++) {
    const a = profileRadius(profile, cuts[index - 1]), b = profileRadius(profile, cuts[index]);
    volume += Math.PI * (cuts[index] - cuts[index - 1]) * (a * a + a * b + b * b) / 3;
  }
  return volume;
}

export function entranceDirection(stations: ContactStation[], angle: number) {
  const radians = angle * Math.PI / 180;
  return unit(add(mul(stations[0].tangent, Math.cos(radians)), mul(stations[0].normal, Math.sin(radians))));
}

export function sampleContactPath(stations: ContactStation[], arc: number, angle: number) {
  const entry = stations[0];
  if (arc < 0) return { point: add(entry.point, mul(entranceDirection(stations, angle), arc)), tangent: entranceDirection(stations, angle), normal: entry.normal };
  let low = 0, high = stations.length - 1;
  while (high - low > 1) { const middle = (low + high) >> 1; if (stations[middle].arc <= arc) low = middle; else high = middle; }
  const a = stations[low], b = stations[high], weight = clamp((arc - a.arc) / Math.max(1e-12, b.arc - a.arc));
  const offset = Math.sin(angle * Math.PI / 180) * arc * Math.exp(-arc / 0.045);
  const derivative = Math.sin(angle * Math.PI / 180) * Math.exp(-arc / 0.045) * (1 - arc / 0.045);
  const tangent = unit(add(mix(a.tangent, b.tangent, weight), mul(entry.normal, derivative)));
  const normal = unit(sub(mix(a.normal, b.normal, weight), mul(tangent, dot(mix(a.normal, b.normal, weight), tangent))));
  return { point: add(mix(a.point, b.point, weight), mul(entry.normal, offset)), tangent, normal };
}

export function contactPose(stations: ContactStation[], profile: ContactProfile, depth: number, angle: number) {
  const pose = new Float32Array(profile.rings.length * 9), entry = stations[0];
  const direction = entranceDirection(stations, angle);
  const rigidNormal = unit(sub(entry.normal, mul(direction, dot(entry.normal, direction))));
  const rigidBinormal = cross(direction, rigidNormal);
  let clearance = Infinity;
  profile.rings.forEach((ring, index) => {
    const arc = depth - profile.length + ring.height;
    const sample = profile.rigid ? { point: add(entry.point, mul(direction, arc)), tangent: direction, normal: rigidNormal } : sampleContactPath(stations, arc, angle);
    const binormal = profile.rigid ? rigidBinormal : cross(sample.tangent, sample.normal);
    pose.set([...sample.point, ...sample.normal, ...binormal], index * 9);
    const centerDistance = dot(sub(sample.point, entry.point), entry.tangent);
    const radiusAcross = ring.radius * Math.hypot(dot(sample.normal, entry.tangent), dot(binormal, entry.tangent));
    clearance = Math.min(clearance, centerDistance - radiusAcross);
  });
  return { pose, clearance };
}

export function stationContact(stations: ContactStation[], station: ContactStation, profile: ContactProfile, depth: number, angle: number) {
  if (depth <= 0 || (!profile.rigid && station.arc > depth)) return { radius: 0, offset: 0 };
  const direction = entranceDirection(stations, angle);
  const axial = profile.rigid ? dot(sub(station.point, stations[0].point), direction) : station.arc;
  const height = profile.length - depth + axial;
  const radius = profileRadius(profile, height);
  if (radius <= 0) return { radius: 0, offset: 0 };
  const axisPoint = profile.rigid ? add(stations[0].point, mul(direction, axial)) : sampleContactPath(stations, station.arc, angle).point;
  const offset = length(sub(station.point, axisPoint));
  // An axial projection is only a candidate: the finite prop must also reach this section radially.
  if (profile.rigid && offset > radius + station.radius + station.thickness) return { radius: 0, offset: 0 };
  return { radius, offset };
}

export function nearestStation(stations: ContactStation[], point: V3) {
  let closest = 0, distance = Infinity;
  stations.forEach((station, index) => { const next = length(sub(point, station.point)); if (next < distance) { closest = index; distance = next; } });
  return closest;
}
