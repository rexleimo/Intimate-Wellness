"""Bounded force/release validation with native health and continuous geometry guards."""
import argparse
import hashlib
import json
import math
import os
import shutil
import time
from pathlib import Path
import numpy as np
from sofa_scene import create_scene, Sofa
from sofa_runtime import NativeMessages, require_native_health
from surface_contact import SurfaceContact

ROOT = Path(__file__).resolve().parent
OUTPUT = Path(os.environ.get('PELVIC_MODEL_OUTPUT', ROOT / 'output'))


def run(args):
    model_bytes = (OUTPUT / 'model.json').read_bytes()
    model_hash = hashlib.sha256(model_bytes).hexdigest()
    source = json.loads(model_bytes)
    mechanics_file = getattr(args, 'mechanics', 'mechanics.json')
    physics = json.loads((ROOT / mechanics_file).read_text())
    files = ['verify-sofa-response.py', 'sofa_scene.py', 'sofa_contact.py', 'sofa_runtime.py',
             'surface_contact.py', 'tissue.py', mechanics_file, 'requirements.txt']
    if physics['support'].get('dampingLaw') == 'green-strain-rate':
        files += ['viscosity.py', 'sofa_viscosity.py', 'native/strain-rate-damping.cpp',
                  'native/CMakeLists.txt', 'native/build/Release/PelvicViscosity.dll']
    from sofa_contact import native_contact_inputs
    files += native_contact_inputs(physics)
    hashes = {name: hashlib.sha256((ROOT / name).read_bytes()).hexdigest() for name in files}
    start = time.perf_counter()
    records, snapshots = [], []
    peak, minimum_volume, maximum_strain = 0.0, 1.0, 0.0
    minimum_continuous_volume, maximum_constraints, maximum_constraint_error = 1.0, 0, 0.0
    maximum_constraint_multiplier = 0.0
    root, contact_guard, failure, metrics = None, None, None, None
    now, initialization_seconds = 0.0, None
    with NativeMessages() as messages:
        try:
            root, state, load, tissue, physics = create_scene(source, args.timestep,
                                                            uniform_support=args.uniform_support, physics=physics)
            require_native_health(root, messages, source['dimensions']['materials'])
            contact_guard = SurfaceContact(source)
            previous = tissue.rest.copy()
            initialization_seconds = time.perf_counter() - start
            steps = round(args.duration / args.timestep)
            for step in range(steps + 1):
                now = float(root.time.value)
                positions = state.position.array().copy() @ tissue.basis.T
                if not np.isfinite(positions).all() or not np.isfinite(state.velocity.array()).all():
                    raise ValueError('Non-finite tissue position or velocity')
                native = require_native_health(root, messages, source['dimensions']['materials'])
                if step:
                    contact_guard.require_clear_segment(previous, positions)
                    minimum_continuous_volume = min(minimum_continuous_volume, tissue.require_positive_segment(previous, positions))
                previous = positions.copy()
                metrics = {**tissue.measure(positions), **native}
                if not all(math.isfinite(value) for value in metrics.values()):
                    raise ValueError('Non-finite acceptance measurement')
                peak = max(peak, metrics['maximumDisplacement'])
                minimum_volume = min(minimum_volume, metrics['minimumVolumeRatio'])
                maximum_strain = max(maximum_strain, metrics['strainRatio'])
                maximum_constraints = max(maximum_constraints, native['constraints'])
                maximum_constraint_error = max(maximum_constraint_error, native['constraintError'])
                maximum_constraint_multiplier = max(maximum_constraint_multiplier, native['maximumConstraintMultiplier'])
                if metrics['minimumVolumeRatio'] <= 0 or metrics['strainRatio'] > 1 + 1e-9:
                    raise ValueError('Element volume or material strain bound')
                if step % max(1, round(.01 / args.timestep)) == 0 or step == steps:
                    protocol_time = step * args.timestep
                    record = {'time': now, 'phase': 'rest' if protocol_time < .02 else 'load' if protocol_time < .12 else 'free recovery', **metrics}
                    records.append(record)
                    snapshots.append(positions)
                    if step % max(1, round(.1 / args.timestep)) == 0:
                        print(json.dumps(record), flush=True)
                if step == steps:
                    break
                protocol_time = step * args.timestep
                load.totalForce.value = (np.asarray([0, .1 if .02 <= protocol_time < .12 else 0, 0]) @ tissue.basis).tolist()
                Sofa.Simulation.animate(root, args.timestep)
        except Exception as error:
            failure = {'time': now, 'type': type(error).__name__, 'reason': str(error), 'lastMeasuredState': metrics}
        finally:
            if root is not None:
                Sofa.Simulation.unload(root)
        if messages.failures and failure is None:
            failure = {'time': now, 'reason': 'Native warning/error during teardown'}
        drift = [name for name, digest in hashes.items() if
                 not (ROOT / name).exists() or hashlib.sha256((ROOT / name).read_bytes()).hexdigest() != digest]
        if hashlib.sha256((OUTPUT / 'model.json').read_bytes()).hexdigest() != model_hash:
            drift.append('model.json')
        if drift and failure is None:
            failure = {'time': now, 'type': 'InputDrift', 'reason': 'Verification inputs changed during execution', 'files': drift}
        completed = failure is None and now >= 1 - 1e-10 and math.isclose(now, args.duration, abs_tol=1e-10)
        report = {
            'engine': 'SOFA 26.06.00', 'scope': 'force-release only; original prop not loaded',
            'modelHash': model_hash, 'codeHashes': hashes, 'inputDrift': drift, 'mechanicsFile': mechanics_file,
            'dampingImplementation': ('Native objective Green-strain-rate viscosity with mass drag; experimental law'
                                      if physics['support'].get('dampingLaw') == 'green-strain-rate' else
                                      'Native global Rayleigh with exact cancellation of support-spring stiffness damping'),
            'mechanics': physics, 'uniformSupportDiagnostic': args.uniform_support,
            'peakDisplacement': peak, 'finalDisplacement': metrics['maximumDisplacement'] if metrics else None,
            'minimumVolumeRatio': minimum_volume, 'maximumStrainRatio': maximum_strain,
            'minimumContinuousVolumeRatio': minimum_continuous_volume,
            'maximumConstraints': maximum_constraints, 'maximumConstraintError': maximum_constraint_error,
            'maximumConstraintMultiplier': maximum_constraint_multiplier,
            'contactCandidatesPresent': maximum_constraints > 0,
            'contactResponseExercised': maximum_constraint_multiplier > 1e-12,
            'protocolCompleted': completed, 'failure': failure, 'timestep': args.timestep,
            'duration': args.duration, 'simulatedTime': now, 'seconds': time.perf_counter() - start,
            'initializationSeconds': initialization_seconds, 'nativeMessages': messages.failures,
            'continuousBoundarySegmentsChecked': contact_guard.checked_segments if contact_guard else 0,
            'continuousScope': 'Linear interpolation between accepted native endpoints; tissue surface and element orientation only',
            'passed': bool(completed and peak > 1e-6 and metrics['maximumDisplacement'] < source['dimensions']['acceptance']['recoveryDisplacement']),
            'fullLoadingAccepted': False, 'records': records,
        }
    stem = args.label or ('sofa-damped-uniform-response' if args.uniform_support else 'sofa-damped-volume-response')
    existing = [OUTPUT / f'{stem}{suffix}' for suffix in ['.json', '.npz'] if (OUTPUT / f'{stem}{suffix}').exists()]
    if existing:
        archive = OUTPUT / 'runs' / f'{stem}-{time.time_ns()}'
        archive.mkdir(parents=True)
        for file in existing:
            shutil.copy2(file, archive / file.name)
    trajectory = OUTPUT / f'{stem}.npz'
    np.savez_compressed(trajectory, points=np.asarray(snapshots), time=np.asarray([record['time'] for record in records]))
    report['trajectoryHash'] = hashlib.sha256(trajectory.read_bytes()).hexdigest()
    (OUTPUT / f'{stem}.json').write_text(json.dumps(report, indent=2))
    print(json.dumps({key: value for key, value in report.items() if key != 'records'}), flush=True)
    return report['passed']


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--duration', type=float, default=1.0)
    parser.add_argument('--timestep', type=float, default=.001)
    parser.add_argument('--uniform-support', action='store_true')
    parser.add_argument('--mechanics', default='mechanics.json')
    parser.add_argument('--label')
    args = parser.parse_args()
    if Path(args.mechanics).name != args.mechanics or Path(args.mechanics).suffix != '.json':
        parser.error('Mechanics must name a JSON file in this model directory')
    if not all(math.isfinite(value) and value > 0 for value in [args.duration, args.timestep]):
        parser.error('Duration and timestep must be finite and positive')
    if any(not math.isclose(value / args.timestep, round(value / args.timestep), abs_tol=1e-8) for value in [args.duration, .02, .12]):
        parser.error('Timestep must divide the duration and both load switching times')
    if args.label and (Path(args.label).name != args.label or not all(char.isalnum() or char in '-_' for char in args.label)):
        parser.error('Label must be an alphanumeric filename stem')
    raise SystemExit(0 if run(args) else 1)
