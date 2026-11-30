"""Quality tetrahedralization of the exact authored surface and material interfaces."""
import hashlib
import json
from collections import defaultdict
from pathlib import Path
import meshpy.tet as tet
import numpy as np

ROOT = Path(__file__).resolve().parent
output = ROOT / 'output'
authored = output / 'authored-model.json'
if not authored.exists():
    authored.write_bytes((output / 'model.json').read_bytes())
source = json.loads(authored.read_text())
points = np.asarray(source['solid']['points'])
regions = ['vagina', 'cervix', 'uterus']
faces = defaultdict(list)
for element in source['solid']['elements']:
    for opposite in range(4):
        face = tuple(sorted(node for at, node in enumerate(element['nodes']) if at != opposite))
        faces[face].append(element['region'])
facets, markers = [], []
for face, owners in faces.items():
    if len(owners) == 1:
        facets.append(face)
        markers.append(regions.index(owners[0]) + 1)
    elif len(set(owners)) > 1:
        facets.append(face)
        markers.append(10)
mesh_info = tet.MeshInfo()
mesh_info.set_points(points)
mesh_info.set_facets(facets, markers=markers)
mesh_info.regions.resize(len(regions))
for region_id, region in enumerate(regions, 1):
    element = next(element for element in source['solid']['elements'] if element['region'] == region)
    seed = points[element['nodes']].mean(axis=0)
    mesh_info.regions[region_id - 1] = [*seed, region_id, 3e-8]
mesh = tet.build(mesh_info, options=tet.Options('pq1.5AfO0MYS10000'), attributes=True, max_volume=3e-8)
new_points = np.asarray(mesh.points)
elements = np.asarray(mesh.elements)
attributes = np.asarray(mesh.element_attributes).reshape(-1).astype(int)
if not set(attributes) == {1, 2, 3}:
    raise RuntimeError(f'Regional tissue attributes lost: {set(attributes)}')
if not np.allclose(new_points[:len(points)], points, rtol=0, atol=1e-12):
    raise RuntimeError('Original node correspondence changed')


def metrics(vertices, cells):
    values = vertices[cells]
    matrix = np.stack([values[:, i] - values[:, 0] for i in [1, 2, 3]], axis=2)
    volume = np.linalg.det(matrix) / 6
    # Minimum altitude / longest edge is invariant to local tetrahedron numbering.
    longest = np.max([np.linalg.norm(values[:, a] - values[:, b], axis=1) for a in range(4) for b in range(a)], axis=0)
    area2 = np.max([np.linalg.norm(np.cross(values[:, a] - values[:, b], values[:, c] - values[:, b]), axis=1)
                    for a, b, c in [(0, 1, 2), (0, 1, 3), (0, 2, 3), (1, 2, 3)]], axis=0)
    shape = np.abs(volume) * 6 / (area2 * longest)
    return volume, shape


volume, shape = metrics(new_points, elements)
reversed_cells = volume < 0
elements[reversed_cells, 1], elements[reversed_cells, 2] = elements[reversed_cells, 2].copy(), elements[reversed_cells, 1].copy()
volume = np.abs(volume)
old_elements = np.asarray([element['nodes'] for element in source['solid']['elements']])
old_volume, old_shape = metrics(points, old_elements)
relative_volume_change = float(abs(volume.sum() / old_volume.sum() - 1))
if relative_volume_change > 1e-8:
    raise RuntimeError(f'Remeshing changed tissue volume: {relative_volume_change}')
boundary = defaultdict(list)
for element, region_id in zip(elements, attributes):
    for opposite in range(4):
        face = [int(node) for at, node in enumerate(element) if at != opposite]
        a, b, c = new_points[face]
        if np.dot(np.cross(b - a, c - a), new_points[element[opposite]] - a) > 0:
            face[1], face[2] = face[2], face[1]
        boundary[tuple(sorted(face))].append((face, int(region_id)))
if any(len(owners) > 2 for owners in boundary.values()):
    raise RuntimeError('Nonmanifold remeshed tissue')
surfaces, parts = [], []
for region_id, region in enumerate(regions, 1):
    global_faces = [owners[0][0] for owners in boundary.values() if len(owners) == 1 and owners[0][1] == region_id]
    nodes = sorted(set(node for face in global_faces for node in face))
    local = {node: at for at, node in enumerate(nodes)}
    surface = {'id': region, 'nodes': nodes, 'faces': [[local[node] for node in face] for face in global_faces]}
    surfaces.append(surface)
    parts.append({**surface, 'points': new_points[nodes].tolist()})
source['solid'].update(points=new_points.tolist(), elements=[{'nodes': nodes.tolist(), 'region': regions[region - 1]}
                                                            for nodes, region in zip(elements, attributes)], surfaces=surfaces)
source['parts'] = parts
source['sourceHashes']['remesh.py'] = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
quality = {'nodes': len(new_points), 'tetrahedra': len(elements), 'minimumElementVolume': float(volume.min()),
           'minimumAltitudeOverLongestEdge': float(shape.min()), 'originalMinimumAltitudeOverLongestEdge': float(old_shape.min()),
           'relativeVolumeChange': relative_volume_change, 'tissueVolumeML': float(volume.sum() * 1e6),
           'meshAccepted': bool(volume.min() > 0 and shape.min() > .01), 'fullLoadingAccepted': False}
(output / 'remesh-quality.json').write_text(json.dumps(quality, indent=2))
print(json.dumps(quality), flush=True)
if not quality['meshAccepted']:
    raise SystemExit(1)
(output / 'remeshed-model.json').write_text(json.dumps(source, separators=(',', ':')))
