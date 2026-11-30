"""Validate finite support springs through independent force/displacement balance."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import shutil
import xml.etree.ElementTree as ET
import numpy as np
from febio_material_probe import ROOT, make_coupon, tag, read_records
from febio_runtime import DEFAULT_REPORT, FebioRuntime

EXPECTED_MM = np.array([.01, -.02, .03])


def response_factor(time_value, dynamic=False):
    if not dynamic:
        return time_value if time_value <= 1 else 2-time_value
    damping, stiffness, period = 15., 625., .4
    decay = damping/2
    natural = math.sqrt(stiffness-decay**2)
    frequency = 2*math.pi/period
    denominator = (stiffness-frequency**2)**2+(damping*frequency)**2
    sine = stiffness*(stiffness-frequency**2)/denominator
    cosine = -stiffness*damping*frequency/denominator
    transient_cos = -cosine
    transient_sin = (-sine*frequency+decay*transient_cos)/natural

    def driven(t):
        c, s, attenuation = math.cos(natural*t), math.sin(natural*t), math.exp(-decay*t)
        value = sine*math.sin(frequency*t)+cosine*math.cos(frequency*t)+attenuation*(transient_cos*c+transient_sin*s)
        velocity = frequency*(sine*math.cos(frequency*t)-cosine*math.sin(frequency*t))+attenuation*(
            -decay*(transient_cos*c+transient_sin*s)+natural*(-transient_cos*s+transient_sin*c))
        return value, velocity

    if time_value <= period:
        return driven(time_value)[0]
    displacement, velocity = driven(period)
    elapsed = time_value-period
    return math.exp(-decay*elapsed)*(displacement*math.cos(natural*elapsed)+(
        velocity+decay*displacement)/natural*math.sin(natural*elapsed))


def make_supported_cube(dynamic=False, rhoi=-1, time_step=.001):
    root = ET.fromstring(make_coupon(2))
    root.remove(root.find('Boundary'))
    mesh = root.find('Mesh')
    loads, constraints = ET.Element('Loads'), ET.Element('Constraints')
    masses = np.zeros(27)
    for element in mesh.find('Elements'):
        for node_id in map(int, element.text.split(',')):
            masses[node_id-1] += 1e-9*.125/8  # tonne, mm, N, s
    if dynamic:
        root.find('Control/analysis').text = 'DYNAMIC'
        root.find('Control/time_steps').text = str(round(2/time_step))
        root.find('Control/step_size').text = str(time_step)
        stride = max(1, round(.001/time_step))
        tag(root.find('Control'), 'plot_stride', stride)
        tag(root.find('Control'), 'output_stride', stride)
        tag(root.find('Control/solver'), 'rhoi', rhoi)
        # Coupon forces are below the default absolute residual scale (N squared).
        tag(root.find('Control/solver'), 'min_residual', 1e-28)
        points = root.find('LoadData/load_controller/points')
        points.clear()
        for index in range(401):
            time_value = index*.001
            tag(points, 'pt', f'{time_value},{math.sin(2*math.pi*time_value/.4):.17g}')
        tag(points, 'pt', '2,0')
        tag(tag(loads, 'body_load', type='mass damping', elem_set='couponElements'), 'C', 15)
    for node in range(1, 28):
        # Vary coefficients to exercise individual-node mapping rather than a uniform aggregate spring.
        stiffness = 625*masses[node-1] if dynamic else .1*(1+(node % 5)/5)
        tag(mesh, 'NodeSet', node, name=f'point{node}')
        force = tag(loads, 'nodal_load', type='nodal_force', node_set=f'point{node}')
        tag(force, 'value', ','.join(map(str, stiffness*EXPECTED_MM)), lc='1')
        support = tag(constraints, 'constraint', type='linear constraint')
        tag(support, 'laugon', 0)
        tag(support, 'penalty', stiffness)
        tag(support, 'rhs', 0)
        for axis in ['x', 'y', 'z']:
            equation = tag(support, 'linear_constraint', type='linear_constraint')
            tag(equation, 'node', 1, id=str(node), bc=axis)
    insertion = list(root).index(root.find('LoadData'))
    root.insert(insertion, loads)
    root.insert(insertion+1, constraints)
    records = root.find('Output/logfile')
    records.remove(records.find('node_data'))
    tag(records, 'node_data', ','.join(map(str, range(1, 28))), data='ux;uy;uz', file='nodes.txt')
    ET.indent(root)
    return ET.tostring(root, encoding='utf-8', xml_declaration=True)


def main(args):
    backend = FebioRuntime.from_report(args.build_report)
    output = ROOT/args.label
    output.mkdir(exist_ok=False)
    content = make_supported_cube(args.dynamic, args.rhoi, args.dt)
    (output/'support.feb').write_bytes(content)
    shutil.copy2(Path(__file__), output/'reproduce.py')
    result = backend.run(output, 'support.feb', timeout=600 if args.dynamic and args.dt < .0001 else 90)
    report = {'upstreamCommit': backend.commit, 'inputSHA256': hashlib.sha256(content).hexdigest(),
              'exitCode': result.returncode, 'passed': False,
              'dynamic': args.dynamic, 'rhoi': args.rhoi, 'timeStep': args.dt,
              'scope': 'Finite three-axis rest springs; dynamic mode also checks mass damping and force-release response'}
    try:
        nodes = read_records(output/'nodes.txt')
        elements = read_records(output/'elements.txt')
        error, volume_error = 0., 0.
        for time_value, rows in nodes.items():
            if len(rows) != 27 or [row[0] for row in rows] != list(range(1, 28)):
                raise ValueError('Missing or reordered support-displacement data')
            factor = response_factor(time_value, args.dynamic)
            displacement = np.array([row[1:] for row in rows])
            error = max(error, float(np.abs(displacement-factor*EXPECTED_MM).max()))
        for rows in elements.values():
            for _, _, jacobian, _ in rows:
                volume_error = max(volume_error, abs(jacobian-1))
        final_displacement = float(np.abs(np.array([row[1:] for row in nodes[max(nodes)]])).max())
        checks = {'solverExitZero': result.returncode == 0, 'fullInterval': abs(max(nodes)-2) < 1e-8,
                  'referenceResponseMatches': error < (5e-6 if args.dynamic else 1e-7),
                  'pureTranslationPreservesVolume': volume_error < 1e-7,
                  'unloadedRestored': final_displacement < (1e-6 if args.dynamic else 1e-8)}
        report.update({'checks': checks, 'maxDisplacementErrorMM': error, 'maxVolumeRatioError': volume_error,
                       'finalDisplacementMM': final_displacement, 'passed': all(checks.values())})
    except Exception as error:
        report['error'] = str(error)
    (output/'report.json').write_text(json.dumps(report, indent=2))
    print(json.dumps(report))
    if not report['passed']:
        raise SystemExit(1)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--label', default='support-coupon-run01')
    parser.add_argument('--dynamic', action='store_true')
    parser.add_argument('--build-report', type=Path, default=DEFAULT_REPORT)
    parser.add_argument('--rhoi', type=float, choices=[-1., 0., .5, 1.], default=-1.)
    parser.add_argument('--dt', type=float, default=.001)
    main(parser.parse_args())
