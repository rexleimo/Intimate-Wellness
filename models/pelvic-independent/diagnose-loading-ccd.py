"""Localize an IPC rejection on retained accepted/rejected geometry without changing it."""
import argparse
import hashlib
import json
from pathlib import Path
import ipctk
import numpy as np

parser = argparse.ArgumentParser()
parser.add_argument('--snapshot', type=Path, required=True)
args = parser.parse_args()
snapshot = args.snapshot.resolve()
folder = snapshot / 'output/loading-sofa-original-S'
source = json.loads((snapshot / 'output/model.json').read_text())
report = json.loads((folder / 'report.json').read_text())
catalog = json.loads((snapshot / 'inputs/props.json').read_text())
profile = next(p for p in catalog['profiles'] if p['family'] == report['prop']['family'] and p['size'] == report['prop']['size'])
start_file = folder / 'last-accepted-state.npz'
if not start_file.exists():
    start_file = folder / 'latest-accepted-state.npz'
end_file = folder / 'rejected-state.npz'
start, end = np.load(start_file), np.load(end_file)
x0, x1 = [np.vstack([state['points'], state['propPoints']]) for state in [start, end]]
offset = len(source['solid']['points'])
faces = np.vstack([np.asarray([[part['nodes'][node] for node in face] for part in source['parts'] for face in part['faces']]),
                   np.asarray(profile['triangles']).reshape(-1, 3) + offset]).astype(np.int32)
edges = ipctk.edges(faces)
mesh = ipctk.CollisionMesh(x0, edges, faces)
candidates = ipctk.Candidates()
candidates.build(mesh, x0, x1)
print('candidate properties', [key for key in dir(candidates) if not key.startswith('_')], flush=True)
print('ccd constructor', ipctk.TightInclusionCCD.__init__.__doc__, flush=True)
collisions, counts = [], {}
for key in ['vv_candidates', 'ev_candidates', 'ee_candidates', 'fv_candidates']:
    if not hasattr(candidates, key):
        continue
    items = getattr(candidates, key)
    counts[key] = len(items)
    for candidate in items:
        ids = np.asarray(candidate.vertex_ids(edges, faces))
        ids = ids[ids >= 0]
        hit, toi = candidate.ccd(x0[ids].ravel(), x1[ids].ravel())
        if hit:
            refined = {}
            for tolerance in [1e-8, 1e-10, 1e-12]:
                narrow = ipctk.TightInclusionCCD(tolerance=tolerance)
                refined[str(tolerance)] = candidate.ccd(x0[ids].ravel(), x1[ids].ravel(), narrow_phase_ccd=narrow)
            collisions.append({'kind': key, 'vertices': ids.tolist(), 'timeOfImpact': toi,
                               'refined': refined,
                               'bodies': ['tissue' if node < offset else 'prop' for node in ids],
                               'start': x0[ids].tolist(), 'end': x1[ids].tolist()})
scope = ('Exact final accepted-to-rejected native step' if start_file.name == 'last-accepted-state.npz'
         else 'Linear segment from last saved checkpoint to rejected endpoint; may span several native steps')
result = {'scope': scope,
          'startTime': float(start['time']), 'endTime': report['failure']['attemptedTime'],
          'candidateCounts': counts, 'collisions': collisions,
          'startHasIntersections': ipctk.has_intersections(mesh, x0), 'endHasIntersections': ipctk.has_intersections(mesh, x1),
          'stepCollisionFree': candidates.is_step_collision_free(mesh, x0, x1),
          'refinedStepCollisionFree': {str(tolerance): candidates.is_step_collision_free(
              mesh, x0, x1, narrow_phase_ccd=ipctk.TightInclusionCCD(tolerance=tolerance))
              for tolerance in [1e-8, 1e-10, 1e-12]},
          'inputs': {path.name: hashlib.sha256(path.read_bytes()).hexdigest()
                     for path in [start_file, end_file, folder / 'report.json', Path(__file__)]},
          'fullLoadingAccepted': False}
(folder / 'ccd-localization.json').write_text(json.dumps(result, indent=2))
print(json.dumps(result), flush=True)
