import { clamp, dot, length, mul, sub } from './contact-math.ts';
import type { ContactProfile, V3 } from './contact-types.ts';

/** Angles measured on the displayed centerline, not inferred tissue or material tolerances. */
export function contactShapeMetrics(profile: ContactProfile, pose: Float32Array, advance: number) {
  if (profile.rigid) return { turnDegrees: 0, minimumRadius: Infinity, sectionFold: false };
  const directions: { direction: V3; span: number; radius: number }[] = [];
  for (let i = 1; i < profile.rings.length; i++) {
    if (advance - profile.length + profile.rings[i].height < 0) continue;
    const delta = sub(Array.from(pose.subarray(i * 9, i * 9 + 3)) as V3,
      Array.from(pose.subarray((i - 1) * 9, (i - 1) * 9 + 3)) as V3);
    const span = length(delta);
    if (span > 1e-8) directions.push({ direction: mul(delta, 1 / span), span, radius: profile.rings[i].radius });
  }
  let turn = 0, minimumRadius = Infinity, sectionFold = false;
  directions.forEach((current, index) => {
    const fromEntry = Math.acos(clamp(dot(directions[0].direction, current.direction), -1, 1));
    turn = Math.max(turn, fromEntry);
    if (!index) return;
    const previous = directions[index - 1], change = Math.acos(clamp(dot(previous.direction, current.direction), -1, 1));
    if (change < 0.001) return;
    const radius = (previous.span + current.span) / (2 * change);
    minimumRadius = Math.min(minimumRadius, radius);
    if (radius <= Math.max(previous.radius, current.radius)) sectionFold = true;
  });
  return { turnDegrees: turn < 0.001 ? 0 : turn * 180 / Math.PI, minimumRadius, sectionFold };
}
