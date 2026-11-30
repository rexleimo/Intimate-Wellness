"""Run requested feed, hold, withdrawal and free recovery; retain failures as evidence."""
import argparse
import hashlib
import json
import time
import xml.etree.ElementTree as ET
from pathlib import Path
import mujoco
import numpy as np
from compile import OUTPUT
from prop import append_prop, prop_reading, read_profile
from native_step import NativeStepper
from loading_protocol import command as loading_command, DURATION

ROOT = Path(__file__).resolve().parent
parser = argparse.ArgumentParser()
parser.add_argument('--family', default='original')
parser.add_argument('--size', default='S')
parser.add_argument('--timestep', type=float, default=.001)
parser.add_argument('--minimum-timestep', type=float, default=.00003125)
parser.add_argument('--max-seconds', type=float, default=40)
parser.add_argument('--resume', action='store_true')
args = parser.parse_args()
if not 0 < args.minimum_timestep <= args.timestep or args.max_seconds <= 0:
    parser.error('Timestep and command budget must be positive')
source = json.loads((OUTPUT / 'model.json').read_text())
profile = read_profile(args.family, args.size)
folder = OUTPUT / f'loading-{args.family}-{args.size}'
folder.mkdir(exist_ok=True)
root = ET.parse(OUTPUT / 'tissue.xml').getroot()
metadata = append_prop(root, source, profile)
root.find('option').set('timestep', str(args.timestep))
scene = ET.tostring(root)
identity = {name: hashlib.sha256(path.read_bytes()).hexdigest() for name, path in {
    'model': OUTPUT / 'model.json', 'prop': ROOT / 'inputs/props.json',
    'propCode': ROOT / 'prop.py', 'stepper': ROOT / 'native_step.py', 'verifier': Path(__file__)}.items()}
identity.update(scene=hashlib.sha256(scene).hexdigest(), engine=mujoco.__version__, minimumTimestep=args.minimum_timestep)
model = mujoco.MjModel.from_xml_string(scene.decode())
data = mujoco.MjData(model)
stepper = NativeStepper(model, args.timestep, args.minimum_timestep)
state_spec = mujoco.mjtState.mjSTATE_INTEGRATION
rest = np.asarray(source['solid']['points'])
elements = np.asarray([element['nodes'] for element in source['solid']['elements']])
ids = np.asarray([mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_BODY, f'node_{i}') for i in range(len(rest))])
entrance = np.asarray(source['solid']['wallInner'][:source['grid']['sides']] + source['solid']['wallOuter'][:source['grid']['sides']])
tangent = np.asarray(source['entry']['tangent'])
reference = rest[elements]
reference_matrix = np.stack([reference[:, i] - reference[:, 0] for i in [1, 2, 3]], axis=2)
reference_volume = np.linalg.det(reference_matrix)
inverse_reference = np.linalg.inv(reference_matrix)
limits = np.asarray([source['dimensions']['materials'][element['region']]['maximumStrain'] for element in source['solid']['elements']])
drive = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_ACTUATOR, 'prop_drive')
drive_control = int(model.actuator_ctrladr[drive]) if hasattr(model, 'actuator_ctrladr') else drive
surface = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_FLEX, 'prop_surface')
surface_start = int(model.flex_vertadr[surface])
surface_slice = slice(surface_start, surface_start + metadata['vertices'])
records, states, prop_states = [], [], []
failure, paused, prior_seconds = None, False, 0.0
peak = dict(displacement=0.0, strainRatio=0.0, penetration=0.0, rodStrain=0.0, entrancePlaneError=0.0)
minimum_volume = 1.0
maximum_advance = maximum_inside = 0.0
checkpoint = folder / 'checkpoint.npz'
if args.resume:
    prior = json.loads((folder / 'report.json').read_text())
    if prior['identity'] != identity or prior['status'] != 'paused':
        raise RuntimeError('Only an unchanged paused loading run can resume')
    saved = np.load(checkpoint)
    mujoco.mj_setState(model, data, saved['integration'], state_spec)
    records, states, prop_states = prior['records'], list(saved['points']), list(saved['propPoints'])
    prior_seconds, peak, minimum_volume = prior['seconds'], prior['peak'], prior['minimumVolumeRatio']
    maximum_advance, maximum_inside = prior['maximumAdvance'], prior['maximumInside']
    stepper.restore(prior['integration'])
else:
    (folder / 'scene.xml').write_bytes(scene)
    mujoco.mj_kinematics(model, data)
    mujoco.mj_flex(model, data)
    prop_body = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_BODY, 'prop_0')
    expected = np.asarray(profile['positions']).reshape(-1, 3) @ data.xmat[prop_body].reshape(3, 3).T + data.xpos[prop_body]
    if np.max(np.abs(expected - data.flexvert_xpos[surface_slice])) > 1e-10:
        raise RuntimeError('Native contact surface does not reproduce the original unscaled prop')


def command(at):
    return loading_command(at, metadata)


def inspect(data):
    failure = None
    requested, phase = command(float(data.time))
    mujoco.mj_kinematics(model, data)
    mujoco.mj_flex(model, data)
    mujoco.mj_collision(model, data)
    positions = data.xpos[ids].copy()
    tetra = positions[elements]
    matrix = np.stack([tetra[:, i] - tetra[:, 0] for i in [1, 2, 3]], axis=2)
    volume = float(np.min(np.linalg.det(matrix) / reference_volume))
    principal = np.linalg.svd(matrix @ inverse_reference, compute_uv=False)
    rod = prop_reading(model, data, source, metadata)
    metrics = {'displacement': float(np.linalg.norm(positions - rest, axis=1).max()),
               'strainRatio': float(np.max(np.maximum(0, principal[:, 0] - 1) / limits)),
               'penetration': max(0.0, max((-float(c.dist) for c in data.contact), default=0.0)),
               'rodStrain': rod['rodStrain'],
               'entrancePlaneError': float(np.max(np.abs((positions[entrance] - rest[entrance]) @ tangent)))}
    warnings = [{'type': str(mujoco.mjtWarning(i)), 'number': int(w.number), 'info': int(w.lastinfo)} for i, w in enumerate(data.warning) if w.number]
    if warnings or not np.isfinite(data.qpos).all() or not np.isfinite(data.qvel).all() or volume <= 0:
        failure = {'reason': 'invalid dynamics or engine warning', 'warnings': warnings}
    elif metrics['strainRatio'] > 1 + 1e-9:
        failure = {'reason': 'material limit exceeded; no admissible stop trajectory established'}
    elif metrics['penetration'] > source['dimensions']['acceptance']['maximumPenetration']:
        failure = {'reason': 'contact tolerance exceeded'}
    elif metrics['rodStrain'] > source['dimensions']['acceptance']['maximumRodStrain'] or metrics['entrancePlaneError'] > 2e-7:
        failure = {'reason': 'rod or entrance constraint tolerance exceeded'}
    record = {'time': float(data.time), 'phase': phase, 'requested': requested,
              **{key: value for key, value in rod.items() if key != 'centers'}, **metrics,
              'minimumVolumeRatio': volume, 'contacts': data.ncon}
    if failure:
        failure.update(record)
    return {'record': record, 'points': positions, 'propPoints': data.flexvert_xpos[surface_slice].copy()}, failure


start = time.perf_counter()
duration = DURATION
observation, failure = inspect(data)
next_sample = (np.floor(records[-1]['time'] / .025 + 1e-8) + 1) * .025 if records else 0.0
next_log = (np.floor(data.time / .1 + 1e-8) + 1) * .1
while True:
    record = observation['record']
    for key in peak:
        peak[key] = max(peak[key], record[key])
    minimum_volume = min(minimum_volume, record['minimumVolumeRatio'])
    maximum_advance = max(maximum_advance, record['advance'])
    maximum_inside = max(maximum_inside, record['inside'])
    finished = data.time >= duration - 1e-9
    paused = failure is None and not finished and time.perf_counter() - start >= args.max_seconds
    if (data.time >= next_sample - 1e-9 or failure or paused or finished) and (not records or abs(records[-1]['time'] - data.time) > 1e-9):
        records.append(record)
        states.append(observation['points'])
        prop_states.append(observation['propPoints'])
        next_sample = (np.floor(data.time / .025 + 1e-8) + 1) * .025
        if data.time >= next_log - 1e-9 or failure or paused or finished:
            print(json.dumps(record), flush=True)
            next_log = (np.floor(data.time / .1 + 1e-8) + 1) * .1
    if failure or paused or finished:
        break
    requested, _ = command(float(data.time))
    data.ctrl[drive_control] = requested - metadata['initialAdvance']
    data, observation, failure = stepper.advance(data, inspect, remaining=duration - data.time)

finished = failure is None and not paused and finished
held = [r for r in records if r['phase'] == 'hold']
full_request = bool(held and held[-1]['requested'] >= metadata['length'] + .008 - 1e-7)
reached = bool(held and held[-1]['advance'] >= metadata['length'] + .008 - .0001)
force_stop = bool(len(held) > 1 and abs(held[-1]['driveForce']) >= metadata['maximumDriveForce'] * .999 and
                  abs(held[-1]['advance'] - held[-2]['advance']) / (held[-1]['time'] - held[-2]['time']) < .0001)
recovered = record['inside'] < 1e-7 and record['displacement'] < source['dimensions']['acceptance']['recoveryDisplacement']
result = {'identity': identity, 'prop': metadata, 'status': 'paused' if paused else 'failed' if failure else 'finished',
          'simulatedTime': float(data.time), 'seconds': prior_seconds + time.perf_counter() - start,
          'failure': failure, 'peak': peak, 'minimumVolumeRatio': minimum_volume, 'integration': stepper.report(),
          'maximumAdvance': maximum_advance, 'maximumInside': maximum_inside,
          'fullRequestReached': full_request, 'advanceTargetReached': reached, 'forceLimitedStop': force_stop,
          'protocolCompleted': finished, 'naturalRecovery': finished and recovered,
          'numericalCyclePassed': finished and full_request and (reached or force_stop) and recovered,
          'fullLoadingAccepted': False, 'acceptance': 'Independent geometry and loaded visual review still required', 'records': records}
integration = np.empty(mujoco.mj_stateSize(model, state_spec))
mujoco.mj_getState(model, data, integration, state_spec)
np.savez_compressed(checkpoint, integration=integration, points=np.asarray(states), propPoints=np.asarray(prop_states))
np.savez_compressed(folder / 'trajectory.npz', points=np.asarray(states), propPoints=np.asarray(prop_states), time=np.asarray([r['time'] for r in records]))
(folder / 'report.json').write_text(json.dumps(result, indent=2))
print(json.dumps({key: value for key, value in result.items() if key not in ['records', 'integration']}), flush=True)
if failure or finished and not result['numericalCyclePassed']:
    raise SystemExit(1)
