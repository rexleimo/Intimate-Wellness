import type { ContactAnatomy, ContactFrame, ContactPart } from './contact-types.ts';
import { evaluatePelvicIllustration } from './pelvic-illustration-deform.ts';

export type ContactBinding = { indices: Float32Array; directions: Float32Array; distances: Float32Array; coupling: Float32Array };
export function bindContactPart(part: ContactPart, anatomy: ContactAnatomy): ContactBinding {
  const indices = new Float32Array(part.points.length), directions = new Float32Array(part.points.length * 3);
  const distances = new Float32Array(part.points.length), coupling = new Float32Array(part.points.length);
  const owned = anatomy.stations.some(station => station.organ === part.id);
  part.points.forEach((point, vertex) => {
    let nearest = Infinity, best = 0, fraction = 0;
    for (let index = 0; index < anatomy.stations.length - 1; index++) {
      const a = anatomy.stations[index], b = anatomy.stations[index + 1];
      if (owned && !part.context && a.organ !== part.id && b.organ !== part.id) continue;
      const dx = b.point[0] - a.point[0], dy = b.point[1] - a.point[1], dz = b.point[2] - a.point[2];
      const x = point[0] - a.point[0], y = point[1] - a.point[1], z = point[2] - a.point[2];
      const t = Math.max(0, Math.min(1, (x * dx + y * dy + z * dz) / Math.max(1e-12, dx * dx + dy * dy + dz * dz)));
      const squared = (x - t * dx) ** 2 + (y - t * dy) ** 2 + (z - t * dz) ** 2;
      if (squared < nearest) { nearest = squared; best = index; fraction = t; }
    }
    const a = anatomy.stations[best], b = anatomy.stations[best + 1];
    const direction = point.map((value, axis) => value - a.point[axis] * (1 - fraction) - b.point[axis] * fraction);
    const distance = Math.hypot(...direction);
    directions.set(distance > 1e-8 ? direction.map(value => value / distance) : a.normal, vertex * 3);
    indices[vertex] = best + fraction; distances[vertex] = distance;
    const radius = a.radius * (1 - fraction) + b.radius * fraction;
    // An elastic near-field transfers local displacement to adjacent anatomy; fixed bone has zero compliance.
    coupling[vertex] = part.fixed ? 0 : part.radialCoupling ?? (part.context ? 0.45 * Math.exp(-Math.max(0, distance - radius) / 0.018) : 1);
  });
  return { indices, directions, distances, coupling };
}

/** Constant tissue area in an annular section: r_out²-r_in² remains constant. */
export function annularDisplacement(distance: number, radius: number, opening: number, coupling = 1, envelope = 0) {
  const shift = Math.sqrt(distance * distance + coupling * Math.max(0, (radius + opening) ** 2 - radius * radius)) - distance;
  return coupling === 1 && envelope > 0 ? Math.max(shift, envelope - distance) : shift;
}

function visitVertices(binding: ContactBinding, frame: ContactFrame, anatomy: ContactAnatomy,
  visit: (vertex: number, displacement: number, pressure: number, strain: number) => void) {
  binding.indices.forEach((coordinate, vertex) => {
    const index = Math.min(anatomy.stations.length - 2, Math.floor(coordinate)), fraction = coordinate - index;
    const sample = (component: number) => frame.field[index * 4 + component] * (1 - fraction) + frame.field[(index + 1) * 4 + component] * fraction;
    const opening = sample(0), radius = sample(2);
    visit(vertex, annularDisplacement(binding.distances[vertex], radius, opening, binding.coupling[vertex], sample(1)),
      sample(3), opening / Math.max(1e-8, radius));
  });
}

/** CPU counterpart of the contact viewport shader, used by the full-length renderer. */
export function deformContactPart(part: ContactPart, binding: ContactBinding, frame: ContactFrame, anatomy: ContactAnatomy) {
  if (part.fixed) return;
  if (frame.pelvicState) {
    const deformed = evaluatePelvicIllustration(anatomy, frame);
    const points = deformed?.positions.get(part.id);
    if (!points) return;
    const expansion = Float32Array.from(part.points, (point, vertex) => Math.hypot(...point.map((value, axis) => points[vertex * 3 + axis] - value)));
    return { points, expansion };
  }
  if (frame.surfacePoints) {
    const points = frame.surfacePoints.get(part.id);
    if (!points) return;
    const expansion = Float32Array.from(part.points, (point, vertex) => Math.hypot(...point.map((value, axis) => points[vertex * 3 + axis] - value)));
    return { points, expansion };
  }
  let points: Float32Array | undefined, expansion: Float32Array | undefined;
  visitVertices(binding, frame, anatomy, (vertex, displacement) => {
    if (displacement <= 0) return;
    points ??= new Float32Array(part.points.flat());
    expansion ??= new Float32Array(part.points.length);
    for (let axis = 0; axis < 3; axis++) points[vertex * 3 + axis] = part.points[vertex][axis] + binding.directions[vertex * 3 + axis] * displacement;
    expansion[vertex] = displacement;
  });
  return points && expansion ? { points, expansion } : undefined;
}

export function measureContactPart(part: ContactPart, binding: ContactBinding, frame: ContactFrame, anatomy: ContactAnatomy) {
  if (frame.pelvicState) {
    const deformed = evaluatePelvicIllustration(anatomy, frame);
    const stat = deformed?.stats.get(part.id);
    const isPrimary = !part.context && ['vagina', 'cervix', 'uterus'].includes(part.id);
    return {
      id: part.id,
      label: part.label,
      color: part.color,
      context: !isPrimary,
      displacement: stat?.displacement ?? 0,
      pressure: stat?.pressure ?? 0,
      strain: stat?.strain ?? 0,
      occupied: stat?.occupied ?? 0,
    };
  }
  let displacement = 0, pressure = 0, strain = 0;
  visitVertices(binding, frame, anatomy, (vertex, shift, stress, localStrain) => {
    displacement = Math.max(displacement, shift);
    if (!part.context && binding.coupling[vertex] > 0) { pressure = Math.max(pressure, stress); strain = Math.max(strain, localStrain); }
  });
  if (frame.surfacePoints) {
    const moved = frame.surfacePoints.get(part.id);
    displacement = moved ? part.points.reduce((maximum, point, vertex) => Math.max(maximum, Math.hypot(...point.map((value, axis) => moved[vertex * 3 + axis] - value))), 0) : 0;
  }
  const stations = anatomy.stations;
  const indices = stations.flatMap((station, index) => station.organ === part.id ? [index] : []);
  let occupied = 0;
  for (const index of indices) {
    const station = stations[index], next = stations[Math.min(stations.length - 1, index + 1)];
    occupied += Math.max(0, Math.min(next.arc, frame.advance) - Math.max(station.arc, frame.advance - frame.inside));
  }
  if (frame.surfacePoints && part.id === 'vagina') occupied = frame.inside;
  return { id: part.id, label: part.label, color: part.color, context: part.context || anatomy.pelvic !== undefined && part.id !== 'vagina', displacement, pressure, strain, occupied };
}
export type ContactReadout = ReturnType<typeof measureContactPart>;
