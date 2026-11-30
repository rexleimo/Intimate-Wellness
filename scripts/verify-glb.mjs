import { readFileSync } from "node:fs";

function parseGlbJson(path) {
  const buffer = readFileSync(path);
  const magic = buffer.readUInt32LE(0);
  if (magic !== 0x46546c67) throw new Error(`${path}: not a GLB file`);
  const jsonLength = buffer.readUInt32LE(12);
  return JSON.parse(buffer.subarray(20, 20 + jsonLength).toString("utf8"));
}

for (const path of process.argv.slice(2)) {
  const gltf = parseGlbJson(path);
  const nodes = gltf.nodes.map((node) => node.name).filter(Boolean);
  const meshes = gltf.meshes.map((mesh) => ({
    name: mesh.name,
    targets: mesh.primitives[0]?.targets?.length ?? 0,
  }));
  const missingProxy = !nodes.includes("ObjectProxy");
  const totalTargets = meshes.reduce((sum, mesh) => sum + mesh.targets, 0);
  console.log(JSON.stringify({ path, nodes, meshes, totalTargets }, null, 2));
  if (missingProxy) throw new Error(`${path}: ObjectProxy missing`);
  if (totalTargets < 1) throw new Error(`${path}: no morph targets`);
}
