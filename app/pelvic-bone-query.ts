import type { ContactPart, V3 } from './contact-types.ts';

/** Orient each closed connected component without changing its vertices or triangles. */
function orientedIndices(part: ContactPart) {
  const positions = new Float32Array(part.points.flat()), welded = new Map<string, number>(), ids: number[] = [];
  for (let index = 0; index < part.points.length; index++) {
    const key = [...positions.subarray(index * 3, index * 3 + 3)].join('/');
    if (!welded.has(key)) welded.set(key, welded.size);
    ids.push(welded.get(key)!);
  }
  const edges = new Map<string, { face: number; sign: number }[]>();
  part.faces.forEach((face, index) => {
    for (let at = 0; at < 3; at++) {
      const a = ids[face[at]], b = ids[face[(at + 1) % 3]], key = a < b ? `${a}/${b}` : `${b}/${a}`, list = edges.get(key) ?? [];
      if (a === b) throw new Error(`Degenerate bone face: ${part.id}/${index}`);
      list.push({ face: index, sign: a < b ? 1 : -1 }); edges.set(key, list);
    }
  });
  const adjacent: { face: number; equal: boolean }[][] = part.faces.map(() => []);
  for (const pair of edges.values()) {
    if (pair.length !== 2) throw new Error(`Bone surface is not closed: ${part.id}`);
    adjacent[pair[0].face].push({ face: pair[1].face, equal: pair[0].sign === pair[1].sign });
    adjacent[pair[1].face].push({ face: pair[0].face, equal: pair[0].sign === pair[1].sign });
  }
  const flips = new Int8Array(part.faces.length).fill(-1), components: number[][] = [];
  for (let first = 0; first < part.faces.length; first++) {
    if (flips[first] >= 0) continue;
    const queue = [first]; flips[first] = 0;
    for (let at = 0; at < queue.length; at++) for (const next of adjacent[queue[at]]) {
      const expected = flips[queue[at]] ^ Number(next.equal);
      if (flips[next.face] >= 0) { if (flips[next.face] !== expected) throw new Error(`Non-orientable bone: ${part.id}`); }
      else { flips[next.face] = expected; queue.push(next.face); }
    }
    let volume = 0, origin = part.points[part.faces[first][0]];
    for (const index of queue) {
      const face = part.faces[index], points = face.map(vertex => part.points[vertex].map((value: number, axis: number) => value - origin[axis]));
      const [a, b, c] = points;
      volume += (flips[index] ? -1 : 1) * (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]));
    }
    if (Math.abs(volume) < 1e-15) throw new Error(`Zero-volume bone component: ${part.id}`);
    if (volume < 0) for (const index of queue) flips[index] ^= 1;
    components.push(queue);
  }
  return { positions, indices: new Uint32Array(part.faces.flatMap((face, index) => flips[index] ? [face[0], face[2], face[1]] : face)), components };
}

type Node = { minimum: V3; maximum: V3; start: number; end: number; left?: Node; right?: Node };
type BoneMesh = { id: string; positions: Float32Array; indices: Uint32Array; order: Uint32Array;
  bounds: number[]; components: number[][]; tree: Node };

/**
 * Static signed-distance field over an oriented closed bone mesh. A median-split triangle tree keeps the
 * per-sample projection cheap enough for the iteration loop; signed distance comes from the closest
 * triangle's outward normal, which removes the WASM dependency from the contact path.
 */
export function createBoneField(parts: ContactPart[]) {
  const bones = parts.filter(part => ['pubis', 'sacrum'].includes(part.id)).map(part => {
    const mesh = orientedIndices(part), triangles = mesh.indices.length / 3, order = new Uint32Array(triangles);
    const bounds = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let index = 0; index < triangles; index++) {
      order[index] = index;
      for (let corner = 0; corner < 3; corner++) for (let axis = 0; axis < 3; axis++) {
        const value = mesh.positions[mesh.indices[index * 3 + corner] * 3 + axis];
        bounds[axis] = Math.min(bounds[axis], value); bounds[axis + 3] = Math.max(bounds[axis + 3], value);
      }
    }
    const coordinate = (triangle: number, axis: number) =>
      (mesh.positions[mesh.indices[triangle * 3] * 3 + axis] + mesh.positions[mesh.indices[triangle * 3 + 1] * 3 + axis] +
        mesh.positions[mesh.indices[triangle * 3 + 2] * 3 + axis]) / 3;
    const build = (start: number, end: number): Node => {
      const minimum: V3 = [Infinity, Infinity, Infinity], maximum: V3 = [-Infinity, -Infinity, -Infinity];
      for (let at = start; at < end; at++) for (let corner = 0; corner < 3; corner++) for (let axis = 0; axis < 3; axis++) {
        const value = mesh.positions[mesh.indices[order[at] * 3 + corner] * 3 + axis];
        minimum[axis] = Math.min(minimum[axis], value); maximum[axis] = Math.max(maximum[axis], value);
      }
      if (end - start <= 8) return { minimum, maximum, start, end };
      const axis = [0, 1, 2].reduce((best, current) => maximum[current] - minimum[current] > maximum[best] - minimum[best] ? current : best, 0);
      const slice = Array.from(order.subarray(start, end)).sort((a, b) => coordinate(a, axis) - coordinate(b, axis));
      order.set(slice, start);
      const middle = (start + end) >> 1;
      return { minimum, maximum, start, end, left: build(start, middle), right: build(middle, end) };
    };
    return { id: part.id, positions: mesh.positions, indices: mesh.indices, order, bounds, components: mesh.components, tree: build(0, triangles) };
  });
  const closest = new Float64Array(3), triangleNormal = new Float64Array(3);
  /** Ray parity through the closed oriented mesh; robust sign for points near or inside a concave bone. */
  function inside(bone: BoneMesh, point: V3) {
    const direction: V3 = [0.5773502691896258, 0.5773502691896258, 0.5773502691896258];
    const { positions, indices, order } = bone;
    const hits: number[] = [];
    const visit = (node: Node) => {
      // Slab test; the interior of the AABB is where a hit is possible.
      let near = -Infinity, far = Infinity;
      for (let axis = 0; axis < 3; axis++) {
        const origin = point[axis], slope = direction[axis];
        const low = (node.minimum[axis] - origin) / slope, high = (node.maximum[axis] - origin) / slope;
        near = Math.max(near, Math.min(low, high)); far = Math.min(far, Math.max(low, high));
      }
      if (far < 1e-9 || near > far) return;
      if (node.left && node.right) { visit(node.left); visit(node.right); return; }
      for (let at = node.start; at < node.end; at++) {
        const triangle = order[at];
        const a = indices[triangle * 3] * 3, b = indices[triangle * 3 + 1] * 3, c = indices[triangle * 3 + 2] * 3;
        const ax = positions[a], ay = positions[a + 1], az = positions[a + 2];
        const e1x = positions[b] - ax, e1y = positions[b + 1] - ay, e1z = positions[b + 2] - az;
        const e2x = positions[c] - ax, e2y = positions[c + 1] - ay, e2z = positions[c + 2] - az;
        const px = direction[1] * e2z - direction[2] * e2y, py = direction[2] * e2x - direction[0] * e2z, pz = direction[0] * e2y - direction[1] * e2x;
        const determinant = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(determinant) < 1e-15) continue;
        const inverse = 1 / determinant;
        const tx = point[0] - ax, ty = point[1] - ay, tz = point[2] - az;
        const u = (tx * px + ty * py + tz * pz) * inverse;
        if (u < 0 || u > 1) continue;
        const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
        const v = (direction[0] * qx + direction[1] * qy + direction[2] * qz) * inverse;
        if (v < 0 || u + v > 1) continue;
        const t = (e2x * qx + e2y * qy + e2z * qz) * inverse;
        if (t > 1e-9) hits.push(t);
      }
    };
    visit(bone.tree);
    hits.sort((a, b) => a - b);
    let count = 0, previous = -Infinity;
    for (const value of hits) if (value - previous > 1e-8) { previous = value; count++; }
    return count % 2 === 1;
  }
  function nearest(bone: BoneMesh, point: V3) {
    const { positions, indices, order, tree } = bone;
    let best = Infinity, bestTriangle = -1, bestX = 0, bestY = 0, bestZ = 0;
    const boundDistance = (node: Node) => {
      let bound = 0;
      for (let axis = 0; axis < 3; axis++) {
        const distance = Math.max(0, node.minimum[axis] - point[axis], point[axis] - node.maximum[axis]);
        bound += distance * distance;
      }
      return bound;
    };
    const visit = (node: Node) => {
      const bound = boundDistance(node);
      if (bound > best) return;
      if (node.left && node.right) {
        if (boundDistance(node.left) <= boundDistance(node.right)) { visit(node.left); visit(node.right); }
        else { visit(node.right); visit(node.left); }
        return;
      }
      for (let at = node.start; at < node.end; at++) {
        const triangle = order[at], a = indices[triangle * 3] * 3, b = indices[triangle * 3 + 1] * 3, c = indices[triangle * 3 + 2] * 3;
        const ax = positions[a], ay = positions[a + 1], az = positions[a + 2];
        const bx = positions[b], by = positions[b + 1], bz = positions[b + 2];
        const cx = positions[c], cy = positions[c + 1], cz = positions[c + 2];
        const abx = bx - ax, aby = by - ay, abz = bz - az, acx = cx - ax, acy = cy - ay, acz = cz - az;
        const apx = point[0] - ax, apy = point[1] - ay, apz = point[2] - az;
        const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
        let x: number, y: number, z: number;
        if (d1 <= 0 && d2 <= 0) { x = ax; y = ay; z = az; }
        else {
          const bpx = point[0] - bx, bpy = point[1] - by, bpz = point[2] - bz;
          const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
          if (d3 >= 0 && d4 <= d3) { x = bx; y = by; z = bz; }
          else {
            const vc = d1 * d4 - d3 * d2;
            if (vc <= 0 && d1 >= 0 && d3 <= 0) {
              const v = d1 / (d1 - d3);
              x = ax + abx * v; y = ay + aby * v; z = az + abz * v;
            } else {
              const cpx = point[0] - cx, cpy = point[1] - cy, cpz = point[2] - cz;
              const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
              if (d6 >= 0 && d5 <= d6) { x = cx; y = cy; z = cz; }
              else {
                const vb = d5 * d2 - d1 * d6;
                if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); x = ax + acx * w; y = ay + acy * w; z = az + acz * w; }
                else {
                  const va = d3 * d6 - d5 * d4;
                  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
                    const w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
                    x = bx + (cx - bx) * w; y = by + (cy - by) * w; z = bz + (cz - bz) * w;
                  } else {
                    const denominator = 1 / (va + vb + vc), v = vb * denominator, w = vc * denominator;
                    x = ax + abx * v + acx * w; y = ay + aby * v + acy * w; z = az + abz * v + acz * w;
                  }
                }
              }
            }
          }
        }
        const dx = point[0] - x, dy = point[1] - y, dz = point[2] - z, distance = dx * dx + dy * dy + dz * dz;
        if (distance < best) { best = distance; bestTriangle = triangle; bestX = x; bestY = y; bestZ = z; }
      }
    };
    visit(tree);
    if (bestTriangle < 0) return;
    closest[0] = bestX; closest[1] = bestY; closest[2] = bestZ;
    const a = indices[bestTriangle * 3] * 3, b = indices[bestTriangle * 3 + 1] * 3, c = indices[bestTriangle * 3 + 2] * 3;
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const scale = 1 / Math.max(1e-30, Math.hypot(nx, ny, nz));
    triangleNormal[0] = nx * scale; triangleNormal[1] = ny * scale; triangleNormal[2] = nz * scale;
    return { distance: Math.sqrt(best), triangle: bestTriangle };
  }
  const cellWidth = 0.004, cellRadius = Math.sqrt(3) * cellWidth / 2;
  const clearanceCells = new Map(bones.map(bone => [bone.id, {
    nx: Math.ceil((bone.bounds[3] - bone.bounds[0]) / cellWidth) + 8,
    ny: Math.ceil((bone.bounds[4] - bone.bounds[1]) / cellWidth) + 8,
    values: new Map<number, number>(),
  }]));
  function certifiedFar(bone: BoneMesh, point: V3, padding: number) {
    if (!(padding >= 0 && padding <= 0.01)) return false;
    const grid = clearanceCells.get(bone.id)!;
    const cell = point.map((value, axis) => Math.floor((value - bone.bounds[axis]) / cellWidth));
    const key = cell[0] + 4 + (cell[1] + 4) * grid.nx + (cell[2] + 4) * grid.nx * grid.ny;
    let distance = grid.values.get(key);
    if (distance === undefined) {
      const center = cell.map((value, axis) => bone.bounds[axis] + (value + 0.5) * cellWidth) as V3;
      const hit = nearest(bone, center);
      distance = hit ? (inside(bone, center) ? -hit.distance : hit.distance) : 0;
      grid.values.set(key, distance);
    }
    // Signed distance is 1-Lipschitz: this rejects only cells entirely outside the requested halo.
    return distance - cellRadius - 1e-8 > padding;
  }
  return {
    bones: bones.map(bone => ({ id: bone.id, components: bone.components })),
    near(point: V3, padding: number, onlyBone?: string) {
      return bones.some(bone => (!onlyBone || bone.id === onlyBone) &&
        !point.some((value, axis) => value < bone.bounds[axis] - padding || value > bone.bounds[axis + 3] + padding));
    },
    overlapsBounds(bounds: number[], padding: number, onlyBone?: string) {
      return bones.some(bone => (!onlyBone || bone.id === onlyBone) && [0, 1, 2].every(axis =>
        bounds[axis] <= bone.bounds[axis + 3] + padding && bounds[axis + 3] >= bone.bounds[axis] - padding));
    },
    query(point: V3, padding = Infinity, onlyBone?: string) {
      const hits: { bone: string; gap: number; normal: V3 }[] = [];
      for (const bone of bones) {
        if (onlyBone && bone.id !== onlyBone) continue;
        if (point.some((value, axis) => value < bone.bounds[axis] - padding || value > bone.bounds[axis + 3] + padding)) continue;
        if (certifiedFar(bone, point, padding)) continue;
        const hit = nearest(bone, point);
        if (!hit) continue;
        const dx = point[0] - closest[0], dy = point[1] - closest[1], dz = point[2] - closest[2];
        const projection = dx * triangleNormal[0] + dy * triangleNormal[1] + dz * triangleNormal[2];
        // Never snap the gap to zero while returning a nonzero derivative: that makes the
        // constrained merit discontinuous at precisely the scale where Newton must converge.
        if (hit.distance < 1e-14) {
          hits.push({ bone: bone.id, gap: projection, normal: [triangleNormal[0], triangleNormal[1], triangleNormal[2]] });
          continue;
        }
        const interior = hit.distance < 1e-7 ? projection < 0 : inside(bone, point);
        const sign = interior ? -1 : 1;
        const normal: V3 = [dx * sign / hit.distance, dy * sign / hit.distance, dz * sign / hit.distance];
        hits.push({ bone: bone.id, gap: sign * hit.distance, normal });
      }
      return hits;
    },
    dispose() {},
  };
}

/** Static oriented pubis/sacrum distance query shared by pelvic contact and independent checks. */
export async function createPelvicBoneQuery(parts: ContactPart[]) {
  return createBoneField(parts);
}

export type PelvicBoneQuery = ReturnType<typeof createBoneField>;
