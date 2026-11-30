"""Import frozen tissue tetrahedra and measure a small-force sparse solve.

No prop, contact, or pelvic animation is represented by this scale probe.
Coordinates, topology, regional labels and boundary sets retain source identity.
"""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import time
import xml.etree.ElementTree as ET

import numpy as np
from febio_material_probe import read_records, tag
from febio_mesh_audit import audit_import
from febio_runtime import DEFAULT_REPORT, FebioRuntime, ROOT

MODEL_ROOT = Path(__file__).parent
DEFAULT_MESH = MODEL_ROOT/'output/rounded-entry05-quality-refinement/runtime-bulk49/output/anatomy.json'
EXPECTED_SHA = 'a17d425c27c3f77daf0b0be506c01bf0c863c231023861bc8de6abf94ef6fb74'


def supports(body):
    points = np.asarray(body['points'])
    if body['name'] == 'reproductive':
        return (np.abs(points[:, 0]) > .024) & (points[:, 2] > .096)
    if body['name'] == 'bladder':
        return points[:, 1] > .042
    if body['name'] == 'rectum':
        return (points[:, 2] < .014) | (points[:, 2] > .116)
    raise ValueError(f"Unsupported tissue body: {body['name']}")


def nodal_masses(body, materials):
    points, cells = np.asarray(body['points']), np.asarray(body['tetrahedra'])
    vertices = points[cells]
    matrix = np.stack([vertices[:, i]-vertices[:, 0] for i in [1, 2, 3]], axis=2)
    volumes = np.linalg.det(matrix)/6
    if np.any(volumes <= 0):
        raise ValueError('Source tetrahedra must have positive volume')
    density = np.array([materials[region]['density'] for region in body['regions']])
    masses = np.zeros(len(points))
    for axis in range(4):
        np.add.at(masses, cells[:, axis], volumes*density/4/1000)  # kg -> tonne
    return masses


def write_model(model, destination):
    root = ET.Element('febio_spec', version='4.0')
    tag(root, 'Module', type='solid')
    control = tag(root, 'Control')
    tag(control, 'analysis', 'STATIC')
    tag(control, 'time_steps', 1)
    tag(control, 'step_size', 1)
    solver = tag(control, 'solver', type='solid')
    tag(solver, 'dtol', 1e-6)
    tag(solver, 'etol', 1e-8)
    tag(solver, 'min_residual', 1e-24)
    material_section = tag(root, 'Material')
    for index, (name, values) in enumerate(model['materials'].items(), 1):
        material = tag(material_section, 'material', id=str(index), name=name, type='Ogden')
        young, nu = values['young']/1e6, values['poisson']
        for key, value in [('density', values['density']*1e-12), ('c1', young/(1+nu)),
                           ('m1', 6), ('k', young/(3*(1-2*nu)))]:
            tag(material, key, value)
    mesh = tag(root, 'Mesh')
    domains, boundary, loads, constraints = [ET.Element(name) for name in
                                             ['MeshDomains', 'Boundary', 'Loads', 'Constraints']]
    node_offset, cell_offset, manifest = 0, 0, []
    for body in model['bodies']:
        name = body['name']
        points, cells, regions = np.asarray(body['points']), np.asarray(body['tetrahedra']), np.asarray(body['regions'])
        nodes = tag(mesh, 'Nodes', name=name)
        for node_id, point in enumerate(points*1000, node_offset+1):
            tag(nodes, 'node', ','.join(format(value, '.17g') for value in point), id=str(node_id))
        for region in sorted(set(regions)):
            domain_name = f'{name}_{region}'
            elements = tag(mesh, 'Elements', type='tet4', name=domain_name)
            for cell_id in np.flatnonzero(regions == region):
                tag(elements, 'elem', ','.join(map(str, cells[cell_id]+node_offset+1)), id=str(cell_offset+cell_id+1))
            tag(domains, 'SolidDomain', name=domain_name, mat=str(region))
            # Constant acceleration is a capability load, not an insertion drive.
            force = tag(loads, 'body_load', type='const', elem_set=domain_name)
            tag(force, 'x', 0)
            tag(force, 'y', 0)
            tag(force, 'z', .001, lc='1')  # mm/s^2, tiny quasi-static perturbation
        fixed = np.asarray(body.get('fixedNodes', []), dtype=int)
        if len(fixed):
            tag(mesh, 'NodeSet', ','.join(map(str, fixed+node_offset+1)), name=f'{name}_fixed')
            condition = tag(boundary, 'bc', type='zero displacement', node_set=f'{name}_fixed')
            for axis in ['x_dof', 'y_dof', 'z_dof']:
                tag(condition, axis, 1)
        mass = nodal_masses(body, model['materials'])
        soft = np.flatnonzero(supports(body))
        for node in soft:
            spring = tag(constraints, 'constraint', type='linear constraint')
            tag(spring, 'laugon', 0)
            tag(spring, 'penalty', 625*mass[node])  # tonne/s^2 = N/mm
            tag(spring, 'rhs', 0)
            for axis in ['x', 'y', 'z']:
                equation = tag(spring, 'linear_constraint', type='linear_constraint')
                tag(equation, 'node', 1, id=str(node_offset+node+1), bc=axis)
        manifest.append({'name': name, 'nodeOffset': node_offset, 'cellOffset': cell_offset,
                         'nodes': len(points), 'tetrahedra': len(cells), 'fixedNodes': len(fixed),
                         'softNodes': len(soft), 'massTonnes': float(mass.sum())})
        node_offset += len(points)
        cell_offset += len(cells)
    for section in [domains, boundary, loads, constraints]:
        root.append(section)
    curve = tag(tag(root, 'LoadData'), 'load_controller', id='1', type='loadcurve')
    tag(curve, 'interpolate', 'LINEAR')
    curve_points = tag(curve, 'points')
    tag(curve_points, 'pt', '0,0')
    tag(curve_points, 'pt', '1,1')
    output = tag(root, 'Output')
    plot = tag(output, 'plotfile', type='febio')
    tag(plot, 'var', type='displacement')
    records = tag(output, 'logfile')
    tag(records, 'node_data', data='ux;uy;uz', file='nodes.txt')
    tag(records, 'element_data', data='J', file='elements.txt')
    ET.indent(root)
    ET.ElementTree(root).write(destination, encoding='utf-8', xml_declaration=True)
    return manifest


def verify_response(folder, model, exit_code):
    records = read_records(folder/'nodes.txt')
    rows = records[max(records)]
    expected_nodes = sum(len(body['points']) for body in model['bodies'])
    if [row[0] for row in rows] != list(range(1, expected_nodes+1)):
        raise ValueError('Native node records are missing or reordered')
    displacement = np.array([row[1:4] for row in rows])
    peak = float(np.linalg.norm(displacement, axis=1).max())
    minimum_j, anchor_shift, offset = 1., 0., 0
    for body in model['bodies']:
        points, cells = np.asarray(body['points'])*1000, np.asarray(body['tetrahedra'])
        movement = displacement[offset:offset+len(points)]
        if body.get('fixedNodes'):
            anchor_shift = max(anchor_shift, float(np.abs(movement[body['fixedNodes']]).max()))
        for start in range(0, len(cells), 16384):
            subset = cells[start:start+16384]
            rest, current = points[subset], (points+movement)[subset]
            determinant = lambda array: np.linalg.det(np.stack([array[:, i]-array[:, 0] for i in [1, 2, 3]], axis=2))
            minimum_j = min(minimum_j, float((determinant(current)/determinant(rest)).min()))
        offset += len(points)
    console = (folder/'console.log').read_text(errors='replace')
    checks = {'solverExitZero': exit_code == 0, 'fullInterval': abs(max(records)-1) < 1e-8,
              'pardisoObserved': 'Default linear solver: pardiso' in console,
              'nonzeroFiniteResponse': bool(np.isfinite(displacement).all() and 1e-10 < peak < .001),
              'fixedBoundariesUnmoved': anchor_shift < 1e-9, 'positiveTetrahedra': minimum_j > 0}
    return {'checks': checks, 'passed': all(checks.values()), 'peakDisplacementMM': peak,
            'minimumJacobian': minimum_j, 'maxAnchorShiftMM': anchor_shift}


def main(args):
    source = args.anatomy.resolve()
    digest = hashlib.sha256(source.read_bytes()).hexdigest()
    if digest != EXPECTED_SHA:
        raise ValueError('Scale probe requires the exact frozen refined-bulk49 input')
    model = json.loads(source.read_text())
    if model['units'] != 'metres':
        raise ValueError('Expected source coordinates in metres')
    run = ROOT/args.label
    run.mkdir(exist_ok=False)
    shutil.copy2(Path(__file__), run/'reproduce.py')
    report = {'anatomySource': str(source), 'anatomySHA256': digest, 'passed': False,
              'scope': 'Frozen tissue import and small-force sparse capacity only; no prop/contact/animation acceptance',
              'materialChoice': 'Uncalibrated Ogden m6, source initial shear and bulk moduli'}
    started = time.monotonic()
    report['bodies'] = write_model(model, run/'mesh.feb')
    report['exportSeconds'] = time.monotonic()-started
    report['importAudit'] = audit_import(run/'mesh.feb', model)
    (run/'startup.json').write_text(json.dumps(report, indent=2))
    if not report['importAudit']['passed']:
        (run/'report.json').write_text(json.dumps(report, indent=2))
        raise ValueError('Frozen-mesh import audit failed; native process was not started')
    if args.run:
        backend = FebioRuntime.from_report(args.build_report)
        started = time.monotonic()
        result = backend.run(run, 'mesh.feb', timeout=1800)
        report['nativeSeconds'] = time.monotonic()-started
        try:
            report.update(verify_response(run, model, result.returncode))
        except Exception as error:
            report['error'] = str(error)
    (run/'report.json').write_text(json.dumps(report, indent=2))
    print(json.dumps(report))
    if args.run and not report['passed']:
        raise SystemExit(1)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--anatomy', type=Path, default=DEFAULT_MESH)
    parser.add_argument('--label', default='frozen-mesh-scale-run01')
    parser.add_argument('--build-report', type=Path, default=DEFAULT_REPORT)
    parser.add_argument('--run', action='store_true')
    main(parser.parse_args())
