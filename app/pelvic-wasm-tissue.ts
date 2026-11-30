import { RAPIER as R } from './pelvic-wasm-runtime.ts';
import { PelvicElasticSystem } from './pelvic-elastic-system.ts';
import { createPelvicApicalBody } from './pelvic-apical-body.ts';
import { createPelvicRegionalSupport } from './pelvic-regional-support.ts';
import { bindPelvicSurfaces } from './pelvic-contact-surface.ts';
import { pelvicWallAreas, pelvicWallGeometry, pelvicWallPoints, pelvicWallFaces, PELVIC_SIDES } from './pelvic-wall-geometry.ts';
import { pelvicDisplayPoints } from './pelvic-display-surface.ts';
import { length, sub } from './contact-math.ts';
import type { ContactAnatomy, ContactSettings, V3 } from './contact-types.ts';

const vector = (point: V3) => ({ x: point[0], y: point[1], z: point[2] });
export const TISSUE_GROUPS = (2 << 16) | 1 | 4;

/** One native deformable world: wall, apical solid and regional bulk share particles and constraints. */
export function createWasmPelvicTissue(world: R.World, anatomy: ContactAnatomy, settings: ContactSettings) {
  const { rows, inner } = pelvicWallGeometry(anatomy.stations, anatomy.pelvic!.sections!, anatomy.pelvic!.fornix);
  const part = anatomy.parts.find(item => item.elasticWall)!;
  const system = new PelvicElasticSystem(), areas = pelvicWallAreas(inner, !anatomy.pelvic?.solid), count = inner.length;
  const mechanicalPoints = pelvicWallPoints(inner, rows).slice(0, -2), mechanicalFaces = pelvicWallFaces(rows.length, PELVIC_SIDES, false);
  mechanicalPoints.forEach((point, index) => system.add(point, 1000 * rows[Math.floor(index % count / PELVIC_SIDES)].thickness * areas[index % count] / 2));
  const shell = rows.map((_row, index) => Array.from({ length: PELVIC_SIDES }, (_value, side) => index * PELVIC_SIDES + side));
  const edges = new Set<string>();
  for (const face of mechanicalFaces) for (let side = 0; side < 3; side++) {
    const a = Math.min(face[side], face[(side + 1) % 3]), b = Math.max(face[side], face[(side + 1) % 3]), key = `${a}/${b}`;
    if (edges.has(key)) continue;
    edges.add(key);
    system.edge(a, b, 20000 * settings.stiffness * 0.002 * 0.004 / Math.max(0.001, length(sub(system.point(a), system.point(b)))));
  }
  // A thin sandwich shell uses thickness/shear struts, rather than volumetric cells finer than its thickness.
  for (let node = 0; node < count; node++) {
    system.edge(node, node + count, 20000 * settings.stiffness * 0.004 ** 2 / rows[Math.floor(node / PELVIC_SIDES)].thickness);
    if (node >= PELVIC_SIDES) {
      system.edge(node - PELVIC_SIDES, node + count, 40 * settings.stiffness);
      system.edge(node, node - PELVIC_SIDES + count, 40 * settings.stiffness);
    }
  }
  const apical = createPelvicApicalBody(system, anatomy, shell.at(-1)!, settings.stiffness);
  const contactFaces = [...mechanicalFaces, ...anatomy.pelvic!.solid!.surfaces.flatMap(surface =>
    surface.faces.map(face => face.map(vertex => apical.nodes[surface.nodes[vertex]]) as V3))];
  const support = createPelvicRegionalSupport(system, anatomy, shell, settings.stiffness, apical.nodes);
  // Compile reciprocal regional couplings into native springs at their actual reference separation.
  for (const coupling of system.couplings) {
    const stiffness = coupling.compliance.reduce((sum, compliance) => sum + 1 / compliance, 0) / 3;
    coupling.supports.forEach((node, index) => {
      const weight = coupling.weights[index];
      if (weight > 1e-12 && node !== coupling.node) system.edge(coupling.node, node, stiffness * weight);
    });
  }
  const material = new R.SoftBodyMaterial();
  material.volumeSoftness = { naturalFrequency: 60 * Math.sqrt(settings.stiffness), dampingRatio: 1 };
  material.edgeSoftness = { naturalFrequency: 30, dampingRatio: 1 };
  const desc = new R.SoftBodyDesc(Float32Array.from(system.rest))
    .setEdges(Uint32Array.from(system.edges.flatMap(edge => [edge.a, edge.b])))
    .setCells(Uint32Array.from(system.volumes.flatMap(item => item.nodes)))
    .setCellModel(R.SoftBodyCellModel.Volume).setMaterial(material)
    .setSurface(Uint32Array.from(contactFaces.flat())).setOriented(false)
    .setSurfaceCollider(R.ColliderDesc.ball(0.00015).setFriction(settings.friction).setCollisionGroups(TISSUE_GROUPS).setContactSkin(0.00015))
    .setMasses(Float32Array.from(system.inverseMass, value => value ? 1 / value : 1))
    .setPinnedParticles(system.inverseMass.flatMap((value, node) => value === 0 ? [node] : []))
    .setParticleRadius(0.001).setLinearDamping(20).setAdditionalPgsIterations(3).setCanSleep(true);
  desc.setEdgeSoftness(system.edges.map((_edge, index) => index), system.edges.map(edge => ({
    naturalFrequency: Math.sqrt((system.inverseMass[edge.a] + system.inverseMass[edge.b]) / Math.max(1e-12, edge.compliance)) / (2 * Math.PI), dampingRatio: 1,
  })));
  const body = world.createSoftBody(desc), handle = body.handle;
  // The entry stays in its attachment plane while expanding radially; generic masks specify locked axes.
  const entry = anatomy.stations[0], fixed = world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(...entry.point));
  for (let side = 0; side < PELVIC_SIDES; side++) {
    const point = inner[side], anchor = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(...point).setAdditionalMass(0.0001).setLinearDamping(20));
    world.createImpulseJoint(R.JointData.generic(vector(sub(point, entry.point)), { x: 0, y: 0, z: 0 }, vector(entry.tangent), R.JointAxesMask.LinX), fixed, anchor, true);
    body.attachParticle(side, anchor); body.attachParticle(count + side, anchor);
  }
  for (const bone of anatomy.parts.filter(item => item.fixed)) {
    world.createCollider(R.ColliderDesc.trimesh(Float32Array.from(bone.points.flat()), Uint32Array.from(bone.faces.flat()), R.TriMeshFlags.ORIENTED)
      .setCollisionGroups((4 << 16) | 1 | 2).setContactSkin(0.0001));
  }
  const otherSurfaces = bindPelvicSurfaces(anatomy, rows, inner, support, apical);
  const wallEdges = system.edges.filter(edge => edge.a < count && edge.b < count).map(edge => {
    const row = Math.floor(edge.a / PELVIC_SIDES), next = Math.floor(edge.b / PELVIC_SIDES);
    const station = rows[row], source = anatomy.stations.indexOf(station);
    const materialLength = row === next ? Math.max(edge.rest, (anatomy.pelvic!.materialPerimeters?.[source] ?? anatomy.pelvic!.materialPerimeter) / PELVIC_SIDES) : edge.rest;
    return { a: edge.a, b: edge.b, rest: materialLength, limit: station.strainLimit };
  });
  return { handle, system, rows, inner,
    sync(current: R.World) {
      const positions = current.getSoftBody(handle).particlePositions();
      for (let index = 0; index < system.positions.length; index++) system.positions[index] = positions[index];
    },
    measure() {
      let strain = 0, ratio = apical.strainRatio();
      for (const edge of wallEdges) {
        const current = Math.max(0, length(sub(system.point(edge.a), system.point(edge.b))) / edge.rest - 1);
        strain = Math.max(strain, current); ratio = Math.max(ratio, current / edge.limit);
      }
      for (const limit of system.lengthLimits) ratio = Math.max(ratio, length(sub(system.point(limit.a), system.point(limit.b))) / limit.maximum);
      return { strain, strainRatio: ratio, volume: system.minimumVolumeRatio(), finite: system.positions.every(Number.isFinite) };
    },
    surfaces(_current: R.World) {
      const result = otherSurfaces(inner.map((_point, index) => system.point(index)));
      result.set(part.id, Float32Array.from(pelvicDisplayPoints(inner.map((_point, index) => system.point(index)), rows, false).flat()));
      return result;
    },
    centers: () => rows.map((_row, row): V3 => [0, 1, 2].map(axis => shell[row].reduce((sum, node) => sum + system.positions[node * 3 + axis], 0) / PELVIC_SIDES) as V3),
    reference: apical.referenceGeometry, abdomen: support.abdomen,
  };
}
