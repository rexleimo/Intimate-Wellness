import { RAPIER as R } from './pelvic-wasm-runtime.ts';
import { entranceDirection, profileRadius } from './contact-profile.ts';
import { add, cross, dot, length, mul, sub, unit } from './contact-math.ts';
import type { ContactAnatomy, ContactLoading, ContactProfile, ContactSettings, V3 } from './contact-types.ts';

const vector = (p: V3) => ({ x: p[0], y: p[1], z: p[2] });
const array = (p: R.Vector): V3 => [p.x, p.y, p.z];
const rotate = (p: V3, q: R.Rotation): V3 => {
  const t = mul(cross([q.x, q.y, q.z], p), 2);
  return add(p, add(mul(t, q.w), cross([q.x, q.y, q.z], t)));
};
function orientation(n: V3, b: V3, d: V3): R.Rotation {
  const trace = n[0] + b[1] + d[2];
  let q: R.Rotation;
  if (trace > 0) { const s = Math.sqrt(trace + 1) * 2; q = { w: s / 4, x: (b[2] - d[1]) / s, y: (d[0] - n[2]) / s, z: (n[1] - b[0]) / s }; }
  else if (n[0] > b[1] && n[0] > d[2]) { const s = Math.sqrt(1 + n[0] - b[1] - d[2]) * 2; q = { w: (b[2] - d[1]) / s, x: s / 4, y: (b[0] + n[1]) / s, z: (d[0] + n[2]) / s }; }
  else if (b[1] > d[2]) { const s = Math.sqrt(1 + b[1] - n[0] - d[2]) * 2; q = { w: (d[0] - n[2]) / s, x: (b[0] + n[1]) / s, y: s / 4, z: (d[1] + b[2]) / s }; }
  else { const s = Math.sqrt(1 + d[2] - n[0] - b[1]) * 2; q = { w: (n[1] - b[0]) / s, x: (d[0] + n[2]) / s, y: (d[1] + b[2]) / s, z: s / 4 }; }
  return q;
}

/** Native rigid links and angular springs solve contact and bending in the same constraint island. */
export function createWasmPelvicRod(world: R.World, anatomy: ContactAnatomy, profile: ContactProfile, settings: ContactSettings, loading: ContactLoading = 'prescribed') {
  const entry = anatomy.stations[0], direction = entranceDirection(anatomy.stations, settings.angle);
  const normal = unit(sub(entry.normal, mul(direction, dot(entry.normal, direction)))), binormal = cross(direction, normal);
  const rotation = orientation(normal, binormal, direction), segments = Math.min(48, Math.max(12, Math.ceil(profile.length / 0.018)));
  const spacing = profile.length / segments, bodies: number[] = [], colliders: number[] = [];
  const zero = { x: 0, y: 0, z: 0 };
  for (let index = 0; index < (profile.rigid ? 1 : segments); index++) {
    const height = profile.rigid ? profile.length : (index + 0.5) * spacing;
    const point = add(entry.point, mul(direction, -0.018 - profile.length + height));
    const desc = R.RigidBodyDesc.dynamic()
      .setTranslation(...point).setRotation(rotation).setLinearDamping(5).setAngularDamping(5).setCcdEnabled(true).setCanSleep(true);
    const body = world.createRigidBody(desc); bodies.push(body.handle);
    const fromSegment = profile.rigid ? 0 : index, toSegment = profile.rigid ? segments : index + 1;
    for (let segment = fromSegment; segment < toSegment; segment++) {
      const from = segment * spacing, to = (segment + 1) * spacing;
      const cuts = [from, ...profile.rings.filter(ring => ring.height > from && ring.height < to).map(ring => ring.height), to];
      const vertices: number[] = [], sides = 48, enclosure = 1 / Math.cos(Math.PI / sides);
      for (const cut of cuts) for (let side = 0; side < sides; side++) {
        const angle = side * 2 * Math.PI / sides, radius = profileRadius(profile, cut) * enclosure;
        vertices.push(radius * Math.cos(angle), radius * Math.sin(angle), cut - height);
      }
      const shape = R.ColliderDesc.convexHull(Float32Array.from(vertices));
      if (!shape) throw new Error(`Invalid original-profile hull at segment ${segment}`);
      colliders.push(world.createCollider(shape.setDensity(1000).setFriction(settings.friction).setContactSkin(0.00015)
        .setCollisionGroups((1 << 16) | 2 | 4), body).handle);
    }
    if (index) {
      const previous = world.getRigidBody(bodies[index - 1]);
      const created = world.createImpulseJoint(R.JointData.spherical({ x: 0, y: 0, z: spacing / 2 }, { x: 0, y: 0, z: -spacing / 2 }), previous, body, true);
      // 0.21's newTyped mapping swaps the spherical/generic wrapper; use the explicit public wrapper.
      const joint = new R.SphericalImpulseJoint(world.impulseJoints.raw, world.bodies, created.handle);
      joint.setContactsEnabled(false);
      const radius = profileRadius(profile, index * spacing), stiffness = settings.rodYoung * Math.PI * radius ** 4 / (4 * spacing);
      const ia = previous.principalInertia(), ib = body.principalInertia();
      const effective = 1 / (1 / Math.max(1e-12, Math.max(ia.x, ia.y)) + 1 / Math.max(1e-12, Math.max(ib.x, ib.y)));
      for (const axis of [R.JointAxis.AngX, R.JointAxis.AngY]) {
        joint.configureMotorModel(axis, R.MotorModel.ForceBased);
        joint.configureMotorPosition(axis, 0, stiffness, 2 * Math.sqrt(stiffness * effective));
      }
    }
  }
  const driver = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(...array(world.getRigidBody(bodies[0]).translation())));
  driver.setRotation(rotation, true);
  const created = world.createImpulseJoint(R.JointData.prismatic(zero, zero, { x: 0, y: 0, z: 1 }), driver, world.getRigidBody(bodies[0]), true);
  const drive = new R.PrismaticImpulseJoint(world.impulseJoints.raw, world.bodies, created.handle);
  const stiffness = 100000, damping = 2 * Math.sqrt(stiffness * Math.max(0.001, world.getRigidBody(bodies[0]).mass()));
  drive.configureMotorModel(R.MotorModel.ForceBased); drive.configureMotorPosition(0, stiffness, damping);
  if (loading === 'force') drive.setMotorMaxForce(settings.drive);
  const driverHandle = driver.handle;
  function guide(current: R.World, depth: number) {
    const firstHeight = profile.rigid ? profile.length : spacing / 2;
    current.getRigidBody(driverHandle).setNextKinematicTranslation(vector(add(entry.point, mul(direction, depth - profile.length + firstHeight))));
    current.getRigidBody(driverHandle).setNextKinematicRotation(rotation);
  }
  function pose(current: R.World) {
    const result = new Float32Array(profile.rings.length * 9);
    profile.rings.forEach((ring, index) => {
      const segment = profile.rigid ? 0 : Math.min(segments - 1, Math.floor(ring.height / spacing));
      const body = current.getRigidBody(bodies[segment]), q = body.rotation();
      const height = profile.rigid ? profile.length : (segment + 0.5) * spacing;
      result.set([...add(array(body.translation()), rotate([0, 0, ring.height - height], q)), ...rotate([1, 0, 0], q), ...rotate([0, 1, 0], q)], index * 9);
    });
    return result;
  }
  function residual(current: R.World) {
    let error = 0;
    for (let index = 1; index < bodies.length; index++) {
      const a = current.getRigidBody(bodies[index - 1]), b = current.getRigidBody(bodies[index]);
      const end = add(array(a.translation()), rotate([0, 0, spacing / 2], a.rotation()));
      const start = add(array(b.translation()), rotate([0, 0, -spacing / 2], b.rotation()));
      error = Math.max(error, length(sub(end, start)) / spacing);
    }
    return error;
  }
  return { bodies, colliders, direction, spacing, guide, pose, residual,
    depth(current: R.World) {
      return dot(sub(array(current.getRigidBody(bodies[0]).translation()), entry.point), direction) + profile.length - (profile.rigid ? profile.length : spacing / 2);
    },
    stop(current: R.World) { for (const handle of bodies) { const body = current.getRigidBody(handle); body.setLinvel(zero, true); body.setAngvel(zero, true); } },
  };
}
