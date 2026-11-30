import { createRingMoldMesh, diameterAt, type DiameterSection } from './pelvic-mold-mesh.ts';
import { readMold, type Mold, type MoldSize } from './pelvic-mold.ts';
import { smoothStep } from './pelvic-route.ts';

const references = [
  { size: 'S', total: 310, lower: 28, middle: 25, base: 70 },
  { size: 'M', total: 405, lower: 38, middle: 32, base: 95 },
  { size: 'L', total: 530, lower: 48, middle: 40, base: 120 },
] as const;

const baseWidest = 0.021;
const lowerMark = 0.125;
const middleMark = 0.49;
const sides = 64;
const angles = Array.from({ length: sides }, (_, i) => 2 * Math.PI * i / sides);

function createGradientMold(spec: typeof references[number]) {
  const { total, lower, middle, base } = spec;
  const length = total / 1000;
  const sections: DiameterSection[] = [
    [0, base * 0.48], [0.007, base * 0.82], [baseWidest, base], [0.034, base * 0.91],
    [0.045, base * 0.64], [0.062, lower * 0.58], [0.083, lower * 0.73], [0.11, lower * 0.96],
    [lowerMark, lower], [0.154, lower * 0.92], [0.206, middle * 0.9], [0.33, middle * 0.97],
    [middleMark, middle], [0.59, middle * 0.93], [0.71, middle * 0.76], [0.79, middle * 0.62],
    [0.82, middle * 0.78], [0.863, middle * 0.89], [0.925, middle * 0.63], [0.974, middle * 0.38],
    [0.992, middle * 0.22], [0.998, middle * 0.10], [1, 0],
  ];
  const heights = [...new Set([...sections.map(([height]) => height), ...Array.from({ length: 184 }, (_, i) => i / 184)])]
    .filter(height => height < 1).sort((a, b) => a - b);
  const rings = heights.map(height => {
    const majorRadius = diameterAt(sections, height) / 2000;
    const depthRatio = 0.31 + 0.69 * smoothStep((height - 0.029) / 0.044);
    const relief = 0.035 * smoothStep((height - 0.20) / 0.06) * smoothStep((0.79 - height) / 0.075);
    const samples = angles.map(angle => {
      const oval = depthRatio / Math.hypot(depthRatio * Math.cos(angle), Math.sin(angle));
      const rib = 0.5 + 0.5 * Math.cos(2 * angle - 2 * Math.PI * 27 * height);
      return oval * (1 + relief * rib ** 3);
    });
    const scale = majorRadius / Math.max(...samples);
    return { height: height * length, radii: samples.map(sample => sample * scale) };
  });

  const mesh = createRingMoldMesh(rings, length, {
    color: height => {
      const blue = smoothStep((height / length - 0.25) / 0.43);
      return [0.92 - 0.86 * blue, 0.25 + 0.27 * blue, 0.51 + 0.31 * blue];
    },
    roughness: 0.39,
  });
  mesh.name = `GradientMold_${spec.size}`;
  mesh.userData['Reference total length (mm)'] = total;
  mesh.userData['Reference diameters; lower to upper (mm)'] = [lower, middle];
  mesh.userData['Reference base width (mm)'] = base;
  return readMold(mesh);
}

export function createGradientMolds() {
  return new Map<MoldSize, Mold>(references.map(spec => [spec.size, createGradientMold(spec)]));
}
