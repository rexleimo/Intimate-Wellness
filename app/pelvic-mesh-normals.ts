import { BufferAttribute, DynamicDrawUsage, type BufferGeometry } from 'three';

export function createMeshNormalUpdater(geometry: BufferGeometry) {
  const index = geometry.getIndex();
  const position = geometry.getAttribute('position');
  if (!index || !(position instanceof BufferAttribute) || position.normalized) return () => geometry.computeVertexNormals();

  const positions = position.array;
  const triangles = Uint32Array.from(index.array, vertex => vertex * 3);
  const normals = new Float32Array(position.count * 3);
  const attribute = new BufferAttribute(normals, 3).setUsage(DynamicDrawUsage);
  geometry.setAttribute('normal', attribute);

  return () => {
    normals.fill(0);
    for (let i = 0; i < triangles.length; i += 3) {
      const a = triangles[i], b = triangles[i + 1], c = triangles[i + 2];
      const abX = positions[b] - positions[a], acX = positions[c] - positions[a];
      const abY = positions[b + 1] - positions[a + 1], acY = positions[c + 1] - positions[a + 1];
      const abZ = positions[b + 2] - positions[a + 2], acZ = positions[c + 2] - positions[a + 2];
      const x = abY * acZ - abZ * acY, y = abZ * acX - abX * acZ, z = abX * acY - abY * acX;
      normals[a] += x; normals[a + 1] += y; normals[a + 2] += z;
      normals[b] += x; normals[b + 1] += y; normals[b + 2] += z;
      normals[c] += x; normals[c + 1] += y; normals[c + 2] += z;
    }
    for (let i = 0; i < normals.length; i += 3) {
      const x = normals[i], y = normals[i + 1], z = normals[i + 2];
      const length = Math.sqrt(x * x + y * y + z * z) || 1;
      normals[i] = x / length;
      normals[i + 1] = y / length;
      normals[i + 2] = z / length;
    }
    attribute.needsUpdate = true;
  };
}
