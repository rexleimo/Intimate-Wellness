import { add, length, mul, sub } from './contact-math.ts';
import type { ContactStation, PelvicFornix, V3 } from './contact-types.ts';

/** A smooth tube and annular vault, registered at the original entry and cervical collar. */
export function authoredVaginalWall({ entry, entranceRadii, fornix, rows, sides }: {
  entry: ContactStation; entranceRadii: [number, number]; fornix: PelvicFornix; rows: number; sides: number;
}): V3[] {
  const shoulder = rows - 7, roofRows = rows - 1 - shoulder;
  const roofHeight = 0.004 - fornix.cervicalOffset;
  const collarCenter = add(fornix.origin, mul(fornix.axis, fornix.cervicalOffset));
  const startTangent = mul(entry.tangent, length(sub(collarCenter, entry.point)));
  const endTangent = mul(fornix.axis, roofHeight * Math.PI * shoulder / roofRows);
  const points: V3[] = [];
  for (let row = 0; row < rows; row++) for (let side = 0; side < sides; side++) {
    const angle = side / sides * Math.PI * 2, cosine = Math.cos(angle), sine = Math.sin(angle);
    const radial = (radii: [number, number]) => add(mul(fornix.lateral, radii[0] * cosine), mul(fornix.anterior, -radii[1] * sine));
    if (row <= shoulder) {
      const start = add(entry.point, add(mul(entry.normal, entranceRadii[0] * cosine), mul(entry.binormal, entranceRadii[1] * sine)));
      const end = add(collarCenter, radial(fornix.outerRadii)), u = row / shoulder, u2 = u * u, u3 = u2 * u;
      points.push([0, 1, 2].map(axis => (2 * u3 - 3 * u2 + 1) * start[axis] + (u3 - 2 * u2 + u) * startTangent[axis] +
        (-2 * u3 + 3 * u2) * end[axis] + (u3 - u2) * endTangent[axis]) as V3);
    } else {
      const u = (row - shoulder) / roofRows, turn = Math.PI * u;
      const radii = fornix.outerRadii.map((outer, axis) => (outer + fornix.cervicalRadii[axis]) / 2 +
        (outer - fornix.cervicalRadii[axis]) / 2 * Math.cos(turn)) as [number, number];
      points.push(add(add(collarCenter, mul(fornix.axis, roofHeight * Math.sin(turn))), radial(radii)));
    }
  }
  return points;
}
