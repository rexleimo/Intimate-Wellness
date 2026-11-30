"""Validate upstream Ogden shear response against independent closed forms."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import shutil
import xml.etree.ElementTree as ET
from febio_runtime import DEFAULT_REPORT, FebioRuntime

ROOT = DEFAULT_REPORT.parent
SHEAR_MPA = .02


def tag(parent, element_name, value=None, **attributes):
    element = ET.SubElement(parent, element_name, attributes)
    if value is not None:
        element.text = str(value)
    return element


def make_coupon(exponent):
    root = ET.Element('febio_spec', {'version': '4.0'})
    tag(root, 'Module', type='solid')
    control = tag(root, 'Control')
    tag(control, 'analysis', 'STATIC')
    tag(control, 'time_steps', 40)
    tag(control, 'step_size', .05)
    solver = tag(control, 'solver', type='solid')
    tag(solver, 'dtol', 1e-8)
    tag(solver, 'etol', 1e-10)
    material = tag(tag(root, 'Material'), 'material', id='1', name='coupon', type='Ogden')
    tag(material, 'density', 1e-9)
    tag(material, 'c1', 2*SHEAR_MPA)
    tag(material, 'm1', exponent)
    tag(material, 'k', 2*SHEAR_MPA*1.49/(3*.02))
    mesh = tag(root, 'Mesh')
    nodes = tag(mesh, 'Nodes', name='couponNodes')
    ids = {}
    for z in range(3):
        for y in range(3):
            for x in range(3):
                index = len(ids)+1
                ids[x, y, z] = index
                tag(nodes, 'node', f'{x/2},{y/2},{z/2}', id=str(index))
    elements = tag(mesh, 'Elements', type='hex8', name='couponElements')
    element_index = 0
    for z in range(2):
        for y in range(2):
            for x in range(2):
                corners = [(x, y, z), (x+1, y, z), (x+1, y+1, z), (x, y+1, z),
                           (x, y, z+1), (x+1, y, z+1), (x+1, y+1, z+1), (x, y+1, z+1)]
                element_index += 1
                tag(elements, 'elem', ','.join(str(ids[corner]) for corner in corners), id=str(element_index))
    boundary = {position: index for position, index in ids.items() if any(coordinate in [0, 2] for coordinate in position)}
    for name, selected in [('boundary', list(boundary.values())),
                           *[(f'layer{y}', [index for position, index in boundary.items() if position[1] == y]) for y in range(3)]]:
        tag(mesh, 'NodeSet', ','.join(map(str, selected)), name=name)
    domains = tag(root, 'MeshDomains')
    tag(domains, 'SolidDomain', name='couponElements', mat='coupon')
    conditions = tag(root, 'Boundary')
    fixed = tag(conditions, 'bc', type='zero displacement', node_set='boundary')
    tag(fixed, 'y_dof', 1)
    tag(fixed, 'z_dof', 1)
    bottom = tag(conditions, 'bc', type='zero displacement', node_set='layer0')
    tag(bottom, 'x_dof', 1)
    for layer in [1, 2]:
        prescribed = tag(conditions, 'bc', type='prescribed displacement', node_set=f'layer{layer}')
        tag(prescribed, 'dof', 'x')
        tag(prescribed, 'value', layer/2, lc='1')
        tag(prescribed, 'relative', 0)
    controller = tag(tag(root, 'LoadData'), 'load_controller', id='1', type='loadcurve')
    tag(controller, 'interpolate', 'LINEAR')
    points = tag(controller, 'points')
    for time_value, gamma in [(0, 0), (1, 1), (2, 0)]:
        tag(points, 'pt', f'{time_value},{gamma}')
    output = tag(root, 'Output')
    plot = tag(output, 'plotfile', type='febio')
    tag(plot, 'var', type='displacement')
    tag(plot, 'var', type='stress')
    records = tag(output, 'logfile')
    tag(records, 'element_data', ','.join(map(str, range(1, 9))), data='sxy;J;sed', file='elements.txt')
    tag(records, 'node_data', ids[1, 1, 1], data='ux;uy;uz', file='center.txt')
    ET.indent(root)
    return ET.tostring(root, encoding='utf-8', xml_declaration=True)


def read_records(path):
    records, time_value = {}, None
    for line in path.read_text().splitlines():
        match = re.match(r'\*Time\s*=\s*(\S+)', line)
        if match:
            time_value = float(match[1])
            records[time_value] = []
        elif line.strip() and not line.startswith('*'):
            if time_value is None:
                raise ValueError(f'Data precedes time header in {path}')
            values = re.split(r'[,\s]+', line.strip())
            records[time_value].append([int(values[0]), *map(float, values[1:])])
    if not records:
        raise ValueError(f'No material data records: {path}')
    return records


def exact_shear(gamma, exponent):
    if exponent == 2:
        return SHEAR_MPA*gamma, SHEAR_MPA*gamma**2/2
    if exponent == 6:
        return (SHEAR_MPA*gamma*(1+4*gamma**2/3+gamma**4/3),
                SHEAR_MPA*(gamma**2/2+gamma**4/3+gamma**6/18))
    raise ValueError('Independent reference supports Ogden powers 2 and 6 only')


def verify_coupon(folder, exponent, return_code):
    elements = read_records(folder/'elements.txt')
    centers = read_records(folder/'center.txt')
    errors = {'stressMPa': 0., 'volumeRatio': 0., 'energyMPa': 0., 'centerDisplacementMM': 0.}
    for time_value, rows in elements.items():
        if len(rows) != 8 or time_value not in centers or len(centers[time_value]) != 1:
            raise ValueError('Missing coupon elements or center data')
        gamma = time_value if time_value <= 1 else 2-time_value
        stress, energy = exact_shear(gamma, exponent)
        for _, measured_stress, jacobian, measured_energy in rows:
            errors['stressMPa'] = max(errors['stressMPa'], abs(measured_stress-stress))
            errors['volumeRatio'] = max(errors['volumeRatio'], abs(jacobian-1))
            errors['energyMPa'] = max(errors['energyMPa'], abs(measured_energy-energy))
        _, dx, dy, dz = centers[time_value][0]
        errors['centerDisplacementMM'] = max(errors['centerDisplacementMM'], abs(dx-gamma/2), abs(dy), abs(dz))
    final_time = max(elements)
    checks = {'solverExitZero': return_code == 0, 'loadUnloadCompleted': abs(final_time-2) < 1e-8,
              'stressMatchesAnalytic': errors['stressMPa'] < 1e-6,
              'energyMatchesAnalytic': errors['energyMPa'] < 1e-6,
              'unitVolumeShear': errors['volumeRatio'] < 1e-5,
              'freeCenterMatchesAffineSolution': errors['centerDisplacementMM'] < 1e-5,
              'zeroFinalStress': max(abs(row[1]) for row in elements[final_time]) < 1e-6}
    return {'exponent': exponent, 'checks': checks, 'passed': all(checks.values()), 'maxErrors': errors,
            'peakShearStressMPa': sum(row[1] for row in elements[1.])/8, 'records': len(elements)}


def main(args):
    templates = ROOT/'coupon-inputs'
    templates.mkdir(parents=True, exist_ok=True)
    for exponent in [2, 6]:
        path, content = templates/f'ogden-m{exponent}.feb', make_coupon(exponent)
        if path.exists():
            if path.read_bytes() != content:
                raise ValueError(f'Prepared coupon input changed; use a separate evidence folder: {path}')
        else:
            path.write_bytes(content)
    if args.prepare_only:
        print(json.dumps({'prepared': str(templates), 'scope': 'Input preparation only; no solver validation yet'}))
        return
    backend = FebioRuntime.from_report(args.build_report)
    run = ROOT/args.label
    run.mkdir(exist_ok=False)
    report = {'upstreamCommit': backend.commit, 'cases': [], 'passed': False,
              'scope': 'Synthetic material capability checks only; no pelvic calibration, contact or motion acceptance'}
    for exponent in [2, 6]:
        folder = run/f'ogden-m{exponent}'
        folder.mkdir()
        shutil.copy2(templates/f'ogden-m{exponent}.feb', folder/'coupon.feb')
        result = backend.run(folder, 'coupon.feb', timeout=90)
        try:
            case = verify_coupon(folder, exponent, result.returncode)
        except Exception as error:
            case = {'exponent': exponent, 'passed': False, 'exitCode': result.returncode, 'error': str(error)}
        case['inputSHA256'] = hashlib.sha256((folder/'coupon.feb').read_bytes()).hexdigest()
        report['cases'].append(case)
    report['passed'] = all(case['passed'] for case in report['cases'])
    (run/'report.json').write_text(json.dumps(report, indent=2))
    shutil.copy2(Path(__file__), run/'reproduce.py')
    print(json.dumps(report))
    if not report['passed']:
        raise SystemExit(1)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--prepare-only', action='store_true')
    parser.add_argument('--label', default='ogden-coupon-run01')
    parser.add_argument('--build-report', type=Path, default=DEFAULT_REPORT)
    main(parser.parse_args())
