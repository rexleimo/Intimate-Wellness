import { Vector3 } from 'three';
import { BOWEL_ROUTE, smoothStep, type Route, type SegmentId } from './pelvic-route.ts';
import { STEPS, type Vec } from './pelvic-solver.ts';

export type EditableSegment = Exclude<SegmentId, 'anal'>;
export const EDITABLE_SEGMENTS = BOWEL_ROUTE.filter(segment => segment.id !== 'anal');
const trackStorage = 'pelvic-study-organ-motion-v1';
export const MOTION_LIMIT_MM = 18;
export type MotionKey = { frame: number; offset: Vec };
export type OrganTracks = Partial<Record<EditableSegment, MotionKey[]>>;
const zero: Vec = [0, 0, 0];

function interpolateMotion(keys: MotionKey[], frame: number, start: MotionKey, end: MotionKey): Vec {
  if (frame <= start.frame) return start.offset;
  if (frame >= end.frame) return end.offset;
  const before = keys.findLast(key => key.frame < frame && key.frame > start.frame) ?? start;
  const after = keys.find(key => key.frame >= frame && key.frame < end.frame) ?? end;
  const t = smoothStep((frame - before.frame) / (after.frame - before.frame));
  return before.offset.map((value, i) => value + (after.offset[i] - value) * t) as Vec;
}

const startKey: MotionKey = { frame: 0, offset: zero };
const endKey: MotionKey = { frame: STEPS, offset: zero };

export function sampleOrganMotion(keys: MotionKey[] | undefined, frame: number, loopStart = 0): Vec {
  if (!keys?.length) return zero;
  if (!loopStart) return interpolateMotion(keys, frame, startKey, endKey);
  const seam = { frame: loopStart, offset: interpolateMotion(keys, loopStart, startKey, endKey) };
  return frame <= loopStart ? interpolateMotion(keys, frame, startKey, seam) :
    interpolateMotion(keys, frame, seam, { frame: STEPS, offset: seam.offset });
}

export function loadOrganTracks(): OrganTracks {
  try {
    const data: unknown = JSON.parse(window.localStorage.getItem(trackStorage) ?? '{}');
    if (!data || typeof data !== 'object') return {};
    const result: OrganTracks = {};
    for (const { id } of EDITABLE_SEGMENTS) {
      const stored = (data as Partial<Record<EditableSegment, unknown>>)[id];
      if (!Array.isArray(stored)) continue;
      const keys = new Map<number, MotionKey>();
      for (const key of stored) {
        if (!key || !Number.isInteger(key.frame) || key.frame <= 0 || key.frame >= STEPS ||
          !Array.isArray(key.offset) || key.offset.length !== 3 ||
          !key.offset.every((value: number) => Number.isFinite(value) && Math.abs(value) <= MOTION_LIMIT_MM)) continue;
        keys.set(key.frame, { frame: key.frame, offset: key.offset });
      }
      if (keys.size) result[id] = [...keys.values()].sort((a, b) => a.frame - b.frame);
    }
    return result;
  } catch {
    return {};
  }
}

export function saveOrganTracks(tracks: OrganTracks) {
  try { window.localStorage.setItem(trackStorage, JSON.stringify(tracks)); } catch { /* Preserve the in-memory session. */ }
}

export function createOrganMotion(route: Route, tracks: OrganTracks | undefined, loopStart = 0) {
  const centers = EDITABLE_SEGMENTS.map(({ id }) => {
    const segment = route.segments.find(value => value.id === id)!;
    const middle = (segment.start + segment.end) / 2;
    let index = route.stations.findIndex(station => station.arc >= middle);
    if (route.stations[index].arc - middle > middle - route.stations[index - 1].arc) index--;
    return { id, index };
  });
  const anchors = [route.segments[0].end, ...centers.map(({ index }) => route.stations[index].arc), route.length];
  const active = centers.some(({ id }) => tracks?.[id]?.length);
  const anchorsAtStations = route.stations.map(({ arc }) => {
    const upper = Math.max(1, anchors.findIndex(anchor => anchor >= arc));
    const lower = upper - 1;
    return { lower, upper, fraction: smoothStep((arc - anchors[lower]) / (anchors[upper] - anchors[lower])) };
  });
  function offsets(frame: number) {
    if (!active) return undefined;
    const values = centers.map(({ id }) => sampleOrganMotion(tracks?.[id], frame, loopStart));
    if (!values.some(vector => vector.some(value => Math.abs(value) >= 0.002))) return undefined;
    const vectors = [zero, ...values, zero].map(([anterior, left, superior]) =>
      new Vector3(-anterior, -left, superior).multiplyScalar(0.001));
    return anchorsAtStations.map(({ lower, upper, fraction }) => vectors[lower].clone().lerp(vectors[upper], fraction));
  }
  return { centers, offsets };
}
