"""Compile the independent volume into a native MuJoCo model with regional FEM materials."""
import json
import shutil
import os
import xml.etree.ElementTree as ET
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parent
OUTPUT = Path(os.environ.get('PELVIC_MODEL_OUTPUT', ROOT / 'output'))


def numbers(values):
    return ' '.join(format(float(value), '.17g') for value in np.asarray(values).flat)


def build_scene():
    source = json.loads((OUTPUT / 'model.json').read_text())
    points = np.asarray(source['solid']['points'])
    elements = source['solid']['elements']
    materials = source['dimensions']['materials']
    masses = np.zeros(len(points))
    for element in elements:
        nodes = element['nodes']
        a, b, c, d = points[nodes]
        volume = np.linalg.det(np.stack([b - a, c - a, d - a])) / 6
        masses[nodes] += materials[element['region']]['density'] * volume / 4
    root = ET.Element('mujoco', model=source['id'])
    ET.SubElement(root, 'compiler', angle='radian')
    option = ET.SubElement(root, 'option', timestep='0.001', gravity='0 0 0', integrator='discrete',
                           solver='Newton', jacobian='sparse', cone='elliptic', tolerance='1e-10', iterations='2000')
    # Native rest inverse-weight estimates produced excessive planar-constraint
    # compliance on impact. Use the engine's current-metric diagonal calculation.
    ET.SubElement(option, 'flag', diagexact='enable')
    ET.SubElement(root, 'size', memory='256M')
    world = ET.SubElement(root, 'worldbody')
    supports = []
    sides = source['grid']['sides']
    entrance = set(source['solid']['wallInner'][:sides] + source['solid']['wallOuter'][:sides])
    tangent = np.asarray(source['entry']['tangent'])
    for index, (point, mass) in enumerate(zip(points, masses)):
        body = ET.SubElement(world, 'body', name=f'node_{index}', pos=numbers(point))
        ET.SubElement(body, 'inertial', pos='0 0 0', mass=str(mass), diaginertia=numbers([mass * 1e-6] * 3))
        # Native flex stiffness assembly needs complete Cartesian slider triples.
        # A two-slider entrance leaves its stiff rows in the matrix-free fallback.
        for axis, direction in enumerate(np.eye(3)):
            ET.SubElement(body, 'joint', name=f'node_{index}_{axis}', type='slide', axis=numbers(direction),
                          stiffness=str(50 / len(points)))
            supports.append((f'node_{index}_{axis}', mass * 22.2222))
    tendons = ET.SubElement(root, 'tendon')
    equality = ET.SubElement(root, 'equality')
    for index in sorted(entrance):
        name = f'entrance_plane_{index}'
        tendon = ET.SubElement(tendons, 'fixed', name=name)
        for axis, coefficient in enumerate(tangent):
            if coefficient:
                ET.SubElement(tendon, 'joint', joint=f'node_{index}_{axis}', coef=str(coefficient))
        ET.SubElement(equality, 'tendon', tendon1=name, polycoef='0 0 0 0 0',
                      solref='0.0002 1', solimp='0.9999 0.9999 0.00001')
    deformable = ET.SubElement(root, 'deformable')
    for region, properties in materials.items():
        selected = [element['nodes'] for element in elements if element['region'] == region]
        nodes = sorted(set(node for element in selected for node in element))
        local = {node: index for index, node in enumerate(nodes)}
        flex = ET.SubElement(deformable, 'flex', name=region, dim='3', radius='0',
                             body=' '.join(f'node_{node}' for node in nodes),
                             element=' '.join(str(local[node]) for element in selected for node in element))
        ET.SubElement(flex, 'elasticity', young=str(properties['young']), poisson=str(properties['poisson']), damping='0.01')
        ET.SubElement(flex, 'contact', selfcollide='auto', activelayers='2',
                      friction='0.18 0.001 0.0001', solref='0.0002 1', solimp='0.9999 0.9999 0.00001', margin='0')
    actuator = ET.SubElement(root, 'actuator')
    for joint, damping in supports:
        ET.SubElement(actuator, 'general', name=f'{joint}_support_drag', joint=joint,
                      gainprm='0', damping=str(damping))
    output = OUTPUT / 'tissue.xml'
    ET.indent(root)
    ET.ElementTree(root).write(output, encoding='utf-8', xml_declaration=True)
    return source, output


def load_scene():
    """Read the selected independent model with native regional material definitions."""
    import mujoco
    source = json.loads((OUTPUT / 'model.json').read_text())
    model = mujoco.MjModel.from_xml_path(str(OUTPUT / 'tissue.xml'))
    return source, model


if __name__ == '__main__':
    import mujoco
    prior = OUTPUT / 'compiled.json'
    if prior.exists() and json.loads(prior.read_text())['engine'].startswith('3.'):
        archive = OUTPUT / 'mujoco-3.9'
        archive.mkdir(exist_ok=True)
        for name in ['compiled.json', 'tissue.xml', 'free-response.json', 'free-response.npz', 'integration-diagnosis.json']:
            if (OUTPUT / name).exists() and not (archive / name).exists():
                shutil.copy2(OUTPUT / name, archive / name)
    source, output = build_scene()
    source, model = load_scene()
    data = mujoco.MjData(model)
    mujoco.mj_forward(model, data)
    if data.nefmdof != len(source['solid']['points']):
        raise RuntimeError('Tissue stiffness is not fully assembled; check Cartesian node degrees of freedom')
    result = {'model': source['id'], 'engine': mujoco.__version__, 'nodes': len(source['solid']['points']),
              'dofs': model.nv, 'assembledTissueNodes': int(data.nefmdof), 'entranceConstraints': model.neq,
              'flexes': model.nflex, 'elements': model.nflexelem, 'initialContacts': data.ncon,
              'maximumInitialForce': float(np.max(np.abs(data.qfrc_passive))), 'fullLoadingAccepted': False}
    (OUTPUT / 'compiled.json').write_text(json.dumps(result, indent=2))
    print(json.dumps(result))
