import * as T from 'three';
import { ABDOMEN_DISPLAY_SCALE, abdominalEdges } from './pelvic-abdomen.ts';
import { createMeshNormalUpdater } from './pelvic-mesh-normals.ts';
import type { AbdominalSurface } from './pelvic-reference.ts';

export function createAbdomenView(surface: AbdominalSurface) {
  const { columns, points } = surface;
  const rows = points.length / columns;
  const indices: number[] = [];
  for (let row = 0; row < rows - 1; row++) {
    for (let col = 0; col < columns - 1; col++) {
      const a = row * columns + col, b = a + columns;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geometry = new T.BufferGeometry();
  const position = new T.Float32BufferAttribute(points.flat(), 3).setUsage(T.DynamicDrawUsage);
  const color = new T.Float32BufferAttribute(new Float32Array(points.length * 4), 4).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('position', position);
  geometry.setAttribute('color', color);
  geometry.setIndex(indices);
  const updateNormals = createMeshNormalUpdater(geometry);
  updateNormals();
  const normals = geometry.getAttribute('normal').clone();
  const surfaceMesh = new T.Mesh(geometry, new T.MeshStandardMaterial({
    color: '#ffffff', vertexColors: true, transparent: true, depthWrite: false, roughness: 0.84, side: T.DoubleSide,
  }));
  surfaceMesh.frustumCulled = false;
  surfaceMesh.renderOrder = 4;

  const middle = Math.floor(columns / 2);
  const center = Array.from({ length: rows }, (_, row) => row * columns + middle);
  const baseline = new T.Line(new T.BufferGeometry().setFromPoints(center.map(i => new T.Vector3(...points[i]))),
    new T.LineDashedMaterial({ color: '#a1a8b4', dashSize: 0.004, gapSize: 0.003, opacity: 0.63,
      transparent: true, depthWrite: false }));
  baseline.computeLineDistances();
  baseline.renderOrder = 5;
  const ridge = new T.Line(new T.BufferGeometry(), new T.LineBasicMaterial({ color: '#f1c28a', opacity: 0.78,
    transparent: true, depthWrite: false }));
  const ridgePosition = new T.Float32BufferAttribute(new Float32Array(rows * 3), 3).setUsage(T.DynamicDrawUsage);
  ridge.geometry.setAttribute('position', ridgePosition);
  ridge.frustumCulled = false;
  ridge.renderOrder = 6;

  const group = new T.Group();
  group.add(surfaceMesh, baseline, ridge);
  const neutral = new T.Color('#ac8d82');
  const raised = new T.Color('#e8b18e');
  const compressed = new T.Color('#7aa7c2');
  const inward = new T.Color('#315f7a');
  const shade = new T.Color();
  const edges = points.map((_, i) => abdominalEdges(surface, i));
  let previousOffsets: Float32Array | undefined;
  let previousBulge: number | undefined;
  let previousScale: number | undefined;
  let previousPoints: Float32Array | undefined;

  return {
    group,
    update(offsets: Float32Array, bulge: number, xray: boolean, visible: boolean, displayScale = ABDOMEN_DISPLAY_SCALE, solvedPoints?: Float32Array) {
      group.visible = visible;
      if (!visible) return;
      surfaceMesh.material.opacity = xray ? 0.23 : 0.98;
      const maximumDisplacement = solvedPoints ? offsets.reduce((maximum, value) => Math.max(maximum, Math.abs(value)), 0) : 0;
      baseline.visible = solvedPoints ? maximumDisplacement > 1e-7 : bulge > 0.00014;
      ridge.visible = baseline.visible;
      if (displayScale === previousScale && solvedPoints === previousPoints && (offsets === previousOffsets || (!solvedPoints && bulge === 0 && previousBulge === 0))) return;
      previousOffsets = offsets;
      previousBulge = bulge;
      previousScale = displayScale;
      previousPoints = solvedPoints;
      // Pelvic colors use the actual solved displacement field with an automatic numeric scale.
      // Geometry and millimetre readouts stay at their true scale; bowel keeps its established color mapping.
      const colorScale = solvedPoints ? Math.max(0.00005, maximumDisplacement) : 0.005;
      points.forEach(([x, y, z], i) => {
        const shift = displayScale * offsets[i];
        if (solvedPoints) position.setXYZ(i, x + displayScale * (solvedPoints[i * 3] - x), y + displayScale * (solvedPoints[i * 3 + 1] - y), z + displayScale * (solvedPoints[i * 3 + 2] - z));
        else position.setXYZ(i, x + normals.getX(i) * shift, y + normals.getY(i) * shift, z + normals.getZ(i) * shift);
        const intensity = Math.min(0.85, Math.abs(offsets[i]) / colorScale);
        shade.copy(offsets[i] < 0 ? compressed : neutral).lerp(offsets[i] < 0 ? inward : raised, intensity);
        color.setXYZW(i, shade.r, shade.g, shade.b, edges[i]);
      });
      position.needsUpdate = true;
      color.needsUpdate = true;
      updateNormals();
      center.forEach((i, row) => ridgePosition.setXYZ(row, position.getX(i) - 0.0006, position.getY(i), position.getZ(i)));
      ridgePosition.needsUpdate = true;
    },
  };
}
