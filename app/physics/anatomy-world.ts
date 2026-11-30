import RAPIER from "@dimforge/rapier3d-compat";
import * as T from "three";

export interface PhysicsContact {
  point: T.Vector3;
  normal: T.Vector3;
  depth: number;
}

export class AnatomyPhysicsWorld {
  private world?: RAPIER.World;
  private proxy?: RAPIER.RigidBody;
  private proxyCollider?: RAPIER.Collider;
  private readonly staticColliders: RAPIER.Collider[] = [];
  private ready = false;

  async init(): Promise<void> {
    if (this.ready) return;
    await RAPIER.init();
    this.world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    this.ready = true;
  }

  addStaticBounds(bounds: T.Box3): void {
    if (!this.world) return;
    const center = bounds.getCenter(new T.Vector3());
    const size = bounds.getSize(new T.Vector3()).multiplyScalar(0.5);
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(center.x, center.y, center.z));
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(size.x, size.y, size.z).setRestitution(0.05).setFriction(0.6),
      body,
    );
    this.staticColliders.push(collider);
  }

  createProxy(radius: number, halfHeight: number): void {
    if (!this.world || this.proxy) return;
    this.proxy = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    this.proxyCollider = this.world.createCollider(
      RAPIER.ColliderDesc.capsule(halfHeight, radius),
      this.proxy,
    );
  }

  setProxy(position: T.Vector3, rotation: T.Quaternion, radius: number, halfHeight: number): void {
    if (!this.world || !this.proxy) return;
    this.proxy.setNextKinematicTranslation({ x: position.x, y: position.y, z: position.z });
    this.proxy.setNextKinematicRotation({
      x: rotation.x,
      y: rotation.y,
      z: rotation.z,
      w: rotation.w,
    });
    if (this.proxyCollider) this.proxyCollider.setShape(new RAPIER.Capsule(halfHeight, radius));
  }

  step(dt: number): PhysicsContact[] {
    if (!this.world) return [];
    this.world.timestep = Math.min(Math.max(dt, 0), 1 / 30);
    this.world.step();
    if (!this.proxyCollider) return [];
    const contacts: PhysicsContact[] = [];
    this.world.contactPairsWith(this.proxyCollider, (other) => {
      this.world?.contactPair(this.proxyCollider!, other, (manifold) => {
        const normal = manifold.normal();
        for (let i = 0; i < manifold.numSolverContacts(); i += 1) {
          const point = manifold.solverContactPoint(i);
          if (!point) continue;
          contacts.push({
            point: new T.Vector3(point.x, point.y, point.z),
            normal: new T.Vector3(normal.x, normal.y, normal.z),
            depth: Math.max(0, -manifold.solverContactDist(i)),
          });
        }
      });
    });
    return contacts;
  }

  reset(): void {
    this.staticColliders.length = 0;
    if (!this.world) return;
    if (this.proxyCollider) this.world.removeCollider(this.proxyCollider, true);
    if (this.proxy) this.world.removeRigidBody(this.proxy);
    this.proxy = undefined;
    this.proxyCollider = undefined;
    this.world.free();
    this.world = new RAPIER.World({ x: 0, y: 0, z: 0 });
  }

  dispose(): void {
    this.reset();
    this.ready = false;
  }
}
