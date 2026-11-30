"""Tetrahedralize the exact catalogue surface, retaining its original boundary."""
import hashlib
import argparse
import json
from pathlib import Path
import meshpy.tet as tet
import numpy as np
from anatomy import boundary_faces

ROOT = Path(__file__).parent


def surface_fidelity(source_points, source_faces, points, faces, facet_ids):
    """Require subdivisions to cover every original planar triangle without changing it."""
    facet_ids = np.asarray(facet_ids)-1
    if len(facet_ids) != len(faces) or np.any(facet_ids < 0) or np.any(facet_ids >= len(source_faces)):
        raise ValueError('Generated boundary lost its original facet identities')
    reference = np.asarray(source_points)[np.asarray(source_faces)]
    triangles = points[faces]
    a = reference[facet_ids, 0]
    u, v = reference[facet_ids, 1]-a, reference[facet_ids, 2]-a
    normal = np.cross(u, v)
    normal_length = np.linalg.norm(normal, axis=1)
    relative = triangles-a[:, None, :]
    distance = np.abs(np.einsum('fvi,fi->fv', relative, normal))/normal_length[:, None]
    gram = np.stack([np.stack([np.sum(u*u, axis=1), np.sum(u*v, axis=1)], axis=1),
                     np.stack([np.sum(u*v, axis=1), np.sum(v*v, axis=1)], axis=1)], axis=1)
    rhs = np.stack([np.einsum('fvi,fi->fv', relative, u), np.einsum('fvi,fi->fv', relative, v)], axis=1)
    bary = np.linalg.solve(gram, rhs)
    if distance.max() > 1e-10 or bary.min() < -1e-7 or bary.sum(axis=1).max() > 1+1e-7:
        raise ValueError('Generated surface leaves the original triangle geometry')
    areas = np.linalg.norm(np.cross(triangles[:, 1]-triangles[:, 0], triangles[:, 2]-triangles[:, 0]), axis=1)/2
    reference_areas = np.linalg.norm(np.cross(reference[:, 1]-reference[:, 0], reference[:, 2]-reference[:, 0]), axis=1)/2
    coverage = np.bincount(facet_ids, weights=areas, minlength=len(reference))
    if not np.allclose(coverage, reference_areas, rtol=1e-6, atol=1e-20):
        raise ValueError('Generated boundary does not cover every original facet')
    return {'maximumNormalErrorM': float(distance.max()),
            'maximumFacetRelativeAreaError': float(np.max(np.abs(coverage-reference_areas)/reference_areas)),
            'originalFacetsCovered': len(reference), 'sourceSurfacePreserved': True}


def build(family='original', size='S', tetgen_options='pq1.4YQ', output=None):
    if ('Y' not in tetgen_options and 'M' not in tetgen_options) or 'X' in tetgen_options:
        raise ValueError('Prop remeshing must preserve the input surface and exact predicates')
    source = ROOT / 'inputs/props.json'
    profile = next(p for p in json.loads(source.read_text())['profiles'] if p['family'] == family and p['size'] == size)
    original = np.array(profile['positions']).reshape(-1, 3)
    # Weld coincident seam vertices only. No rescaling, smoothing or decimation.
    _, first, inverse = np.unique(np.round(original, 10), axis=0, return_index=True, return_inverse=True)
    points = original[first]
    faces = inverse[np.array(profile['triangles']).reshape(-1, 3)]
    faces = faces[np.array([len(set(face)) == 3 for face in faces])]
    _, unique = np.unique(np.sort(faces, axis=1), axis=0, return_index=True)
    faces = faces[unique]
    mesh = tet.MeshInfo()
    mesh.set_points(points)
    source_points, source_faces = points.copy(), faces.copy()
    mesh.set_facets(faces, markers=np.arange(1, len(faces)+1).tolist())
    generated = tet.build(mesh, options=tet.Options(tetgen_options))
    points = np.array(generated.points)
    cells = np.array(generated.elements)
    raw_boundary = boundary_faces(points, cells)
    marked = {tuple(sorted(face)): marker for face, marker in zip(generated.faces, generated.face_markers) if marker > 0}
    fidelity = surface_fidelity(source_points, source_faces, points, raw_boundary,
                               [marked.get(tuple(sorted(face)), 0) for face in raw_boundary])
    # Product z axis -> authored +z, with a fixed entry alignment of 18 degrees.
    theta = np.radians(18)
    rotation = np.array([[1, 0, 0], [0, np.cos(theta), -np.sin(theta)], [0, np.sin(theta), np.cos(theta)]])
    points = points @ rotation.T
    axis = rotation[:, 2]
    initial_gap = .024
    points -= axis * (profile['length'] + initial_gap)
    v = points[cells]
    det = np.linalg.det(np.stack([v[:, i] - v[:, 0] for i in [1, 2, 3]], axis=2))
    negative = det < 0
    cells[negative, :2] = cells[negative, 1::-1]
    faces = boundary_faces(points, cells)
    data = {'name': 'prop', 'family': family, 'size': size, 'length': profile['length'], 'rigid': profile['rigid'],
            'tetgenOptions': tetgen_options, 'builderHash': hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
            'surfaceFidelity': fidelity,
            'sourceHash': hashlib.sha256(source.read_bytes()).hexdigest(), 'geometryHash': profile['geometryHash'],
            'points': points.tolist(), 'tetrahedra': cells.tolist(), 'faces': faces.tolist(), 'axis': axis.tolist(),
            'initialGap': initial_gap,
            'baseNodes': np.where((points @ axis) < -(profile['length'] + initial_gap) + .008)[0].tolist(),
            'tipNode': int(np.argmax(points @ axis)), 'minimumTetVolume': float(np.abs(det).min()/6)}
    destination = ROOT/output if output else ROOT/f'output/prop-{family}-{size}.json'
    destination.write_text(json.dumps(data, separators=(',', ':')))
    print(json.dumps({'vertices': len(points), 'tetrahedra': len(cells), 'faces': len(faces),
                      'baseNodes': len(data['baseNodes']), 'minimumTetVolume': data['minimumTetVolume']}))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--tetgen-options', default='pq1.4YQ')
    parser.add_argument('--output')
    args = parser.parse_args()
    build(tetgen_options=args.tetgen_options, output=args.output)
