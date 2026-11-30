import type { ContactAnatomy, ContactStation, V3 } from './contact-types.ts';
import type { createPelvicRegionalSupport } from './pelvic-regional-support.ts';
import type { createPelvicApicalBody } from './pelvic-apical-body.ts';
import { pelvicDisplayPoints } from './pelvic-display-surface.ts';

/**
 * Visible organs share the solved surrounding tissue field. The luminal wall is refined from its exact
 * contact vertices, so the displayed surface interpolates the solved nodes instead of replacing them.
 */
export function bindPelvicSurfaces(anatomy: ContactAnatomy, stations: ContactStation[], rest: V3[],
  support: ReturnType<typeof createPelvicRegionalSupport>, apical: ReturnType<typeof createPelvicApicalBody>,
  skip: string[] = [], extra?: () => Map<string, Float32Array>) {
  const wall = anatomy.parts.find(part => part.elasticWall), skipped = new Set(['cervix', 'uterus', ...skip]);
  const bindings = anatomy.parts.filter(part => !part.fixed && !part.elasticWall && !skipped.has(part.id))
    .map(part => ({ part, vertices: part.points.map(support.bind) }));
  return (positions: V3[]) => {
    const result = extra ? extra() : apical.surfaces();
    if (wall && positions.some((point, node) => point.some((value, axis) => Math.abs(value - rest[node][axis]) > 1e-8))) {
      const points = pelvicDisplayPoints(positions, stations, !anatomy.pelvic?.solid);
      result.set(wall.id, new Float32Array(points.flat()));
    }
    for (const { part, vertices } of bindings) {
      let moved = false;
      const points = new Float32Array(part.points.length * 3);
      vertices.forEach((binding, vertex) => {
        const offset = support.offsets(binding);
        for (let axis = 0; axis < 3; axis++) {
          points[vertex * 3 + axis] = part.points[vertex][axis] + offset[axis];
          if (Math.abs(offset[axis]) > 1e-8) moved = true;
        }
      });
      if (moved) result.set(part.id, points);
    }
    return result;
  };
}
