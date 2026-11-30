"""Native contact and force/release experiments using the tissue contact setup.

The single tetrahedron is a diagnostic sample, not anatomy. Forces drive contact
and springs drive recovery; no simulated coordinates are reset.
"""
import hashlib
import argparse
import json
import math
from pathlib import Path
import numpy as np
from sofa_runtime import Sofa, PLUGINS, NativeMessages, require_native_health
from sofa_contact import add_contact_pipeline, native_contact_inputs
from surface_contact import SurfaceContact
from tissue import Tissue

ROOT = Path(__file__).resolve().parent


def json_value(value):
    """Keep nonfinite failed-state evidence explicit without emitting invalid JSON."""
    if isinstance(value, dict):
        return {key: json_value(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [json_value(item) for item in value]
    if isinstance(value, float) and not math.isfinite(value):
        return f'non-finite:{value}'
    return value


def scene(physics, *, clearance=None, cycle=False, timestep=.001):
    damping_law = physics['support'].get('dampingLaw', 'tangent-rayleigh')
    if damping_law not in ['tangent-rayleigh', 'green-strain-rate']:
        raise ValueError('Unknown contact fixture damping law')
    rayleigh = physics['support']['stiffnessDamping'] if damping_law == 'tangent-rayleigh' else 0
    root = Sofa.Core.Node('contact_fixture')
    root.gravity = [0, 0, 0]
    root.dt = timestep
    root.addObject('RequiredPlugin', pluginName=PLUGINS)
    clearance = add_contact_pipeline(root, physics, clearance=clearance)
    points = np.asarray([[0, 0, .001], [.01, 0, .001], [0, .01, .001], [0, 0, .011]])
    if cycle:
        # Put the loaded apex above the support triangle's centroid. The old
        # corner apex is a tipping experiment, not a normal-compression cycle.
        points[3, :2] = .01 / 3
    faces = [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]]
    body = root.addChild('tissue')
    body.addObject('EulerImplicitSolver', rayleighMass=physics['support']['massDamping'],
                   rayleighStiffness=rayleigh)
    body.addObject('SparseLDLSolver', name='solver', template='CompressedRowSparseMatrixMat3x3d')
    body.addObject('TetrahedronSetTopologyContainer', position=points.tolist(), tetrahedra=[[0, 1, 2, 3]])
    state = body.addObject('MechanicalObject', name='dofs', template='Vec3d', position=points.tolist())
    body.addObject('DiagonalMass', vertexMass=[1000 * .01**3 / 24] * 4)
    body.addObject('LinearSolverConstraintCorrection', linearSolver='@solver')
    body.addObject('ConstantForceField', name='testLoad', indices=[3] if cycle else [0, 1, 2, 3],
                   totalForce=[0, 0, 0] if cycle else [.0001, 0, -.001])
    if cycle:
        body.addObject('RestShapeSpringsForceField', stiffness=[.125] * 4,
                       points=[0, 1, 2, 3], recompute_indices=False)
        body.addObject('DiagonalVelocityDampingForceField',
                       dampingCoefficient=[[-.125 * rayleigh] * 3] * 4)
    region = body.addChild('vagina')
    material = json.loads((ROOT / 'dimensions.json').read_text())['materials']['vagina']
    young, poisson = material['young'], material['poisson']
    region.addObject('TetrahedronHyperelasticityFEMForceField', name='material',
                     materialName=physics['materialLaw'],
                     ParameterSet=[young / (2 * (1 + poisson)), young * poisson / ((1 + poisson) * (1 - 2 * poisson))],
                     rayleighStiffness=0)
    boundary = body.addChild('boundary')
    boundary.addObject('TriangleSetTopologyContainer', position=points.tolist(), triangles=faces)
    for kind in ['Triangle', 'Line', 'Point']:
        boundary.addObject(f'{kind}CollisionModel', selfCollision=True)
    plane_points = [[-.1, -.1, 0], [.1, -.1, 0], [.1, .1, 0], [-.1, .1, 0]]
    plane_faces = [[0, 1, 2], [0, 2, 3]]
    if cycle:
        plane_points = [[-.1, -.1, 0], [.3, -.1, 0], [-.1, .3, 0]]
        plane_faces = [[0, 1, 2]]
    plane = root.addChild('plane')
    plane.addObject('TriangleSetTopologyContainer', position=plane_points, triangles=plane_faces)
    plane.addObject('MechanicalObject', template='Vec3d', position=plane_points)
    # The sample stays in the plane interior. Its triangulation seam is not a
    # physical ridge and must not add line-contact normals alongside the faces.
    plane.addObject('TriangleCollisionModel', simulated=False, moving=False)
    source = {'solid': {'points': points.tolist() + plane_points}, 'parts': [
        {'nodes': [0, 1, 2, 3], 'faces': faces}, {'nodes': list(range(4, 4 + len(plane_points))), 'faces': plane_faces}]}
    reference = {'solid': {'points': points.tolist(), 'elements': [{'nodes': [0, 1, 2, 3], 'region': 'vagina'}],
                          'wallInner': [], 'wallOuter': []},
                 'dimensions': {'materials': {'vagina': material}}, 'grid': {'sides': 0},
                 'entry': {'normal': [1, 0, 0], 'tangent': [0, 1, 0], 'binormal': [0, 0, -1]}}
    tissue = Tissue(reference)
    if damping_law == 'green-strain-rate':
        from sofa_viscosity import add_strain_rate_viscosity
        add_strain_rate_viscosity(body, tissue, physics['support']['stiffnessDamping'])
    Sofa.Simulation.initRoot(root)
    return root, state, source, tissue, clearance


def run(args):
    physics = json.loads((ROOT / args.mechanics).read_text())
    files = ['verify-sofa-contact.py', 'sofa_contact.py', 'sofa_runtime.py', 'surface_contact.py',
             'tissue.py', args.mechanics, 'dimensions.json', 'requirements.txt']
    if physics['support'].get('dampingLaw') == 'green-strain-rate':
        files += ['viscosity.py', 'sofa_viscosity.py', 'native/strain-rate-damping.cpp',
                  'native/CMakeLists.txt', 'native/build/Release/PelvicViscosity.dll']
    files += native_contact_inputs(physics)
    hashes = {name: hashlib.sha256((ROOT / name).read_bytes()).hexdigest() for name in files}
    records, snapshots, failure = [], [], None
    root, guard, attempted, points = None, None, None, None
    clearance = physics['contact']['contactDistance'] if args.clearance is None else args.clearance
    duration = 1.0 if args.cycle else .2
    steps = round(duration / args.timestep)
    minimum_continuous_volume = 1.0
    with NativeMessages() as messages:
        try:
            root, state, source, tissue, clearance = scene(physics, clearance=clearance, cycle=args.cycle,
                                                         timestep=args.timestep)
            guard = SurfaceContact(source)
            viscosity = None
            if physics['support'].get('dampingLaw') == 'green-strain-rate':
                from viscosity import StrainRateViscosity
                viscosity = StrainRateViscosity(tissue, physics['support']['stiffnessDamping'])
            previous = guard.rest.copy()
            for step in range(steps + 1):
                points = np.vstack([state.position.array(), guard.rest[4:]])
                native = require_native_health(root, messages, ['vagina'])
                if not np.isfinite(points).all() or not np.isfinite(state.velocity.array()).all():
                    raise ValueError('Non-finite contact fixture state')
                now = step * args.timestep
                attempted = {'time': float(root.time.value), **native, **tissue.measure(points[:4]),
                             'phase': 'sustained load' if not args.cycle else
                                      'rest' if now < .02 else 'loading' if now < .06 else
                                      'holding' if now < .12 else 'free recovery',
                             'minimumPlaneGap': float(points[:4, 2].min()),
                             'meanTangentialVelocity': float(state.velocity.array()[:, 0].mean()),
                               'appliedForce': list(root.tissue.testLoad.totalForce.value)}
                attempted['kinematicVelocityError'] = float(np.max(np.abs(
                    (points[:4] - previous[:4]) / args.timestep - state.velocity.array()))) if step else 0.0
                if attempted['kinematicVelocityError'] > 1e-8:
                    raise ValueError('Contact position/velocity correction uses inconsistent time integration')
                if viscosity is not None:
                    velocity = state.velocity.array()
                    power = viscosity.power(points[:4], velocity) + physics['support']['massDamping'] * float(
                        np.sum(tissue.mass[:, None] * velocity**2))
                    attempted['dissipationPower'] = power
                    if not math.isfinite(power) or power < -1e-12:
                        raise ValueError('Invalid or negative dissipation power')
                if attempted['minimumVolumeRatio'] <= 0 or attempted['strainRatio'] > 1 + 1e-9:
                    raise ValueError('Contact fixture element volume or material strain bound')
                if step:
                    segment_volume = tissue.require_positive_segment(previous[:4], points[:4])
                    guard.require_clear_segment(previous, points)
                    minimum_continuous_volume = min(minimum_continuous_volume, segment_volume)
                records.append(attempted)
                snapshots.append(points.copy())
                previous = points.copy()
                if step < steps:
                    if args.cycle:
                        factor = min(1.0, max(0.0, (now - .02) / .04)) if now < .12 else 0.0
                        root.tissue.testLoad.totalForce.value = [factor * args.force * .1, 0, -factor * args.force]
                    Sofa.Simulation.animate(root, args.timestep)
        except Exception as error:
            if attempted is not None and root is not None and not math.isclose(
                attempted['time'], float(root.time.value), rel_tol=0, abs_tol=1e-12):
                attempted = None
            failure = {'type': type(error).__name__, 'reason': str(error),
                       'attemptedTime': float(root.time.value) if root is not None else None,
                       'constraintIterations': int(root.contactSolver.currentIterations.value) if root is not None else None,
                       'constraintError': float(root.contactSolver.currentError.value) if root is not None else None,
                       'attemptedState': attempted,
                       'attemptedPoints': points.tolist() if points is not None else None,
                       'lastRecordedState': records[-1] if records else None}
        finally:
            if root is not None:
                Sofa.Simulation.unload(root)
        exercised = any(record['maximumConstraintMultiplier'] > 1e-12 for record in records)
        drift = [name for name, digest in hashes.items() if
                 not (ROOT / name).exists() or hashlib.sha256((ROOT / name).read_bytes()).hexdigest() != digest]
        if drift and failure is None:
            failure = {'type': 'InputDrift', 'reason': 'Verification inputs changed during execution', 'files': drift}
        completed = bool(failure is None and len(records) == steps + 1 and not messages.failures)
        released = bool(exercised and records and records[-1]['constraints'] == 0)
        recovery = bool(args.cycle and completed and released and
                        records[-1]['maximumDisplacement'] < 1e-4)
        compressed = bool(records and min(r['minimumVolumeRatio'] for r in records) < .99)
        report = {'scope': 'Single tetrahedron frictional plane-contact diagnostic; no anatomical inference',
                  'codeHashes': hashes, 'inputDrift': drift, 'mechanicsFile': args.mechanics, 'mechanics': physics,
                  'numericalContactClearance': clearance,
                  'usesConfiguredClearance': clearance == physics['contact']['contactDistance'],
                  'protocol': 'force-contact-release' if args.cycle else 'sustained-force',
                  'timestep': args.timestep, 'duration': duration,
                  'normalLoad': args.force if args.cycle else .001,
                  'tangentialLoad': args.force * .1 if args.cycle else .0001,
                  'fixtureSupportStiffness': .5 if args.cycle else 0,
                  'restGeometry': source if guard else None,
                  'protocolCompleted': completed, 'contactReleased': released, 'naturalRecovery': recovery,
                  'peakDisplacement': max((r['maximumDisplacement'] for r in records), default=None),
                  'finalDisplacement': records[-1]['maximumDisplacement'] if records else None,
                  'minimumVolumeRatio': min((r['minimumVolumeRatio'] for r in records), default=None),
                  'minimumPlaneGap': min((r['minimumPlaneGap'] for r in records), default=None),
                  'maximumConstraintError': max((r['constraintError'] for r in records), default=None),
                  'minimumContinuousVolumeRatio': minimum_continuous_volume,
                  'nativeMessages': messages.failures, 'failure': failure, 'contactResponseExercised': exercised,
                  'continuousBoundarySegmentsChecked': guard.checked_segments if guard else 0,
                   'passed': completed and exercised and (not args.cycle or recovery and compressed),
                  'fullLoadingAccepted': False, 'records': records}
    stem = args.label or ('sofa-contact-cycle' if args.cycle else
                         'sofa-contact-clearance-fixture' if clearance else 'sofa-contact-fixture')
    output = ROOT / 'output' / f'{stem}.json'
    if output.exists():
        previous = output.read_bytes()
        archive = ROOT / 'output/runs' / ('sofa-contact-fixture-' + hashlib.sha256(previous).hexdigest()[:16] + '.json')
        archive.parent.mkdir(parents=True, exist_ok=True)
        if not archive.exists():
            archive.write_bytes(previous)
        if output.with_suffix('.npz').exists():
            archive.with_suffix('.npz').write_bytes(output.with_suffix('.npz').read_bytes())
    np.savez_compressed(output.with_suffix('.npz'), points=np.asarray(snapshots),
                        time=np.asarray([record['time'] for record in records]))
    report['trajectoryHash'] = hashlib.sha256(output.with_suffix('.npz').read_bytes()).hexdigest()
    report = json_value(report)
    output.write_text(json.dumps(report, indent=2, allow_nan=False))
    print(json.dumps({key: value for key, value in report.items() if key != 'records'}, allow_nan=False))
    return report['passed']


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--clearance', type=float)
    parser.add_argument('--cycle', action='store_true')
    parser.add_argument('--timestep', type=float, default=.001)
    parser.add_argument('--force', type=float, default=.1,
                        help='Peak cycle normal force in newtons; tangential force is one tenth')
    parser.add_argument('--mechanics', default='mechanics.json')
    parser.add_argument('--label')
    args = parser.parse_args()
    if not math.isfinite(args.force) or args.force <= 0:
        parser.error('Cycle force must be finite and positive')
    if args.clearance is not None and not 0 <= args.clearance <= 1e-6:
        parser.error('Diagnostic clearance must lie between zero and one micrometre')
    if not math.isfinite(args.timestep) or args.timestep <= 0 or any(
        not math.isclose(t / args.timestep, round(t / args.timestep), abs_tol=1e-8)
        for t in [.02, .06, .12, .2, 1.]):
        parser.error('Timestep must be positive and divide protocol switching times')
    if Path(args.mechanics).name != args.mechanics or Path(args.mechanics).suffix != '.json':
        parser.error('Mechanics must name a JSON file in this model directory')
    if args.label and (Path(args.label).name != args.label or
                      not all(char.isalnum() or char in '-_' for char in args.label)):
        parser.error('Label must be an alphanumeric filename stem')
    raise SystemExit(0 if run(args) else 1)
