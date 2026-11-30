import { contactBowelAnatomy } from './contact-anatomy.ts';
import { bindContactPart, deformContactPart } from './contact-deformation.ts';
import { CONTACT_HOLD_START, CONTACT_WITHDRAW_START, solveContactTimeline } from './contact-mechanics.ts';
import { DEFAULT_CONTACT_SETTINGS, type ContactSettings } from './contact-types.ts';
import { abdominalSurface } from './pelvic-abdomen.ts';
import type { DistanceRoute } from './pelvic-distance-route.ts';
import type { InsertionFrame } from './pelvic-insertion.ts';
import type { MoldProfile } from './pelvic-mold.ts';
import type { Reference } from './pelvic-reference.ts';
import { analCanalStations, ileocecalBoundary, packStationFrames, stationAt, type Route } from './pelvic-route.ts';

function pelvicAxes(points: Float32Array) {
  const converted = new Float32Array(points.length);
  for (let i = 0; i < points.length; i += 3) converted.set([points[i + 2], points[i], points[i + 1]], i);
  return converted;
}

/** Adapt the shared contact solution to the original full-length view's frame contract. */
export function createLengthTimeline(reference: Reference, original: Route, route: DistanceRoute, mold: MoldProfile,
  settings: ContactSettings = DEFAULT_CONTACT_SETTINGS) {
  const anatomy = contactBowelAnatomy(reference, { original, distance: route });
  const timeline = solveContactTimeline(anatomy, mold, settings, 'prescribed');
  const realParts = new Set(reference.parts.map(part => part.id.slice(4)));
  const bindings = anatomy.parts.filter(part => realParts.has(part.id)).map(part => ({ part, binding: bindContactPart(part, anatomy) }));
  const rest = analCanalStations(original), analPose = packStationFrames(rest);
  const entry = original.stations[0], inward = entry.normal.clone().cross(entry.binormal);
  const surface = abdominalSurface(reference), scales = new Float32Array(mold.rings.length).fill(1);
  const organCenters: InsertionFrame['organCenters'] = new Map(route.segments.map(segment =>
    [segment.id, stationAt(route, (segment.start + segment.end) / 2).point.toArray()]));
  const organOffsets: InsertionFrame['organOffsets'] = new Map();
  const frames: InsertionFrame[] = timeline.frames.map(state => {
    const points = new Map<string, Float32Array>(), expansion = new Map<string, Float32Array>();
    for (const { part, binding } of bindings) {
      const deformed = deformContactPart(part, binding, state, anatomy);
      if (deformed) { points.set(part.id, pelvicAxes(deformed.points)); expansion.set(part.id, deformed.expansion); }
    }
    const segments = route.segments.map(segment => ({ ...segment,
      occupied: Math.max(0, Math.min(segment.end, state.advance) - Math.max(segment.start, state.advance - state.inside)),
      wallShift: 0, expansionRatio: 0 }));
    anatomy.stations.forEach((station, i) => {
      const segment = segments.find(segment => segment.id === station.organ);
      if (segment) { segment.wallShift = Math.max(segment.wallShift, state.field[i * 4]); segment.expansionRatio = Math.max(segment.expansionRatio, state.field[i * 4] / station.radius); }
    });
    let cursor = 0;
    const analOpening = Float32Array.from(rest, station => {
      while (cursor < anatomy.stations.length - 2 && anatomy.stations[cursor + 1].arc < station.arc) cursor++;
      const left = anatomy.stations[cursor], right = anatomy.stations[cursor + 1];
      const weight = Math.max(0, Math.min(1, (station.arc - left.arc) / (right.arc - left.arc)));
      const opening = (i: number) => Math.max(state.field[i * 4 + 2] + state.field[i * 4], state.field[i * 4 + 1]);
      return opening(cursor) * (1 - weight) + opening(cursor + 1) * weight;
    });
    const pose = pelvicAxes(state.pose), tip = Array.from(pose.subarray(pose.length - 9, pose.length - 6)) as InsertionFrame['tip'];
    const baseDistance = (pose[0] - entry.point.x) * inward.x + (pose[1] - entry.point.y) * inward.y + (pose[2] - entry.point.z) * inward.z;
    const baseExtent = mold.rings[0].radius * Math.hypot(pose[3] * inward.x + pose[4] * inward.y + pose[5] * inward.z,
      pose[6] * inward.x + pose[7] * inward.y + pose[8] * inward.z);
    let peak = 0;
    state.abdomen.forEach((offset, i) => { if (offset > state.abdomen[peak]) peak = i; });
    return { advance: state.advance, inside: state.inside, outside: state.outside, fullyInside: state.fullyInside,
      baseCrossesEntry: baseDistance - baseExtent <= 0 && baseDistance + baseExtent >= 0,
      pose, tip, tipSegment: route.segments.find(segment => segment.id === state.tipOrgan), scales, segments, analPose, analOpening,
      abdomen: state.abdomen, bulge: state.bulge, abdomenPeak: state.bulge > 0 ? surface.points[peak] : undefined,
      points, expansion, entryWidth: undefined, atIleocecalBoundary: false,
      trail: 0, trailCount: 0, trailOpacity: 0, bendOffset: 0, motionFraction: 1, organCenters, organOffsets };
  });
  return { frames, maxAdvance: timeline.maxAdvance, bendLimited: false, junctionLimited: false, routeLength: route.length,
    modeledTravel: ileocecalBoundary(original), holdStart: CONTACT_HOLD_START, withdrawStart: CONTACT_WITHDRAW_START, loopStart: 0, trailPoints: [] };
}
