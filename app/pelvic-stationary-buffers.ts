import type { InsertionFrame } from './pelvic-insertion.ts';

function reuse(previous: Float32Array | undefined, current: Float32Array) {
  if (!previous || previous === current || previous.length !== current.length) return current;
  for (let i = 0; i < current.length; i++) if (current[i] !== previous[i]) return current;
  return previous;
}

/** Equal held/rest frames share immutable buffers, avoiding repeated normal and color uploads. */
export function reuseStationaryBuffers(frames: InsertionFrame[]) {
  for (let i = 1; i < frames.length; i++) {
    const previous = frames[i - 1], frame = frames[i];
    for (const key of ['pose','scales','analPose','analOpening','abdomen'] as const) frame[key] = reuse(previous[key], frame[key]);
    for (const key of ['points','expansion'] as const) {
      for (const [id, array] of frame[key]) frame[key].set(id, reuse(previous[key].get(id), array));
    }
  }
}
