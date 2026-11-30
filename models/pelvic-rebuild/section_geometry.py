"""Exact planar intersections of tetrahedral tissue, preserving hollow spaces."""
import numpy as np


def tissue_section(body, axis=0, coordinate=0, distances=None):
    points = np.asarray(body['points'])
    cells = np.asarray(body['tetrahedra'])
    vertices = points[cells]
    signed = vertices[:, :, axis] - coordinate if distances is None else np.asarray(distances)[cells]
    crosses = (signed.min(axis=1) < -1e-12) & (signed.max(axis=1) > 1e-12)
    output, faces = [], []
    axes = [i for i in range(3) if i != axis]
    for cell, values in zip(vertices[crosses], signed[crosses]):
        polygon = []
        for a, b in [(0, 1), (0, 2), (0, 3), (1, 2), (1, 3), (2, 3)]:
            sa, sb = values[a], values[b]
            if sa*sb < 0:
                polygon.append(cell[a] + (cell[b] - cell[a]) * sa / (sa - sb))
            elif abs(sa) <= 1e-12:
                polygon.append(cell[a])
            elif abs(sb) <= 1e-12:
                polygon.append(cell[b])
        polygon = np.unique(np.round(polygon, 12), axis=0)
        if len(polygon) < 3:
            continue
        relative = polygon - polygon.mean(axis=0)
        angles = np.arctan2(relative[:, axes[1]], relative[:, axes[0]])
        polygon = polygon[np.argsort(angles)]
        start = len(output)
        output.extend(polygon)
        for index in range(1, len(polygon)-1):
            faces.append([start, start+index, start+index+1])
    unique, indices = np.unique(np.round(output, 11), axis=0, return_inverse=True)
    return {'name': body['name'], 'points': unique.tolist(), 'faces': indices[np.asarray(faces)].tolist()}


def posterior_dissection(body, midline):
    """Remove anterior tissue along the authored curved midline, without moving nodes."""
    points = np.asarray(body['points'])
    midline = np.asarray(midline)
    distances = points[:, 1] - np.interp(points[:, 2], midline[:, 0], midline[:, 1])
    output, faces = [], []
    for face in body['faces']:
        polygon = []
        for a, b in zip(face, np.roll(face, -1)):
            sa, sb = distances[a], distances[b]
            if sa <= 0:
                polygon.append(points[a])
            if (sa < 0 < sb) or (sb < 0 < sa):
                polygon.append(points[a] + (points[b]-points[a])*sa/(sa-sb))
        start = len(output)
        output.extend(polygon)
        for i in range(1, len(polygon)-1):
            faces.append([start, start+i, start+i+1])
    # Weld shared edge intersections so smooth normals do not facet the surface.
    unique, indices = np.unique(np.round(output, 11), axis=0, return_inverse=True)
    boundary = {'name': body['name'], 'points': unique.tolist(), 'faces': indices[np.asarray(faces)].tolist()}
    cap = tissue_section(body, axis=1, distances=distances)
    return {'surface': boundary, 'cap': cap}
