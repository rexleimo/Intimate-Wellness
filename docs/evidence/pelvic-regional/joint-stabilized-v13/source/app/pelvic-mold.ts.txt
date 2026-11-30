import { BufferAttribute, type BufferGeometry, DynamicDrawUsage, type Material, Mesh } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createMeshNormalUpdater } from './pelvic-mesh-normals.ts';

export const MOLD_SIZES = ['S', 'M', 'L', 'XL'] as const;
export type MoldSize = typeof MOLD_SIZES[number] | 'standard' | 'sand' | 'black';
export type Mold = ReturnType<typeof readMold>;
type Ring = { height: number; radius: number; indices: number[] };
export type MoldProfile = { length: number; rings: Pick<Ring, 'height' | 'radius'>[]; rigid?: boolean };

export function readMold(mesh: Mesh<BufferGeometry, Material>, rigid = false) {
  const { geometry, material } = mesh;
  const length = Number(mesh.userData['Reference total length (mm)']) / 1000;
  const diametersMM = mesh.userData['Reference diameters; lower to upper (mm)'] as number[] | undefined;
  const beads = mesh.userData['Reference beads'] as { count: number; diameterMM: number } | undefined;
  const gaugeMM = beads?.diameterMM ?? Math.max(...(diametersMM ?? []));
  const bodyLengthMM = mesh.userData['Reference body length (mm)'] as number | undefined;
  const baseWidthMM = mesh.userData['Reference base width (mm)'] as number | undefined;
  const baseDiameterMM = mesh.userData['Reference base diameter (mm)'] as number | undefined;
  const estimatedBaseDiameterMM = mesh.userData['Estimated base diameter (mm)'] as number | undefined;
  const referenceMaterial = mesh.userData['Reference material'] as string | undefined;
  const massG = mesh.userData['Reference mass (g)'] as number | undefined;
  const position = geometry.getAttribute('position');
  if (!geometry.getAttribute('color') || !Number.isFinite(length) || !Number.isFinite(gaugeMM)) {
    throw new Error(`Incomplete mold geometry for ${mesh.name}`);
  }
  const rings = new Map<number, Ring>();
  for (let i = 0; i < position.count; i++) {
    const height = position.getZ(i);
    let ring = rings.get(height);
    if (!ring) {
      ring = { height: Math.min(length, height), radius: 0, indices: [] };
      rings.set(height, ring);
    }
    ring.radius = Math.max(ring.radius, Math.hypot(position.getX(i), position.getY(i)));
    ring.indices.push(i);
  }
  const ordered = [...rings.values()].sort((a, b) => a.height - b.height);
  if (Math.abs(ordered.at(-1)!.height - length) > 0.000001) throw new Error(`Length mismatch for ${mesh.name}`);
  ordered.at(-1)!.height = length;
  return { geometry, material, length, gaugeMM, diametersMM, beads, bodyLengthMM, baseWidthMM, baseDiameterMM, massG,
    referenceMaterial, estimatedBaseDiameterMM, rings: ordered, rigid };
}

export async function parseMolds(buffer: ArrayBuffer) {
  const { scene } = await new GLTFLoader().parseAsync(buffer, '');
  return new Map(MOLD_SIZES.map(size => {
    const mesh = scene.getObjectByName(`PelvicMold_${size}`);
    if (!(mesh instanceof Mesh) || Array.isArray(mesh.material)) throw new Error(`Missing Blender mesh ${size}`);
    return [size, readMold(mesh)];
  }));
}

export function moldRadius(mold: MoldProfile, height: number) {
  if (height < 0 || height > mold.length) return 0;
  const rings = mold.rings;
  let low = 0, high = rings.length - 1;
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (rings[mid].height <= height) low = mid;
    else high = mid;
  }
  const a = rings[low], b = rings[high];
  return a.radius + (b.radius - a.radius) * (height - a.height) / (b.height - a.height);
}

export function createMoldView(mold: Mold) {
  const geometry = mold.geometry.clone();
  const source = mold.geometry.getAttribute('position');
  const sourceX = Float32Array.from({ length: source.count }, (_, i) => source.getX(i));
  const sourceY = Float32Array.from({ length: source.count }, (_, i) => source.getY(i));
  const positions = new Float32Array(source.count * 3);
  const position = new BufferAttribute(positions, 3).setUsage(DynamicDrawUsage);
  const material = mold.material.clone();
  geometry.setAttribute('position', position);
  const updateNormals = createMeshNormalUpdater(geometry);
  const mesh = new Mesh(geometry, material);
  mesh.userData.pelvicProp = true;
  mesh.frustumCulled = false;
  let previousPose: Float32Array | undefined;
  let previousScales: Float32Array | undefined;

  function update(pose: Float32Array, scales: Float32Array) {
    if (pose === previousPose && scales === previousScales) return;
    previousPose = pose;
    previousScales = scales;
    mold.rings.forEach(({ indices }, ring) => {
      const offset = ring * 9;
      const scale = scales[ring];
      for (const i of indices) {
        const x = sourceX[i] * scale, y = sourceY[i] * scale;
        positions[i * 3] = pose[offset] + x * pose[offset + 3] + y * pose[offset + 6];
        positions[i * 3 + 1] = pose[offset + 1] + x * pose[offset + 4] + y * pose[offset + 7];
        positions[i * 3 + 2] = pose[offset + 2] + x * pose[offset + 5] + y * pose[offset + 8];
      }
    });
    position.needsUpdate = true;
    updateNormals();
  }
  return { mesh, update };
}
