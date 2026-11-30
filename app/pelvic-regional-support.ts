import { add, clamp, dot, length, mul, sub } from './contact-math.ts';
import { PelvicElasticSystem } from './pelvic-elastic-system.ts';
import type { ContactAnatomy, V3 } from './contact-types.ts';

type Binding = { nodes: number[]; weights: number[] };

/** Reduced surrounding tissue: deformable bulk, a free anterior boundary and fixed pelvic margins. */
export function createPelvicRegionalSupport(system: PelvicElasticSystem, anatomy: ContactAnatomy, shell: number[][], stiffness: number, apical: number[] = []) {
  const surface = anatomy.abdomen;
  if (!surface || !anatomy.pelvic) throw new Error('Regional pelvic support geometry unavailable');
  const entry = anatomy.stations[0].point, rows = surface.points.length / surface.columns;
  const xs = [-0.13, -0.045, 0, 0.045, 0.13].map(value => entry[0] + value);
  const ys = [-0.008, 0.025, 0.055, 0.085, 0.13, 0.19, 0.26].map(value => entry[1] + value);
  const depths = [0, 0.5, 1], posterior = Math.min(...anatomy.parts.find(part => part.id === 'sacrum')!.points.map(point => point[2]));
  const nx = xs.length, ny = ys.length, nz = depths.length, grid: number[] = [], masses: number[] = [];
  const at = (x: number, y: number, z: number) => (y * nx + x) * nz + z;
  const interval = (values: number[], value: number) => {
    const index = Math.max(0, Math.min(values.length - 2, values.findIndex(item => item >= value) - 1));
    const before = value >= values.at(-1)! ? values.length - 2 : index;
    return [before, clamp((value - values[before]) / (values[before + 1] - values[before]))];
  };
  function skin(x: number, y: number): V3 {
    const col = clamp((x - surface!.points[0][0]) / (surface!.points[surface!.columns - 1][0] - surface!.points[0][0])) * (surface!.columns - 1);
    const row = clamp((surface!.points[0][1] - y) / (surface!.points[0][1] - surface!.points.at(-1)![1])) * (rows - 1);
    const c = Math.min(surface!.columns - 2, Math.floor(col)), r = Math.min(rows - 2, Math.floor(row)), u = col - c, v = row - r;
    return [0, 1, 2].map(axis => surface!.points[r * surface!.columns + c][axis] * (1 - u) * (1 - v) +
      surface!.points[r * surface!.columns + c + 1][axis] * u * (1 - v) +
      surface!.points[(r + 1) * surface!.columns + c][axis] * (1 - u) * v +
      surface!.points[(r + 1) * surface!.columns + c + 1][axis] * u * v) as V3;
  }
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) for (let z = 0; z < nz; z++) {
    const front = skin(xs[x], ys[y])[2], fixed = x === 0 || x === nx - 1 || y === 0 || y === ny - 1 || z === 0;
    grid.push(system.add([xs[x], ys[y], posterior + (front - posterior) * depths[z]], fixed ? 0 : 1));
    masses.push(0);
  }
  const edges = new Set<string>();
  for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) for (let z = 0; z < nz - 1; z++) {
    const a = at(x, y, z), b = at(x + 1, y, z), c = at(x, y + 1, z), d = at(x + 1, y + 1, z);
    const e = at(x, y, z + 1), f = at(x + 1, y, z + 1), g = at(x, y + 1, z + 1), h = at(x + 1, y + 1, z + 1);
    for (const tetra of [[a, b, d, h], [a, d, c, h], [a, c, g, h], [a, g, e, h], [a, e, f, h], [a, f, b, h]]) {
      const nodes = tetra.map(index => grid[index]) as [number, number, number, number];
      // Bulk and shear are documented prototype assumptions, independently scaled by the tissue control.
      system.volume(nodes, 12000 * stiffness);
      const volume = Math.abs(system.volumes.at(-1)!.rest) / 6;
      tetra.forEach(index => { masses[index] += 1000 * volume / 4; });
      for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) {
        const low = Math.min(tetra[i], tetra[j]), high = Math.max(tetra[i], tetra[j]), key = `${low}/${high}`;
        if (edges.has(key)) continue;
        edges.add(key);
        const distance = length(sub(system.point(grid[low]), system.point(grid[high])));
        system.edge(grid[low], grid[high], 1200 * stiffness * Math.cbrt(volume) ** 2 / distance);
      }
    }
  }
  grid.forEach((node, index) => { if (system.inverseMass[node]) system.inverseMass[node] = 1 / masses[index]; });
  function bind(point: V3): Binding {
    const [x, u] = interval(xs, point[0]), [y, v] = interval(ys, point[1]);
    const fraction = (point[2] - posterior) / (skin(point[0], point[1])[2] - posterior), [z, w] = interval(depths, fraction);
    const nodes: number[] = [], weights: number[] = [];
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) for (let dz = 0; dz < 2; dz++) {
      nodes.push(grid[at(x + dx, y + dy, z + dz)]);
      weights.push((dx ? u : 1 - u) * (dy ? v : 1 - v) * (dz ? w : 1 - w));
    }
    return { nodes, weights };
  }
  shell.forEach((nodes, row) => nodes.forEach(node => {
    const fraction = row / (shell.length - 1), scale = anatomy.pelvic!.supportStiffness * stiffness / (shell.length * nodes.length);
    // Distal attachment resists axial slip; upper walls transfer load to surrounding tissue and apical attachments.
    const regional: V3 = fraction < 0.28 ? [3, 8, 3] : fraction < 0.67 ? [2, 1, 2] : [3, 2, 3];
    system.couple(node, bind(system.point(node)), regional.map(value => value * scale) as V3);
  }));
  apical.forEach(node => {
    const scale = anatomy.pelvic!.supportStiffness * stiffness / Math.max(1, apical.length);
    system.couple(node, bind(system.point(node)), [scale, scale, scale]);
  });
  for (const part of anatomy.parts.filter(part => /^(uterosacral|cardinal)-/.test(part.id))) {
    const crown = apical.length ? apical : shell.slice(-5).flat();
    const near = part.points.reduce((best, point) => length(sub(point, anatomy.pelvic!.fornix!.origin)) < length(sub(best, anatomy.pelvic!.fornix!.origin)) ? point : best);
    const far = part.points.reduce((best, point) => length(sub(point, near)) > length(sub(best, near)) ? point : best);
    const node = crown.reduce((best, candidate) => length(sub(system.point(candidate), near)) < length(sub(system.point(best), near)) ? candidate : best);
    const attachment = system.add(far, 0);
    system.edge(node, attachment, anatomy.pelvic.supportStiffness * stiffness / 4, { length: length(sub(system.point(node), far)), tensionOnly: true });
  }
  const offsets = (binding: Binding): V3 => [0, 1, 2].map(axis => binding.nodes.reduce((sum, node, index) =>
    sum + binding.weights[index] * (system.positions[node * 3 + axis] - system.rest[node * 3 + axis]), 0)) as V3;
  const abdominalBindings = surface.points.map(bind);
  const normals = surface.points.map((_point, index): V3 => {
    const row = Math.floor(index / surface.columns), col = index % surface.columns;
    const across = sub(surface.points[row * surface.columns + Math.min(surface.columns - 1, col + 1)], surface.points[row * surface.columns + Math.max(0, col - 1)]);
    const along = sub(surface.points[Math.max(0, row - 1) * surface.columns + col], surface.points[Math.min(rows - 1, row + 1) * surface.columns + col]);
    const normal: V3 = [across[1] * along[2] - across[2] * along[1], across[2] * along[0] - across[0] * along[2], across[0] * along[1] - across[1] * along[0]];
    return mul(normal, 1 / Math.max(1e-12, length(normal)));
  });
  return { bind, offsets,
    abdomen() {
      const points = new Float32Array(surface.points.length * 3), abdomen = new Float32Array(surface.points.length);
      let bulge = 0;
      surface.points.forEach((point, index) => {
        const shift = offsets(abdominalBindings[index]);
        points.set(add(point, shift), index * 3);
        abdomen[index] = dot(shift, normals[index]); bulge = Math.max(bulge, abdomen[index]);
      });
      return { abdomenPoints: points, abdomen, bulge };
    },
  };
}
