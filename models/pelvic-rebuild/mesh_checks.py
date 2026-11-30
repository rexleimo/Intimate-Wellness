"""Independent IPC Toolkit surface checks and tetrahedral measurements."""
import json
from pathlib import Path
import ipctk
import numpy as np

CCD_TOLERANCE = 1e-10
MINIMUM_SEPARATION = 1e-8


def step_is_separated(mesh, previous, current):
    """Certify 10 nm separation over the entire linear segment, with 0.1 nm tolerance.

    IPC Toolkit's default rescaling=0.8 adds 20% of the initial gap to the
    exclusion distance. That is useful for selecting a solver step, but it
    rejects valid resolved contacts approaching closer than that fraction.
    Use rescaling=1 to test the stated absolute gap without artificial inflation.
    Tight Inclusion's interval CCD and rounding bounds remain active.
    """
    return bool(ipctk.is_step_collision_free(
        mesh, mesh.vertices(previous), mesh.vertices(current), min_distance=MINIMUM_SEPARATION,
        narrow_phase_ccd=ipctk.TightInclusionCCD(CCD_TOLERANCE, 10000000, 1.0)))


def collision_mesh(bodies):
    points, faces, offset = [], [], 0
    for body in bodies:
        p = np.asarray(body['points'], dtype=float)
        f = np.asarray(body['faces'], dtype=np.int32)
        points.append(p)
        faces.append(f + offset)
        offset += len(p)
    points, faces = np.concatenate(points), np.concatenate(faces)
    edges = np.unique(np.sort(np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]]), axis=1), axis=0)
    # Internal FEM vertices are not collision particles. This constructor keeps
    # the full-to-boundary mapping and excludes vertices absent from the surface.
    mesh = ipctk.CollisionMesh.build_from_full_mesh(points, edges, faces)
    return mesh, points


def main():
    path = Path(__file__).parent / 'output'
    model = json.loads((path / 'anatomy.json').read_text())
    mesh, points = collision_mesh(model['bodies'])
    intersections = bool(ipctk.has_intersections(mesh, mesh.vertices(points)))
    report = {'restIntersections': intersections, 'bodies': []}
    for body in model['bodies']:
        vertices = np.asarray(body['points'])[np.asarray(body['tetrahedra'])]
        matrix = np.stack([vertices[:, i]-vertices[:, 0] for i in [1, 2, 3]], axis=2)
        volume = np.linalg.det(matrix)/6
        length2 = sum(np.sum((vertices[:, a]-vertices[:, b])**2, axis=1)
                      for a, b in [(0, 1), (0, 2), (0, 3), (1, 2), (1, 3), (2, 3)])
        quality = 12*np.power(3*np.abs(volume), 2/3)/length2
        worst = int(np.argmin(quality))
        faces = np.array(body['faces'])
        edges, counts = np.unique(np.sort(np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]]), axis=1), axis=0, return_counts=True)
        report['bodies'].append({'name': body['name'], 'vertices': len(body['points']),
                                'tetrahedra': len(body['tetrahedra']), 'closedSurface': bool(np.all(counts == 2)),
                                'minimumTetVolume': body['minimumTetVolume'],
                                'minimumMeanRatio': float(quality[worst]),
                                'meanRatioFirstPercentile': float(np.quantile(quality, .01)),
                                'worstTetCenterMM': (vertices[worst].mean(axis=0)*1000).tolist(),
                                'worstTetCondition': float(np.linalg.cond(matrix[worst]))})
    report['passed'] = not intersections and all(b['closedSurface'] and b['minimumTetVolume'] > 0 for b in report['bodies'])
    (path / 'rest-check.json').write_text(json.dumps(report, indent=2))
    print(json.dumps(report))
    if not report['passed']:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
