"""Bounded, quasi-static first-contact check of frozen tissues and original S.

This is an import/contact test, not a dynamic pelvic animation. Complete external
surfaces participate in pairwise contact. Self-contact is independently checked
but no FEBio self-contact response is configured here.
"""
import argparse
import hashlib
import itertools
import json
from pathlib import Path
import shutil
import time
import xml.etree.ElementTree as ET

import ipctk
import numpy as np
from febio_material_probe import read_records, tag
from febio_mesh_audit import audit_import
from febio_mesh_probe import DEFAULT_MESH, EXPECTED_SHA
from febio_runtime import DEFAULT_REPORT, ROOT, FebioRuntime
from mesh_checks import collision_mesh, step_is_separated


def handle_shift(time_value):
    if time_value <= .1:
        return 0.
    if time_value <= 1.1:
        u = time_value-.1
        return 60*(3*u*u-2*u*u*u)
    if time_value <= 1.3:
        return 60.
    if time_value <= 2.3:
        u = time_value-1.3
        return 60*(1-3*u*u+2*u*u*u)
    return 0.


def prepare_model(model, prop, run, duration, *, contact_offset=.001):
    base_file = ROOT/'frozen-mesh-scale-main01/mesh.feb'
    if not audit_import(base_file, model)['passed']:
        raise ValueError('Source tissue XML no longer matches frozen input')
    root = ET.parse(base_file).getroot()
    root.find('Control/time_steps').text = '2'
    root.find('Control/step_size').text = str(duration/2)
    tag(root.find('Control/solver'), 'symmetric_stiffness', 0)
    stepper = tag(root.find('Control'), 'time_stepper', type='default')
    for name, value in [('dtmin', .000078125), ('dtmax', duration/2), ('max_retries', 14),
                         ('opt_iter', 8), ('aggressiveness', 1), ('cutback', .5)]:
        tag(stepper, name, value)
    root.remove(root.find('Loads'))
    material = tag(root.find('Material'), 'material', id='7', name='prop', type='Ogden')
    young, nu = .25, .45  # Original prop small-strain values, MPa.
    for key, value in [('density', 1e-9), ('c1', young/(1+nu)), ('m1', 2), ('k', young/(3*(1-2*nu)))]:
        tag(material, key, value)
    mesh = root.find('Mesh')
    node_offset = sum(len(body['points']) for body in model['bodies'])
    cell_offset = sum(len(body['tetrahedra']) for body in model['bodies'])
    nodes = tag(mesh, 'Nodes', name='prop')
    for index, point in enumerate(np.asarray(prop['points'])*1000, node_offset+1):
        tag(nodes, 'node', ','.join(format(value, '.17g') for value in point), id=str(index))
    elements = tag(mesh, 'Elements', name='propElements', type='tet4')
    for index, cell in enumerate(np.asarray(prop['tetrahedra'])+node_offset+1, cell_offset+1):
        tag(elements, 'elem', ','.join(map(str, cell)), id=str(index))
    tag(root.find('MeshDomains'), 'SolidDomain', name='propElements', mat='prop')
    tag(mesh, 'NodeSet', ','.join(map(str, np.asarray(prop['baseNodes'])+node_offset+1)), name='propHandle')
    for axis, coefficient in zip(['x', 'y', 'z'], prop['axis']):
        condition = tag(root.find('Boundary'), 'bc', type='prescribed displacement', node_set='propHandle')
        tag(condition, 'dof', axis)
        tag(condition, 'value', coefficient, lc='1')
        tag(condition, 'relative', 0)
    offset, surfaces = 0, []
    for body in [*model['bodies'], prop]:
        name = body['name']+'_surface'
        surface = tag(mesh, 'Surface', name=name)
        for index, face in enumerate(np.asarray(body['faces'])+offset+1, 1):
            tag(surface, 'tri3', ','.join(map(str, face)), id=str(index))
        surfaces.append(name)
        offset += len(body['points'])
    contact_section = ET.Element('Contact')
    for index, (primary, secondary) in enumerate(itertools.combinations(surfaces, 2), 1):
        pair_name = f'pair{index}'
        pair = tag(mesh, 'SurfacePair', name=pair_name)
        tag(pair, 'primary', primary)
        tag(pair, 'secondary', secondary)
        contact = tag(contact_section, 'contact', type='sliding-elastic', surface_pair=pair_name)
        for key, value in [('laugon', 1), ('tolerance', .001), ('gaptol', .00001), ('penalty', 10),
                           ('auto_penalty', 1), ('two_pass', 1), ('fric_coeff', 0), ('maxaug', 40), ('offset', contact_offset)]:
            tag(contact, key, value)
    root.insert(list(root).index(root.find('Constraints')), contact_section)
    curve_points = root.find('LoadData/load_controller/points')
    curve_points.clear()
    for index in range(1461):
        instant = index*.005
        tag(curve_points, 'pt', f'{instant:.12g},{handle_shift(instant):.17g}')
    ET.indent(root)
    destination = run/'entry.feb'
    ET.ElementTree(root).write(destination, encoding='utf-8', xml_declaration=True)
    # Independent read-back of original prop geometry and all exterior facets.
    exported = ET.parse(destination).getroot()
    exported_points = np.array([np.fromstring(item.text, sep=',') for item in exported.find("Mesh/Nodes[@name='prop']")])
    exported_cells = np.array([np.fromstring(item.text, sep=',', dtype=int) for item in
                               exported.find("Mesh/Elements[@name='propElements']")])-node_offset-1
    surface_checks, offset = {}, 0
    for body in [*model['bodies'], prop]:
        surface = exported.find(f"Mesh/Surface[@name='{body['name']}_surface']")
        facets = np.array([np.fromstring(item.text, sep=',', dtype=int) for item in surface])-offset-1
        surface_checks[body['name']] = bool(np.array_equal(facets, body['faces']))
        offset += len(body['points'])
    checks = {'originalPropCoordinatesPreserved': bool(np.array_equal(exported_points, np.asarray(prop['points'])*1000)),
              'originalPropTopologyPreserved': bool(np.array_equal(exported_cells, prop['tetrahedra'])),
              'completeAnnularAndExteriorSurfaces': all(surface_checks.values()),
              'sixPairwiseInterfaces': len(exported.findall('Contact/contact')) == 6}
    return {'passed': all(checks.values()), 'checks': checks, 'surfaces': surface_checks,
            'selfContactResponseConfigured': False, 'propRigid': False,
            'handleBoundary': 'Prescribed translation of original base nodes only; flexible prop body',
            'sourceTissueXMLSHA256': hashlib.sha256(base_file.read_bytes()).hexdigest()}


def verify(run, model, prop, duration, exit_code):
    bodies = [*model['bodies'], prop]
    collision, previous = collision_mesh(bodies)
    rest = np.concatenate([body['points'] for body in bodies])
    records = read_records(run/'nodes.txt')
    native_xml = ET.parse(run/'entry.feb').getroot()
    drive_points = np.array([np.fromstring(point.text, sep=',') for point in
                            native_xml.findall('LoadData/load_controller/points/pt')])
    checks = {'solverExitZero': exit_code == 0, 'fullRequestedInterval': abs(max(records)-duration) < 1e-8,
              'absoluteGapCCD': True, 'noEndpointIntersections': True, 'positiveTetrahedra': True,
              'regionalStrainLimits': True, 'fixedTissueBoundaries': True, 'handleMatchesDrive': True}
    history = []
    for instant, rows in sorted(records.items()):
        if [row[0] for row in rows] != list(range(1, len(rest)+1)):
            raise ValueError('Missing or reordered full-model displacement records')
        displacement = np.array([row[1:4] for row in rows])*.001
        current = rest+displacement
        segment_clear = step_is_separated(collision, previous, current)
        intersects = bool(ipctk.has_intersections(collision, collision.vertices(current)))
        checks['absoluteGapCCD'] &= segment_clear
        checks['noEndpointIntersections'] &= not intersects
        actual_command = float(np.interp(instant, drive_points[:, 0], drive_points[:, 1]))
        summary, offset = [], 0
        for body in bodies:
            points = np.asarray(body['points'])
            cells = np.asarray(body['tetrahedra'])
            movement = displacement[offset:offset+len(points)]
            values = {'name': body['name'], 'peakDisplacementMM': float(np.linalg.norm(movement, axis=1).max()*1000),
                      'minimumJacobian': 1., 'maxStrainUtilization': 0.}
            for start in range(0, len(cells), 16384):
                subset = cells[start:start+16384]
                initial, deformed = points[subset], (points+movement)[subset]
                initial_matrix = np.stack([initial[:, i]-initial[:, 0] for i in [1, 2, 3]], axis=2)
                matrix = np.stack([deformed[:, i]-deformed[:, 0] for i in [1, 2, 3]], axis=2)
                gradient = matrix@np.linalg.inv(initial_matrix)
                values['minimumJacobian'] = min(values['minimumJacobian'], float(np.linalg.det(gradient).min()))
                if body['name'] != 'prop':
                    limits = np.array([model['materials'][region]['strainLimit'] for region in body['regions'][start:start+16384]])
                    strain = np.max(np.abs(np.linalg.svd(gradient, compute_uv=False)-1), axis=1)
                    values['maxStrainUtilization'] = max(values['maxStrainUtilization'], float((strain/limits).max()))
            if body.get('fixedNodes'):
                checks['fixedTissueBoundaries'] &= bool(np.abs(movement[body['fixedNodes']]).max() < 1e-12)
            if body['name'] == 'prop':
                expected = actual_command*np.asarray(prop['axis'])*.001
                values['maxHandleErrorMM'] = float(np.abs(movement[prop['baseNodes']]-expected).max()*1000)
                checks['handleMatchesDrive'] &= values['maxHandleErrorMM'] < 1e-7
            checks['positiveTetrahedra'] &= values['minimumJacobian'] > 0
            checks['regionalStrainLimits'] &= values['maxStrainUtilization'] <= 1
            summary.append(values)
            offset += len(points)
        history.append({'time': instant, 'handleMM': actual_command,
                        'analyticCurveInterpolationErrorMM': actual_command-handle_shift(instant),
                        'absoluteGapSegmentClear': segment_clear, 'endpointIntersections': intersects,
                        'bodies': summary})
        previous = current
    checks['tissueRespondsAtFirstContact'] = history[-1]['bodies'][0]['peakDisplacementMM'] > .01
    return {'passed': all(checks.values()), 'checks': checks, 'history': history}


def main(args):
    mesh = DEFAULT_MESH
    if hashlib.sha256(mesh.read_bytes()).hexdigest() != EXPECTED_SHA:
        raise ValueError('Frozen anatomy hash mismatch')
    model = json.loads(mesh.read_text())
    prop_path = mesh.parent/'prop-original-S.json'
    prop = json.loads(prop_path.read_text())
    if prop['rigid'] or prop['family'] != 'original' or prop['size'] != 'S' or prop['length'] != .22:
        raise ValueError('Expected original flexible 220 mm S prop')
    run = ROOT/args.label
    run.mkdir(exist_ok=False)
    sources = run/'sources'
    sources.mkdir()
    for name in ['febio_entry_probe.py', 'febio_mesh_probe.py', 'febio_mesh_audit.py', 'febio_material_probe.py',
                 'febio_runtime.py', 'mesh_checks.py']:
        shutil.copy2(Path(__file__).parent/name, sources/name)
    report = {'scope': 'Quasi-static first-contact capability only; not dynamic recovery or model/animation acceptance',
              'anatomySHA256': EXPECTED_SHA, 'propSHA256': hashlib.sha256(prop_path.read_bytes()).hexdigest(),
              'duration': args.duration, 'passed': False,
              'contactOffsetMM': args.contact_offset_mm, 'nativeRetryMode': 'geometric',
              'knownMissingCapability': 'Native self-contact response is not yet configured; independent CCD still includes self-collision'}
    report['importAudit'] = prepare_model(model, prop, run, args.duration, contact_offset=args.contact_offset_mm)
    (run/'startup.json').write_text(json.dumps(report, indent=2))
    if not report['importAudit']['passed']:
        raise ValueError('Prop/surface import audit failed; native process was not started')
    backend = FebioRuntime.from_report(args.build_report)
    started = time.monotonic()
    exit_code = None
    try:
        result = backend.run(run, 'entry.feb', timeout=1800, checkpoint=True)
        exit_code = result.returncode
    except RuntimeError as error:
        report['nativeProcessError'] = str(error)
    report['nativeSeconds'] = time.monotonic()-started
    try:
        report.update(verify(run, model, prop, args.duration, exit_code))
    except Exception as error:
        report['error'] = str(error)
    (run/'report.json').write_text(json.dumps(report, indent=2))
    print(json.dumps(report))
    if not report['passed']:
        raise SystemExit(1)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--label', default='first-contact-run01')
    parser.add_argument('--build-report', type=Path, default=DEFAULT_REPORT)
    parser.add_argument('--duration', type=float, choices=[.55], default=.55)
    parser.add_argument('--contact-offset-mm', type=float, choices=[.001, .025, .05], default=.001)
    main(parser.parse_args())
