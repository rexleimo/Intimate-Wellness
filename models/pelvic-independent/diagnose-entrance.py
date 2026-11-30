"""Replay an archived failure under specified settings; never counts as cycle evidence."""
import argparse
import hashlib
import json
import time
from pathlib import Path
import mujoco
import numpy as np
from compile import OUTPUT

parser = argparse.ArgumentParser()
parser.add_argument('folder', type=Path, help='Archived loading folder with scene and checkpoint')
parser.add_argument('--timestep', type=float, default=.001)
parser.add_argument('--exact', action='store_true')
args = parser.parse_args()
if not 0 < args.timestep <= .001:
    parser.error('Replay timestep must be in (0, 0.001]')
folder = args.folder
source = json.loads((OUTPUT / 'model.json').read_text())
state_file = folder / 'checkpoint.npz'
model = mujoco.MjModel.from_xml_path(str(folder / 'scene.xml'))
model.opt.timestep = args.timestep
if args.exact:
    model.opt.enableflags |= mujoco.mjtEnableBit.mjENBL_DIAGEXACT
data = mujoco.MjData(model)
mujoco.mj_setState(model, data, np.load(state_file)['integration'], mujoco.mjtState.mjSTATE_INTEGRATION)
rest = np.asarray(source['solid']['points'])
entrance = source['solid']['wallInner'][:source['grid']['sides']] + source['solid']['wallOuter'][:source['grid']['sides']]
ids = [mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_BODY, f'node_{i}') for i in range(len(rest))]
elements = np.asarray([element['nodes'] for element in source['solid']['elements']])
tetra = rest[elements]
reference_volume = np.linalg.det(np.stack([tetra[:, i] - tetra[:, 0] for i in [1, 2, 3]], axis=2))
drive = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_ACTUATOR, 'prop_drive')
peak_error = peak_penetration = 0.0
minimum_volume = 1.0
start = time.perf_counter()
for step in range(round(.03 / args.timestep)):
    # Reproduce the archived protocol, including its 8 mm overtravel request.
    u = (data.time - .02) / 2
    data.ctrl[drive] = .246 * u*u*(3 - 2*u)
    mujoco.mj_step(model, data)
    mujoco.mj_kinematics(model, data)
    mujoco.mj_flex(model, data)
    mujoco.mj_collision(model, data)
    positions = data.xpos[ids]
    error = float(np.max(np.abs((positions[entrance] - rest[entrance]) @ np.asarray(source['entry']['tangent']))))
    peak_error = max(peak_error, error)
    peak_penetration = max(peak_penetration, max((-float(c.dist) for c in data.contact), default=0.0))
    tetra = positions[elements]
    volume = np.linalg.det(np.stack([tetra[:, i] - tetra[:, 0] for i in [1, 2, 3]], axis=2))
    minimum_volume = min(minimum_volume, float(np.min(volume / reference_volume)))
    if any(w.number for w in data.warning) or minimum_volume <= 0:
        break
report = {'scope': 'Failure-state replay only; not a from-rest trajectory or accepted candidate',
          'engine': mujoco.__version__, 'sceneHash': hashlib.sha256((folder / 'scene.xml').read_bytes()).hexdigest(),
          'checkpointHash': hashlib.sha256(state_file.read_bytes()).hexdigest(),
          'timestep': args.timestep, 'diagexact': args.exact, 'steps': step + 1,
          'peakEntrancePlaneError': peak_error, 'finalEntrancePlaneError': error,
          'peakPenetration': peak_penetration, 'minimumVolumeRatio': minimum_volume,
          'seconds': time.perf_counter() - start, 'warnings': [int(w.number) for w in data.warning],
          'fullLoadingAccepted': False}
name = f'entrance-replay-{args.timestep:g}-{"exact" if args.exact else "approximate"}.json'
(folder / name).write_text(json.dumps(report, indent=2))
print(json.dumps(report), flush=True)
