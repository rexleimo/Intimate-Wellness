"""Capture real native FEBio states with browser-local response overrides."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess

import numpy as np
from anatomical_references import sagittal_supports
from display_geometry import DisplayGeometry
from febio_material_probe import read_records
from febio_mesh_probe import DEFAULT_MESH
from febio_runtime import ROOT


def prepare(label):
    run = ROOT/label
    report = json.loads((run/'report.json').read_text())
    anatomy_bytes = DEFAULT_MESH.read_bytes()
    prop_bytes = (DEFAULT_MESH.parent/'prop-original-S.json').read_bytes()
    if (hashlib.sha256(anatomy_bytes).hexdigest() != report['anatomySHA256']
            or hashlib.sha256(prop_bytes).hexdigest() != report['propSHA256']):
        raise ValueError('Native diagnostic inputs differ from recorded hashes')
    anatomy, prop = json.loads(anatomy_bytes), json.loads(prop_bytes)
    bodies = [*anatomy['bodies'], prop]
    rest = np.concatenate([body['points'] for body in bodies])
    records = read_records(run/'nodes.txt')
    last_time = max(records)
    rows = records[last_time]
    if [row[0] for row in rows] != list(range(1, len(rest)+1)):
        raise ValueError('Native diagnostic has missing/reordered nodes')
    final = rest+np.array([row[1:4] for row in rows])*.001
    display = DisplayGeometry(bodies, anatomy=anatomy)
    destination = run/'diagnostic-native'
    destination.mkdir(exist_ok=False)
    phases = ['rest', 'last']
    for phase, positions in [('rest', rest), ('last', final)]:
        data = {'bodies': display.bodies, 'sectionBodies': display.parts, 'frontBodies': display.front_parts,
                'frameCount': 1, 'vertexCount': display.vertex_count, 'status': 'diagnostic',
                'defaultView': 'insertion', 'defaultNeighbors': True, 'revision': anatomy['revision'],
                'references': [], 'folds': [], 'supports': sagittal_supports(), 'times': [0.],
                'diagnostic': {'label': label, 'phase': phase, 'time': 0. if phase == 'rest' else last_time,
                               'nativeIntervalPassed': report['passed'], 'modelAndMotionAccepted': False,
                               'scope': report['scope']}}
        np.asarray(display.positions(positions), dtype='<f4').tofile(destination/f'{phase}.bin')
        (destination/f'{phase}.json').write_text(json.dumps(data, separators=(',', ':')))
    (destination/'phases.json').write_text(json.dumps(phases))
    # Reuse existing capture flow; overrides affect only these browser pages.
    subprocess.run(['py', '-3.12', str(Path(__file__).parent/'inspect_motion.py'),
                    f'febio-material-capability/{label}', '--capture', '--snapshot', 'diagnostic-native'], check=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('label')
    prepare(parser.parse_args().label)
