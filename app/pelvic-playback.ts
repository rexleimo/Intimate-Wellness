import { STEPS } from './pelvic-solver.ts';

const STEPS_PER_MS = 0.048;
const FRAME_WINDOW_MS = 450;
const SLOW_FRAME_MS = 24;
const PLAYBACK_SCALES = [1, 0.8, 0.64, 0.5];

export function playbackStep(offset: number, started: number, timestamp: number, speed = 1, loop = false, loopStart = 0) {
  // The first animation-frame timestamp can precede the effect that queued it.
  const elapsed = Math.max(0,timestamp-started);
  const advance = Math.floor(elapsed*STEPS_PER_MS*speed);
  const step = offset + advance;
  if (!loop || step < STEPS) return Math.min(STEPS, step);
  return loopStart + (step - STEPS) % (STEPS - loopStart);
}

export function playbackRenderScale(initial = 1) {
  let start: number | undefined;
  let frames = 0;
  let level = Math.max(0, PLAYBACK_SCALES.indexOf(initial));
  let stableWindows = 0;

  return (timestamp: number) => {
    start ??= timestamp;
    const elapsed = timestamp - start;
    if (elapsed > 0) frames++;
    if (elapsed < FRAME_WINDOW_MS) return PLAYBACK_SCALES[level];
    const average = elapsed / frames;
    if (average > SLOW_FRAME_MS) {
      stableWindows = 0;
      const estimatedScale = PLAYBACK_SCALES[level] * Math.sqrt(SLOW_FRAME_MS / average);
      const next = PLAYBACK_SCALES.findIndex(scale => scale <= estimatedScale);
      level = next < 0 ? PLAYBACK_SCALES.length - 1 : next;
    } else if (average < 18 && level > 0) {
      if (++stableWindows === 3) { level--; stableWindows = 0; }
    } else {
      stableWindows = 0;
    }
    start = timestamp;
    frames = 0;
    return PLAYBACK_SCALES[level];
  };
}
