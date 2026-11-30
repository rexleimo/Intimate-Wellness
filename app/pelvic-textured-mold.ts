import { readMold, type Mold, type MoldSize } from './pelvic-mold.ts';
import { createRingMoldMesh, diameterAt, type DiameterSection } from './pelvic-mold-mesh.ts';
import { smoothStep } from './pelvic-route.ts';

const references = [
  { size: 'S', total: 190, body: 175, lower: 45, upper: 32, mass: 248, lowerMark: 0.25, upperMark: 0.89 },
  { size: 'M', total: 285, body: 260, lower: 66, upper: 46, mass: 790, lowerMark: 0.175, upperMark: 0.914 },
  { size: 'L', total: 380, body: 350, lower: 90, upper: 65, mass: 1840, lowerMark: 0.201, upperMark: 0.895 },
] as const;

type PhotoReference = typeof references[number];
const SIDES = 64;
const CIRCLE = 2 * Math.PI;
const angles = Array.from({ length: SIDES }, (_, i) => i * CIRCLE / SIDES);

function raisedSurface(height: number, angle: number, foot: number) {
  const shaft = smoothStep((height - foot) / 0.065) * smoothStep((1 - height) / 0.10);
  const band = (height - foot) * 8.8 + 0.08 * Math.cos(2 * angle);
  const row = Math.round(band);
  const dot = 6 * angle / CIRCLE + 0.47 * (row % 2) - 0.09 * row;
  const along = (band - row) / 0.23;
  const across = (dot - Math.round(dot)) / 0.23;
  const bump = 0.18 * Math.exp(-(along * along + across * across));
  const ridge = 0.025 * Math.cos(CIRCLE * band - 2 * angle);
  return 1 + shaft * (bump + ridge);
}

function texturedMold(spec: PhotoReference) {
  const middleMark = (spec.lowerMark + spec.upperMark) / 2;
  const middle = (spec.lower + spec.upper) / 2;
  const foot = 1 - spec.body / spec.total;
  const sections: DiameterSection[] = [
    [0, spec.lower * 1.32], [0.014, spec.lower * 1.38], [0.027, spec.lower * 1.27],
    [foot, spec.lower * 0.76], [0.14, spec.lower * 0.94], [spec.lowerMark, spec.lower],
    [middleMark, middle], [spec.upperMark, spec.upper], [0.947, spec.upper * 0.87],
    [0.98, spec.upper * 0.62], [0.994, spec.upper * 0.33], [0.998, spec.upper * 0.16], [1, 0],
  ];
  const heights = [...new Set([...sections.map(([height]) => height), ...Array.from({ length: 144 }, (_, i) => i / 144)])]
    .filter(height => height < 1).sort((a, b) => a - b);
  const length = spec.total / 1000;

  const rings = heights.map(height => {
    const samples = angles.map(angle => raisedSurface(height, angle, foot));
    const scale = diameterAt(sections, height) / (2000 * Math.max(...samples));
    return { height: height * length, radii: samples.map(sample => scale * sample) };
  });

  const mesh = createRingMoldMesh(rings, length, { color: [0.038, 0.041, 0.046], roughness: 0.32 });
  mesh.name = `TexturedMold_${spec.size}`;
  mesh.userData['Reference total length (mm)'] = spec.total;
  mesh.userData['Reference diameters; lower to upper (mm)'] = [spec.lower, middle, spec.upper];
  mesh.userData['Reference body length (mm)'] = spec.body;
  mesh.userData['Reference mass (g)'] = spec.mass;
  return readMold(mesh);
}

export function createTexturedMolds() {
  return new Map<MoldSize, Mold>(references.map(spec => [spec.size, texturedMold(spec)]));
}
