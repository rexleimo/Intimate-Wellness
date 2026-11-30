"""Recover an interrupted evidence report from verified frozen inputs and committed records."""
import argparse
import hashlib
import json
from pathlib import Path
import numpy as np
from trajectory_store import read_trajectory

ROOT = Path(__file__).parent


def recover(root, label, parent_label, arguments, reason='server-restart'):
    folder, parent = root/'output'/label, root/'output'/parent_label
    destination = folder/'report.json'
    if destination.exists():
        raise FileExistsError('Existing evidence report must not be overwritten')
    previous = json.loads((parent/'report.json').read_text())
    if arguments['label'] != label or arguments['resume'] != parent_label:
        raise ValueError('Arguments do not identify this interrupted run and its parent')
    for name in ['dt', 'travel', 'stiffness', 'rest', 'contact_distance', 'contact_resistance', 'native_cfl']:
        if arguments[name] != previous['args'][name]:
            raise ValueError(f'Interrupted run cannot change parent {name}')
    for filename, expected in previous['inputs'].items():
        path = Path(filename.replace('\\', '/'))
        frozen = folder/'inputs'/path.name
        if hashlib.sha256(frozen.read_bytes()).hexdigest() != expected:
            raise ValueError(f'Frozen input mismatch: {filename}')
        if hashlib.sha256((root/path).read_bytes()).hexdigest() != expected:
            raise ValueError(f'Current input mismatch: {filename}')
    manifest = json.loads((folder/'trajectory.json').read_text())
    positions = read_trajectory(folder)
    records = [json.loads(line) for line in (folder/'frames.ndjson').read_text().splitlines()]
    checkpoint = manifest['checkpoint']
    if len(records) != len(positions) or len(records) < 2 or records[-1]['checkpoint'] != checkpoint:
        raise ValueError('Committed trajectory, journal and checkpoint disagree')
    if [record['index'] for record in records] != list(range(len(records))):
        raise ValueError('Journal frame indices are incomplete')
    frames = [record['frame'] for record in records[1:]]
    times = [0.]+[frame['time'] for frame in frames]
    if any(b <= a for a, b in zip(times, times[1:])) or times[-1] != checkpoint['time']:
        raise ValueError('Committed physical times disagree')
    if arguments['duration'] <= checkpoint['time']:
        raise ValueError('Interrupted run duration must extend beyond its checkpoint')
    if not np.isfinite(positions[-1]).all():
        raise ValueError('Non-finite committed coordinates')
    native_frame = checkpoint['nativeFrame']
    dump = folder/'engine/dump'
    header = dump/'common/sim_engine.cpp'/f'state.{native_frame}.json'
    if json.loads(header.read_text())['frame'] != native_frame:
        raise ValueError('Native frame header mismatch')
    files = [path for path in dump.rglob('*') if path.is_file() and
             (path.name.endswith(f'.{native_frame}') or path.name.endswith(f'.{native_frame}.json'))]
    names = {path.name for path in files}
    if any(f'{name}.{native_frame}' not in names for name in ['positions', 'q', 'q_prev', 'q_v']):
        raise ValueError('Required native FEM checkpoint files are missing')
    if any(path.stat().st_size == 0 for path in files):
        raise ValueError('Empty native checkpoint file')
    rejections = []
    observed_elapsed = None
    log = root/'output'/f'{label}.log'
    for line in log.read_text(encoding='utf-8', errors='replace').splitlines():
        try:
            record = json.loads(line)
        except json.JSONDecodeError:
            continue
        if 'retryAt' in record:
            rejections.append({'startTime': record['retryAt'], 'attemptDt': record['newDt']*2,
                               'reason': 'Independent continuous surface check', 'source': 'interrupted run console'})
        if 'elapsed' in record:
            observed_elapsed = record['elapsed']
    report = {'inputs': previous['inputs'], 'args': arguments, 'config': previous['config'],
              'accepted': False, 'frames': frames, 'inputDrift': [], 'interrupted': True,
              'error': f'Process interrupted: {reason}; final native status unavailable',
              'nativeStatusObserved': False, 'nativeStatus': {'errors': [], 'warnings': [], 'infos': []},
              'verification': previous['verification'], 'adaptiveRejections': rejections,
              'contactActivationByBodyM': previous['contactActivationByBodyM'],
              'trajectory': {'format': 'raw-full-f64', 'manifest': 'trajectory.json', 'frames': len(records)},
              'recoveryEvidence': {'parent': parent_label, 'checkpoint': checkpoint, 'nativeFiles': len(files),
                                   'logSHA256': hashlib.sha256(log.read_bytes()).hexdigest(),
                                   'observedElapsedSecondsLowerBound': observed_elapsed,
                                   'nativeCoordinatesRequireRestoreVerification': True},
              'scope': 'Interrupted evidence only; neither a completed interval nor playback acceptance'}
    with destination.open('x', encoding='utf-8') as file:
        json.dump(report, file, indent=2)
    print(json.dumps({'label': label, 'interrupted': True, 'frames': len(records), 'checkpoint': checkpoint}))
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('label')
    parser.add_argument('--parent', required=True)
    parser.add_argument('--arguments', type=Path, required=True)
    args = parser.parse_args()
    recover(ROOT, args.label, args.parent, json.loads(args.arguments.read_text()))
