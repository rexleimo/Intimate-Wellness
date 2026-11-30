"""Locate concrete primitives in the first independently rejected native segment."""
import argparse
import hashlib
import json

import ipctk
import numpy as np
from febio_material_probe import read_records
from febio_mesh_probe import DEFAULT_MESH
from febio_runtime import ROOT
from mesh_checks import CCD_TOLERANCE, MINIMUM_SEPARATION, collision_mesh


def main(label):
    run = ROOT/label
    report = json.loads((run/'prefix-audit-v2.json').read_text())
    output = run/'first-collision-primitives.json'
    if output.exists():
        raise FileExistsError(output)
    first_bad = next(index for index, item in enumerate(report['history']) if not item['absoluteGapSegmentClear'])
    if first_bad == 0:
        raise ValueError('Rest geometry itself fails; no incoming segment can be diagnosed')
    before, after = [report['history'][index]['time'] for index in [first_bad-1, first_bad]]
    prop_path = DEFAULT_MESH.parent/'prop-original-S.json'
    if (hashlib.sha256(DEFAULT_MESH.read_bytes()).hexdigest() != report['anatomySHA256']
            or hashlib.sha256(prop_path.read_bytes()).hexdigest() != report['propSHA256']):
        raise ValueError('Frozen geometry differs from native evidence')
    model, prop = json.loads(DEFAULT_MESH.read_text()), json.loads(prop_path.read_text())
    bodies = [*model['bodies'], prop]
    rest = np.concatenate([body['points'] for body in bodies])
    records = read_records(run/'nodes.txt')
    previous, current = [rest+np.array([row[1:4] for row in records[instant]])*.001 for instant in [before, after]]
    collision, _ = collision_mesh(bodies)
    a, b = collision.vertices(previous), collision.vertices(current)
    edges, faces = collision.edges, collision.faces
    mapping = collision.vertices(np.repeat(np.arange(len(rest), dtype=float)[:, None], 3, axis=1))[:, 0].astype(int)
    boundaries = np.cumsum([len(body['points']) for body in bodies])
    owners = np.searchsorted(boundaries, mapping, side='right')
    candidates = ipctk.Candidates()
    candidates.build(collision, a, b, MINIMUM_SEPARATION/2)
    failures = []
    for kind, items in [('edge-edge', candidates.ee_candidates), ('face-vertex', candidates.fv_candidates)]:
        for stencil in items:
            indices = np.asarray(stencil.vertex_ids(edges, faces))[:stencil.num_vertices()]
            start, stop = stencil.dof(a, edges, faces), stencil.dof(b, edges, faces)
            hit, fraction = stencil.ccd(start, stop, MINIMUM_SEPARATION,
                                       narrow_phase_ccd=ipctk.TightInclusionCCD(CCD_TOLERANCE, 10000000, 1.0))
            if not hit:
                continue
            zero_hit, _ = stencil.ccd(start, stop, 0.,
                                     narrow_phase_ccd=ipctk.TightInclusionCCD(CCD_TOLERANCE, 10000000, 1.0))
            failures.append({'kind': kind, 'fraction': float(fraction), 'zeroGapCrossing': bool(zero_hit),
                             'fullVertexIDs': mapping[indices].tolist(),
                             'bodies': [bodies[index]['name'] for index in owners[indices]],
                             'beforeMM': (a[indices]*1000).tolist(), 'afterMM': (b[indices]*1000).tolist(),
                             'distanceBeforeNM': float(np.sqrt(stencil.compute_distance(start))*1e9),
                             'distanceAfterNM': float(np.sqrt(stencil.compute_distance(stop))*1e9)})
    failures.sort(key=lambda item: item['fraction'])
    result = {'previousTime': before, 'rejectedTime': after, 'minimumSeparationM': MINIMUM_SEPARATION,
              'endpointIntersections': bool(ipctk.has_intersections(collision, b)),
              'failedPrimitiveCount': len(failures), 'firstPrimitives': failures[:12],
              'scope': 'Independent collision diagnosis only; no geometry, solver state or public data changed'}
    output.write_text(json.dumps(result, indent=2))
    print(json.dumps(result))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('label')
    main(parser.parse_args().label)
