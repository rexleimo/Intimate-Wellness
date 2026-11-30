"""Independent Blender BVH localization of a saved, rejected SOFA endpoint."""
import hashlib
import json
import sys
from pathlib import Path
from mathutils.bvhtree import BVHTree
import numpy as np

snapshot = Path(sys.argv[sys.argv.index('--snapshot') + 1]).resolve()
folder = snapshot / 'output/loading-sofa-original-S'
report = json.loads((folder / 'report.json').read_text())
model_file = snapshot / 'output/model.json'
if hashlib.sha256(model_file.read_bytes()).hexdigest() != report['identity']['model']:
    raise ValueError('Model identity mismatch')
model = json.loads(model_file.read_text())
catalog = json.loads((snapshot / 'inputs/props.json').read_text())
profile = next(p for p in catalog['profiles'] if p['family'] == report['prop']['family'] and p['size'] == report['prop']['size'])
state_name = sys.argv[sys.argv.index('--state') + 1] if '--state' in sys.argv else 'rejected-state.npz'
if Path(state_name).name != state_name or not state_name.endswith('.npz'):
    raise ValueError('Expected local retained-state filename')
state_path = folder / state_name
state = np.load(state_path)
points = np.vstack([state['points'], state['propPoints']])
tissue_faces = np.asarray([[part['nodes'][node] for node in face] for part in model['parts'] for face in part['faces']])
prop_faces = np.asarray(profile['triangles']).reshape(-1, 3)
faces = np.vstack([tissue_faces, prop_faces + len(state['points'])])
regions = [part['id'] for part in model['parts'] for _ in part['faces']] + ['prop'] * len(prop_faces)
tree = BVHTree.FromPolygons(points, faces, all_triangles=True, epsilon=0)
pairs = [(a, b) for a, b in tree.overlap(tree) if a < b and not set(faces[a]).intersection(faces[b])]
def details(index):
    triangle = points[faces[index]]
    normal = np.cross(triangle[1] - triangle[0], triangle[2] - triangle[0])
    normal /= np.linalg.norm(normal)
    return {'face': int(index), 'region': regions[index], 'nodes': faces[index].tolist(),
            'centroid': triangle.mean(axis=0).tolist(), 'normal': normal.tolist(), 'points': triangle.tolist()}
original = np.asarray(profile['positions']).reshape(-1, 3)[prop_faces]
normals = np.cross(original[:, 1] - original[:, 0], original[:, 2] - original[:, 0])
volume = np.einsum('ij,ij->i', original[:, 0], np.cross(original[:, 1], original[:, 2])).sum() / 6
radial = original.mean(axis=1)
radial[:, 2] = 0
radial_dot = np.einsum('ij,ij->i', normals, radial)
result = {'scope': 'Retained endpoint localization only; not full loading acceptance', 'stateFile': state_name,
          'reportHash': hashlib.sha256((folder / 'report.json').read_bytes()).hexdigest(),
          'stateHash': hashlib.sha256(state_path.read_bytes()).hexdigest(),
          'nonadjacentIntersections': len(pairs),
          'crossBodyIntersections': sum((a < len(tissue_faces)) != (b < len(tissue_faces)) for a, b in pairs),
          'originalPropSignedVolume': float(volume),
          'originalPropOutwardSideFaces': int(np.sum(radial_dot > 1e-20)),
          'originalPropInwardSideFaces': int(np.sum(radial_dot < -1e-20)),
          'pairs': [[details(a), details(b)] for a, b in pairs[:30]], 'fullLoadingAccepted': False}
output_name = 'rejected-endpoint-audit.json' if state_name == 'rejected-state.npz' else state_path.stem + '-endpoint-audit.json'
(folder / output_name).write_text(json.dumps(result, indent=2))
print(json.dumps(result))
