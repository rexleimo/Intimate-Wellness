"""Measure the rejected state with independent endpoint and continuous checks."""
import argparse
import json
from pathlib import Path
import ipctk
import numpy as np
from mesh_checks import collision_mesh, step_is_separated, MINIMUM_SEPARATION, CCD_TOLERANCE
from trajectory_store import read_trajectory

root = Path(__file__).parent
parser = argparse.ArgumentParser()
parser.add_argument('label')
parser.add_argument('--primitives', action='store_true')
args = parser.parse_args()
folder = root / 'output' / args.label
frozen = folder / 'inputs'
bodies = json.loads((frozen / 'anatomy.json').read_text())['bodies']
bodies.append(json.loads((frozen / 'prop-original-S.json').read_text()))
previous = read_trajectory(folder)[-1]
current = np.load(folder / 'rejected.npy') if (folder / 'rejected.npy').exists() else np.load(folder / 'rejected.npz')['positions']
cm, _ = collision_mesh(bodies)
result = {'endpointIntersections': bool(ipctk.has_intersections(cm, cm.vertices(current))),
          'absoluteGapSegmentClear': step_is_separated(cm, previous, current),
          'absoluteMinimumSeparationM': 1e-8, 'ccd': []}
for tolerance in [1e-6, 1e-8, 1e-10]:
    toi = ipctk.compute_collision_free_stepsize(cm, cm.vertices(previous), cm.vertices(current),
                                              narrow_phase_ccd=ipctk.TightInclusionCCD(tolerance))
    result['ccd'].append({'tolerance': tolerance, 'safeStepFraction': float(toi)})
offset = 0
for body in bodies:
    count = len(body['points'])
    m, _ = collision_mesh([body])
    a, b = previous[offset:offset+count], current[offset:offset+count]
    result[body['name']] = {'intersection': bool(ipctk.has_intersections(m, m.vertices(b))),
                           'clearSegment': step_is_separated(m, a, b)}
    offset += count
(folder / 'diagnostic.json').write_text(json.dumps(result, indent=2))
if args.primitives:
    a, b = cm.vertices(previous), cm.vertices(current)
    edges, faces = cm.edges, cm.faces
    mapping = cm.vertices(np.repeat(np.arange(len(previous), dtype=float)[:, None], 3, axis=1))[:, 0].astype(int)
    boundaries = np.cumsum([len(body['points']) for body in bodies])
    owners = np.searchsorted(boundaries, mapping, side='right')
    candidates = ipctk.Candidates()
    candidates.build(cm, a, b, MINIMUM_SEPARATION/2)
    failures = []
    cross_count = 0
    for kind, items in [('edge-edge', candidates.ee_candidates), ('face-vertex', candidates.fv_candidates)]:
        for stencil in items:
            indices = np.asarray(stencil.vertex_ids(edges, faces))[:stencil.num_vertices()]
            if len(set(owners[indices])) == 1:
                continue
            cross_count += 1
            start, stop = stencil.dof(a, edges, faces), stencil.dof(b, edges, faces)
            collides, toi = stencil.ccd(start, stop, MINIMUM_SEPARATION,
                                      narrow_phase_ccd=ipctk.TightInclusionCCD(CCD_TOLERANCE, 10000000, 1.0))
            if not collides:
                continue
            zero_hit, _ = stencil.ccd(start, stop, 0., narrow_phase_ccd=ipctk.TightInclusionCCD(CCD_TOLERANCE, 10000000, 1.0))
            failures.append({'kind': kind, 'toi': float(toi), 'zeroGapCCD': bool(zero_hit),
                             'fullVertexIDs': mapping[indices].tolist(),
                             'bodies': [bodies[index]['name'] for index in owners[indices]],
                             'previousMM': (a[indices]*1000).tolist(), 'rejectedMM': (b[indices]*1000).tolist(),
                             'distanceBeforeNM': float(np.sqrt(stencil.compute_distance(start))*1e9),
                             'distanceAfterNM': float(np.sqrt(stencil.compute_distance(stop))*1e9)})
    failures.sort(key=lambda item: item['toi'])
    result['crossCandidates'] = cross_count
    result['failingCrossPrimitiveCount'] = len(failures)
    result['firstFailingPrimitives'] = failures[:12]
    (folder/'diagnostic.json').write_text(json.dumps(result, indent=2))
print(json.dumps(result))
