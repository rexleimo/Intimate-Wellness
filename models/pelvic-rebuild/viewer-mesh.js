import * as THREE from "three";

const colors = {
  reproductive: "#b5747d", vagina: "#be8590", cervix: "#b07b87", uterus: "#b47380",
  perineum: "#b2a08d", bladder: "#bea989", rectum: "#8a9b91", prop: "#707785",
};

export function meshMaterials(mesh) {
  return Array.isArray(mesh.material) ? mesh.material : [mesh.material];
}

export function createBodyMesh(body) {
  const geometry = new THREE.BufferGeometry();
  const points = new Float32Array(body.count * 3);
  for (let i = 0; i < body.count; i++) {
    points[i * 3] = body.points[i * 3] * 1000;
    points[i * 3 + 1] = body.points[i * 3 + 2] * 1000;
    points[i * 3 + 2] = -body.points[i * 3 + 1] * 1000;
  }
  geometry.setAttribute("position", new THREE.BufferAttribute(points, 3));
  const regions = body.faceRegions ?? Array(body.faces.length / 3).fill(body.sourceBody ?? body.name);
  const names = [...new Set(regions)];
  const indices = [];
  const materials = names.map((name, materialIndex) => {
    const start = indices.length;
    for (let i = 0; i < regions.length; i++)
      if (regions[i] === name) indices.push(body.faces[i * 3], body.faces[i * 3 + 1], body.faces[i * 3 + 2]);
    geometry.addGroup(start, indices.length - start, materialIndex);
    const color = new THREE.Color(colors[name] ?? colors.reproductive);
    if (body.kind === "cut") color.lerp(new THREE.Color("#edd3bd"), .35);
    const material = new THREE.MeshStandardMaterial({ color, roughness: body.kind === "cut" ? .78 : .56, side: THREE.DoubleSide });
    material.userData.region = name;
    return material;
  });
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, materials);
  mesh.name = body.name;
  mesh.userData.sourceBody = body.sourceBody ?? body.name;
  if (body.name === "reproductive") {
    const rimIndices = [];
    for (let i = 0; i < body.faces.length; i += 3) {
      const triangle = body.faces.slice(i, i + 3);
      if (regions[i / 3] === "vagina" && triangle.every(vertex => Math.abs(body.points[vertex * 3 + 2]) < 1e-7))
        rimIndices.push(...triangle);
    }
    const rimGeometry = new THREE.BufferGeometry();
    rimGeometry.setAttribute("position", geometry.attributes.position);
    rimGeometry.setIndex(rimIndices);
    const rim = new THREE.Mesh(rimGeometry, new THREE.MeshStandardMaterial({ color: "#d7a5a0", roughness: .7, side: THREE.DoubleSide }));
    mesh.add(rim);
    mesh.userData.entryRim = rim;
  }
  return mesh;
}
