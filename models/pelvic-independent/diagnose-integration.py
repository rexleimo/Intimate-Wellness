"""Controlled short experiments; diagnostic variants are never acceptance evidence."""
import json
import time
import xml.etree.ElementTree as ET
from pathlib import Path
import mujoco
import numpy as np

ROOT = Path(__file__).resolve().parent
if not mujoco.__version__.startswith('3.9.'):
    raise RuntimeError('This historical experiment requires the preserved MuJoCo 3.9 environment')
source = json.loads((ROOT / 'output/model.json').read_text())
rest = np.asarray(source['solid']['points'])
elements = np.asarray([element['nodes'] for element in source['solid']['elements']])


def determinants(points):
    tet = points[elements]
    return np.linalg.det(np.stack([tet[:, 1] - tet[:, 0], tet[:, 2] - tet[:, 0], tet[:, 3] - tet[:, 0]], axis=2))


reference = determinants(rest)
results = []
scene = ET.parse(ROOT / 'output/tissue.xml')
scene.find('option').set('integrator', 'implicitfast')
actuators = scene.find('actuator')
if actuators is not None:
    scene.getroot().remove(actuators)
for body in scene.findall('./worldbody/body'):
    mass = float(body.find('inertial').get('mass'))
    for joint in body.findall('joint'):
        joint.set('damping', str(mass * 22.2222))
for contact in scene.findall('./deformable/flex/contact'):
    contact.set('internal', 'true')
diagnostic_xml = ET.tostring(scene.getroot(), encoding='unicode')
for integrator, dt, damping in [('implicitfast', 1e-4, .01), ('implicit', 1e-4, .01),
                                ('implicitfast', 1e-4, 0), ('implicitfast', 1e-5, 0),
                                ('implicitfast', 1e-6, .01)]:
    model = mujoco.MjModel.from_xml_string(diagnostic_xml)
    model.opt.timestep = dt
    model.opt.integrator = {'implicitfast': mujoco.mjtIntegrator.mjINT_IMPLICITFAST,
                            'implicit': mujoco.mjtIntegrator.mjINT_IMPLICIT}[integrator]
    model.flex_damping[:] = damping
    data = mujoco.MjData(model)
    ids = np.asarray([mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_BODY, f'node_{i}') for i in range(len(rest))])
    data.xfrc_applied[ids[source['solid']['collar']], 1] = .1 / len(source['solid']['collar'])
    start = time.perf_counter()
    frames = []
    for step in range(round(.001 / dt)):
        mujoco.mj_step(model, data)
        mujoco.mj_forward(model, data)
        positions = data.xpos[ids]
        volume = float(np.min(determinants(positions) / reference))
        displacement = float(np.max(np.linalg.norm(positions - rest, axis=1)))
        frame = {'step': step + 1, 'time': float(data.time), 'minimumVolumeRatio': volume,
                 'maximumDisplacement': displacement, 'maximumForce': float(np.max(np.abs(data.qfrc_passive))),
                 'contacts': data.ncon, 'warnings': [int(warning.number) for warning in data.warning]}
        frames.append(frame)
        if volume < .5 or displacement > .001 or any(frame['warnings']):
            break
    result = {'integrator': integrator, 'timestep': dt, 'damping': damping, 'seconds': time.perf_counter() - start,
              'finished': step + 1 == round(.001 / dt), 'final': frames[-1], 'firstFrames': frames[:4]}
    results.append(result)
    print(json.dumps(result), flush=True)
    (ROOT / 'output/integration-diagnosis.json').write_text(json.dumps(results, indent=2))
