import * as T from "three";

export interface CapsuleCollider {
  start: T.Vector3;
  end: T.Vector3;
  radius: number;
}

interface Binding {
  indices: number[];
  weights: number[];
}

interface DistanceConstraint {
  a: number;
  b: number;
  rest: number;
}

const EPSILON = 0.00001;

/** A small PBD lattice bound to a high-resolution display mesh. */
export class SoftBody {
  readonly geometry: T.BufferGeometry;
  private readonly base: Float32Array;
  private readonly positions: Float32Array;
  private readonly previous: Float32Array;
  private readonly rest: Float32Array;
  private readonly bindings: Binding[] = [];
  private readonly constraints: DistanceConstraint[] = [];
  private readonly min = new T.Vector3();
  private readonly max = new T.Vector3();
  private readonly resolution: number;

  constructor(geometry: T.BufferGeometry, resolution = 5) {
    this.geometry = geometry;
    this.resolution = resolution;
    const position = geometry.getAttribute("position") as T.BufferAttribute;
    this.base = new Float32Array(position.array);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    this.min.copy(box.min);
    this.max.copy(box.max);

    const count = resolution ** 3;
    this.positions = new Float32Array(count * 3);
    this.previous = new Float32Array(count * 3);
    this.rest = new Float32Array(count * 3);

    let cursor = 0;
    for (let z = 0; z < resolution; z += 1) {
      for (let y = 0; y < resolution; y += 1) {
        for (let x = 0; x < resolution; x += 1) {
          const px = T.MathUtils.lerp(this.min.x, this.max.x, x / (resolution - 1));
          const py = T.MathUtils.lerp(this.min.y, this.max.y, y / (resolution - 1));
          const pz = T.MathUtils.lerp(this.min.z, this.max.z, z / (resolution - 1));
          this.rest[cursor] = px;
          this.rest[cursor + 1] = py;
          this.rest[cursor + 2] = pz;
          cursor += 3;
        }
      }
    }
    this.positions.set(this.rest);
    this.previous.set(this.rest);

    for (let i = 0; i < position.count; i += 1) {
      this.bindings.push(this.bindVertex(position.getX(i), position.getY(i), position.getZ(i)));
    }

    const index = (x: number, y: number, z: number) => x + resolution * (y + resolution * z);
    for (let z = 0; z < resolution; z += 1) {
      for (let y = 0; y < resolution; y += 1) {
        for (let x = 0; x < resolution; x += 1) {
          const a = index(x, y, z);
          for (const [dx, dy, dz] of [
            [1, 0, 0],
            [0, 1, 0],
            [0, 0, 1],
            [1, 1, 0],
            [1, 0, 1],
            [0, 1, 1],
            [1, 1, 1],
          ]) {
            const nx = x + dx;
            const ny = y + dy;
            const nz = z + dz;
            if (nx >= resolution || ny >= resolution || nz >= resolution) continue;
            const b = index(nx, ny, nz);
            this.constraints.push({ a, b, rest: this.distance(a, b) });
          }
        }
      }
    }
  }

  step(dt: number, colliders: CapsuleCollider[], time: number): number {
    const stepSeconds = Math.min(Math.max(dt, 0), 1 / 30);
    const damping = 0.94;
    const restStrength = 0.055;
    let contactCount = 0;

    for (let i = 0; i < this.positions.length; i += 3) {
      const vx = (this.positions[i] - this.previous[i]) * damping;
      const vy = (this.positions[i + 1] - this.previous[i + 1]) * damping;
      const vz = (this.positions[i + 2] - this.previous[i + 2]) * damping;
      this.previous[i] = this.positions[i];
      this.previous[i + 1] = this.positions[i + 1];
      this.previous[i + 2] = this.positions[i + 2];
      const wave = Math.sin(time * 1.7 + this.rest[i + 1] * 22) * 0.000018;
      this.positions[i] += vx + (this.rest[i] - this.positions[i]) * restStrength + wave;
      this.positions[i + 1] += vy + (this.rest[i + 1] - this.positions[i + 1]) * restStrength;
      this.positions[i + 2] += vz + (this.rest[i + 2] - this.positions[i + 2]) * restStrength;
    }

    for (let iteration = 0; iteration < 4; iteration += 1) {
      for (const constraint of this.constraints) {
        const a = constraint.a * 3;
        const b = constraint.b * 3;
        const dx = this.positions[b] - this.positions[a];
        const dy = this.positions[b + 1] - this.positions[a + 1];
        const dz = this.positions[b + 2] - this.positions[a + 2];
        const distance = Math.hypot(dx, dy, dz);
        if (distance < EPSILON) continue;
        const correction = ((distance - constraint.rest) / distance) * 0.42;
        this.positions[a] += dx * correction;
        this.positions[a + 1] += dy * correction;
        this.positions[a + 2] += dz * correction;
        this.positions[b] -= dx * correction;
        this.positions[b + 1] -= dy * correction;
        this.positions[b + 2] -= dz * correction;
      }

      for (const collider of colliders) {
        for (let i = 0; i < this.positions.length; i += 3) {
          const closest = closestPointOnSegment(
            this.positions[i],
            this.positions[i + 1],
            this.positions[i + 2],
            collider,
          );
          let dx = this.positions[i] - closest.x;
          let dy = this.positions[i + 1] - closest.y;
          let dz = this.positions[i + 2] - closest.z;
          const distance = Math.hypot(dx, dy, dz);
          const minimum = collider.radius + 0.0015;
          if (distance >= minimum) continue;
          if (distance < EPSILON) {
            dx = 0;
            dy = 0;
            dz = 1;
          }
          const push = (minimum - distance) / Math.max(distance, EPSILON);
          this.positions[i] += dx * push;
          this.positions[i + 1] += dy * push;
          this.positions[i + 2] += dz * push;
          contactCount += 1;
        }
      }
    }

    this.writeGeometry(stepSeconds);
    return contactCount;
  }

  reset(): void {
    this.positions.set(this.rest);
    this.previous.set(this.rest);
    this.writeGeometry(0);
  }

  private bindVertex(x: number, y: number, z: number): Binding {
    const gx = clamp((x - this.min.x) / Math.max(this.max.x - this.min.x, EPSILON), 0, 1) * (this.resolution - 1);
    const gy = clamp((y - this.min.y) / Math.max(this.max.y - this.min.y, EPSILON), 0, 1) * (this.resolution - 1);
    const gz = clamp((z - this.min.z) / Math.max(this.max.z - this.min.z, EPSILON), 0, 1) * (this.resolution - 1);
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const z0 = Math.floor(gz);
    const x1 = Math.min(x0 + 1, this.resolution - 1);
    const y1 = Math.min(y0 + 1, this.resolution - 1);
    const z1 = Math.min(z0 + 1, this.resolution - 1);
    const tx = gx - x0;
    const ty = gy - y0;
    const tz = gz - z0;
    const corners = [
      [x0, y0, z0, (1 - tx) * (1 - ty) * (1 - tz)],
      [x1, y0, z0, tx * (1 - ty) * (1 - tz)],
      [x0, y1, z0, (1 - tx) * ty * (1 - tz)],
      [x1, y1, z0, tx * ty * (1 - tz)],
      [x0, y0, z1, (1 - tx) * (1 - ty) * tz],
      [x1, y0, z1, tx * (1 - ty) * tz],
      [x0, y1, z1, (1 - tx) * ty * tz],
      [x1, y1, z1, tx * ty * tz],
    ] as const;
    return {
      indices: corners.map(([cx, cy, cz]) => cx + this.resolution * (cy + this.resolution * cz)),
      weights: corners.map(([, , , weight]) => weight),
    };
  }

  private writeGeometry(_dt: number): void {
    const position = this.geometry.getAttribute("position") as T.BufferAttribute;
    const output = position.array as Float32Array;
    for (let vertex = 0; vertex < this.bindings.length; vertex += 1) {
      const binding = this.bindings[vertex];
      let x = 0;
      let y = 0;
      let z = 0;
      for (let corner = 0; corner < 8; corner += 1) {
        const particle = binding.indices[corner] * 3;
        const weight = binding.weights[corner];
        x += this.positions[particle] * weight;
        y += this.positions[particle + 1] * weight;
        z += this.positions[particle + 2] * weight;
      }
      output[vertex * 3] = x;
      output[vertex * 3 + 1] = y;
      output[vertex * 3 + 2] = z;
    }
    position.needsUpdate = true;
    this.geometry.computeVertexNormals();
    this.geometry.computeBoundingSphere();
  }

  private distance(a: number, b: number): number {
    return Math.hypot(
      this.rest[b * 3] - this.rest[a * 3],
      this.rest[b * 3 + 1] - this.rest[a * 3 + 1],
      this.rest[b * 3 + 2] - this.rest[a * 3 + 2],
    );
  }
}

function closestPointOnSegment(
  x: number,
  y: number,
  z: number,
  capsule: CapsuleCollider,
): T.Vector3 {
  const abx = capsule.end.x - capsule.start.x;
  const aby = capsule.end.y - capsule.start.y;
  const abz = capsule.end.z - capsule.start.z;
  const lengthSquared = abx * abx + aby * aby + abz * abz;
  const t =
    lengthSquared < EPSILON
      ? 0
      : clamp(
          ((x - capsule.start.x) * abx + (y - capsule.start.y) * aby + (z - capsule.start.z) * abz) /
            lengthSquared,
          0,
          1,
        );
  return new T.Vector3(
    capsule.start.x + abx * t,
    capsule.start.y + aby * t,
    capsule.start.z + abz * t,
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
