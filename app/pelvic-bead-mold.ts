import { createRingMoldMesh } from './pelvic-mold-mesh.ts';
import { readMold, type Mold, type MoldSize } from './pelvic-mold.ts';
import { smoothStep } from './pelvic-route.ts';

const references = [
  { size: 'S', total: 250, diameter: 39, mass: 195, count: 5 },
  { size: 'M', total: 300, diameter: 49, mass: 370, count: 5 },
  { size: 'L', total: 400, diameter: 59, mass: 635, count: 5 },
  { size: 'XL', total: 500, diameter: 69, mass: 1215, count: 6 },
] as const;

const cap = [[0, 0.63], [0.06, 0.81], [0.14, 0.88], [0.23, 0.79], [0.44, 0.28]] as const;
const connector = 0.28;
const baseLength = 0.84;
const sides = 48;

function createBeadMold(spec: typeof references[number]) {
  const length = spec.total / 1000;
  const radius = spec.diameter / 2000;
  const firstCenter = radius * (1 + baseLength);
  const lastCenter = length - radius;
  const pitch = (lastCenter - firstCenter) / (spec.count - 1);
  const centers = Array.from({ length: spec.count }, (_, i) => firstCenter + i * pitch);
  const heights = [...new Set([
    ...Array.from({ length: 180 }, (_, i) => length * i / 180),
    ...cap.map(([height]) => height * radius),
    ...centers,
    length - radius * 0.015,
  ])].sort((a, b) => a - b);

  const rings = heights.map(height => {
    const capHeight = height / radius;
    const capSection = cap.findIndex(([level]) => level > capHeight);
    let width: number;
    if (capSection > 0) {
      const [start, from] = cap[capSection - 1];
      const [end, to] = cap[capSection];
      width = from + (to - from) * smoothStep((capHeight - start) / (end - start));
    } else {
      const bead = Math.min(spec.count - 1, Math.max(0, Math.round((height - firstCenter) / pitch)));
      const offset = (height - centers[bead]) / radius;
      width = Math.sqrt(Math.max(0, 1 - offset * offset));
      if (height <= lastCenter) {
        // Round the transition between the spherical bead and the narrower connector.
        const blend = Math.max(0, 0.16 - Math.abs(width - connector));
        width = Math.max(width, connector) + blend * blend / 0.64;
      }
    }
    return { height, radii: Array<number>(sides).fill(width * radius) };
  });

  const mesh = createRingMoldMesh(rings, length, { color: [0.68, 0.20, 0.052], roughness: 0.46 });
  mesh.name = `BeadMold_${spec.size}`;
  mesh.userData['Reference total length (mm)'] = spec.total;
  mesh.userData['Reference beads'] = { count: spec.count, diameterMM: spec.diameter };
  mesh.userData['Reference mass (g)'] = spec.mass;
  return readMold(mesh);
}

export function createBeadMolds() {
  return new Map<MoldSize, Mold>(references.map(spec => [spec.size, createBeadMold(spec)]));
}
