import { BufferGeometry, Float32BufferAttribute, Mesh, MeshPhysicalMaterial, MeshStandardMaterial } from 'three';

export type Pigment = [number, number, number];
type MoldRingSection = { height: number; radii: number[] };
export type DiameterSection = readonly [height: number, diameter: number];

export function diameterAt(sections: DiameterSection[], height: number) {
  const next = sections.findIndex(([mark]) => mark >= height);
  if (next === 0) return sections[0][1];
  const [start, from] = sections[next - 1];
  const [end, to] = sections[next];
  return from + (to - from) * ((height - start) / (end - start));
}

export function createRingMoldMesh(sections: MoldRingSection[], length: number, surface: {
  color: Pigment | ((height: number, angle: number) => Pigment); roughness: number; opacity?: number; clearcoat?: number;
}) {
  const sides = sections[0].radii.length;
  const angles = Array.from({ length: sides }, (_, i) => 2 * Math.PI * i / sides);
  const positions: number[] = [];
  const colors: number[] = [];
  const triangles: number[] = [];
  const { color } = surface;
  const colorAt = typeof color === 'function' ? color : () => color;

  sections.forEach(({ height, radii }, row) => {
    angles.forEach((angle, side) => {
      const radius = radii[side];
      positions.push(radius * Math.cos(angle), radius * Math.sin(angle), height);
      colors.push(...colorAt(height, angle));
      if (row === 0) return;
      const current = row * sides + side;
      const adjacent = row * sides + (side + 1) % sides;
      triangles.push(current - sides, adjacent - sides, current, adjacent - sides, adjacent, current);
    });
  });

  const tip = positions.length / 3;
  const base = tip + 1;
  positions.push(0, 0, length, 0, 0, 0);
  colors.push(...colorAt(length, 0), ...colorAt(0, 0));
  for (let side = 0; side < sides; side++) {
    const next = (side + 1) % sides;
    triangles.push(tip - sides + side, tip - sides + next, tip, base, next, side);
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  const opacity = surface.opacity ?? 1;
  const parameters = { vertexColors: true, roughness: surface.roughness, opacity, transparent: opacity < 1,
    depthWrite: opacity === 1 };
  const material = surface.clearcoat === undefined ? new MeshStandardMaterial(parameters) :
    new MeshPhysicalMaterial({ ...parameters, clearcoat: surface.clearcoat, clearcoatRoughness: 0.16 });
  return new Mesh(geometry, material);
}
