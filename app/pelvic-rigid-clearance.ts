import { add, cross, dot, mul, sub } from './contact-math.ts';
import type { ContactProfile, ContactStation, V3 } from './contact-types.ts';
import type { PelvicBoneQuery } from './pelvic-bone-query.ts';

/**
 * A lumen-enclosing wall with a fixed normal thickness must fit between a rigid
 * prop and bone. A prop point closer than that thickness supplies an obstruction
 * witness; denser sampling can find more witnesses but cannot create a false one.
 * Outside the open entrance there is no enclosing wall, so this bound does not apply.
 */
export function pelvicRigidClearance({ profile, depth, entry, direction, normal, thickness, bones }: {
  profile: ContactProfile; depth: number; entry: Pick<ContactStation, 'point' | 'tangent'>;
  direction: V3; normal: V3; thickness: number; bones: PelvicBoneQuery;
}) {
  const binormal = cross(direction, normal);
  for (const ring of profile.rings) {
    const center = add(entry.point, mul(direction, depth - profile.length + ring.height));
    for (let side = 0; side < 64; side++) {
      const angle = side * Math.PI / 32;
      const point = add(center, add(mul(normal, ring.radius * Math.cos(angle)), mul(binormal, ring.radius * Math.sin(angle))));
      if (dot(sub(point, entry.point), entry.tangent) <= thickness) continue;
      for (const hit of bones.query(point, thickness)) if (hit.gap < thickness) return { ...hit, point };
    }
  }
}
