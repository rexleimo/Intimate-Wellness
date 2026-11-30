"""Quantify completed backend/support/resolution comparisons without declaring convergence."""
import hashlib
import argparse
import json
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / 'output'


def load(relative):
    path = OUTPUT / relative
    report = json.loads(path.read_text())
    if not report['passed'] or not report['protocolCompleted']:
        raise ValueError(f'Comparison requires a completed passing response: {relative}')
    model_hash = hashlib.sha256((path.parent / 'model.json').read_bytes()).hexdigest()
    if report['modelHash'] != model_hash:
        raise ValueError(f'Response/model mismatch: {relative}')
    trajectory_path = path.with_suffix('.npz')
    trajectory = np.load(trajectory_path)
    if report.get('trajectoryHash') and report['trajectoryHash'] != hashlib.sha256(trajectory_path.read_bytes()).hexdigest():
        raise ValueError(f'Response/trajectory mismatch: {relative}')
    return report, trajectory


def difference(left, right):
    return {'peakDifference': left['peakDisplacement'] - right['peakDisplacement'],
            'relativePeakDifference': (left['peakDisplacement'] - right['peakDisplacement']) / right['peakDisplacement']}


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--matrix-only-baseline', action='store_true')
    args = parser.parse_args()
    prefix = 'sofa' if args.matrix_only_baseline else 'sofa-damped'
    paths = {'fine': f'{prefix}-volume-response.json', 'coarse': f'coarse/{prefix}-volume-response.json',
             'halfstep': f'{prefix}-volume-halfstep.json', 'uniform': f'{prefix}-uniform-response.json',
             'mujoco': 'free-response.json'}
    data = {name: load(path) for name, path in paths.items()}
    reports = {name: value[0] for name, value in data.items()}
    fine = reports['fine']
    for name in ['coarse', 'halfstep', 'uniform']:
        if reports[name]['codeHashes'] != fine['codeHashes'] or reports[name]['mechanics'] != fine['mechanics']:
            raise ValueError('SOFA comparisons must use identical code and declared mechanics')
    samples = [data[name][1] for name in ['fine', 'halfstep']]
    if not np.allclose(samples[0]['time'], samples[1]['time'], atol=1e-10):
        raise ValueError('Time-step comparison requires matching sample times')
    nodal_difference = np.linalg.norm(samples[0]['points'] - samples[1]['points'], axis=2)
    result = {
        'scope': 'Force/release only, uncalibrated prototype',
        'inputs': {name: {'path': path, 'sha256': hashlib.sha256((OUTPUT / path).read_bytes()).hexdigest()} for name, path in paths.items()},
        'results': {name: {key: value[key] for key in ['peakDisplacement', 'finalDisplacement', 'minimumVolumeRatio', 'seconds']} for name, value in reports.items()},
        'coarseVersusFineVolumeSupport': difference(reports['coarse'], fine),
        'halfstepVersusFine': {**difference(reports['halfstep'], fine), 'maximumRecordedNodalDifference': float(nodal_difference.max())},
        'uniformVersusVolumeSupport': difference(reports['uniform'], fine),
        'sofaUniformVersusMujocoUniform': difference(reports['uniform'], reports['mujoco']),
        'convergenceEstablished': False, 'fullLoadingAccepted': False,
        'limits': ['Two mesh levels and two time steps quantify sensitivity but do not establish asymptotic convergence.',
                   'Coarse and fine polygonal domains have different volume; both approximate the same authored dimensions.',
                   'Backend comparison includes differences in integration, damping implementation and entrance constraint treatment.',
                   'No tissue self-contact or prop contact occurred during these force-release runs.'],
    }
    name = 'response-comparison.json' if args.matrix_only_baseline else 'damped-response-comparison.json'
    (OUTPUT / name).write_text(json.dumps(result, indent=2))
    print(json.dumps(result, indent=2))
