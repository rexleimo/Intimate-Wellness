import { readFile, writeFile } from 'node:fs/promises';
import { cross, dot, length, mul, sub, unit } from 'file:///E:/coding/nswt/app/contact-math.ts';
import { loadContactAnatomy } from 'file:///E:/coding/nswt/app/contact-anatomy.ts';
import { pelvicWallGeometry, PELVIC_ROWS, PELVIC_SIDES } from 'file:///E:/coding/nswt/app/pelvic-wall-geometry.ts';

globalThis.fetch = async url => new Response(await readFile(new URL(`file:///E:/coding/nswt/public${url}`)));
const anatomy = await loadContactAnatomy('uterus', new AbortController().signal);
const frame = JSON.parse(await readFile('E:/coding/nswt/docs/evidence/pelvic-regional/contact-guard-v23/clear-peak-frame.json', 'utf8'));
const moved = new Map(frame.surfacePoints), geometry = pelvicWallGeometry(anatomy.stations, anatomy.pelvic.sections, anatomy.pelvic.fornix);
const wallCoordinates = moved.get('vagina'), wall = Array.from({ length: wallCoordinates.length / 3 }, (_value, index) => wallCoordinates.slice(index * 3, index * 3 + 3));
const ringMetrics = (points, reference, row) => {
  const ring = points.slice(row * PELVIC_SIDES, (row + 1) * PELVIC_SIDES), center = ring.reduce((sum, point) => sum.map((value, axis) => value + point[axis] / ring.length), [0, 0, 0]);
  let normal = [0, 0, 0];
  for (let index = 0; index < ring.length; index++) normal = normal.map((value, axis) => value + cross(sub(ring[index], center), sub(ring[(index + 1) % ring.length], center))[axis]);
  normal = unit(normal);
  const u = unit(sub(reference.normal, mul(normal, dot(reference.normal, normal)))), v = cross(normal, u);
  const coordinates = ring.map(point => [dot(sub(point, center), u), dot(sub(point, center), v)]);
  const radii = coordinates.map(([x, y]) => Math.hypot(x, y));
  const perimeter = coordinates.reduce((sum, point, index) => {
    const next = coordinates[(index + 1) % coordinates.length];
    return sum + Math.hypot(next[0] - point[0], next[1] - point[1]);
  }, 0);
  const twiceArea = coordinates.reduce((sum, point, index) => {
    const next = coordinates[(index + 1) % coordinates.length];
    return sum + point[0] * next[1] - next[0] * point[1];
  }, 0);
  const area = Math.abs(twiceArea) / 2;
  return { center, minimumRadius: Math.min(...radii), maximumRadius: Math.max(...radii), meanRadius: radii.reduce((sum, value) => sum + value / radii.length, 0),
    radiusRatio: Math.max(...radii) / Math.max(1e-12, Math.min(...radii)), circularity: 4 * Math.PI * area / Math.max(1e-24, perimeter * perimeter), area, perimeter };
};
const rows = [];
for (let row = 0; row < PELVIC_ROWS; row++) {
  const rest = ringMetrics(geometry.inner, geometry.rows[row], row), loaded = ringMetrics(wall, geometry.rows[row], row);
  rows.push({ row, rest, loaded, centerShift: length(sub(loaded.center, rest.center)), areaRatio: loaded.area / rest.area });
}
const centroid = points => points.reduce((sum, point) => sum.map((value, axis) => value + point[axis] / points.length), [0, 0, 0]);
const organs = ['cervix', 'uterus', 'bladder', 'rectum'].map(id => {
  const part = anatomy.parts.find(part => part.id === id), positions = moved.get(id), restCenter = centroid(part.points);
  const loadedCenter = positions ? centroid(Array.from({ length: part.points.length }, (_value, index) => positions.slice(index * 3, index * 3 + 3))) : restCenter;
  return { id, restCenter, loadedCenter, shift: sub(loadedCenter, restCenter), displacement: length(sub(loadedCenter, restCenter)) };
});
const maximumWallDisplacement = Math.max(...anatomy.parts.find(part => part.id === 'vagina').points.map((point, index) =>
  Math.hypot(...[0, 1, 2].map(axis => wall[index * 3 + axis] - point[axis]))));
const report = { scope: 'Current v23 clear M saved peak shape diagnostics; not visual or medical acceptance.', maximumWallDisplacement,
  selectedRows: rows.filter(row => [0, 6, 12, 15, 18].includes(row.row)), organs };
await writeFile('E:/coding/nswt/docs/evidence/pelvic-regional/contact-guard-v23/clear-peak-shape-metrics.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
process.exit(0);
