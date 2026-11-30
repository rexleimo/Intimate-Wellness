export type V3 = [number, number, number];
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, scale: number): V3 => [a[0] * scale, a[1] * scale, a[2] * scale];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const length = (a: V3) => Math.hypot(...a);
export const unit = (a: V3): V3 => {
  const magnitude = length(a);
  if (magnitude < 1e-14) throw new Error('Degenerate model direction');
  return mul(a, 1 / magnitude);
};
export const mix = (a: V3, b: V3, t: number): V3 => add(mul(a, 1 - t), mul(b, t));
