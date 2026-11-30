import { profileRadius } from './contact-profile.ts';
import type { ContactProfile, V3 } from './contact-types.ts';
import type { PelvicRodQuery } from './pelvic-rod-query.ts';

/**
 * An interpolating display surface can cut inside the polyline that the solver keeps outside the prop.
 * Push refined vertices back out along the radial direction of the same prop query. Presentation only.
 */
export function clearDisplayOfProp(points: V3[], query: PelvicRodQuery, profile: ContactProfile) {
  for (const point of points) {
    const hit = query.closest(point, undefined, true);
    if (!hit) continue;
    const radius = profileRadius(profile, hit.height);
    if (radius <= 0) continue;
    let dx = point[0] - hit.point[0], dy = point[1] - hit.point[1], dz = point[2] - hit.point[2];
    let distance = Math.hypot(dx, dy, dz);
    if (distance >= radius) continue;
    if (distance < 1e-9) {
      // Exactly on the axis: use any direction orthogonal to the local tangent.
      const tangent = hit.tangent;
      let ax = 0, ay = 0, az = 0;
      if (Math.abs(tangent[0]) <= Math.abs(tangent[1]) && Math.abs(tangent[0]) <= Math.abs(tangent[2])) ax = 1;
      else if (Math.abs(tangent[1]) <= Math.abs(tangent[2])) ay = 1;
      else az = 1;
      dx = ay * tangent[2] - az * tangent[1];
      dy = az * tangent[0] - ax * tangent[2];
      dz = ax * tangent[1] - ay * tangent[0];
      distance = Math.max(1e-9, Math.hypot(dx, dy, dz));
    }
    const scale = (radius + 1e-6) / distance;
    point[0] = hit.point[0] + dx * scale;
    point[1] = hit.point[1] + dy * scale;
    point[2] = hit.point[2] + dz * scale;
  }
}
