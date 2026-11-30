import { add, cross, dot, length, mul, sub } from './contact-math.ts';
import { PelvicElasticSystem } from './pelvic-elastic-system.ts';
import type { ContactAnatomy, V3 } from './contact-types.ts';
import { PelvicEmbeddedContact } from './pelvic-embedded-contact.ts';

/** Authored thick tissue: its exact boundary nodes carry display, contact, mass and elastic energy. */
export function createPelvicApicalBody(system: PelvicElasticSystem, anatomy: ContactAnatomy, collar: number[], stiffness: number) {
  const pelvic = anatomy.pelvic!, solid = pelvic.solid;
  if (!solid || solid.base.length !== collar.length) throw new Error('Authored pelvic tissue and vaginal collar topology must agree');
  const base = new Map(solid.base.map((node, side) => [node, collar[side]]));
  const nodes = solid.points.map((point, index) => {
    const shared = base.get(index);
    if (shared === undefined) return system.add(point, 1);
    if (length(sub(system.point(shared), point)) > 1e-10) throw new Error('Authored cervical base does not meet the vaginal collar');
    return shared;
  });
  const shared = new Set(collar), masses = new Map<number, number>();
  const edges = new Map<string, { a: number; b: number; rest: number; stiffness: number; limit: number }>();
  for (const element of solid.elements) {
    const tetra = element.nodes.map(node => nodes[node]) as [number, number, number, number];
    const young = (element.region === 'cervix' ? 80000 : 30000) * stiffness, limit = element.region === 'cervix' ? 0.8 : 0.6;
    system.volume(tetra, young);
    const volume = Math.abs(system.volumes.at(-1)!.rest) / 6;
    for (const node of tetra) masses.set(node, (masses.get(node) ?? 0) + 1000 * volume / 4);
    // Integrate six edge strain energies over each element. Shared edges accumulate tributary volume.
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) {
      const a = Math.min(tetra[i], tetra[j]), b = Math.max(tetra[i], tetra[j]), key = `${a}/${b}`;
      const rest = length(sub(system.point(a), system.point(b))), prior = edges.get(key);
      const contribution = young * volume / (6 * rest * rest);
      if (prior) { prior.stiffness += contribution; prior.limit = Math.min(prior.limit, limit); }
      else edges.set(key, { a, b, rest, stiffness: contribution, limit });
    }
  }
  for (const [node, mass] of masses) system.inverseMass[node] = 1 / (mass + (shared.has(node) ? 1 / system.inverseMass[node] : 0));
  for (const edge of edges.values()) {
    system.edge(edge.a, edge.b, edge.stiffness);
    system.limitLength(edge.a, edge.b, edge.rest * (1 + edge.limit) * (1 - 1e-12));
  }
  const bindings = solid.surfaces.map(surface => {
    const part = anatomy.parts.find(part => part.id === surface.id)!;
    if (part.points.length !== surface.nodes.length) throw new Error(`Authored ${surface.id} display topology mismatch`);
    return { part, vertices: surface.nodes.map(node => ({ nodes: [nodes[node]], weights: [1] })) };
  });
  // Reference points inside the cavity have no mass. Affine coordinates transport these annotations only.
  const elements = solid.elements.map(element => {
    const vertices = element.nodes.map(node => nodes[node]), origin = system.point(vertices[0]);
    const u = sub(system.point(vertices[1]), origin), v = sub(system.point(vertices[2]), origin), w = sub(system.point(vertices[3]), origin);
    const determinant = dot(u, cross(v, w));
    return { nodes: vertices, origin, inverse: [mul(cross(v, w), 1 / determinant), mul(cross(w, u), 1 / determinant), mul(cross(u, v), 1 / determinant)] };
  });
  const bindPoint = (point: V3) => {
    let best = Infinity, selected = { nodes: elements[0].nodes, weights: [1, 0, 0, 0] };
    for (const element of elements) {
      const coordinates = element.inverse.map(row => dot(row, sub(point, element.origin)));
      const weights = [1 - coordinates.reduce((sum, value) => sum + value, 0), ...coordinates];
      const outside = weights.reduce((sum, value) => sum + Math.max(0, -value), 0);
      if (outside < best) { best = outside; selected = { nodes: element.nodes, weights }; }
      if (outside < 1e-10) break;
    }
    return selected;
  };
  const markers = pelvic.markers.filter(marker => ['external', 'internal', 'fundus'].includes(marker.id))
    .map(marker => ({ marker, binding: bindPoint(marker.point) }));
  const stations = pelvic.cervical.filter(station => station.organ !== 'vagina')
    .map(station => ({ station, binding: bindPoint(station.point) }));
  const transported = (point: V3, binding: { nodes: number[]; weights: number[] }): V3 => add(point,
    binding.nodes.reduce((shift, node, index) => add(shift, mul(sub(system.point(node), system.rest.slice(node * 3, node * 3 + 3) as V3), binding.weights[index])), [0, 0, 0] as V3));
  return { nodes, contact: new PelvicEmbeddedContact(bindings),
    referenceGeometry() {
      return { landmarks: new Map(markers.map(({ marker, binding }) => [marker.id, transported(marker.point, binding)])),
        cervicalReference: new Float32Array(stations.flatMap(({ station, binding }) => transported(station.point, binding))) };
    },
    strainRatio() { return [...edges.values()].reduce((maximum, edge) => Math.max(maximum,
      (length(sub(system.point(edge.a), system.point(edge.b))) / edge.rest - 1) / edge.limit), 0); },
    surfaces() {
      const result = new Map<string, Float32Array>();
      for (const { part, vertices } of bindings) {
        if (vertices.some(({ nodes: [node] }) => system.point(node).some((value, axis) => Math.abs(value - system.rest[node * 3 + axis]) > 1e-8))) {
          result.set(part.id, new Float32Array(vertices.flatMap(({ nodes: [node] }) => system.point(node))));
        }
      }
      return result;
    },
  };
}
