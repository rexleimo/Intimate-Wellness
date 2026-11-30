import type { AbdominalSurface, Reference } from './pelvic-reference.ts';
import { smooth as smoothStep } from './contact-math.ts';
import type { Vec } from './pelvic-solver.ts';

export const ABDOMEN_DISPLAY_SCALE = 5;

export function abdominalSurface(reference: Reference): AbdominalSurface {
  if (reference.abdominalWall) return reference.abdominalWall;
  const columns = 25;
  const points = reference.outline.flatMap(([anterior, , height]) =>
    Array.from({ length: columns }, (_, col): Vec => {
      const fraction = (2 * col) / (columns - 1) - 1;
      return [anterior + 0.046 * fraction ** 2, 0.115 * fraction, height];
    }));
  return { columns, points };
}

export function abdominalEdges(surface: AbdominalSurface, index: number) {
  const rows = surface.points.length / surface.columns;
  const lateral = (index % surface.columns) / (surface.columns - 1);
  const vertical = Math.floor(index / surface.columns) / (rows - 1);
  return smoothStep(Math.min(lateral, 1 - lateral) / 0.16) * smoothStep(Math.min(vertical, 1 - vertical) / 0.14);
}

export function createAbdominalResponse(surface: AbdominalSurface, route: { stations: { arc: number; point: { x: number; y: number; z: number } }[] }, maxAdvance: number) {
  let lastArc = 0.023;
  const samples = route.stations.flatMap((station, index) => {
    if (station.arc < lastArc + 0.008 || station.arc > maxAdvance + 0.021) return [];
    const span = station.arc - lastArc;
    lastArc = station.arc;
    return [{ point: station.point, index, span }];
  });
  const influence = surface.points.map(([x, y, z], surfaceIndex) => {
    const edge = abdominalEdges(surface, surfaceIndex);
    if (edge === 0) return [];
    return samples.flatMap(({ point, index, span }) => {
      const depth = Math.max(0, point.x - x);
      const distance = (depth / 0.139) ** 2 + ((y - point.y) / 0.071) ** 2 + ((z - point.z) / 0.055) ** 2;
      if (distance > 4.5) return [];
      const weight = 0.76 * edge * Math.exp(-distance) * Math.sqrt(span / 0.038);
      return [{ index, weight }];
    });
  });
  const position = new Float64Array(surface.points.length);
  const velocity = new Float64Array(surface.points.length);
  const targets = new Float64Array(surface.points.length);
  let previousWall: Float64Array | undefined;

  // The shell follows nearby lumen expansion with a slower, damped response than the wall.
  return (wall: Float64Array) => {
    if (!previousWall || wall.length !== previousWall.length || wall.some((value, i) => value !== previousWall![i])) {
      influence.forEach((samples, i) => {
        let squared = 0;
        for (const { index, weight } of samples) squared += (wall[index] * weight) ** 2;
        targets[i] = Math.sqrt(squared);
      });
      previousWall = wall.slice();
    }
    let peakIndex = 0;
    let bulge = 0;
    const offsets = Float32Array.from(position, (last, i) => {
      const target = targets[i];
      const spring = target > last ? 0.31 : 0.23;
      const decay = Math.exp(-spring);
      const error = last - target;
      const slope = velocity[i] + spring * error;
      position[i] = Math.max(0, target + (error + slope) * decay);
      velocity[i] = (velocity[i] - spring * slope) * decay;
      if (target < 0.000025 && position[i] < 0.000045) { position[i] = 0; velocity[i] = 0; }
      if (position[i] > bulge) { bulge = position[i]; peakIndex = i; }
      return position[i];
    });
    return { offsets, bulge, peak: bulge > 0 ? surface.points[peakIndex] : undefined };
  };
}
