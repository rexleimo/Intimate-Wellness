"""Material surfaces and anatomical cuts bound to actual FEM vertices."""
import numpy as np


def face_regions(body):
    cells = np.asarray(body['tetrahedra'], dtype=np.int32)
    regions = np.asarray(body.get('regions', [body['name']]*len(cells)))
    faces = np.sort(np.concatenate([cells[:, order] for order in [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]]]), axis=1)
    dtype = np.dtype([('a', faces.dtype), ('b', faces.dtype), ('c', faces.dtype)])
    keys = np.ascontiguousarray(faces).view(dtype).reshape(-1)
    order = np.argsort(keys)
    boundary = np.sort(np.asarray(body['faces'], dtype=np.int32), axis=1)
    queries = np.ascontiguousarray(boundary).view(dtype).reshape(-1)
    found = np.searchsorted(keys[order], queries)
    if np.any(found >= len(order)) or not np.array_equal(keys[order[found]], queries):
        raise ValueError('Display faces do not match FEM topology')
    return np.tile(regions, 4)[order[found]].tolist()


def material_section(body, distances=None, prefix=None):
    """Cut rest material and bind every cut point to its actual FEM edge weights."""
    points = np.asarray(body['points'])
    signed = points[:, 0] if distances is None else np.asarray(distances)
    cells = np.asarray(body['tetrahedra'])
    faces = np.asarray(body['faces'])
    regions = body.get('regions', [body['name']]*len(cells))
    face_labels = face_regions(body)
    bindings, positions, lookup = [], [], {}
    surfaces, caps, surface_labels, cap_labels = [], [], [], []

    def bind(a, b=None):
        b = a if b is None else b
        a, b = sorted((int(a), int(b)))
        key = (a, b)
        if key not in lookup:
            weight = 0. if a == b else signed[a]/(signed[a]-signed[b])
            lookup[key] = len(bindings)
            bindings.append([a, b, weight])
            positions.append(points[a]*(1-weight)+points[b]*weight)
        return lookup[key]

    def edge_point(a, b):
        if abs(signed[a]) <= 1e-12:
            return bind(a)
        if abs(signed[b]) <= 1e-12:
            return bind(b)
        return bind(a, b)

    for face, region in zip(faces, face_labels):
        polygon = []
        for a, b in zip(face, np.roll(face, -1)):
            sa, sb = signed[a], signed[b]
            if sa >= -1e-12:
                polygon.append(bind(a))
            if (sa < -1e-12 and sb > 1e-12) or (sb < -1e-12 and sa > 1e-12):
                polygon.append(edge_point(a, b))
        polygon = list(dict.fromkeys(polygon))
        for i in range(1, len(polygon)-1):
            surfaces.append([polygon[0], polygon[i], polygon[i+1]])
            surface_labels.append(region)
    selected = (signed[cells].min(axis=1) < -1e-12) & (signed[cells].max(axis=1) > 1e-12)
    for cell, region in zip(cells[selected], np.asarray(regions)[selected]):
        polygon = []
        for ia, ib in [(0, 1), (0, 2), (0, 3), (1, 2), (1, 3), (2, 3)]:
            a, b = cell[ia], cell[ib]
            sa, sb = signed[a], signed[b]
            if abs(sa) <= 1e-12 or abs(sb) <= 1e-12 or sa*sb < 0:
                polygon.append(edge_point(a, b))
        polygon = list(dict.fromkeys(polygon))
        if len(polygon) < 3:
            continue
        coords = np.asarray([positions[index] for index in polygon])
        relative = coords-coords.mean(axis=0)
        _, _, basis = np.linalg.svd(relative, full_matrices=False)
        projected = relative @ basis[:2].T
        order = np.argsort(np.arctan2(projected[:, 1], projected[:, 0]))
        polygon = np.asarray(polygon)[order]
        gradient = np.linalg.solve(points[cell[1:]]-points[cell[0]], signed[cell[1:]]-signed[cell[0]])
        normal = np.cross(positions[polygon[1]]-positions[polygon[0]], positions[polygon[2]]-positions[polygon[0]])
        if np.dot(normal, gradient) > 0:
            polygon = polygon[::-1]
        for i in range(1, len(polygon)-1):
            caps.append([int(polygon[0]), int(polygon[i]), int(polygon[i+1])])
            cap_labels.append(str(region))
    parts = []
    for kind, triangles, labels in [('surface', surfaces, surface_labels), ('cut', caps, cap_labels)]:
        if not triangles:
            continue
        triangles = np.asarray(triangles)
        used = np.unique(triangles)
        parts.append({'name': (prefix or body['name'])+'-'+kind, 'sourceBody': body['name'], 'kind': kind,
                      'count': len(used), 'points': np.asarray(positions)[used].reshape(-1).tolist(),
                      'faces': np.searchsorted(used, triangles).reshape(-1).tolist(), 'faceRegions': labels,
                      'bindings': np.asarray(bindings)[used]})
    return parts


def anterior_distances(body, anatomy):
    """Signed material cut following the vaginal, cervical and flexed uterine axes."""
    path = [[0, y, z] for z, y, _, _ in anatomy['vaginalLumenMM'] if z <= 60]
    path += [[0, -14, 65], [0, -11.5, 78]]
    path += [section[:3] for section in anatomy['uterineAxisMM']]
    path = np.asarray(path)*.001
    points = np.asarray(body['points'])
    nearest = np.full(len(points), np.inf)
    distances = np.zeros(len(points))
    for a, b in zip(path, path[1:]):
        tangent = b-a
        fraction = np.clip((points-a) @ tangent / np.dot(tangent, tangent), 0, 1)
        relative = points-(a+fraction[:, None]*tangent)
        # Distance to sagittal axis; x must not affect segment selection.
        distance = np.sum(relative[:, 1:]**2, axis=1)
        mask = distance < nearest
        normal = np.array([0, tangent[2], -tangent[1]])
        distances[mask] = -(relative[mask] @ normal)/np.linalg.norm(normal)
        nearest[mask] = distance[mask]
    return distances


class DisplayGeometry:
    def __init__(self, bodies, sections=True, anatomy=None):
        self.bodies, selected, offset = [], [], 0
        self.parts, self.front_parts, self.bindings = [], [], []
        for body in bodies:
            faces = np.asarray(body['faces'])
            used = np.unique(faces)
            selected.extend((used+offset).tolist())
            entry = {'name': body['name'], 'count': len(used), 'faces': np.searchsorted(used, faces).reshape(-1).tolist(),
                     'points': np.asarray(body['points'])[used].reshape(-1).tolist()}
            if body['name'] != 'prop':
                entry['faceRegions'] = face_regions(body)
            self.bodies.append(entry)
            if sections and body['name'] != 'prop':
                for part in material_section(body):
                    binding = part.pop('bindings')
                    binding[:, :2] += offset
                    self.parts.append(part)
                    self.bindings.append(binding)
            offset += len(body['points'])
        if anatomy and anatomy.get('uterineAxisMM'):
            body = bodies[0]
            for part in material_section(body, anterior_distances(body, anatomy), 'anterior'):
                self.bindings.append(part.pop('bindings'))
                self.front_parts.append(part)
        self.selected = np.asarray(selected, dtype=np.int64)
        self.vertex_count = len(selected)+sum(part['count'] for part in self.parts+self.front_parts)

    def positions(self, native):
        result = [native[self.selected]]
        for binding in self.bindings:
            a, b = binding[:, 0].astype(np.int64), binding[:, 1].astype(np.int64)
            weight = binding[:, 2, None]
            result.append(native[a]*(1-weight)+native[b]*weight)
        return np.concatenate(result)
