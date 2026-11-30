"""Original catalogue loading with native dynamics and independent motion rejection."""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import time
import traceback
import numpy as np
from sofa_runtime import Sofa, NativeMessages, require_native_health
from sofa_scene import create_scene
from sofa_prop import SofaProp
from prop_profile import read_profile
from surface_contact import SurfaceContact
from loading_protocol import command, DURATION
from sofa_checkpoint import NativeCheckpoint, set_timestep
from sofa_contact import native_contact_inputs
from sofa_diagnostics import process_resources, scene_counts

ROOT = Path(__file__).resolve().parent
OUTPUT = Path(os.environ.get('PELVIC_MODEL_OUTPUT', ROOT / 'output'))


def run(args):
    source = json.loads((OUTPUT / 'model.json').read_text())
    physics = json.loads((ROOT / args.mechanics).read_text())
    profile = read_profile(args.family, args.size)
    folder = OUTPUT / (args.label or f'loading-sofa-{args.family}-{args.size}')
    folder.mkdir(exist_ok=False)
    names = ['verify-sofa-loading.py', 'loading_protocol.py', 'sofa_scene.py', 'sofa_runtime.py',
             'sofa_contact.py', 'sofa_prop.py', 'prop_profile.py', 'tissue.py', 'surface_contact.py',
             'sofa_viscosity.py', 'viscosity.py', 'sofa_checkpoint.py', 'sofa_diagnostics.py', args.mechanics, 'inputs/props.json', 'requirements.txt',
             'native/assembled-joint-spring.cpp', 'native/strain-rate-damping.cpp', 'native/CMakeLists.txt',
             'native/build/Release/PelvicRod.dll', 'native/build/Release/PelvicViscosity.dll']
    names += native_contact_inputs(physics)
    hashes = {name: hashlib.sha256((ROOT / name).read_bytes()).hexdigest() for name in names}
    model_hash = hashlib.sha256((OUTPUT / 'model.json').read_bytes()).hexdigest()
    records, snapshots, prop_snapshots = [], [], []
    failure, root, rod, guard, last = None, None, None, None, None
    last_accepted = None
    previous, points, prop_points = None, None, None
    accepted_native_state, accepted_geometry = None, None
    rejected_attempts = []
    quantum = args.minimum_timestep if args.adaptive else args.timestep
    maximum_ticks = round(args.timestep / quantum)
    suggested_ticks, attempt_ticks, success_streak = maximum_ticks, maximum_ticks, 0
    checkpoint, guard_counts = None, None
    minimum_accepted_step = args.timestep
    minimum_volume, maximum_advance, maximum_inside = 1.0, -.018, 0.
    start, now = time.perf_counter(), 0.
    stage, resource_record, measured_time = 'scene construction', None, None
    def record_stage(name, **details):
        nonlocal stage, resource_record
        stage = name
        resource_record = {'stage': name, 'time': float(root.time.value) if root else 0,
                           'wallSeconds': time.perf_counter() - start, **process_resources(), **details}
        with (folder / 'native-resource-events.jsonl').open('a') as stream:
            stream.write(json.dumps(resource_record) + '\n')
    with NativeMessages() as messages:
        try:
            record_stage('scene construction')
            root, state, _, tissue, _ = create_scene(source, args.timestep, physics=physics, initialize=False)
            rod = SofaProp(root, source, profile)
            record_stage('native initialization')
            Sofa.Simulation.initRoot(root)
            require_native_health(root, messages, source['dimensions']['materials'])
            prop_points = rod.surface.position.array().copy() @ tissue.basis.T
            offset = len(tissue.rest)
            boundary = {'solid': {'points': np.vstack([tissue.rest, prop_points]).tolist()},
                        'parts': source['parts'] + [{'nodes': list(range(offset, offset + len(prop_points))),
                                                   'faces': np.asarray(profile['triangles']).reshape(-1, 3).tolist()}]}
            guard = SurfaceContact(boundary)
            end_tick = round(DURATION / quantum)
            save_ticks = max(1, round(.025 / quantum))
            progress_ticks = max(1, round(.1 / quantum))
            phase_ticks = [round(value / quantum) for value in [.02, 2.02, 2.52, 4.52, DURATION]]
            while True:
                record_stage('measure native proposal')
                now = float(root.time.value)
                tick = round(now / quantum)
                points = state.position.array().copy() @ tissue.basis.T
                prop_points = rod.surface.position.array().copy() @ tissue.basis.T
                combined = np.vstack([points, prop_points])
                measured_time = now
                last = None
                try:
                    if not np.isfinite(combined).all() or not np.isfinite(state.velocity.array()).all() or not np.isfinite(rod.state.velocity.array()).all():
                        raise ValueError('Non-finite native tissue or prop state')
                    native = require_native_health(root, messages, source['dimensions']['materials'])
                    requested, phase = command(tick * quantum, rod.metadata)
                    reading = rod.reading()
                    last = {'time': now, 'phase': phase, 'requested': requested,
                            **{key: value for key, value in reading.items() if key != 'centers'},
                            **tissue.measure(points), **native}
                    if not all(math.isfinite(value) for value in last.values() if isinstance(value, (int, float))):
                        last = {key: f'non-finite:{value}' if isinstance(value, float) and not math.isfinite(value) else value
                                for key, value in last.items()}
                        raise ValueError('Non-finite acceptance metric')
                    segment_volume = 1.
                    if previous is not None:
                        segment_volume = tissue.require_positive_segment(previous[:offset], points)
                        guard.require_clear_segment(previous, combined)
                        velocity_error = float(np.max(np.abs((state.position.array() - accepted_native_state['tissuePosition']) /
                                                             (attempt_ticks * quantum) - state.velocity.array())))
                        last['tissueVelocityConsistencyError'] = velocity_error
                        if velocity_error > 1e-8:
                            raise ValueError('Native position/velocity timestep inconsistency')
                    if last['strainRatio'] > 1 + 1e-9 or last['minimumVolumeRatio'] <= 0:
                        raise ValueError('Material strain or positive volume bound exceeded')
                    limits = source['dimensions']['acceptance']
                    if last['rodStrain'] > limits['maximumRodStrain']:
                        raise ValueError('Original rod length tolerance exceeded')
                    last['entrancePlaneError'] = float(np.max(np.abs(((points - tissue.rest) @ tissue.basis)[tissue.entrance, 1])))
                    if last['entrancePlaneError'] > 2e-7:
                        raise ValueError('Entrance plane constraint exceeded')
                except ValueError as error:
                    if not args.adaptive or checkpoint is None or messages.failures:
                        raise
                    attempt_file = f'rejected-attempt-{len(rejected_attempts):05d}.npz'
                    np.savez_compressed(folder / attempt_file, points=points, propPoints=prop_points, time=now)
                    rejected_attempts.append({'time': now, 'fromTime': last_accepted['time'],
                                              'timestep': attempt_ticks * quantum, 'reason': str(error),
                                              'stateFile': attempt_file, 'measuredState': last})
                    if attempt_ticks == 1:
                        raise ValueError('Minimum timestep exhausted: ' + str(error)) from error
                    record_stage('restore rejected trial', attemptedTimestep=attempt_ticks * quantum)
                    checkpoint.restore()
                    guard.checked_segments, guard.refined_segments, guard.maximum_subdivision_depth = guard_counts
                    attempt_ticks //= 2
                    suggested_ticks, success_streak = attempt_ticks, 0
                    set_timestep(root, attempt_ticks * quantum)
                    rod.set_target(command(round(last_accepted['time'] / quantum) * quantum, rod.metadata)[0])
                    last, measured_time = None, None
                    record_stage('retry native animation', attemptedTimestep=attempt_ticks * quantum)
                    Sofa.Simulation.animate(root, attempt_ticks * quantum)
                    continue
                minimum_volume = min(minimum_volume, segment_volume)
                if previous is not None:
                    minimum_accepted_step = min(minimum_accepted_step, attempt_ticks * quantum)
                    success_streak += 1
                    if success_streak >= 8:
                        suggested_ticks, success_streak = min(maximum_ticks, suggested_ticks * 2), 0
                maximum_advance = max(maximum_advance, last['advance'])
                maximum_inside = max(maximum_inside, last['inside'])
                last_accepted = last.copy()
                accepted_geometry = combined
                accepted_native_state = {
                    'tissuePosition': state.position.array().copy(), 'tissueVelocity': state.velocity.array().copy(),
                    'rigidPosition': rod.state.position.array().copy(), 'rigidVelocity': rod.state.velocity.array().copy()}
                if tick % save_ticks == 0 or tick == end_tick:
                    records.append(last)
                    snapshots.append(points.copy())
                    prop_snapshots.append(prop_points.copy())
                if tick % progress_ticks == 0:
                    record_stage('accepted progress', sceneCounts=scene_counts(root))
                    print(json.dumps(last), flush=True)
                    checkpoint_file = folder / 'latest-accepted-state.npz'
                    np.savez_compressed(checkpoint_file, points=points, propPoints=prop_points,
                                        tissuePosition=state.position.array(), tissueVelocity=state.velocity.array(),
                                        rigidPosition=rod.state.position.array(), rigidVelocity=rod.state.velocity.array(),
                                        time=now)
                    (folder / 'progress.json').write_text(json.dumps({
                        'status': 'running', 'lastAccepted': last_accepted, 'inputHashes': hashes,
                        'rejectedAttempts': len(rejected_attempts), 'minimumAcceptedTimestep': minimum_accepted_step,
                        'modelHash': model_hash, 'fullLoadingAccepted': False,
                        'checkpointScope': 'Inspection/recovery evidence; native solver caches are not serialized'}, indent=2))
                if (folder / 'STOP').exists():
                    raise InterruptedError('External stop request at an accepted step boundary')
                if tick == end_tick:
                    break
                previous = combined
                if args.adaptive:
                    record_stage('capture native checkpoint')
                    checkpoint = NativeCheckpoint(root)
                    record_stage('checkpoint captured', checkpointFields=len(checkpoint.fields),
                                 checkpointBytes=sum(value.nbytes for _, value in checkpoint.fields))
                    guard_counts = (guard.checked_segments, guard.refined_segments, guard.maximum_subdivision_depth)
                until_boundary = min((tick // save_ticks + 1) * save_ticks - tick,
                                     next(value - tick for value in phase_ticks if value > tick))
                attempt_ticks = 2 ** int(math.floor(math.log2(min(suggested_ticks, until_boundary))))
                set_timestep(root, attempt_ticks * quantum)
                rod.set_target(requested)
                last, measured_time = None, None
                record_stage('native animation', attemptedTimestep=attempt_ticks * quantum)
                Sofa.Simulation.animate(root, attempt_ticks * quantum)
        except Exception as error:
            has_rejected_measurement = measured_time is not None and (
                last_accepted is None or measured_time > last_accepted['time'])
            failure = {'attemptedTime': float(root.time.value) if root is not None else 0,
                       'type': type(error).__name__, 'reason': str(error),
                       'attemptedMeasuredState': last if has_rejected_measurement else None,
                       'lastAcceptedState': last_accepted, 'stage': stage, 'traceback': traceback.format_exc(),
                       'lastResourceRecord': resource_record}
            # Native animation may throw before producing a measurable endpoint.
            # Do not relabel the preceding accepted coordinates as rejected ones.
            if has_rejected_measurement and points is not None and prop_points is not None:
                np.savez_compressed(folder / 'rejected-state.npz', points=points, propPoints=prop_points,
                                    time=failure['attemptedTime'])
                failure['rejectedStateFile'] = 'rejected-state.npz'
            else:
                failure['rejectedStateFile'] = None
            if accepted_geometry is not None and accepted_native_state is not None:
                np.savez_compressed(folder / 'last-accepted-state.npz', points=accepted_geometry[:offset],
                                    propPoints=accepted_geometry[offset:], time=last_accepted['time'], **accepted_native_state)
        finally:
            if root is not None:
                Sofa.Simulation.unload(root)
        if messages.failures and failure is None:
            failure = {'reason': 'Native warning/error during teardown'}
        drift = [name for name, digest in hashes.items() if hashlib.sha256((ROOT / name).read_bytes()).hexdigest() != digest]
        if hashlib.sha256((OUTPUT / 'model.json').read_bytes()).hexdigest() != model_hash:
            drift.append('model.json')
        if drift:
            failure = failure or {'reason': 'Input changed during execution', 'files': drift}
        completed = failure is None and now >= DURATION - 1e-10
        held = [record for record in records if record['phase'] == 'hold']
        reached = bool(held and held[-1]['advance'] >= profile['length'] + .008 - .0001)
        stopped = bool(len(held) > 1 and abs(held[-1]['driveForce']) >= 9.99 and
                       abs(held[-1]['advance'] - held[-2]['advance']) / (held[-1]['time'] - held[-2]['time']) < .0001)
        recovered = bool(completed and last['inside'] < 1e-7 and
                         last['maximumDisplacement'] < source['dimensions']['acceptance']['recoveryDisplacement'])
        trajectory = folder / 'trajectory.npz'
        np.savez_compressed(trajectory, points=np.asarray(snapshots), propPoints=np.asarray(prop_snapshots),
                            time=np.asarray([record['time'] for record in records]))
        report = {'engine': 'SOFA 26.06.00', 'identity': {'model': model_hash, 'codeHashes': hashes},
                  'prop': rod.metadata if rod is not None else None, 'mechanics': physics, 'inputDrift': drift,
                  'status': 'interrupted' if failure and failure.get('type') == 'InterruptedError' else 'failed' if failure else 'finished',
                  'failure': failure, 'simulatedTime': now, 'lastAcceptedState': last_accepted,
                  'seconds': time.perf_counter() - start, 'timestep': args.timestep, 'duration': DURATION,
                  'adaptive': args.adaptive, 'minimumTimestep': quantum, 'minimumAcceptedTimestep': minimum_accepted_step,
                  'rejectedAttempts': rejected_attempts, 'rejectedAttemptCount': len(rejected_attempts),
                  'maximumAdvance': maximum_advance, 'maximumInside': maximum_inside,
                  'minimumContinuousVolumeRatio': minimum_volume, 'protocolCompleted': completed,
                  'advanceTargetReached': reached, 'forceLimitedStop': stopped, 'naturalRecovery': recovered,
                  'numericalCyclePassed': completed and (reached or stopped) and recovered,
                  'fullLoadingAccepted': False, 'nativeMessages': messages.failures,
                  'continuousBoundarySegmentsChecked': guard.checked_segments if guard else 0,
                  'continuousBoundarySegmentsRefined': guard.refined_segments if guard else 0,
                  'maximumCCDSubdivisionDepth': guard.maximum_subdivision_depth if guard else 0,
                  'continuousScope': 'Linear interpolation of tissue and exact exported prop surface endpoints',
                  'insideScope': 'Rod centerline length beyond entry plane; not a containment certificate',
                  'constraintMultiplierScope': 'Combined joint/contact multipliers; not contact-force-only evidence',
                  'trajectoryHash': hashlib.sha256(trajectory.read_bytes()).hexdigest(), 'records': records}
        (folder / 'report.json').write_text(json.dumps(report, indent=2, allow_nan=False))
        (folder / 'progress.json').write_text(json.dumps({'status': report['status'], 'lastAccepted': last_accepted,
                                                        'fullLoadingAccepted': False, 'finalReport': 'report.json'}, indent=2))
        print(json.dumps({key: value for key, value in report.items() if key not in ['records', 'identity', 'rejectedAttempts']}), flush=True)
        return report['numericalCyclePassed']


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--family', default='original')
    parser.add_argument('--size', default='S')
    parser.add_argument('--timestep', type=float, default=.001)
    parser.add_argument('--mechanics', default='mechanics-viscosity-rod.json')
    parser.add_argument('--label')
    parser.add_argument('--adaptive', action='store_true', help='Reject and roll back invalid native trials, then halve the timestep')
    parser.add_argument('--minimum-timestep', type=float, default=.00003125)
    args = parser.parse_args()
    for name in [args.mechanics, args.label, args.family, args.size]:
        if name and (Path(name).name != name or name in ['.', '..']):
            parser.error('Expected local filename/name without path components')
    if not math.isfinite(args.timestep) or args.timestep <= 0 or any(
        not math.isclose(value / args.timestep, round(value / args.timestep), abs_tol=1e-8)
        for value in [DURATION, .02, 2.02, 2.52, 4.52]):
        parser.error('Timestep must be positive and divide all protocol phase boundaries')
    if args.adaptive:
        ratio = args.timestep / args.minimum_timestep if args.minimum_timestep > 0 else 0
        if not math.isfinite(ratio) or ratio < 1 or not math.isclose(math.log2(ratio), round(math.log2(ratio)), abs_tol=1e-10):
            parser.error('Adaptive minimum timestep must divide the maximum by a power of two')
    raise SystemExit(0 if run(args) else 1)
