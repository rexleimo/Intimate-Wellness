"""Reconstruct one retained state for native-contact diagnostics, never acceptance."""
import argparse
import hashlib
import json
from pathlib import Path
import sys
import time
import traceback
import numpy as np
import ipctk
from scipy.spatial.transform import Rotation

parser = argparse.ArgumentParser()
parser.add_argument('--snapshot', type=Path, required=True)
parser.add_argument('--timestep', type=float)
parser.add_argument('--interval', type=float, help='Explicit diagnostic interval when a native exception occurred before time advanced')
parser.add_argument('--capture-checkpoint', action='store_true')
parser.add_argument('--no-filter', action='store_true')
parser.add_argument('--angle-cone', type=float)
parser.add_argument('--alarm', type=float)
parser.add_argument('--iterations', type=int)
parser.add_argument('--rejected-trial', action='store_true')
parser.add_argument('--contacts', action='store_true', help='Expose the native listener buffer with one excluded diagnostic step')
parser.add_argument('--keep-contact-features', action='store_true')
args = parser.parse_args()
snapshot = args.snapshot.resolve()
sys.path.insert(0, str(snapshot))
from sofa_runtime import Sofa, NativeMessages, require_native_health
from sofa_scene import create_scene
from sofa_prop import SofaProp
from prop_profile import read_profile
from surface_contact import SurfaceContact
from loading_protocol import command
from sofa_diagnostics import process_resources, scene_counts

folder = snapshot / 'output/loading-sofa-original-S'
diagnostic_code = Path(__file__).read_bytes()
diagnostic_hash = hashlib.sha256(diagnostic_code).hexdigest()
(folder / f'diagnostic-source-{diagnostic_hash[:12]}.py').write_bytes(diagnostic_code)
report = json.loads((folder / 'report.json').read_text())
saved = np.load(folder / 'last-accepted-state.npz')
rejected_path = folder / 'rejected-state.npz'
rejected = np.load(rejected_path) if rejected_path.exists() else None
quantum = report.get('minimumTimestep', report['timestep'])
original_interval = round((report['failure']['attemptedTime'] - float(saved['time'])) / quantum) * quantum
retained_interval = original_interval
if args.interval is not None:
    original_interval = args.interval
if original_interval <= 0:
    parser.error('No retained failed interval; supply an explicit --interval for diagnosis')
if args.timestep is None:
    args.timestep = original_interval
source = json.loads((snapshot / 'output/model.json').read_text())
physics = report['mechanics']
physics['contact']['filterIntersection'] = not args.no_filter
if args.alarm is not None:
    physics['contact']['alarmDistance'] = args.alarm
steps = round(original_interval / args.timestep)
if steps < 1 or not np.isclose(steps * args.timestep, original_interval, rtol=0, atol=1e-12):
    parser.error('Diagnostic timestep must divide the original failed step')
label = f'native-step-{round(args.timestep * 1e6)}us-' + ('unfiltered' if args.no_filter else 'filtered')
if args.interval is not None:
    label += f'-interval{args.interval:g}'
if args.capture_checkpoint:
    label += '-checkpoint'
if args.angle_cone is not None:
    label += f'-cone{args.angle_cone:g}'
if args.contacts:
    label += '-contacts'
if args.alarm is not None:
    label += f'-alarm{args.alarm:g}'
if args.iterations is not None:
    label += f'-iterations{args.iterations}'
if args.rejected_trial:
    label += '-after-rollback'
if args.keep_contact_features:
    label += '-features'
if (folder / f'{label}.json').exists():
    label += f'-{time.time_ns()}'
profile = read_profile(report['prop']['family'], report['prop']['size'])
rows, failure, rollback, failure_traceback = [], None, None, None
stage = 'scene construction'
resources = [{'stage': stage, **process_resources()}]
began = time.perf_counter()
with NativeMessages() as messages:
    contact_plugin_hash = None
    if args.keep_contact_features:
        from sofa_runtime import SofaRuntime
        plugin = Path(__file__).resolve().parent / 'native/build/Release/PelvicContact.dll'
        SofaRuntime.importPlugin(str(plugin))
        contact_plugin_hash = hashlib.sha256(plugin.read_bytes()).hexdigest()
    root, state, _, tissue, _ = create_scene(source, args.timestep, physics=physics, initialize=False)
    if args.keep_contact_features:
        manager = next(obj for obj in root.objects
                       if 'responseParams' in {data.getName() for data in obj.getDataFields()})
        manager.response.value = 'FeatureFrictionContactConstraint'
    if args.angle_cone is not None:
        root.contactDistance.angleCone.value = args.angle_cone
    if args.iterations is not None:
        root.contactSolver.maxIterations.value = args.iterations
    rod = SofaProp(root, source, profile)
    tissue_models = {obj.getClassName(): obj for obj in root.tissue.boundary.objects if 'CollisionModel' in obj.getClassName()}
    prop_models = {obj.getClassName(): obj for obj in rod.node.boundary.objects if 'CollisionModel' in obj.getClassName()}
    listeners = {}
    for first, first_model in tissue_models.items():
        for second, second_model in prop_models.items():
            name = first + '_' + second
            listeners[name] = root.addObject('ContactListener', name=name,
                collisionModel1=first_model.getLinkPath(), collisionModel2=second_model.getLinkPath())
    self_listeners = {}
    for first, second in [('Triangle', 'Point'), ('Line', 'Line'), ('Line', 'Point'), ('Point', 'Point')]:
        name = first + '_' + second
        self_listeners[name] = root.addObject('ContactListener', name='propSelf_' + name,
            collisionModel1=prop_models[first + 'CollisionModel'].getLinkPath(),
            collisionModel2=prop_models[second + 'CollisionModel'].getLinkPath())
    try:
        stage = 'native initialization'
        Sofa.Simulation.initRoot(root)
        resources.append({'stage': 'initialized', **process_resources(), 'sceneCounts': scene_counts(root)})
        stage = 'retained state reconstruction'
        state.position.value, state.velocity.value = saved['tissuePosition'].tolist(), saved['tissueVelocity'].tolist()
        rod.state.position.value, rod.state.velocity.value = saved['rigidPosition'].tolist(), saved['rigidVelocity'].tolist()
        # Initialize mapped diagnostics to the retained native coordinates.
        # Native mappings update subsequent motions. No repaired coordinates are
        # used, and agreement with the original next state is measured below.
        rod.surface.position.value = (saved['propPoints'] @ tissue.basis).tolist()
        vertices = np.asarray(profile['positions']).reshape(-1, 3)
        owners = np.minimum(rod.metadata['links'] - 1, np.floor(np.maximum(0, vertices[:, 2]) / rod.metadata['spacing']).astype(int))
        offsets = rod.surface.position.array() - saved['rigidPosition'][owners, :3]
        rod.surface.velocity.value = (saved['rigidVelocity'][owners, :3] +
                                     np.cross(saved['rigidVelocity'][owners, 3:], offsets)).tolist()
        ends = np.tile([[0, 0, -rod.metadata['spacing'] / 2], [0, 0, rod.metadata['spacing'] / 2]], (rod.metadata['links'], 1))
        end_owners = np.repeat(np.arange(rod.metadata['links']), 2)
        offsets = Rotation.from_quat(saved['rigidPosition'][end_owners, 3:]).apply(ends)
        rod.endpoints.position.value = (saved['rigidPosition'][end_owners, :3] + offsets).tolist()
        rod.endpoints.velocity.value = (saved['rigidVelocity'][end_owners, :3] +
                                       np.cross(saved['rigidVelocity'][end_owners, 3:], offsets)).tolist()
        root.time.value = float(saved['time'])
        left = np.vstack([saved['points'], saved['propPoints']])
        offset = len(tissue.rest)
        boundary = {'solid': {'points': left.tolist()}, 'parts': source['parts'] + [
            {'nodes': list(range(offset, len(left))), 'faces': np.asarray(profile['triangles']).reshape(-1, 3).tolist()}]}
        guard = SurfaceContact(boundary)
        if args.rejected_trial:
            from sofa_checkpoint import NativeCheckpoint, set_timestep
            checkpoint = NativeCheckpoint(root)
            target, _ = command(float(saved['time']), rod.metadata)
            rod.set_target(target)
            set_timestep(root, original_interval)
            Sofa.Simulation.animate(root, original_interval)
            proposal = np.vstack([state.position.array(), rod.surface.position.array()]) @ tissue.basis.T
            try:
                guard.require_clear_segment(left, proposal)
            except ValueError as error:
                rollback = {'rejectedTime': float(root.time.value), 'reason': str(error)}
            if rollback is None:
                raise ValueError('Rollback diagnostic requires an actually rejected trial')
            checkpoint.restore()
            rollback.update(restoredTime=float(root.time.value),
                            checkpointCodeHash=hashlib.sha256((Path(__file__).parent / 'sofa_checkpoint.py').read_bytes()).hexdigest())
        for index in range(steps):
            now = float(saved['time']) + index * args.timestep
            target, _ = command(now, rod.metadata)
            rod.set_target(target)
            before = state.position.array().copy()
            if args.capture_checkpoint:
                stage = 'capture native checkpoint'
                from sofa_checkpoint import NativeCheckpoint
                checkpoint = NativeCheckpoint(root)
            stage = 'native animation'
            Sofa.Simulation.animate(root, args.timestep)
            stage = 'native health and continuous checks'
            try:
                health = require_native_health(root, messages, source['dimensions']['materials'])
            except ValueError as error:
                failure = str(error)
                health = {'nativeHealthError': failure, 'constraints': int(root.contactSolver.currentNumConstraints.value),
                          'constraintError': float(root.contactSolver.currentError.value)}
            right = np.vstack([state.position.array(), rod.surface.position.array()]) @ tissue.basis.T
            contacts = {name: {'elements': [list(item) for item in listener.getContactElements()],
                               'distances': list(listener.getDistances())}
                        for name, listener in listeners.items() if listener.getNumberOfContacts()}
            row = {'time': float(root.time.value), **health, **tissue.measure(right[:offset]),
                   'constraintIterations': int(root.contactSolver.currentIterations.value),
                   'contacts': contacts, 'contactListenerScope': 'Native listener buffer reports the PRECEDING collision pass',
                   'multipliers': list(root.contactSolver.constraintForces.value),
                   'endpointHasIntersections': bool(ipctk.has_intersections(guard.mesh, right)),
                   'tissueVelocityConsistencyError': float(np.max(np.abs((state.position.array() - before) / args.timestep - state.velocity.array())))}
            try:
                guard.require_clear_segment(left, right)
                row['continuousClear'] = True
            except ValueError as error:
                row.update(continuousClear=False, rejection=str(error))
                row['diagnosticZeroOffsetClear'] = bool(ipctk.is_step_collision_free(
                    guard.mesh, left, right,
                    narrow_phase_ccd=ipctk.TightInclusionCCD(tolerance=1e-10, conservative_rescaling=1.)))
                np.savez_compressed(folder / f'{label}-rejected-{index}.npz', start=left, end=right)
            rows.append(row)
            resources.append({'stage': 'measured step', 'time': float(root.time.value), **process_resources(),
                              'checkpointBytes': sum(value.nbytes for _, value in checkpoint.fields)
                              if args.capture_checkpoint else None})
            left = right
            if failure or not row['continuousClear'] or row['endpointHasIntersections']:
                break
        differences = ({'tissue': float(np.max(np.abs(right[:offset] - rejected['points']))),
                        'prop': float(np.max(np.abs(right[offset:] - rejected['propPoints'])))}
                       if rejected is not None else None)
        np.savez_compressed(folder / f'{label}.npz', points=right[:offset], propPoints=right[offset:])
        buffered_contacts, buffered_self_contacts = {}, {}
        if args.contacts:
            # SOFA 26.06 Python exposes the PRECEDING-pass buffer. One extra
            # diagnostic step makes the measured final pass visible. Its motion
            # is excluded from all interval metrics and stored geometry above.
            Sofa.Simulation.animate(root, args.timestep)
            topology = [next(obj for obj in node.objects if obj.getClassName() == 'TriangleSetTopologyContainer')
                        for node in [root.tissue.boundary, rod.node.boundary]]
            for name, listener in listeners.items():
                if not listener.getNumberOfContacts():
                    continue
                kinds = name.split('_')
                entries = []
                for elements, points_pair, distance in zip(listener.getContactElements(), listener.getContactPoints(), listener.getDistances()):
                    nodes = []
                    for body, element in [(elements[0], elements[1]), (elements[2], elements[3])]:
                        indices = ([element] if kinds[body] == 'PointCollisionModel' else
                                   list(topology[body].edges.value[element]) if kinds[body] == 'LineCollisionModel' else
                                   list(topology[body].triangles.value[element]))
                        nodes.append({'body': body, 'vertices': [int(value) for value in indices]})
                    entries.append({'elements': list(elements), 'nodes': nodes, 'distance': distance,
                                    'points': [points_pair[0], list(points_pair[1]), points_pair[2], list(points_pair[3])]})
                buffered_contacts[name] = entries
            for name, listener in self_listeners.items():
                entries = []
                kinds = name.split('_')
                for elements, distance in zip(listener.getContactElements(), listener.getDistances()):
                    if distance > 0:
                        continue
                    pair = []
                    for body, element in [(elements[0], elements[1]), (elements[2], elements[3])]:
                        indices = ([element] if kinds[body] == 'Point' else
                                   list(topology[1].edges.value[element]) if kinds[body] == 'Line' else
                                   list(topology[1].triangles.value[element]))
                        pair.append({'vertices': [int(value) for value in indices],
                                     'owners': sorted(set(int(owners[value]) for value in indices))})
                    entries.append({'distance': distance, 'pair': pair})
                buffered_self_contacts[name] = {'count': int(listener.getNumberOfContacts()), 'nonpositive': entries}
    except Exception as error:
        failure, differences, buffered_contacts, buffered_self_contacts = str(error), None, {}, {}
        failure_traceback = traceback.format_exc()
    finally:
        Sofa.Simulation.unload(root)
    result = {'scope': 'Reconstructed accepted state; native caches absent; diagnostic only',
              'label': label,
              'timestep': args.timestep, 'filterIntersection': not args.no_filter,
              'originalInterval': original_interval,
              'retainedFailedInterval': retained_interval,
              'angleCone': args.angle_cone, 'completedOriginalInterval': len(rows) == steps,
              'diagnosticIntervalAccepted': not failure and len(rows) == steps and all(
                  row['continuousClear'] and not row['endpointHasIntersections'] for row in rows),
              'keepContactFeatures': args.keep_contact_features, 'contactPluginHash': contact_plugin_hash,
              'alarmDistance': physics['contact']['alarmDistance'],
              'maximumConstraintIterations': args.iterations or 10000,
              'rollback': rollback,
              'finalPassContactData': buffered_contacts,
              'finalPassPropSelfContactData': buffered_self_contacts,
              'finalPassContactScope': 'Captured through one excluded extra diagnostic step' if args.contacts else 'Not requested',
              'failure': failure, 'failureStage': stage if failure else None, 'traceback': failure_traceback,
              'nativeMessages': messages.failures, 'seconds': time.perf_counter() - began,
              'resourceSamples': resources,
              'originalRejectedEndpointDifference': differences, 'records': rows,
              'sourceHashes': {name: hashlib.sha256((folder / name).read_bytes()).hexdigest()
                                for name in ['report.json', 'last-accepted-state.npz', 'rejected-state.npz']
                                if (folder / name).exists()},
              'diagnosticCodeHash': diagnostic_hash,
              'diagnosticSourceDrift': Path(__file__).read_bytes() != diagnostic_code, 'fullLoadingAccepted': False}
    (folder / f'{label}.json').write_text(json.dumps(result, indent=2))
    print(json.dumps(result), flush=True)
