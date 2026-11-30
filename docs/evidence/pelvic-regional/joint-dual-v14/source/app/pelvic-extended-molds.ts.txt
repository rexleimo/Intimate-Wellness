import { createRingMoldMesh, diameterAt, type DiameterSection, type Pigment } from './pelvic-mold-mesh.ts';
import { readMold, type Mold, type MoldSize } from './pelvic-mold.ts';
import { smoothStep } from './pelvic-route.ts';

type Reference = {
  size: MoldSize;
  total: number;
  diameters: number[];
  mass?: number;
  baseDiameter?: number;
  estimatedBaseDiameter?: number;
  material?: string;
};

type Profile = {
  sections: DiameterSection[];
  surface: Parameters<typeof createRingMoldMesh>[2];
  rigid?: boolean;
  radiusShape?: (height: number, angle: number) => number;
};

const sides = 48;
const angles = Array.from({ length: sides }, (_, i) => 2 * Math.PI * i / sides);

function buildMold(reference: Reference, { sections, surface, rigid, radiusShape = () => 1 }: Profile) {
  const length = reference.total / 1000;
  const subdivisions = Math.max(120, Math.ceil(reference.total / 4));
  const heights = [...new Set([...sections.map(([height]) => height),
    ...Array.from({ length: subdivisions }, (_, i) => i / subdivisions)])]
    .filter(height => height < 1).sort((a, b) => a - b);
  const rings = heights.map(height => {
    const radius = diameterAt(sections, height) / 2000;
    return { height: height * length, radii: angles.map(angle => radius * radiusShape(height, angle)) };
  });
  const mesh = createRingMoldMesh(rings, length, surface);
  mesh.name = `PelvicMold_${reference.size}_${reference.total}`;
  mesh.userData['Reference total length (mm)'] = reference.total;
  mesh.userData['Reference diameters; lower to upper (mm)'] = reference.diameters;
  if (reference.mass !== undefined) mesh.userData['Reference mass (g)'] = reference.mass;
  if (reference.baseDiameter !== undefined) mesh.userData['Reference base diameter (mm)'] = reference.baseDiameter;
  if (reference.estimatedBaseDiameter !== undefined) mesh.userData['Estimated base diameter (mm)'] = reference.estimatedBaseDiameter;
  if (reference.material) mesh.userData['Reference material'] = reference.material;
  return readMold(mesh, rigid);
}

export function createSilverMolds() {
  const mold = buildMold({ size: 'standard', total: 1500, diameters: [40], mass: 2650,
    baseDiameter: 140, material: '液态硅胶' }, {
    sections: [[0, 111], [0.005, 133], [0.009, 140], [0.017, 127], [0.027, 92], [0.042, 55], [0.061, 40],
      [0.855, 40], [0.912, 38], [0.953, 27], [0.982, 16], [0.995, 7], [0.999, 3], [1, 0]],
    surface: { color: [0.29, 0.34, 0.39], roughness: 0.44 },
  });
  return new Map<MoldSize, Mold>([['standard', mold]]);
}

export function createClearMolds() {
  const references = [
    { size: 'S', total: 111, diameter: 43, base: 59, mass: 94 },
    { size: 'M', total: 135, diameter: 53, base: 72, mass: 176 },
    { size: 'L', total: 161, diameter: 65, base: 83, mass: 286 },
    { size: 'XL', total: 186, diameter: 73, base: 96, mass: 444 },
  ] as const;
  return new Map<MoldSize, Mold>(references.map(({ size, total, diameter, base, mass }) => [size,
    buildMold({ size, total, diameters: [diameter], baseDiameter: base, mass }, {
      sections: [[0, 0.52 * base], [0.032, 0.80 * base], [0.08, base], [0.11, 0.89 * base],
        [0.164, 0.70 * diameter], [0.24, 0.68 * diameter], [0.36, 0.77 * diameter], [0.51, 0.94 * diameter],
        [0.64, diameter], [0.75, 0.95 * diameter], [0.85, 0.81 * diameter], [0.93, 0.59 * diameter],
        [0.98, 0.31 * diameter], [0.995, 0.14 * diameter], [1, 0]],
      surface: { color: [0.50, 0.67, 0.79], roughness: 0.23, opacity: 0.50, clearcoat: 0.78 },
      rigid: true,
    }),
  ]));
}

export function createStraightMolds() {
  const colors: [MoldSize, Pigment][] = [['sand', [0.63, 0.32, 0.17]], ['black', [0.022, 0.026, 0.034]]];
  return new Map<MoldSize, Mold>(colors.map(([size, color]) => [size, buildMold({ size, total: 1000, diameters: [30], estimatedBaseDiameter: 100 }, {
    sections: [[0, 55], [0.007, 88], [0.017, 100], [0.024, 88], [0.033, 49], [0.046, 30],
      [0.982, 30], [0.99, 26], [0.996, 19], [0.999, 9], [1, 0]],
    surface: { color, roughness: 0.34 },
    radiusShape: (height, angle) => {
      const depth = 0.35 + 0.65 * smoothStep((height - 0.021) / 0.026);
      return depth / Math.hypot(depth * Math.cos(angle), Math.sin(angle));
    },
  })]));
}

export function createRedRibbedMolds() {
  const references = [
    { size: 'S', total: 800, lower: 36, middle: 26, upper: 16, mass: 365 },
    { size: 'M', total: 900, lower: 41, middle: 29, upper: 19, mass: 510 },
    { size: 'L', total: 1000, lower: 45, middle: 32, upper: 21, mass: 690 },
  ] as const;
  const marks = [0.084, 0.50, 0.95] as const;
  const shaft = (height: number) => smoothStep((height - 0.112) / 0.047) * smoothStep((0.985 - height) / 0.055);
  return new Map<MoldSize, Mold>(references.map(({ size, total, lower, middle, upper, mass }) => [size,
    buildMold({ size, total, diameters: [lower, middle, upper], mass }, {
      sections: [[0, 0.75 * lower], [0.009, 1.02 * lower], [0.023, 0.97 * lower], [0.045, 0.64 * lower],
        [0.059, 0.83 * lower], [marks[0], lower], [0.104, 0.92 * lower], [0.145, 1.18 * middle],
        [marks[1], middle], [0.77, 1.27 * upper], [0.89, 1.11 * upper], [marks[2], upper],
        [0.976, 0.89 * upper], [0.993, 0.61 * upper], [0.999, 0.28 * upper], [1, 0]],
      surface: { roughness: 0.37, opacity: 0.86, color: (height, angle) => {
        const stripe = shaft(height * 1000 / total) * Math.max(0, Math.cos(angle - 0.41)) ** 12;
        return [0.68 + 0.20 * stripe, 0.022 + 0.42 * stripe, 0.057 + 0.41 * stripe];
      } },
      radiusShape: (height, angle) => {
        const awayFromMark = smoothStep(Math.min(...marks.map(mark => Math.abs(height - mark))) / 0.012);
        const groove = 0.5 + 0.5 * Math.cos(2 * Math.PI * height * total / 16 - 0.48 * Math.cos(2 * angle));
        return 1 - 0.16 * shaft(height) * awayFromMark * groove ** 2;
      },
    }),
  ]));
}
