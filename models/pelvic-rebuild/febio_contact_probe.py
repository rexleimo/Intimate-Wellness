"""Check contact causality, independent separation and unloaded equilibrium."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import xml.etree.ElementTree as ET
import ipctk
import numpy as np
from anatomy import boundary_faces
from mesh_checks import collision_mesh, step_is_separated
from febio_material_probe import ROOT, SHEAR_MPA, tag, read_records
from febio_runtime import DEFAULT_REPORT, FebioRuntime

HEX_TETS = np.array([[0, 1, 2, 6], [0, 2, 3, 6], [0, 3, 7, 6],
                     [0, 7, 4, 6], [0, 4, 5, 6], [0, 5, 1, 6]])


def specimen():
    points, ids, cells = [], {}, []
    for z in range(3):
        for y in range(5):
            for x in range(5):
                ids[x, y, z] = len(points)
                points.append([float(x), float(y), float(z)])
    top = []
    for z in range(2):
        for y in range(4):
            for x in range(4):
                corners = [(x, y, z), (x+1, y, z), (x+1, y+1, z), (x, y+1, z),
                           (x, y, z+1), (x+1, y, z+1), (x+1, y+1, z+1), (x, y+1, z+1)]
                cell = [ids[corner] for corner in corners]
                cells.append(cell)
                if z == 1:
                    top.append(cell[4:])
    tool = np.array([[-2., -2., 2.2], [6., -2., 2.2], [6., 6., 2.2], [-2., 6., 2.2],
                     [-2., -2., 2.7], [6., -2., 2.7], [6., 6., 2.7], [-2., 6., 2.7]])
    return np.asarray(points), np.asarray(cells), np.asarray(top), tool


def make_model(contact_enabled, dynamic=False, time_step=.05, rhoi=-1, *, contact_offset=.001):
    points, cells, top, tool = specimen()
    root = ET.Element('febio_spec', version='4.0')
    tag(root, 'Module', type='solid')
    control = tag(root, 'Control')
    tag(control, 'analysis', 'DYNAMIC' if dynamic else 'STATIC')
    tag(control, 'time_steps', round((7.3 if dynamic else 3)/time_step))
    tag(control, 'step_size', time_step)
    solver = tag(control, 'solver', type='solid')
    tag(solver, 'dtol', 1e-8)
    tag(solver, 'etol', 1e-10)
    if dynamic:
        tag(solver, 'rhoi', rhoi)
        # Squared-force floor: roundoff after release is about 1e-27 N^2.
        # 1e-24 remains 10,000 times stricter than FEBio's default; physical
        # displacement, velocity and independent CCD limits stay separate.
        tag(solver, 'min_residual', 1e-24)
    materials = tag(root, 'Material')
    tissue = tag(materials, 'material', id='1', name='tissue', type='Ogden')
    for name, value in [('density', 1e-9), ('c1', 2*SHEAR_MPA), ('m1', 6),
                        ('k', 2*SHEAR_MPA*1.49/(3*.02))]:
        tag(tissue, name, value)
    rigid = tag(materials, 'material', id='2', name='tool', type='rigid body')
    tag(rigid, 'density', 1e-9)
    mesh = tag(root, 'Mesh')
    nodes = tag(mesh, 'Nodes', name='allNodes')
    for index, point in enumerate(np.concatenate([points, tool]), 1):
        tag(nodes, 'node', ','.join(map(str, point)), id=str(index))
    elements = tag(mesh, 'Elements', type='hex8', name='tissueElements')
    for index, cell in enumerate(cells, 1):
        tag(elements, 'elem', ','.join(map(str, cell+1)), id=str(index))
    rigid_elements = tag(mesh, 'Elements', type='hex8', name='toolElements')
    tool_ids = np.arange(len(points)+1, len(points)+9)
    tag(rigid_elements, 'elem', ','.join(map(str, tool_ids)), id=str(len(cells)+1))
    tag(mesh, 'NodeSet', ','.join(map(str, np.flatnonzero(points[:, 2] == 0)+1)), name='base')
    primary = tag(mesh, 'Surface', name='tissue_top')
    for index, face in enumerate(top, 1):
        tag(primary, 'quad4', ','.join(map(str, face+1)), id=str(index))
    secondary = tag(mesh, 'Surface', name='tool_bottom')
    tag(secondary, 'quad4', ','.join(map(str, tool_ids[[0, 3, 2, 1]])), id='1')
    pair = tag(mesh, 'SurfacePair', name='interface')
    tag(pair, 'primary', 'tissue_top')
    tag(pair, 'secondary', 'tool_bottom')
    domains = tag(root, 'MeshDomains')
    tag(domains, 'SolidDomain', name='tissueElements', mat='tissue')
    tag(domains, 'SolidDomain', name='toolElements', mat='tool')
    fixed = tag(tag(root, 'Boundary'), 'bc', type='zero displacement', node_set='base')
    for dof in ['x_dof', 'y_dof', 'z_dof']:
        tag(fixed, dof, 1)
    if dynamic:
        tag(tag(tag(root, 'Loads'), 'body_load', type='mass damping', elem_set='tissueElements'), 'C', 15)
    rigid_conditions = tag(root, 'Rigid')
    fixed_tool = tag(rigid_conditions, 'rigid_bc', type='rigid_fixed')
    tag(fixed_tool, 'rb', 2)
    for dof in ['Rx_dof', 'Ry_dof', 'Ru_dof', 'Rv_dof', 'Rw_dof']:
        tag(fixed_tool, dof, 1)
    drive = tag(rigid_conditions, 'rigid_bc', type='rigid_displacement')
    tag(drive, 'rb', 2)
    tag(drive, 'dof', 'z')
    tag(drive, 'value', 1, lc='1')
    tag(drive, 'relative', 0)
    if contact_enabled:
        contact = tag(tag(root, 'Contact'), 'contact', type='sliding-elastic', surface_pair='interface')
        for name, value in [('laugon', 1), ('tolerance', .001), ('gaptol', .00001), ('penalty', 10),
                            ('auto_penalty', 1), ('two_pass', 0), ('fric_coeff', 0), ('maxaug', 40), ('offset', contact_offset)]:
            tag(contact, name, value)
    curve = tag(tag(root, 'LoadData'), 'load_controller', id='1', type='loadcurve')
    tag(curve, 'interpolate', 'LINEAR')
    curve_points = tag(curve, 'points')
    for time_value, displacement in [(0, 0), (.1, 0), (1.1, -.6), (1.3, -.6), (2.3, 0), (3, 0)]:
        tag(curve_points, 'pt', f'{time_value},{displacement}')
    output = tag(root, 'Output')
    plot = tag(output, 'plotfile', type='febio')
    tag(plot, 'var', type='displacement')
    tag(plot, 'var', type='stress')
    records = tag(output, 'logfile')
    tag(records, 'node_data', ','.join(map(str, range(1, len(points)+9))),
        data='ux;uy;uz;vx;vy;vz' if dynamic else 'ux;uy;uz', file='nodes.txt')
    tag(records, 'element_data', ','.join(map(str, range(1, len(cells)+1))), data='J;sed', file='elements.txt')
    if contact_enabled:
        tag(records, 'face_data', data='contact pressure;contact gap', surface='tissue_top', file='contact.txt')
    ET.indent(root)
    return ET.tostring(root, encoding='utf-8', xml_declaration=True)


def verify(folder, enabled, exit_code, dynamic=False):
    points, cells, _, tool = specimen()
    rest = np.concatenate([points, tool])
    tissue_tets = cells[:, HEX_TETS].reshape(-1, 4)
    bodies = [{'points': points*.001, 'faces': boundary_faces(points, tissue_tets)},
              {'points': tool*.001, 'faces': boundary_faces(tool, HEX_TETS)}]
    collision, previous = collision_mesh(bodies)
    records = read_records(folder/'nodes.txt')
    rest_tets = points[tissue_tets]
    inverse = np.linalg.inv(np.stack([rest_tets[:, i]-rest_tets[:, 0] for i in [1, 2, 3]], axis=2))
    maximum, final, minimum_j, minimum_gap, base_shift = 0., 0., 1., float('inf'), 0.
    clear_segments, endpoint_intersections = True, False
    history = []
    final_speed = None
    for time_value, rows in sorted(records.items()):
        if len(rows) != len(rest) or [row[0] for row in rows] != list(range(1, len(rest)+1)):
            raise ValueError('Missing or reordered displacement records')
        displacement = np.array([row[1:4] for row in rows])
        if dynamic:
            final_speed = float(np.linalg.norm(np.array([row[4:7] for row in rows[:len(points)]]), axis=1).max())
        current = rest+displacement
        maximum = max(maximum, float(np.linalg.norm(displacement[:len(points)], axis=1).max()))
        final = float(np.linalg.norm(displacement[:len(points)], axis=1).max())
        base_shift = max(base_shift, float(np.abs(displacement[:len(points)][points[:, 2] == 0]).max()))
        deformed = current[:len(points)][tissue_tets]
        gradient = np.stack([deformed[:, i]-deformed[:, 0] for i in [1, 2, 3]], axis=2) @ inverse
        minimum_j = min(minimum_j, float(np.linalg.det(gradient).min()))
        gap = float(current[len(points):, 2].min()-current[:len(points), 2].max())
        minimum_gap = min(minimum_gap, gap)
        positions = current*.001
        clear = step_is_separated(collision, previous, positions)
        intersects = bool(ipctk.has_intersections(collision, collision.vertices(positions)))
        clear_segments = clear_segments and clear
        endpoint_intersections = endpoint_intersections or intersects
        history.append({'time': time_value, 'maxTissueDisplacementMM': final, 'gapMM': gap, 'clearSegment': clear})
        previous = positions
    last_time = max(records)
    checks = {'solverExitZero': exit_code == 0, 'fullInterval': abs(last_time-(7.3 if dynamic else 3)) < 1e-8,
              'positiveTetrahedra': minimum_j > 0, 'baseUnmoved': base_shift < 1e-9,
               'unloadedEquilibrium': final < 1e-4}
    if dynamic:
        checks['recoverySpeed'] = final_speed < 1e-4
    if enabled:
        checks.update({'contactMovesTissue': maximum > .35, 'absoluteGapCCD': clear_segments,
                       'noEndpointIntersections': not endpoint_intersections, 'absoluteGapAtFrames': minimum_gap >= .00001})
    else:
        checks.update({'undrivenTissueStaysRest': maximum < 1e-7,
                       'negativeControlCrossingDetected': not clear_segments and endpoint_intersections})
    report = {'contactEnabled': enabled, 'checks': checks, 'passed': all(checks.values()),
              'peakDisplacementMM': maximum, 'finalDisplacementMM': final, 'minimumJacobian': minimum_j,
              'minimumPhysicalGapMM': minimum_gap, 'history': history,
              'dynamic': dynamic, 'finalSpeedMMPerSecond': final_speed,
              'scope': 'Small contact/release capability only; no pelvic geometry or full-model acceptance'}
    (folder/'verification.json').write_text(json.dumps(report, indent=2))
    return {key: value for key, value in report.items() if key != 'history'}


def main(args):
    backend = FebioRuntime.from_report(args.build_report)
    run = ROOT/args.label
    run.mkdir(exist_ok=False)
    report = {'upstreamCommit': backend.commit, 'cases': [], 'passed': False,
              'contactOffsetMM': args.contact_offset_mm, 'independentMinimumGapMM': .00001,
              'dynamic': args.dynamic, 'timeStep': args.dt, 'rhoi': args.rhoi,
              'scope': 'Small controlled contact test; no full-model acceptance'}
    (run/'startup.json').write_text(json.dumps(report, indent=2))
    shutil.copy2(Path(__file__), run/'reproduce.py')
    for enabled in [False, True]:
        folder = run/('contact-on' if enabled else 'contact-off')
        folder.mkdir()
        content = make_model(enabled, args.dynamic, args.dt, args.rhoi, contact_offset=args.contact_offset_mm)
        (folder/'contact.feb').write_bytes(content)
        result = backend.run(folder, 'contact.feb', timeout=180)
        try:
            case = verify(folder, enabled, result.returncode, args.dynamic)
        except Exception as error:
            case = {'contactEnabled': enabled, 'passed': False, 'exitCode': result.returncode, 'error': str(error)}
        case['inputSHA256'] = hashlib.sha256(content).hexdigest()
        report['cases'].append(case)
    report['passed'] = all(case['passed'] for case in report['cases'])
    (run/'report.json').write_text(json.dumps(report, indent=2))
    print(json.dumps(report))
    if not report['passed']:
        raise SystemExit(1)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--label', default='contact-coupon-run01')
    parser.add_argument('--dynamic', action='store_true')
    parser.add_argument('--build-report', type=Path, default=DEFAULT_REPORT)
    parser.add_argument('--rhoi', type=float, choices=[-1., 0., .5, 1.], default=-1.)
    parser.add_argument('--dt', type=float, default=.05)
    parser.add_argument('--contact-offset-mm', type=float, choices=[.001, .025, .05], default=.001)
    main(parser.parse_args())
