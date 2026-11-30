import { Box3, Ray, Triangle, Vector3 } from 'three';

/** Independent distance/parity query over the actual Float32 mesh sent to the viewport. */
export function createDisplayedPropQuery(mold) {
  const source = mold.geometry.getAttribute('position'), indices = mold.geometry.index;
  const original = Array.from({ length: source.count }, (_, index) => [source.getX(index), source.getY(index), source.getZ(index)]);
  const positions = original.map(point => new Vector3(...point)), vertexRing = new Int32Array(source.count);
  mold.rings.forEach((ring, index) => ring.indices.forEach(vertex => { vertexRing[vertex] = index; }));
  const faceCount = (indices?.count ?? source.count) / 3, faces = [];
  let volume = 0;
  for (let index = 0; index < faceCount; index++) {
    const vertices = [0, 1, 2].map(corner => indices ? indices.getX(index * 3 + corner) : index * 3 + corner);
    const triangle = new Triangle(...vertices.map(vertex => positions[vertex]));
    if (triangle.getArea() < 1e-20) continue;
    volume += triangle.a.dot(new Vector3().crossVectors(triangle.b, triangle.c));
    faces.push({ triangle, vertices });
  }
  const orientation = volume < 0 ? -1 : 1, center = new Vector3();
  const build = entries => {
    const bounds = new Box3();
    for (const face of entries) for (const vertex of face.vertices) bounds.expandByPoint(positions[vertex]);
    if (entries.length <= 8) return { bounds, entries };
    const extent = bounds.getSize(new Vector3()), axis = extent.x > extent.y && extent.x > extent.z ? 'x' : extent.y > extent.z ? 'y' : 'z';
    entries.sort((a, b) => a.triangle.getMidpoint(center)[axis] - b.triangle.getMidpoint(center)[axis]);
    const middle = entries.length >> 1;
    return { bounds, left: build(entries.slice(0, middle)), right: build(entries.slice(middle)) };
  };
  const tree = build(faces), nearest = new Vector3(), selected = new Vector3(), normal = new Vector3();
  const query = new Vector3(), direction = new Vector3(0.371390676, 0.557086014, 0.742781353).normalize();
  const ray = new Ray(query, direction), intersection = new Vector3();
  const rebuild = node => {
    node.bounds.makeEmpty();
    if (node.entries) for (const face of node.entries) for (const vertex of face.vertices) node.bounds.expandByPoint(positions[vertex]);
    else { rebuild(node.left); rebuild(node.right); node.bounds.union(node.left.bounds).union(node.right.bounds); }
  };
  return {
    update(pose) {
      positions.forEach((point, index) => {
        const at = vertexRing[index] * 9, [x, y] = original[index];
        point.set(...[0, 1, 2].map(axis => Math.fround(pose[at + axis] + x * pose[at + 3 + axis] + y * pose[at + 6 + axis])));
      });
      rebuild(tree);
    },
    gap(point, padding = Infinity) {
      query.fromArray(point);
      if (tree.bounds.distanceToPoint(query) > padding) return Infinity;
      let distance = Infinity, closestFace;
      const visit = node => {
        if (node.bounds.distanceToPoint(query) > distance) return;
        if (node.entries) for (const face of node.entries) {
          face.triangle.closestPointToPoint(query, nearest);
          const candidate = nearest.distanceTo(query);
          if (candidate < distance) { distance = candidate; selected.copy(nearest); closestFace = face; }
        }
        else {
          const left = node.left.bounds.distanceToPoint(query), right = node.right.bounds.distanceToPoint(query);
          if (left < right) { visit(node.left); visit(node.right); } else { visit(node.right); visit(node.left); }
        }
      };
      visit(tree);
      if (!closestFace) return Infinity;
      if (distance < 1e-12) return query.clone().sub(selected).dot(closestFace.triangle.getNormal(normal)) * orientation;
      const hits = [];
      const intersect = node => {
        if (!ray.intersectsBox(node.bounds)) return;
        if (node.entries) for (const face of node.entries) {
          if (ray.intersectTriangle(face.triangle.a, face.triangle.b, face.triangle.c, false, intersection)) {
            const distance = intersection.distanceTo(query);
            if (distance > 1e-12) hits.push(distance);
          }
        }
        else { intersect(node.left); intersect(node.right); }
      };
      intersect(tree); hits.sort((a, b) => a - b);
      let crossings = 0, previous = -Infinity;
      for (const value of hits) if (value - previous > 1e-9) { crossings++; previous = value; }
      return crossings % 2 ? -distance : distance;
    },
  };
}
