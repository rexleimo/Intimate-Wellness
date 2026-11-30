"""Independent triangle audit of the unified model using Blender's BVH."""
import json
import hashlib
import sys
from pathlib import Path
from mathutils.bvhtree import BVHTree
import numpy as np

folder = Path(__file__).resolve().parent / 'output'
if '--output' in sys.argv:
    folder = Path(sys.argv[sys.argv.index('--output') + 1]).resolve()
if '--coarse' in sys.argv:
    folder /= 'coarse'
contact_fixture = '--contact-fixture' in sys.argv
if contact_fixture:
    if '--response' not in sys.argv or '--loading' in sys.argv:
        raise ValueError('Contact fixture audit requires --response and cannot combine with loading')
    contact_name = sys.argv[sys.argv.index('--response') + 1]
    if Path(contact_name).name != contact_name:
        raise ValueError('Contact response must be a local filename stem')
    contact_report_file = folder / f'{contact_name}.json'
    contact_report = json.loads(contact_report_file.read_text())
    model = {**contact_report['restGeometry'], 'id': 'single-tetrahedron-plane-contact'}
    model_hash = hashlib.sha256(json.dumps(contact_report['restGeometry'], sort_keys=True).encode()).hexdigest()
else:
    model = json.loads((folder / 'model.json').read_text())
    model_hash = hashlib.sha256((folder / 'model.json').read_bytes()).hexdigest()
points = model['solid']['points']
faces = [tuple(part['nodes'][node] for node in face) for part in model['parts'] for face in part['faces']]
def intersections(vertices):
    tree = BVHTree.FromPolygons(vertices, faces, all_triangles=True, epsilon=0)
    return [(a, b) for a, b in tree.overlap(tree) if a < b and not set(faces[a]).intersection(faces[b])]


frames = []
loading = '--loading' in sys.argv
response = sys.argv[sys.argv.index('--response') + 1] if '--response' in sys.argv else None
if response and (Path(response).name != response or loading):
    raise ValueError('Response must be a filename stem and cannot be combined with loading')
if '--trajectory' in sys.argv or loading or response:
    run = folder / f"loading-{sys.argv[sys.argv.index('--loading') + 1]}" if loading else folder
    trajectory_file = run / ('trajectory.npz' if loading else f'{response or "free-response"}.npz')
    trajectory = np.load(trajectory_file)
    if not len(trajectory['time']) or trajectory['points'].shape != (len(trajectory['time']), len(points), 3):
        raise ValueError('Empty or mismatched trajectory cannot pass a boundary audit')
    if not np.isfinite(trajectory['points']).all():
        raise ValueError('Non-finite trajectory cannot pass a boundary audit')
    if loading:
        run_report = json.loads((run / 'report.json').read_text())
        catalog_root = folder.parent.parent if '--coarse' in sys.argv else folder.parent
        catalog_path = catalog_root / 'inputs/props.json'
        catalog = json.loads(catalog_path.read_text())
        profile = next(p for p in catalog['profiles'] if p['family'] == run_report['prop']['family'] and p['size'] == run_report['prop']['size'])
        count = len(profile['positions']) // 3
        if trajectory['propPoints'].shape != (len(trajectory['time']), count, 3) or not np.isfinite(trajectory['propPoints']).all():
            raise ValueError('Missing or invalid original prop trajectory')
        if profile['geometryHash'] != run_report['prop']['geometryHash']:
            raise ValueError('Prop profile differs from loading report')
        faces += [tuple(int(node) + len(points) for node in face)
                  for face in np.asarray(profile['triangles']).reshape(-1, 3)]
    for index, (time, vertices) in enumerate(zip(trajectory['time'], trajectory['points'])):
        if loading:
            vertices = np.vstack([vertices, trajectory['propPoints'][index]])
        pairs = intersections(vertices)
        frames.append({'frame': index, 'time': float(time), 'nonadjacentIntersections': len(pairs), 'pairs': pairs[:20]})
else:
    pairs = intersections(points)
    frames.append({'frame': 0, 'time': 0, 'nonadjacentIntersections': len(pairs), 'pairs': pairs[:100]})
result = {'model': model['id'], 'modelHash': model_hash,
          'surfaceTriangles': len(faces), 'nonadjacentIntersections': sum(frame['nonadjacentIntersections'] for frame in frames),
          'frames': frames, 'passed': all(not frame['nonadjacentIntersections'] for frame in frames),
          'scope': 'Unified boundary including organ interfaces; recorded snapshots only. No continuous collision or containment certificate.'}
if '--trajectory' in sys.argv or loading or response:
    result.update(trajectoryHash=hashlib.sha256(trajectory_file.read_bytes()).hexdigest())
if response:
    response_report = json.loads((run / f'{response}.json').read_text())
    if (not contact_fixture and response_report['modelHash'] != result['modelHash']) or response_report['trajectoryHash'] != result['trajectoryHash']:
        raise RuntimeError('Response model or trajectory differs from its report')
    result.update(responsePassed=response_report['passed'], fullLoadingAccepted=False)
    if contact_fixture:
        result.update(responseHash=hashlib.sha256(contact_report_file.read_bytes()).hexdigest(),
                      scope='Contact fixture boundary and plane; recorded snapshots only')
if loading:
    run_report = json.loads((run / 'report.json').read_text())
    if run_report['identity']['model'] != result['modelHash']:
        raise RuntimeError('Loading trajectory belongs to a different tissue model')
    if run_report.get('trajectoryHash') and run_report['trajectoryHash'] != result['trajectoryHash']:
        raise RuntimeError('Loading trajectory differs from its report')
    result.update(runStatus=run_report['status'], fullLoadingAccepted=False,
                  scope='Tissue and exact original prop boundary, including cross-contact; recorded snapshots only',
                  auditCodeHash=hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
                  reportHash=hashlib.sha256((run / 'report.json').read_bytes()).hexdigest(),
                  propInputHash=hashlib.sha256(catalog_path.read_bytes()).hexdigest())
    folder = run
name = f'{response}-triangle-audit.json' if response else 'trajectory-triangle-audit.json' if '--trajectory' in sys.argv or loading else 'triangle-audit.json'
(folder / name).write_text(json.dumps(result, indent=2))
print(json.dumps({key: value for key, value in result.items() if key != 'frames'}))
if not result['passed']:
    raise RuntimeError('Independent model contains intersecting boundary triangles')
