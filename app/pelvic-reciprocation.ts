import { smoothStep } from './pelvic-route.ts';
import { STEPS } from './pelvic-solver.ts';

export const APPROACH_END = 36;
export const RECIPROCATION_START = 84;
export const RECIPROCATION_PARTIAL_PEAK = 158;
export const RECIPROCATION_PEAK = 213;
export const RECIPROCATION_WITHDRAWAL = 223;

const shallow = 0.24;
const turns = [
  [APPROACH_END, 0], [58, shallow], [RECIPROCATION_START, shallow],
  [112, 0.52], [133, 0.31], [RECIPROCATION_PARTIAL_PEAK, 0.63], [172, 0.43],
  [RECIPROCATION_PEAK, 1], [RECIPROCATION_WITHDRAWAL, 1], [274, shallow], [STEPS, shallow],
] as const;

export function reciprocatingAdvance(step: number, pace: (fraction: number) => number) {
  const next = turns.findIndex(([frame]) => frame >= step);
  if (next <= 0) return 0;
  const [start, from] = turns[next - 1];
  const [end, to] = turns[next];
  return pace(from + (to - from) * smoothStep((step - start) / (end - start)));
}
