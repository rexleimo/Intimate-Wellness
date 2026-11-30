"""Check rest, a bounded external load, and unforced recovery on the independent FEM model."""
import json
import argparse
import hashlib
import time
from pathlib import Path
import mujoco
import numpy as np
from compile import load_scene, OUTPUT

ROOT = Path(__file__).resolve().parent
parser = argparse.ArgumentParser()
parser.add_argument('--duration', type=float, default=1.0)
parser.add_argument('--timestep', type=float)
parser.add_argument('--iterations', type=int)
parser.add_argument('--max-seconds', type=float, default=40)
parser.add_argument('--resume', action='store_true')
args = parser.parse_args()
if args.duration <= 0 or args.max_seconds <= 0 or args.timestep is not None and args.timestep <= 0:
    parser.error('Duration, timestep and command budget must be positive')
source, model = load_scene()
if args.timestep is not None:
    model.opt.timestep = args.timestep
if args.iterations is not None:
    model.opt.iterations = args.iterations
data = mujoco.MjData(model)
identity = {'modelHash': hashlib.sha256((OUTPUT / 'model.json').read_bytes()).hexdigest(),
            'sceneHash': hashlib.sha256((OUTPUT / 'tissue.xml').read_bytes()).hexdigest(),
            'verificationHash': hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
            'engine': mujoco.__version__, 'duration': args.duration, 'timestep': float(model.opt.timestep),
            'iterations': int(model.opt.iterations), 'tolerance': float(model.opt.tolerance)}
checkpoint = OUTPUT / 'free-response-checkpoint.npz'
state_spec = mujoco.mjtState.mjSTATE_INTEGRATION
prior_seconds = 0.0
prior = None
if args.resume:
    prior = json.loads((OUTPUT / 'free-response.json').read_text())
    if prior.get('identity') != identity or prior.get('status') != 'paused':
        raise RuntimeError('Only a paused run with identical model, scene, engine and verification settings can resume')
    saved = np.load(checkpoint)
    mujoco.mj_setState(model, data, saved['integration'], state_spec)
    prior_seconds = prior['seconds']
rest = np.asarray(source['solid']['points'])
elements = np.asarray([element['nodes'] for element in source['solid']['elements']])
body_ids = np.asarray([mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_BODY, f'node_{index}') for index in range(len(rest))])
loaded_ids = body_ids[source['solid']['collar']]
entrance = np.asarray(source['solid']['wallInner'][:source['grid']['sides']] + source['solid']['wallOuter'][:source['grid']['sides']])
tangent = np.asarray(source['entry']['tangent'])
reference = rest[elements]
reference_matrix = np.stack([reference[:, 1] - reference[:, 0], reference[:, 2] - reference[:, 0], reference[:, 3] - reference[:, 0]], axis=2)
reference_volume = np.linalg.det(reference_matrix)
inverse_reference = np.linalg.inv(reference_matrix)
limits = np.asarray([source['dimensions']['materials'][element['region']]['maximumStrain'] for element in source['solid']['elements']])
records, states = [], []
failure = None
peak = 0
minimum_volume = 1
maximum_penetration = 0
maximum_plane_error = 0
if prior:
    records, states = prior['records'], list(saved['points'])
    peak, minimum_volume = prior['peakDisplacement'], prior['minimumVolumeRatio']
    maximum_penetration, maximum_plane_error = prior['maximumPenetration'], prior['maximumEntrancePlaneError']
start = time.perf_counter()
dt = model.opt.timestep
steps = round(args.duration / dt)
paused = False
for step in range(round(data.time / dt), steps + 1):
    expected_time = step * dt
    # Refresh geometry for the accepted state without solving its next dynamics twice.
    mujoco.mj_kinematics(model, data)
    mujoco.mj_flex(model, data)
    mujoco.mj_collision(model, data)
    positions = data.xpos[body_ids].copy()
    tetra = positions[elements]
    matrix = np.stack([tetra[:, 1] - tetra[:, 0], tetra[:, 2] - tetra[:, 0], tetra[:, 3] - tetra[:, 0]], axis=2)
    volume = float(np.min(np.linalg.det(matrix) / reference_volume))
    displacement = float(np.max(np.linalg.norm(positions - rest, axis=1)))
    minimum_volume = min(minimum_volume, volume)
    peak = max(peak, displacement)
    penetration = max(0.0, max((-float(contact.dist) for contact in data.contact), default=0.0))
    maximum_penetration = max(maximum_penetration, penetration)
    plane_error = float(np.max(np.abs((positions[entrance] - rest[entrance]) @ tangent)))
    maximum_plane_error = max(maximum_plane_error, plane_error)
    principal = np.linalg.svd(matrix @ inverse_reference, compute_uv=False)
    strain_ratio = float(np.max(np.maximum(0, principal[:, 0] - 1) / limits))
    if not np.isfinite(data.qpos).all() or volume <= 0 or abs(data.time - expected_time) > 1e-7 or any(warning.number for warning in data.warning):
        failure = {'step': step, 'time': float(data.time), 'volume': volume, 'reason': 'invalid dynamics or engine reset/warning',
                   'warnings': [{'type': str(mujoco.mjtWarning(index)), 'number': int(warning.number), 'info': int(warning.lastinfo)}
                                for index, warning in enumerate(data.warning) if warning.number]}
        break
    if (step % max(1, round(.01 / dt)) == 0 or step == steps) and (not records or abs(records[-1]['time'] - data.time) > 1e-9):
        record = {'time': float(data.time), 'phase': 'rest' if data.time < 0.02 else 'load' if data.time < 0.12 else 'free recovery',
                  'maximumDisplacement': displacement, 'minimumVolumeRatio': volume, 'strainRatio': strain_ratio,
                  'penetration': penetration, 'entrancePlaneError': plane_error, 'contacts': data.ncon}
        records.append(record)
        states.append(positions)
        if step % max(1, round(.05 / dt)) == 0:
            print(json.dumps(record), flush=True)
    if strain_ratio > 1 + 1e-9 or penetration > source['dimensions']['acceptance']['maximumPenetration'] or plane_error > 2e-7:
        failure = {'step': step, 'time': float(data.time), 'reason': 'material or contact acceptance bound',
                   'strainRatio': strain_ratio, 'penetration': penetration, 'entrancePlaneError': plane_error}
        break
    if step == steps:
        break
    if time.perf_counter() - start >= args.max_seconds:
        paused = True
        break
    data.xfrc_applied[:] = 0
    if 0.02 <= expected_time < 0.12:
        data.xfrc_applied[loaded_ids, 1] = 0.1 / len(loaded_ids)
    mujoco.mj_step(model, data)
finished = not paused and failure is None and step == steps
result = {'model': source['id'], 'engine': mujoco.__version__, 'scope': 'Independent tissue force-and-release test; no prop insertion',
          'identity': identity, 'status': 'paused' if paused else 'failed' if failure else 'finished', 'simulatedTime': float(data.time),
          'modelHash': hashlib.sha256((OUTPUT / 'model.json').read_bytes()).hexdigest(),
          'sceneHash': hashlib.sha256((OUTPUT / 'tissue.xml').read_bytes()).hexdigest(),
          'solver': {'integrator': 'discrete', 'iterations': int(model.opt.iterations), 'tolerance': float(model.opt.tolerance)},
          'forceN': 0.1, 'peakDisplacement': peak, 'finalDisplacement': displacement, 'minimumVolumeRatio': minimum_volume,
          'maximumPenetration': maximum_penetration, 'seconds': prior_seconds + time.perf_counter() - start, 'failure': failure,
          'maximumEntrancePlaneError': maximum_plane_error,
          'duration': args.duration, 'timestep': dt, 'protocolCompleted': finished and args.duration >= 1.0,
          'passed': finished and args.duration >= 1.0 and peak > 1e-6 and displacement < source['dimensions']['acceptance']['recoveryDisplacement'],
          'fullLoadingAccepted': False, 'records': records}
(OUTPUT / 'free-response.json').write_text(json.dumps(result, indent=2))
history = OUTPUT / 'runs'
history.mkdir(exist_ok=True)
(history / f'free-response-{time.time_ns()}.json').write_text(json.dumps(result, indent=2))
np.savez_compressed(OUTPUT / 'free-response.npz', points=np.asarray(states), time=np.asarray([entry['time'] for entry in records]))
if paused:
    integration = np.empty(mujoco.mj_stateSize(model, state_spec))
    mujoco.mj_getState(model, data, integration, state_spec)
    np.savez_compressed(checkpoint, integration=integration, points=np.asarray(states))
print(json.dumps({key: value for key, value in result.items() if key != 'records'}), flush=True)
if not result['passed'] and not paused:
    raise SystemExit(1)
