import assert from 'node:assert/strict';
import test from 'node:test';
import { BufferAttribute, BufferGeometry } from 'three';
import { createDisplayedPropQuery } from '../scripts/helpers/pelvic-displayed-prop.mjs';

test('independent displayed-prop check measures actual polygon faces, finite caps and Float32 pose motion', () => {
  const sides = 16, radius = 0.01, points = [], faces = [], rings = [];
  for (let ring = 0; ring < 2; ring++) {
    const indices = [];
    for (let side = 0; side < sides; side++) {
      indices.push(points.length / 3);
      points.push(radius * Math.cos(side * 2 * Math.PI / sides), radius * Math.sin(side * 2 * Math.PI / sides), ring * 0.02);
    }
    rings.push({ height: ring * 0.02, radius, indices });
  }
  const bottom = points.length / 3; points.push(0, 0, 0); rings[0].indices.push(bottom);
  const top = points.length / 3; points.push(0, 0, 0.02); rings[1].indices.push(top);
  for (let side = 0; side < sides; side++) {
    const next = (side + 1) % sides;
    faces.push(side, next, sides + next, side, sides + next, sides + side, bottom, next, side, top, sides + side, sides + next);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(Float32Array.from(points), 3)); geometry.setIndex(faces);
  const query = createDisplayedPropQuery({ geometry, rings });
  const pose = Float32Array.from([0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0.02, 0, 1, 0, 0, 0, 0, -1]);
  query.update(pose);
  assert.ok(Math.abs(query.gap([0, 0.01, 0]) + radius * Math.cos(Math.PI / sides)) < 1e-9);
  assert.ok(Math.abs(query.gap([0.011, 0.01, 0]) - 0.001) < 1e-9);
  assert.ok(Math.abs(query.gap([0, -0.001, 0]) - 0.001) < 1e-9);
  assert.ok(Math.abs(query.gap([0, 0.021, 0]) - 0.001) < 1e-9);
  pose[0] = pose[9] = 0.1; query.update(pose);
  assert.ok(query.gap([0.1, 0.01, 0]) < -0.009);
  assert.equal(query.gap([0, 0.01, 0], 0.0001), Infinity);
  geometry.dispose();
});
