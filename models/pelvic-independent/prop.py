"""Original catalogue surface carried by an inextensible articulated bending rod."""
import math
import xml.etree.ElementTree as ET
from pathlib import Path
import mujoco
import numpy as np
from compile import numbers
from prop_profile import read_profile

ROOT = Path(__file__).resolve().parent


def append_prop(root, source, profile, *, young=300000, force=10.0):
    """Keep original vertices/faces; skinning and collision use the same native flex.

    Rigid links preserve centreline lengths exactly. Ball-joint stiffness is EI/L;
    its isotropic torsion, lumped circular-section inertia, and base-only fixture
    are explicit prototype assumptions. They are not a calibrated prop model.
    """
    length = profile['length']
    count = 1 if profile['rigid'] else max(2, math.ceil(length / .008))
    spacing = length / count
    direction = np.asarray(source['entry']['tangent'])
    frame = np.column_stack([source['entry']['normal'], source['entry']['binormal'], direction])
    quat = np.empty(4)
    mujoco.mju_mat2Quat(quat, frame.reshape(-1))
    initial = -.018
    base = np.asarray(source['entry']['point']) + (initial - length) * direction
    world = root.find('worldbody')
    body = ET.SubElement(world, 'body', name='prop_0', pos=numbers(base), quat=numbers(quat))
    ET.SubElement(body, 'joint', name='prop_feed', type='slide', axis='0 0 1')
    heights = np.asarray([r['height'] for r in profile['rings']])
    radii = np.asarray([r['radius'] for r in profile['rings']])
    for index in range(count):
        if index:
            body = ET.SubElement(body, 'body', name=f'prop_{index}', pos=f'0 0 {spacing:.17g}')
            radius = float(np.interp(index * spacing, heights, radii))
            stiffness = young * math.pi * radius**4 / (4 * spacing)
            ET.SubElement(body, 'joint', name=f'prop_bend_{index}', type='ball', stiffness=str(stiffness))
        radius = float(np.interp((index + .5) * spacing, heights, radii))
        mass = 1000 * math.pi * radius**2 * spacing
        inertia = mass * (3 * radius**2 + spacing**2) / 12
        ET.SubElement(body, 'inertial', pos=f'0 0 {spacing / 2:.17g}', mass=str(mass),
                      diaginertia=numbers([inertia, inertia, mass * radius**2 / 2]))
    vertices = np.asarray(profile['positions']).reshape(-1, 3)
    owners = np.minimum(count - 1, np.floor(np.maximum(0, vertices[:, 2]) / spacing).astype(int))
    local = vertices.copy()
    local[:, 2] -= owners * spacing
    # MuJoCo requires positive radius for triangle flexes; 1 micrometre is recorded
    # as collision thickness. The original surface itself is never offset or scaled.
    surface = ET.SubElement(root.find('deformable'), 'flex', name='prop_surface', dim='2', radius='0.000001',
                            body=' '.join(f'prop_{index}' for index in owners), vertex=numbers(local),
                            element=' '.join(str(i) for i in profile['triangles']))
    ET.SubElement(surface, 'contact', selfcollide='bvh', friction='0.18 0.001 0.0001',
                  solref='0.0002 1', solimp='0.9999 0.9999 0.00001')
    ET.SubElement(root.find('actuator'), 'position', name='prop_drive', joint='prop_feed', kp='5000',
                  kv='10', forcelimited='true', forcerange=f'{-force} {force}')
    return {'family': profile['family'], 'size': profile['size'], 'length': length, 'initialAdvance': initial,
            'links': count, 'spacing': spacing, 'vertices': len(vertices), 'triangles': len(profile['triangles']) // 3,
            'geometryHash': profile['geometryHash'], 'young': young, 'maximumDriveForce': force,
            'driveStiffness': 5000, 'collisionThickness': 1e-6,
            'fixture': 'base position and orientation; external shaft can bend',
            'material': 'inextensible articulated rod with EI/L isotropic joint springs'}


def prop_reading(model, data, source, metadata):
    ids = [mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_BODY, f'prop_{i}') for i in range(metadata['links'])]
    centers = data.xpos[ids].copy()
    last_rotation = data.xmat[ids[-1]].reshape(3, 3)
    centers = np.vstack([centers, centers[-1] + last_rotation[:, 2] * metadata['spacing']])
    spans = np.linalg.norm(np.diff(centers, axis=0), axis=1)
    entry = np.asarray(source['entry']['point'])
    tangent = np.asarray(source['entry']['tangent'])
    signed = (centers - entry) @ tangent
    inside = 0.0
    for span, a, b in zip(spans, signed[:-1], signed[1:]):
        fraction = 1 if min(a, b) >= 0 else 0 if max(a, b) <= 0 else max(a, b) / abs(b - a)
        inside += span * fraction
    joint = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_JOINT, 'prop_feed')
    advance = metadata['initialAdvance'] + float(data.qpos[model.jnt_qposadr[joint]])
    actuator = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_ACTUATOR, 'prop_drive')
    return {'advance': advance, 'inside': inside, 'outside': metadata['length'] - inside,
            'rodStrain': float(np.max(np.abs(spans / metadata['spacing'] - 1))),
            'driveForce': float(data.actuator_force[actuator]), 'centers': centers}
