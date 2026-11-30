"""Assess a full requested cycle before exposing its trajectory for playback."""
import argparse
import hashlib
import json
from pathlib import Path
import numpy as np
from trajectory_store import read_trajectory

ROOT = Path(__file__).parent


def reproductive_strain_utilization(folder, anatomy, frames):
    materials = anatomy['materials']
    body = anatomy['bodies'][0]
    limits = {name: materials[name]['strainLimit'] for name in set(body['regions'])}
    global_peak = max((frame['bodies']['reproductive']['maxStrain'] for frame in frames), default=0)
    if global_peak <= min(limits.values()):
        return global_peak / min(limits.values()), 'Conservative body-wide upper bound'
    # A vaginal strain exceeding the uterine limit does not imply a uterine
    # violation. Resolve the affected frames against their actual region IDs.
    rest, cells = np.asarray(body['points']), np.asarray(body['tetrahedra'])
    v = rest[cells]
    inverse = np.linalg.inv(np.stack([v[:, i]-v[:, 0] for i in [1, 2, 3]], axis=2))
    per_cell = np.asarray([limits[region] for region in body['regions']])
    trajectory = read_trajectory(folder)
    maximum = 0.
    for index, frame in enumerate(frames, 1):
        if frame['bodies']['reproductive']['maxStrain'] <= min(limits.values()):
            maximum = max(maximum, frame['bodies']['reproductive']['maxStrain']/min(limits.values()))
            continue
        points = trajectory[index, :len(rest)][cells]
        deformation = np.stack([points[:, i]-points[:, 0] for i in [1, 2, 3]], axis=2) @ inverse
        strain = np.abs(np.linalg.svd(deformation, compute_uv=False)-1).max(axis=1)
        maximum = max(maximum, float((strain/per_cell).max()))
    return maximum, 'Regional tetrahedral singular values from frozen trajectory'


def verify(label):
    folder = ROOT / 'output' / label
    report = json.loads((folder / 'report.json').read_text())
    frames = report['frames']
    anatomy = json.loads((folder / 'inputs/anatomy.json').read_text())
    phases = {frame['phase'] for frame in frames}
    current_inputs = all(hashlib.sha256((ROOT / filename.replace('\\', '/')).read_bytes()).hexdigest() == digest
                         for filename, digest in report['inputs'].items())
    tissue = [frame['bodies']['reproductive'] for frame in frames]
    peak = max((frame['maxDisplacementMM'] for frame in tissue), default=0)
    final = tissue[-1] if tissue else {}
    recovery = {}
    for name in ['reproductive', 'bladder', 'rectum']:
        samples = [frame['bodies'][name] for frame in frames]
        peak_body = max((sample['maxDisplacementMM'] for sample in samples), default=0)
        last = samples[-1] if samples else {}
        recovery[name] = {'peakMM': peak_body, 'finalMM': last.get('maxDisplacementMM'),
                          'finalSpeed': last.get('maxSpeed'),
                          'displacementAccepted': bool(last) and last['maxDisplacementMM'] <= max(.2, .1*peak_body),
                          'speedAccepted': bool(last) and last['maxSpeed'] <= .001}
    checks = {
        'requestedIntervalCompleted': report['accepted'] and bool(frames) and abs(frames[-1]['time'] - report['args']['duration']) < 1e-8,
        'monotonicPhysicalTime': all(b['time'] > a['time'] for a, b in zip([{'time': 0.}] + frames, frames)),
        'allFivePhases': phases == {'settle', 'load', 'hold', 'withdraw', 'recover'},
        'sameInputs': current_inputs and not report['inputDrift'],
        'nativeNoErrors': report.get('nativeStatusObserved', True) and not report['nativeStatus']['errors'],
        'absoluteGapCCD': report.get('verification', {}).get('minimumSeparationM', 0) >= 1e-8,
        'positiveTetrahedra': all(body['minJ'] > 0 for frame in frames for body in frame['bodies'].values()),
        'contactMovesTissue': peak > .1,
        'recoveryDisplacement': all(body['displacementAccepted'] for body in recovery.values()),
        'recoverySpeed': all(body['speedAccepted'] for body in recovery.values()),
    }
    strain_utilization, strain_method = reproductive_strain_utilization(folder, anatomy, frames)
    checks['declaredStrainLimits'] = strain_utilization <= 1 and all(
        frame['bodies'][name]['maxStrain'] <= anatomy['materials'][name]['strainLimit']
        for frame in frames for name in ['bladder', 'rectum'])
    result = {'label': label, 'playbackAccepted': all(checks.values()), 'checks': checks,
              'peakTissueDisplacementMM': peak, 'finalTissue': final,
              'recovery': recovery,
              'reproductiveStrainUtilization': strain_utilization, 'strainCheckMethod': strain_method,
              'handleTravelMM': report['args']['travel'] * 1000,
              'scope': 'Numerical demonstration with declared uncalibrated geometry/materials; not clinical or overall model acceptance'}
    (folder / 'cycle-check.json').write_text(json.dumps(result, indent=2))
    print(json.dumps(result))
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('label')
    result = verify(parser.parse_args().label)
    if not result['playbackAccepted']:
        raise SystemExit(1)
