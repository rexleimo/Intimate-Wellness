"""Locate invalid volume elements without advancing dynamics."""
import hashlib
import json
import mujoco
import numpy as np
from compile import OUTPUT

folder = OUTPUT / 'loading-original-S'
report = json.loads((folder / 'report.json').read_text())
if report['status'] != 'failed':
    raise RuntimeError('This inspection requires a failed original-S run')
source_bytes = (OUTPUT / 'model.json').read_bytes()
if hashlib.sha256(source_bytes).hexdigest() != report['identity']['model']:
    raise RuntimeError('Failure belongs to a different tissue model')
source = json.loads(source_bytes)
model = mujoco.MjModel.from_xml_path(str(folder / 'scene.xml'))
data = mujoco.MjData(model)
checkpoint = np.load(folder / 'checkpoint.npz')
mujoco.mj_setState(model, data, checkpoint['integration'], mujoco.mjtState.mjSTATE_INTEGRATION)
mujoco.mj_kinematics(model, data)
mujoco.mj_flex(model, data)
mujoco.mj_collision(model, data)
rest = np.asarray(source['solid']['points'])
ids = [mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_BODY, f'node_{i}') for i in range(len(rest))]
positions = data.xpos[ids]
np.testing.assert_allclose(positions, checkpoint['points'][-1], atol=1e-12, rtol=0)
cells = np.asarray([element['nodes'] for element in source['solid']['elements']])


def matrices(vertices):
    tet = vertices[cells]
    return np.stack([tet[:, side] - tet[:, 0] for side in [1, 2, 3]], axis=2)


reference, current = matrices(rest), matrices(positions)
volume = np.linalg.det(current) / np.linalg.det(reference)
stretch = np.linalg.svd(current @ np.linalg.inv(reference), compute_uv=False)
worst = []
for index in np.argsort(volume)[:10]:
    element = source['solid']['elements'][index]
    worst.append({'element': int(index), 'region': element['region'], 'nodes': element['nodes'],
                  'restCentroid': rest[cells[index]].mean(axis=0).tolist(),
                  'centroid': positions[cells[index]].mean(axis=0).tolist(),
                  'volumeRatio': float(volume[index]), 'principalStretches': stretch[index].tolist()})
result = {'engine': mujoco.__version__, 'time': float(data.time), 'identity': report['identity'],
          'checkpointHash': hashlib.sha256((folder / 'checkpoint.npz').read_bytes()).hexdigest(),
          'invertedElements': int(np.sum(volume <= 0)), 'worstElements': worst,
          'interpretation': 'Invalid tissue volume. Numerical failure, not an anatomical limit or physical stop.',
          'fullLoadingAccepted': False}
(folder / 'failure-analysis.json').write_text(json.dumps(result, indent=2))
print(json.dumps({'time': result['time'], 'invertedElements': result['invertedElements'],
                  'worstElement': worst[0], 'fullLoadingAccepted': False}), flush=True)
