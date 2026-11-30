import { Vector3 } from 'three';
import { abdominalSurface, createAbdominalResponse } from './pelvic-abdomen.ts';
import type { DistanceSegment, DistanceSegmentId } from './pelvic-distance-route.ts';
import { moldEntrySpan } from './pelvic-entry-plane.ts';
import { moldRadius, type MoldProfile } from './pelvic-mold.ts';
import { createOrganMotion, type EditableSegment, type OrganTracks } from './pelvic-organ-motion.ts';
import { APPROACH_END, RECIPROCATION_PEAK, RECIPROCATION_START, RECIPROCATION_WITHDRAWAL,
  reciprocatingAdvance } from './pelvic-reciprocation.ts';
import { placeRigidMold, rigidMoldFits } from './pelvic-rigid-mold.ts';
import { createTissueResponse } from './pelvic-tissue-response.ts';
import { createWallResponse } from './pelvic-wall-response.ts';
import { analCanalStations, ileocecalBoundary, ILEOCECAL_REGION, packStationFrames, relaxedCenters, reshapeRoute,
  smoothStep, stationAt, type Route, type Station } from './pelvic-route.ts';
import type { Reference } from './pelvic-reference.ts';
import { STEPS, type Vec } from './pelvic-solver.ts';

export const REST_OFFSET = -0.018;
const BASE_CLEARANCE = 0.022;
const FULL_CLEARANCE = 0.01;
const MAX_CURVE_FILL = 0.77;

export type InsertionOptions = { scenario: 'reciprocating' | 'reference' | 'full';
  response: 'flexible' | 'firm'; tracks?: OrganTracks };
export const DEFAULT_INSERTION: InsertionOptions = { scenario: 'reference', response: 'flexible' };

function createContactResponse(full: boolean) {
  const minimum = full ? 0.49 : 0.58;
  function scale(station: Station, restRadius: number) {
    if (restRadius <= 0 || station.arc < -0.014) return 1;
    const inside = smoothStep((station.arc + 0.014) / 0.022);
    const excess = Math.max(0, restRadius - station.radius);
    const contactScale = 1 - Math.min(0.32, 0.52 * excess / restRadius) * inside;
    return Math.min(contactScale, MAX_CURVE_FILL / Math.max(1e-9, station.curvature * restRadius));
  }
  return { scale, minimum };
}

type ContactResponse = ReturnType<typeof createContactResponse>;

function ringsFit(route: Route, mold: MoldProfile, base: number, response: ContactResponse) {
  return mold.rings.every(ring => response.scale(stationAt(route, base + ring.height), ring.radius) >= response.minimum);
}

function poseFits(route: Route, mold: MoldProfile, advance: number, response: ContactResponse) {
  if (mold.rigid) return rigidMoldFits(route, mold, advance);
  const base = advance - mold.length;
  for (const station of route.stations) {
    if (station.arc > advance) break;
    if (station.arc < base) continue;
    if (response.scale(station, moldRadius(mold, station.arc - base)) < response.minimum) return false;
  }
  return ringsFit(route, mold, base, response);
}

function shapeWithLag(route: Route, targets: Vector3[], advance: number, lag: number, mold: MoldProfile, response: ContactResponse) {
  const shifts = route.stations.map((station, i) => {
    const offset = targets[i].clone().sub(station.point);
    const distance = offset.length();
    const local = Math.exp(-(((station.arc - advance + 0.026) / 0.054) ** 2));
    if (distance < 1e-6 || local < 0.002) return new Vector3();
    return offset.multiplyScalar(lag * local * Math.min(0.006 / distance, 1));
  });
  const maxShift = Math.max(...shifts.map(shift => shift.length()));
  for (let weight = 1; weight >= 0.0625; weight *= 0.5) {
    const candidate = reshapeRoute(route, route.stations.map((station, i) => station.point.clone().addScaledVector(shifts[i], weight)));
    if (poseFits(candidate, mold, advance, response)) return { shape: candidate, bendOffset: maxShift * weight };
  }
  return { shape: route, bendOffset: 0 };
}

function applyOrganMotion(route: Route, shifts: Vector3[], advance: number, mold: MoldProfile, response: ContactResponse) {
  const candidate = (weight: number) => reshapeRoute(route,
    route.stations.map((station, i) => station.point.clone().addScaledVector(shifts[i], weight)));
  let closest = candidate(1);
  if (poseFits(closest, mold, advance, response)) return { shape: closest, motionFraction: 1 };
  let min = 0, max = 1;
  closest = route;
  for (let i = 0; i < 7; i++) {
    const fraction = (min + max) / 2;
    const next = candidate(fraction);
    if (poseFits(next, mold, advance, response)) { closest = next; min = fraction; }
    else max = fraction;
  }
  return { shape: closest, motionFraction: min };
}

function sceneTravel(route: Route, mold: MoldProfile, full: boolean, response: ContactResponse) {
  const requestedLimit = mold.length + (full ? FULL_CLEARANCE : -BASE_CLEARANCE);
  const junction = ileocecalBoundary(route);
  const limit = Math.min(junction, requestedLimit);
  const candidates = route.stations.filter(station => station.arc <= limit);
  // Bound the swept mesh's inner bend. Also test all poses on the way there,
  // so a shaft that fails at an earlier bend cannot reappear farther down.
  let lastFit = 0;
  for (let advance = Math.min(limit, 0.001); lastFit < limit; advance = Math.min(limit, advance + 0.001)) {
    if (mold.rigid) {
      if (!rigidMoldFits(route, mold, advance)) return { maxAdvance: lastFit, bendLimited: true, junctionLimited: false };
    } else {
      for (const station of candidates) {
        if (station.arc >= advance) break;
        const radius = moldRadius(mold, mold.length - advance + station.arc);
        if (response.scale(station, radius) < response.minimum) {
          return { maxAdvance: lastFit, bendLimited: true, junctionLimited: false };
        }
      }
    }
    lastFit = advance;
  }
  return { maxAdvance: limit, bendLimited: false, junctionLimited: limit === junction };
}

function bendResistance(route: Route, advance: number) {
  const curvature = Math.max(...[0, 0.018, 0.036].map(offset => stationAt(route, advance - offset).curvature));
  return smoothStep((curvature - 8) / 42) * smoothStep(advance / 0.038);
}

function paceAtBends(route: Route, limit: number) {
  const divisions = Math.ceil(limit / 0.002);
  const effort = [0];
  for (let i = 1; i <= divisions; i++) {
    effort.push(effort[i - 1] + 1 + 2.4 * bendResistance(route, limit * i / divisions));
  }
  return (progress: number) => {
    const target = progress * effort[divisions];
    let low = 0, high = divisions;
    while (high - low > 1) {
      const mid = (low + high) >> 1;
      if (effort[mid] < target) low = mid;
      else high = mid;
    }
    return limit * (low + (target - effort[low]) / (effort[high] - effort[low])) / divisions;
  };
}

export const HIGH_EXPANSION_RATIO = 0.50;
export type SegmentReadout = DistanceSegment & { occupied: number; wallShift: number; expansionRatio: number };
export type InsertionFrame = {
  advance: number;
  inside: number;
  outside: number;
  fullyInside: boolean;
  baseCrossesEntry: boolean;
  pose: Float32Array;
  tip: Vec;
  tipSegment: DistanceSegment | undefined;
  atIleocecalBoundary: boolean;
  trail: number;
  trailCount: number;
  trailOpacity: number;
  scales: Float32Array;
  entryWidth: [rest: number, current: number] | undefined;
  analPose: Float32Array;
  analOpening: Float32Array;
  segments: SegmentReadout[];
  points: Map<string, Float32Array>;
  expansion: Map<string, Float32Array>;
  abdomen: Float32Array;
  bulge: number;
  abdomenPeak: Vec | undefined;
  bendOffset: number;
  motionFraction: number;
  organCenters: Map<DistanceSegmentId, Vec>;
  organOffsets: Map<EditableSegment, Vec>;
};

export function solveInsertionTimeline(reference: Reference, original: Route, mold: MoldProfile, options = DEFAULT_INSERTION) {
  const allowsFullEntry = options.scenario !== 'reference';
  const reciprocating = options.scenario === 'reciprocating';
  const loopStart = reciprocating ? RECIPROCATION_START : 0;
  const rigid = mold.rigid === true;
  const firm = options.response === 'firm' && !rigid;
  const contact = createContactResponse(allowsFullEntry);
  const route = allowsFullEntry ? reshapeRoute(original, relaxedCenters(original, 0.044, 0.52)) : original;
  const modeledTravel = ileocecalBoundary(route);
  const { maxAdvance, bendLimited, junctionLimited } = sceneTravel(route, mold, allowsFullEntry, contact);
  const bendPace = firm && maxAdvance > 0 ? paceAtBends(route, maxAdvance) : undefined;
  const pace = (progress: number) => {
    const linearAdvance = maxAdvance * progress;
    if (!bendPace) return linearAdvance;
    const easedAdvance = bendPace(progress);
    return reciprocating ? linearAdvance + (easedAdvance - linearAdvance) * 0.35 : easedAdvance;
  };
  const deformTissue = createTissueResponse(reference, original);
  const stations = route.stations;
  const restAnalPose = packStationFrames(analCanalStations(route));
  const analStationCount = restAnalPose.length / 9;
  const contactRadius = new Float64Array(stations.length);
  const respondToContact = createWallResponse(route);
  const surfaceStrain = new Float64Array(stations.length);
  const movingOrgans = Boolean(Object.values(options.tracks ?? {}).some(keys => keys.length));
  const moveOrgans = createOrganMotion(route, options.tracks, loopStart);
  const moveAbdomen = createAbdominalResponse(abdominalSurface(reference), route, movingOrgans ? route.length : maxAdvance);
  const lagCenters = firm ? relaxedCenters(route, 0.029, 0.48) : undefined;
  const holdStart = reciprocating ? RECIPROCATION_PEAK : firm ? 210 : 190;
  const withdrawStart = reciprocating ? RECIPROCATION_WITHDRAWAL : firm ? 229 : 210;
  const trailPoints: Vec[] = [];
  let trail = 0;
  let lag = 0;
  let previousAdvance = REST_OFFSET;
  const frames: InsertionFrame[] = [];

  for (let step = 0; step <= STEPS; step++) {
    const approach = smoothStep(step / APPROACH_END);
    const push = reciprocating ? reciprocatingAdvance(step, pace) :
      pace(smoothStep((step - APPROACH_END) / (holdStart - APPROACH_END)));
    const back = smoothStep((step - withdrawStart) / (285 - withdrawStart));
    const incoming = REST_OFFSET * (1 - approach) + push;
    const target = reciprocating ? incoming : incoming * (1 - back) + REST_OFFSET * back;
    const moving = reciprocating ? target > 0 && Math.abs(target - previousAdvance) > 0.00001 :
      (step > APPROACH_END && step < holdStart) || (step > withdrawStart && target > 0);
    previousAdvance = target;
    const lagTarget = firm && moving ? bendResistance(route, target) : 0;
    lag += (lagTarget - lag) * (lagTarget > lag ? 0.21 : 0.16);
    if (lag < 0.003 || target <= 0) lag = 0;
    const bend = lagCenters && lag > 0
      ? shapeWithLag(route, lagCenters, target, lag, mold, contact) : { shape: route, bendOffset: 0 };
    const shifts = moveOrgans.offsets(step);
    const { shape, motionFraction } = shifts ? applyOrganMotion(bend.shape, shifts, target, mold, contact)
      : { shape: bend.shape, motionFraction: 1 };
    const junction = ileocecalBoundary(shape);
    const advance = Math.min(target, junction);
    const base = advance - mold.length;
    const placement = rigid ? placeRigidMold(shape, advance, mold.length) : undefined;
    const inside = placement ? mold.length - placement.entryHeight : Math.min(mold.length, Math.max(0, advance));
    const tip = (placement?.tip ?? stationAt(shape, advance).point).toArray();
    if (step === 0 || advance > trail) trailPoints.push(tip);
    trail = Math.max(advance, trail);

    const ringStations = mold.rings.map(ring => placement ? placement.ringAt(ring.height) : stationAt(shape, base + ring.height));
    const scales = Float32Array.from(mold.rings, (ring, index) => rigid ? 1 : contact.scale(ringStations[index], ring.radius));
    const entry = shape.stations[0];
    const { minimum, baseCrossesEntry } = moldEntrySpan(mold, ringStations, scales, entry);
    const fullyInside = inside >= mold.length && minimum >= 0;
    const restRadius = moldRadius(mold, mold.length - inside);
    const crossesEntry = placement ? inside < mold.length : base <= 0;
    const entryWidth: InsertionFrame['entryWidth'] = inside > 0 && crossesEntry ?
      [2 * restRadius, 2 * restRadius * (rigid ? 1 : contact.scale(entry, restRadius))] : undefined;

    shape.stations.forEach((station, i) => {
      const height = placement ? placement.heightAt(station.point) : station.arc - base;
      const radius = placement && station.arc > advance ? 0 : moldRadius(mold, height);
      const squeezed = placement && radius > 0 ? radius + placement.radialOffset(station.point, height) :
        radius * contact.scale(station, radius);
      contactRadius[i] = squeezed;
    });
    const { wall, envelope: contactEnvelope, opening } = respondToContact(contactRadius);
    shape.stations.forEach((station, i) => {
      const forward = Math.max(0, route.stations[i].point.x - station.point.x);
      surfaceStrain[i] = wall[i] + 0.32 * forward;
    });

    let occupiedTo = mold.length - inside;
    const segments: SegmentReadout[] = shape.segments.map(segment => {
      let occupied = Math.max(0, Math.min(segment.end, advance) - Math.max(segment.start, base));
      if (placement) {
        const height = segment.end >= advance ? mold.length : placement.heightAt(stationAt(shape, segment.end).point);
        const end = Math.min(mold.length, Math.max(occupiedTo, height));
        occupied = end - occupiedTo;
        occupiedTo = end;
      }
      return { ...segment, occupied, wallShift: 0, expansionRatio: 0 };
    });
    shape.stations.forEach((station, i) => {
      const readout = segments.find(segment => station.arc >= segment.start && station.arc < segment.end);
      if (!readout) return;
      readout.wallShift = Math.max(readout.wallShift, wall[i]);
      readout.expansionRatio = Math.max(readout.expansionRatio, wall[i] / stations[i].radius);
    });
    const { points, expansion } = deformTissue(shape, wall, contactEnvelope);
    const { offsets: abdomen, bulge, peak: abdomenPeak } = moveAbdomen(surfaceStrain);
    const organCenters = new Map(moveOrgans.centers.map(({ id, index }) => [id, shape.stations[index].point.toArray()]));
    const organOffsets = new Map(moveOrgans.centers.map(({ id, index }) => {
      const { x, y, z } = shape.stations[index].point.clone().sub(bend.shape.stations[index].point);
      return [id, [-x * 1000, -y * 1000, z * 1000] as Vec];
    }));
    const analPose = shape === route ? restAnalPose : packStationFrames(shape.stations.slice(0, analStationCount));
    const analOpening = new Float32Array(opening.subarray(0, analStationCount));
    const atIleocecalBoundary = advance === junction;
    const tipSegment = atIleocecalBoundary ? shape.segments.find(segment => segment.id === ILEOCECAL_REGION) :
      advance >= 0 ? shape.segments.find(segment => advance < segment.end) : undefined;
    const trailOpacity = reciprocating ? 0 : 1 - smoothStep((step - 282) / 18);
    frames.push({ advance, inside, outside: mold.length - inside, fullyInside, baseCrossesEntry,
      pose: packStationFrames(ringStations), tip, tipSegment, atIleocecalBoundary, trail, trailCount: trailPoints.length,
      trailOpacity, scales, entryWidth, analPose, analOpening, segments, points, expansion, abdomen, bulge, abdomenPeak,
      bendOffset: bend.bendOffset, motionFraction, organCenters, organOffsets });
  }
  return { frames, maxAdvance, bendLimited, junctionLimited, routeLength: route.length, modeledTravel,
    holdStart, withdrawStart, loopStart, trailPoints };
}
