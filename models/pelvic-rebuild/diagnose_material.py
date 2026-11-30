"""Locate collapse and strain violations in the actual committed deformation."""
import argparse
import hashlib
import json
from pathlib import Path
import numpy as np
from trajectory_store import read_trajectory

ROOT = Path(__file__).parent


def diagnose(label, handle_target_mm=None, rejected=False):
    if rejected and handle_target_mm is not None:
        raise ValueError('Rejected-state diagnosis cannot select a committed handle target')
    folder = ROOT/'output'/label
    report = json.loads((folder/'report.json').read_text())
    anatomy = json.loads((folder/'inputs/anatomy.json').read_text())
    prop = json.loads((folder/'inputs/prop-original-S.json').read_text())
    trajectory = read_trajectory(folder)
    frame_index = len(report['frames'])
    if handle_target_mm is not None:
        loading = [(index, frame) for index, frame in enumerate(report['frames'], 1) if frame['phase'] == 'load']
        targets = [frame['handleTargetMM'] for _, frame in loading]
        if not np.isfinite(handle_target_mm) or not targets or not min(targets) <= handle_target_mm <= max(targets):
            raise ValueError('Requested handle target is outside the committed loading interval')
        frame_index, _ = min(loading, key=lambda item: abs(item[1]['handleTargetMM']-handle_target_mm))
    frame = report['frames'][frame_index-1]
    rejected_positions = np.load(folder/'rejected.npy') if rejected else None
    proposed_time = None
    stats_path = folder/'native-frame-stats.ndjson'
    if rejected and stats_path.exists():
        with stats_path.open() as stream:
            last = next(reversed(stream.read().splitlines()))
        attempt = json.loads(last)
        proposed_time = attempt['startTime']+attempt['attemptDt']
    result = {'label': label, 'frame': frame_index, 'time': frame['time'], 'intervalAccepted': report['accepted'],
              'requestedHandleTargetMM': handle_target_mm, 'handleTargetMM': frame['handleTargetMM'],
              'frozenAnatomySHA256': hashlib.sha256((folder/'inputs/anatomy.json').read_bytes()).hexdigest(),
              'bodies': [], 'scope': 'Local element and regional volume diagnostics, not anatomical or motion acceptance'}
    if rejected:
        result.update({'stateKind': 'rejected', 'frame': None, 'time': proposed_time,
                       'lastCommittedTime': frame['time'], 'handleTargetMM': None})
    offset = 0
    for body in anatomy['bodies']+[prop]:
        count = len(body['points'])
        rest = np.asarray(body['points'])
        current = (rejected_positions[offset:offset+count] if rejected
                   else trajectory[frame_index, offset:offset+count])
        offset += count
        cells = np.asarray(body['tetrahedra'])
        before, after = rest[cells], current[cells]
        dm = np.stack([before[:, i]-before[:, 0] for i in [1, 2, 3]], axis=2)
        ds = np.stack([after[:, i]-after[:, 0] for i in [1, 2, 3]], axis=2)
        volume = np.linalg.det(dm)/6
        deformation = ds @ np.linalg.inv(dm)
        jacobian = np.linalg.det(deformation)
        stretches = np.linalg.svd(deformation, compute_uv=False)
        strain = np.abs(stretches-1).max(axis=1)
        regions = np.asarray(body.get('regions', [body['name']]*len(cells)))
        entry = {'name': body['name'], 'regions': {}}
        for name in sorted(set(regions)):
            selected = np.flatnonzero(regions == name)
            worst = int(selected[np.argmin(jacobian[selected])])
            max_strain_cell = int(selected[np.argmax(strain[selected])])
            local = before[worst]
            edge2 = sum(np.sum((local[a]-local[b])**2) for a, b in [(0, 1), (0, 2), (0, 3), (1, 2), (1, 3), (2, 3)])
            limit = anatomy['materials'].get(name, {}).get('strainLimit')
            compressed = selected[jacobian[selected] < .5]
            entry['regions'][name] = {
                'regionalVolumeRatio': float(np.dot(jacobian[selected], volume[selected])/volume[selected].sum()),
                'minimumCellVolumeRatio': float(jacobian[worst]), 'maxStrain': float(strain[selected].max()),
                'declaredStrainLimit': limit, 'declaredLimitUtilization': float(strain[selected].max()/limit) if limit else None,
                'cellsBelowHalfVolume': len(compressed),
                'restVolumeFractionBelowHalf': float(volume[compressed].sum()/volume[selected].sum()),
                'worstCell': worst, 'worstRestCenterMM': (local.mean(axis=0)*1000).tolist(),
                'worstCurrentCenterMM': (after[worst].mean(axis=0)*1000).tolist(),
                'worstRestVolumeMM3': float(volume[worst]*1e9),
                'worstRestMeanRatio': float(12*(3*volume[worst])**(2/3)/edge2),
                'worstStretches': stretches[worst].tolist(),
                'maxStrainCell': max_strain_cell,
                'maxStrainRestCenterMM': (before[max_strain_cell].mean(axis=0)*1000).tolist(),
                'maxStrainCurrentCenterMM': (after[max_strain_cell].mean(axis=0)*1000).tolist(),
                'maxStrainStretches': stretches[max_strain_cell].tolist()}
        result['bodies'].append(entry)
    suffix = f'-at-handle{handle_target_mm:.3f}mm' if handle_target_mm is not None else ''
    if rejected:
        suffix = '-rejected'
    (folder/f'material-diagnostic{suffix}.json').write_text(json.dumps(result, indent=2))
    print(json.dumps(result))
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('label')
    selection = parser.add_mutually_exclusive_group()
    selection.add_argument('--at-handle', type=float)
    selection.add_argument('--rejected', action='store_true')
    args = parser.parse_args()
    diagnose(args.label, args.at_handle, args.rejected)
