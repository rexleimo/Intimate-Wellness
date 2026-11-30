import { add, length, mul, sub } from './contact-math.ts';
import { PelvicElasticSystem } from './pelvic-elastic-system.ts';
import type { ContactPart, V3 } from './contact-types.ts';
import { PELVIC_ACTIVE_CONTACT_HALO, type PelvicConstraintSink } from './pelvic-constraint-system.ts';

type Binding = { nodes: number[]; weights: number[] };
type Pair = { organ: number; wall: number; rest: number };

/**
 * Coarse deformable cage for a neighbouring organ (bladder, rectum).
 * The cage is a distance lattice with weak couplings to the existing regional support field and
 * one-sided separation constraints against the luminal wall. This is an uncalibrated mechanism
 * assumption: it lets load reach the organ through actual contact rather than a rigid vertical shift.
 */
export function createPelvicOrganBody(system: PelvicElasticSystem, part: ContactPart, wall: number[][],
  bindSupport: (point: V3) => Binding, young: number, stiffness: number) {
  const sides = wall[0].length, rowCount = wall.length, flatWall = wall.flat();
  const wallRest = wall.map(row => row.map(node => system.point(node)));
  const points = part.points;
  // Farthest-point sampling keeps a coarse cage representative of the displayed organ.
  const count = Math.min(48, Math.max(12, Math.ceil(points.length / 340)));
  const center = mul(points.reduce((sum, point) => add(sum, point), [0, 0, 0] as V3), 1 / points.length);
  const selected: V3[] = [points.reduce((best, point) => length(sub(point, center)) < length(sub(best, center)) ? point : best, points[0])];
  while (selected.length < count) {
    let bestPoint = points[0], bestDistance = -1;
    for (const point of points) {
      let nearest = Infinity;
      for (const chosen of selected) nearest = Math.min(nearest, length(sub(point, chosen)));
      if (nearest > bestDistance) { bestDistance = nearest; bestPoint = point; }
    }
    selected.push(bestPoint);
    if (bestDistance < 1e-4) break;
  }
  const bounds = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const point of points) for (let axis = 0; axis < 3; axis++) {
    bounds[axis] = Math.min(bounds[axis], point[axis]); bounds[axis + 3] = Math.max(bounds[axis + 3], point[axis]);
  }
  const volume = (bounds[3] - bounds[0]) * (bounds[4] - bounds[1]) * (bounds[5] - bounds[2]) * 0.52;
  const lattice = Math.cbrt(Math.max(1e-9, volume) / selected.length);
  const nodes = selected.map(point => system.add(point, 1000 * volume / selected.length));
  const edges = new Set<string>();
  const connect = (a: number, b: number) => {
    const key = a < b ? `${a}/${b}` : `${b}/${a}`;
    if (a === b || edges.has(key)) return;
    edges.add(key);
    const rest = length(sub(system.point(nodes[a]), system.point(nodes[b])));
    system.edge(nodes[a], nodes[b], Math.max(1, young * stiffness * lattice * lattice / Math.max(1e-6, rest)));
  };
  nodes.forEach((_node, index) => {
    const near = nodes.map((_other, other) => ({ other, distance: other === index ? Infinity :
      length(sub(system.point(nodes[index]), system.point(nodes[other]))) })).sort((a, b) => a.distance - b.distance);
    for (const { other } of near.slice(0, 5)) connect(index, other);
  });
  const scale = 50 * stiffness / Math.max(1, count);
  nodes.forEach(node => system.couple(node, bindSupport(system.point(node)), [scale, scale, scale]));
  const vertices = points.map(point => {
    const near = nodes.map((node, index) => ({ index, distance: length(sub(point, system.point(node))) }))
      .sort((a, b) => a.distance - b.distance).slice(0, 4);
    const total = near.reduce((sum, item) => sum + 1 / Math.max(1e-6, item.distance), 0);
    return { nodes: near.map(item => nodes[item.index]), weights: near.map(item => (1 / Math.max(1e-6, item.distance)) / total) };
  });
  // Fixed nearest wall node per cage node: displacements stay small, and re-projecting every sample would
  // cost more than the load-chain question justifies.
  const pairs: Pair[] = nodes.map(node => {
    const point = system.point(node);
    let nearest = 0, best = Infinity;
    for (let row = 0; row < rowCount; row++) for (let side = 0; side < sides; side++) {
      const distance = length(sub(point, wallRest[row][side]));
      if (distance < best) { best = distance; nearest = row * sides + side; }
    }
    return { organ: node, wall: nearest, rest: best };
  });
  const lambda = new Float64Array(pairs.length), activationMargin = 0.0002;
  return {
    id: part.id,
    /** project=true advances the complementarity solve; otherwise it only reports current readings. */
    query(solve: boolean, collect?: PelvicConstraintSink) {
      let residual = 0, active = 0, force = 0;
      for (let index = 0; index < pairs.length; index++) {
        const pair = pairs[index], offset = sub(system.point(pair.organ), system.point(flatWall[pair.wall])), distance = length(offset);
        const gap = distance - pair.rest;
        // A small activation margin keeps numerical jitter at the rest separation out of the contact set.
        if (gap >= (collect ? PELVIC_ACTIVE_CONTACT_HALO : -activationMargin) && lambda[index] === 0) continue;
        if (distance < 1e-9) continue;
        const normal = mul(offset, 1 / distance);
        if (collect) {
          collect({ nodes: [pair.organ, flatWall[pair.wall]], gradients: [normal, mul(normal, -1)], gap,
            lambda: lambda[index], unilateral: true, commit: value => { lambda[index] = value; } });
        } else if (solve) {
          lambda[index] = system.contact([pair.organ, flatWall[pair.wall]], [normal, mul(normal, -1)], gap, lambda[index], 0.65, 0.0005);
        } else {
          residual = Math.max(residual, -gap);
          force += system.constraintForce(lambda[index]);
        }
        if (lambda[index] > 0) active++;
      }
      return { residual, active, force, id: part.id };
    },
    surfaces() {
      const result = new Map<string, Float32Array>();
      let moved = false;
      const positions = new Float32Array(points.length * 3);
      vertices.forEach((binding, vertex) => {
        for (let axis = 0; axis < 3; axis++) {
          const shift = binding.nodes.reduce((sum, node, index) => sum + binding.weights[index] *
            (system.positions[node * 3 + axis] - system.rest[node * 3 + axis]), 0);
          positions[vertex * 3 + axis] = points[vertex][axis] + shift;
          if (Math.abs(shift) > 1e-8) moved = true;
        }
      });
      if (moved) result.set(part.id, positions);
      return result;
    },
    displacement() {
      return nodes.reduce((maximum, node) => Math.max(maximum,
        length(sub(system.point(node), system.rest.slice(node * 3, node * 3 + 3) as V3))), 0);
    },
    reset() { lambda.fill(0); },
    reading() {
      let active = 0, force = 0;
      for (let index = 0; index < lambda.length; index++) if (lambda[index] > 0) { active++; force += system.constraintForce(lambda[index]); }
      return { id: part.id, active, force };
    },
    get lambda() { return lambda; },
    nodes,
  };
}

export type PelvicOrganBody = ReturnType<typeof createPelvicOrganBody>;
