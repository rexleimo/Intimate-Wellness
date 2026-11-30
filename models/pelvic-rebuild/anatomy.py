"""New OpenCASCADE anatomy and conforming tetrahedra; no legacy geometry inputs."""
import hashlib
import argparse
import json
from pathlib import Path
import gmsh
import numpy as np
from scipy.interpolate import PchipInterpolator

ROOT = Path(__file__).resolve().parent
OUT = ROOT / 'output'
VAGINAL_LUMEN = [(-2, .5, 10, 3.5), (15, -5, 11, 3.5), (40, -12, 14, 4.5),
                 (60, -18, 17.5, 7.5), (73, -21, 20.5, 11.5), (80, -21, 18, 10),
                 (85, -20, 10, 5.5), (88, -18, 1, .6)]
VAGINAL_OUTER = [(0, 0, 13, 6), (15, -5, 14, 6), (40, -12, 17, 7),
                 (60, -18, 20, 10), (73, -21, 23, 14), (82, -21, 21, 13),
                 (89, -19, 13, 8), (92, -17, 2, 1.3)]
BLADDER_OUTER = [(-14, 26, 2.8, 2.5), (0, 24, 3, 2.8), (12, 21, 3.8, 3.2), (21, 18, 10, 7),
                 (34, 23, 25, 17), (50, 27, 33, 23), (65, 27, 32, 22),
                 (76, 25, 25, 17), (83, 24, 14, 9), (86, 24, 1.5, 1)]
RECTUM_OUTER = [(-14, -23, 6, 5.5), (0, -27, 7, 6), (18, -36, 10, 8.5), (36, -46, 14, 11.5),
                (58, -53, 16, 13), (78, -55, 15, 12), (98, -52, 12, 10),
                (116, -45, 11, 9, 4), (132, -39, 11, 9, 13), (144, -37, 11, 9, 24)]
UTERINE_AXIS = [[0, -6, 88, 11, 8], [0, 3, 96, 14, 10], [0, 19, 103, 22, 14],
                [0, 37, 107, 27, 17], [0, 47, 108, 24, 16], [0, 54, 108, 15, 10], [0, 57, 108, 1.4, 1]]


def loft(sections):
    """Section: (z, y, left radius, AP radius[, x]), millimetres."""
    # Uniform, shape-preserving samples avoid the global loft's overshoot at
    # the narrow cervical canal and the rapidly closing fundal cavity.
    table = np.asarray([list(s) + ([0] if len(s) == 4 else []) for s in sections])
    heights = np.linspace(table[0, 0], table[-1, 0], max(8, int((table[-1, 0]-table[0, 0])/3)+1))
    sampled = np.column_stack([heights, PchipInterpolator(table[:, 0], table[:, 1:], axis=0)(heights)])
    wires = []
    for section in sampled:
        z, y, rx, ry = section[:4]
        x = section[4] if len(section) == 5 else 0
        curve = gmsh.model.occ.addEllipse(x, y, z, rx, ry)
        wires.append(gmsh.model.occ.addWire([curve], checkClosed=True))
    return gmsh.model.occ.addThruSections(wires, makeSolid=True, makeRuled=False, maxDegree=2, parametrization='IsoParametric')


def subtract(a, b):
    result, _ = gmsh.model.occ.cut(a, b)
    return result


def curved_loft(sections):
    """Normal sections follow an anatomical axis, instead of horizontal global-z slices."""
    sections = np.asarray(sections, dtype=float)
    parameter = np.r_[0, np.cumsum(np.linalg.norm(np.diff(sections[:, :3], axis=0), axis=1))]
    curve = PchipInterpolator(parameter, sections, axis=0)
    times = np.linspace(0, parameter[-1], max(8, int(parameter[-1]/3)+1))
    wires = []
    for time_value in times:
        x, y, z, rx, ry = curve(time_value)
        tangent = curve(time_value, 1)[:3]
        angle = np.arctan2(-tangent[1], tangent[2])
        ellipse = gmsh.model.occ.addEllipse(x, y, z, rx, ry)
        gmsh.model.occ.rotate([(1, ellipse)], x, y, z, 1, 0, 0, float(angle))
        wires.append(gmsh.model.occ.addWire([ellipse], checkClosed=True))
    return gmsh.model.occ.addThruSections(wires, makeSolid=True, makeRuled=False, maxDegree=2, parametrization='IsoParametric')


def expanded_sections(sections, margin):
    return [list(section[:2]) + [section[2]+margin, section[3]+margin] + list(section[4:]) for section in sections]


def fragment_regions(solid, regions):
    """Keep exact material regions while retaining shared FEM interface nodes."""
    tools = [entity for entities in regions.values() for entity in entities]
    _, mapping = gmsh.model.occ.fragment(solid, tools)
    if len(solid) != 1:
        raise ValueError('Reproductive union must be connected before fragmentation')
    retained = set(mapping[0])
    labels, index = {}, 1
    for name, entities in regions.items():
        for _ in entities:
            for dimension, tag in mapping[index]:
                if (dimension, tag) in retained:
                    labels[tag] = name
            index += 1
    extras = [entity for entity in gmsh.model.occ.getEntities(3) if entity not in retained]
    # Only the region tools exist at this point; neighboring organs are authored later.
    if extras:
        gmsh.model.occ.remove(extras, recursive=True)
    return {'entities': sorted(retained), 'regions': labels}


def unite(parts):
    first, *others = parts
    result, _ = gmsh.model.occ.fuse(first, [entity for part in others for entity in part])
    return result


def ellipsoid(center, radii):
    tag = gmsh.model.occ.addSphere(*center, 1)
    gmsh.model.occ.dilate([(3, tag)], *center, *radii)
    return [(3, tag)]


def round_entrance(solid, radius_mm):
    """Replace the sharp cut-edge at the mucosal opening with a tangent CAD fillet."""
    gmsh.model.occ.synchronize()
    faces = gmsh.model.getBoundary(solid, oriented=False)
    curves = gmsh.model.getBoundary(faces, combined=False, oriented=False)
    entrance = []
    for dimension, tag in set(curves):
        x0, y0, z0, x1, y1, z1 = gmsh.model.getBoundingBox(dimension, tag)
        if max(abs(z0), abs(z1)) < 1e-5 and x0 > -12 and x1 < 12 and y0 > -5 and y1 < 6:
            entrance.append(tag)
    if not entrance:
        raise ValueError('Could not identify the original mucosal entrance edge')
    rounded = gmsh.model.occ.fillet([tag for _, tag in solid], entrance, [radius_mm])
    if len(rounded) != 1:
        raise ValueError('Rounded entrance must remain one connected CAD solid')
    return rounded


def authored_volumes(entry_radius_mm=0):
    # A broad curved vault closes around the projecting cervix. The cavity is
    # subtracted before the cervix is united, preserving its intravaginal portion.
    outer = loft(VAGINAL_OUTER)
    lumen = loft(VAGINAL_LUMEN)
    wall = subtract(outer, lumen)
    cervix = loft([(65, -14, 8.5, 6.5), (70, -14, 11, 9), (82, -10, 11, 9), (95, -2, 12.5, 9.5)])
    uterus = curved_loft(UTERINE_AXIS)
    canal = curved_loft([[0, -14, 63, 1.8, 1.2], [0, -11.5, 78, 1.6, 1.1],
                         [0, -5, 90, 1.8, 1.2], [0, 4, 97, 2, 1.4], [0, 10, 99, 2, 1.4]])
    cavity = curved_loft([[0, -4, 90, 1.8, 1.3], [0, 4, 97, 3, 1.5], [0, 20, 104, 12, 1.8],
                          [0, 37, 107, 19, 2], [0, 46, 108, 17, 1.8], [0, 51, 108, 1, .7]])
    # A continuous lower connective domain ties the canal to remote boundaries.
    # The inner wall remains deformable; no ring target follows handle motion.
    surround = loft([(0, -1, 48, 35), (8, -3, 52, 38), (18, -5, 50, 34),
                     (25, -7, 40, 26), (30, -9, 28, 16), (34, -10.5, 17, 8)])
    # Classification tools need only their outer envelopes. Re-cutting a
    # tangent fillet with the old inner lumen creates microscopic CAD edges.
    surround_region = gmsh.model.occ.copy(surround) if entry_radius_mm else None
    surround = subtract(surround, unite([loft(VAGINAL_LUMEN), loft(expanded_sections(BLADDER_OUTER, .6)),
                                       loft(expanded_sections(RECTUM_OUTER, .6))]))
    if entry_radius_mm:
        # Material tools must share the rounded opening. Fragmenting a rounded
        # union with the original sharp tools cuts thin slivers at tangency.
        wall = round_entrance(wall, entry_radius_mm)
        surround = round_entrance(surround, entry_radius_mm)
    regions = {'perineum': surround_region if entry_radius_mm else gmsh.model.occ.copy(surround),
               'vagina': loft(VAGINAL_OUTER) if entry_radius_mm else gmsh.model.occ.copy(wall),
               'cervix': gmsh.model.occ.copy(cervix), 'uterus': gmsh.model.occ.copy(uterus)}
    reproductive = subtract(unite([surround, wall, cervix, uterus]), unite([canal, cavity]))
    reproductive = fragment_regions(reproductive, regions)
    # Bladder dome, tapering neck and continuous urethral outlet, not an isolated sac.
    bladder = subtract(
        loft(BLADDER_OUTER),
        loft([(-16, 26.2, 1.3, 1.1), (0, 24, 1.4, 1.2), (12, 21, 2, 1.5), (23, 18.5, 9, 6),
              (34, 23, 22.5, 14.5), (50, 27, 30.5, 20.5), (65, 27, 29.5, 19.5),
              (76, 25, 22.5, 14.5), (81, 24, 11, 6.5), (83, 24, 1, .6)]))
    # Anorectal bend, ampulla and lateral turn into the distal sigmoid.
    rectum = subtract(
        loft(RECTUM_OUTER),
        loft([(-16, -22.5, 3.8, 3.3), (0, -27, 4.8, 3.8), (18, -36, 7.8, 6.3), (36, -46, 11.8, 9.3),
              (58, -53, 13.8, 10.8), (78, -55, 12.8, 9.8), (98, -52, 9.8, 7.8),
              (116, -45, 8.8, 6.8, 4), (132, -39, 8.8, 6.8, 13), (146, -36.6, 8.8, 6.8, 26)]))
    return {'reproductive': reproductive, 'bladder': {'entities': bladder, 'regions': {tag: 'bladder' for _, tag in bladder}},
            'rectum': {'entities': rectum, 'regions': {tag: 'rectum' for _, tag in rectum}}}


def boundary_faces(points, cells):
    faces = np.concatenate([cells[:, order] for order in [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]]])
    _, indices, counts = np.unique(np.sort(faces, axis=1), axis=0, return_index=True, return_counts=True)
    return faces[indices[counts == 1]]


def extract(name, definition, node_ids, all_points):
    arrays, labels = [], []
    for dimension, tag in definition['entities']:
        types, _, connectivity = gmsh.model.mesh.getElements(dimension, tag)
        for kind, nodes in zip(types, connectivity):
            if kind != 4:
                raise ValueError(f'Expected linear tetrahedra, got Gmsh type {kind}')
            arrays.append(np.asarray(nodes, dtype=np.int64).reshape(-1, 4))
            labels.extend([definition['regions'][tag]] * (len(nodes)//4))
    cells_global = np.concatenate(arrays)
    used = np.unique(cells_global)
    points = all_points[np.searchsorted(node_ids, used)] * .001
    cells = np.searchsorted(used, cells_global).astype(np.int32)
    vertices = points[cells]
    determinant = np.linalg.det(np.stack([vertices[:, i] - vertices[:, 0] for i in [1, 2, 3]], axis=2))
    negative = determinant < 0
    cells[negative, :2] = cells[negative, 1::-1]
    if np.min(np.abs(determinant)) <= 1e-16:
        raise ValueError(f'{name}: degenerate rest tetrahedron')
    faces = boundary_faces(points, cells)
    regions = np.asarray(labels)
    perineal_nodes = np.unique(cells[regions == 'perineum'])
    far_boundary = ((np.abs(points[:, 0]) > .043) | (points[:, 1] < -.032) | (points[:, 1] > .031)) & (points[:, 2] < .024)
    fixed = perineal_nodes[far_boundary[perineal_nodes]]
    return {'name': name, 'points': points.tolist(), 'tetrahedra': cells.tolist(), 'faces': faces.tolist(),
            'regions': regions.tolist(), 'fixedNodes': fixed.tolist(),
            'regionVolumesML': {region: float(np.abs(determinant[regions == region]).sum()/6*1e6) for region in set(regions)},
            'volume': float(np.abs(determinant).sum() / 6),
            'minimumTetVolume': float(np.abs(determinant).min() / 6)}


def build(entry_radius_mm=0, output=None):
    if entry_radius_mm < 0:
        raise ValueError('Entry radius must be non-negative')
    destination = ROOT/Path(output) if output else OUT
    destination.mkdir(parents=True, exist_ok=True)
    gmsh.initialize()
    try:
        gmsh.model.add('pelvic-rebuild-cad')
        bodies = authored_volumes(entry_radius_mm)
        gmsh.model.occ.synchronize()
        for index, (name, definition) in enumerate(bodies.items(), 1):
            gmsh.model.addPhysicalGroup(3, [tag for _, tag in definition['entities']], index, name)
        gmsh.option.setNumber('Mesh.MeshSizeMin', .8)
        gmsh.option.setNumber('Mesh.MeshSizeMax', 3.0)
        gmsh.option.setNumber('Mesh.MeshSizeFromCurvature', 32)
        gmsh.option.setNumber('Mesh.Algorithm3D', 1)
        gmsh.option.setNumber('Mesh.Optimize', 1)
        gmsh.model.mesh.generate(3)
        gmsh.model.mesh.optimize('')
        gmsh.model.mesh.optimize('Netgen')
        tags, coordinates, _ = gmsh.model.mesh.getNodes()
        order = np.argsort(tags)
        node_ids, points = np.asarray(tags)[order], np.asarray(coordinates).reshape(-1, 3)[order]
        meshes = [extract(name, definition, node_ids, points) for name, definition in bodies.items()]
        result = {'schema': 'pelvic-rebuild-3', 'revision': 'rounded-entry-05' if entry_radius_mm else 'supported-context-04',
                  'units': 'metres', 'source': 'New OpenCASCADE regions with shared-node interfaces; no legacy model input',
                  'entryTransition': {'kind': 'tangent fillet' if entry_radius_mm else 'sharp cut boundary',
                                      'radiusMM': entry_radius_mm, 'calibrated': False},
                  'builderHash': hashlib.sha256(Path(__file__).read_bytes()).hexdigest(), 'bodies': meshes,
                  'vaginalLumenMM': VAGINAL_LUMEN,
                  'dissectionMidline': [[z*.001, y*.001] for z,y in
                                        [(-14, 0), (0, 0), (15, -5), (40, -12), (60, -18),
                                         (65, -14), (70, -14), (78, -11.5), (91, -5),
                                         (96, -1), (104, 6), (116, 16), (121, 20), (126, 23), (140, 24)]],
                  'landmarks': {'entry': [0, 0, 0], 'externalOs': [0, -.014, .065],
                                'cervix': [0, -.010, .080], 'fundus': [0, .057, .108]},
                  'uterineAxisMM': UTERINE_AXIS,
                  'supportModel': 'Connected lower connective tissue, remote boundary nodes fixed; illustrative geometry/material assumptions',
                  'materials': {'vagina': {'young': 20000, 'poisson': .45, 'density': 1000, 'strainLimit': 1.2},
                                'cervix': {'young': 80000, 'poisson': .45, 'density': 1000, 'strainLimit': .8},
                                 'uterus': {'young': 30000, 'poisson': .45, 'density': 1000, 'strainLimit': .6},
                                 'perineum': {'young': 60000, 'poisson': .45, 'density': 1000, 'strainLimit': .6},
                                'bladder': {'young': 12000, 'poisson': .45, 'density': 1000, 'strainLimit': 1.2},
                                'rectum': {'young': 20000, 'poisson': .45, 'density': 1000, 'strainLimit': 1.2}},
                  'assumptions': ['Authored representative geometry, not patient data',
                                  'Passive tissue materials are uncalibrated', 'No imposed tissue animation',
                                  'Urethral outlet placed anterior to introitus; spacing is an authored assumption, not patient calibration']}
        (destination / 'anatomy.json').write_text(json.dumps(result, separators=(',', ':')))
        gmsh.write(str(destination / 'anatomy.step'))
        gmsh.write(str(destination / 'anatomy.msh'))
        print(json.dumps([{'name': b['name'], 'vertices': len(b['points']), 'tetrahedra': len(b['tetrahedra']),
                           'faces': len(b['faces']), 'volumeMl': b['volume'] * 1e6} for b in meshes]))
    finally:
        gmsh.finalize()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--entry-radius-mm', type=float, default=0)
    parser.add_argument('--output')
    args = parser.parse_args()
    build(args.entry_radius_mm, args.output)
