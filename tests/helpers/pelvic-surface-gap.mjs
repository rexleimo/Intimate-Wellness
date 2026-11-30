import { profileRadius } from '../../app/contact-profile.ts';

/** Independent exhaustive check of displayed vertices, face centers and edges against the displayed prop axis. */
export function pelvicSurfaceGap(part, frame, profile) {
  const positions = frame.surfacePoints?.get(part.id) ?? new Float32Array(part.points.flat());
  const vertices = part.points.map((_point, index) => Array.from(positions.subarray(index * 3, index * 3 + 3)));
  const points = [...vertices];
  for (const face of part.faces) {
    points.push([0, 1, 2].map(axis => face.reduce((sum, index) => sum + vertices[index][axis] / 3, 0)));
    for (let edge = 0; edge < 3; edge++) points.push([0, 1, 2].map(axis => (vertices[face[edge]][axis] + vertices[face[(edge + 1) % 3]][axis]) / 2));
  }
  let minimum = Infinity;
  const pose = frame.pose;
  for (const point of points) {
    let best = Infinity, selected = -1, weight = 0, raw = 0;
    for (let segment = 0; segment < profile.rings.length - 1; segment++) {
      const at = segment * 9;
      const dx = pose[at + 9] - pose[at], dy = pose[at + 10] - pose[at + 1], dz = pose[at + 11] - pose[at + 2];
      const t = ((point[0] - pose[at]) * dx + (point[1] - pose[at + 1]) * dy + (point[2] - pose[at + 2]) * dz) / Math.max(1e-12, dx * dx + dy * dy + dz * dz);
      const w = Math.max(0, Math.min(1, t));
      const distance = Math.hypot(point[0] - pose[at] - w * dx, point[1] - pose[at + 1] - w * dy, point[2] - pose[at + 2] - w * dz);
      if (distance < best) { best = distance; selected = segment; weight = w; raw = t; }
    }
    if (selected === 0 && raw < 0 || selected === profile.rings.length - 2 && raw > 1) continue;
    const height = profile.rings[selected].height * (1 - weight) + profile.rings[selected + 1].height * weight;
    minimum = Math.min(minimum, best - profileRadius(profile, height));
  }
  return minimum;
}
