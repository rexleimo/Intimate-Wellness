"""Localize a retained material-limit stop without changing geometry or limits."""
import argparse
import hashlib
import json
from pathlib import Path
import numpy as np
from tissue import Tissue

parser = argparse.ArgumentParser()
parser.add_argument('--snapshot', type=Path, required=True)
args = parser.parse_args()
snapshot = args.snapshot.resolve()
folder = snapshot / 'output/loading-sofa-original-S'
report = json.loads((folder / 'report.json').read_text())
source_file = snapshot / 'output/model.json'
assert hashlib.sha256(source_file.read_bytes()).hexdigest() == report['identity']['model']
source = json.loads(source_file.read_text())
tissue = Tissue(source)
support_stiffness = tissue.support_stiffness(report['mechanics']['support']['totalTranslationalStiffness'])
sides = source['grid']['sides']
inner_ids = np.asarray(source['solid']['wallInner']).reshape(-1, sides)
outer_ids = np.asarray(source['solid']['wallOuter']).reshape(-1, sides)
rest_centers = tissue.rest[inner_ids].mean(axis=1)
rest_meridians = np.linalg.norm(np.diff(tissue.rest[inner_ids], axis=0), axis=2).sum(axis=0)
results = {}
for name in ['last-accepted-state.npz', 'rejected-state.npz']:
    path = folder / name
    state = np.load(path)
    points = state['points']
    deformation = tissue.matrices(points) @ tissue.inverse
    left, stretches, right = np.linalg.svd(deformation)
    ratio = np.maximum(stretches[:, 0] - 1, 0) / tissue.strain_limits
    volume_ratio = np.linalg.det(deformation)
    details = []
    for index in np.argsort(ratio)[-12:][::-1]:
        nodes = tissue.cells[index]
        rest = tissue.rest[nodes]
        current = points[nodes]
        wall_rows = []
        for node in nodes:
            for layer, wall in [('inner', source['solid']['wallInner']), ('outer', source['solid']['wallOuter'])]:
                if int(node) in wall:
                    wall_rows.append({'node': int(node), 'layer': layer,
                                      'row': wall.index(int(node)) // source['grid']['sides'],
                                      'side': wall.index(int(node)) % source['grid']['sides']})
        details.append({'element': int(index), 'region': str(tissue.regions[index]), 'nodes': nodes.tolist(),
                        'strainRatio': float(ratio[index]), 'principalStretches': stretches[index].tolist(),
                        'volumeRatio': float(volume_ratio[index]),
                        'restCentroid': rest.mean(axis=0).tolist(), 'loadedCentroid': current.mean(axis=0).tolist(),
                        'maximumStretchRestDirection': right[index, 0].tolist(),
                        'maximumStretchLoadedDirection': left[index, :, 0].tolist(),
                        'restMatrixCondition': float(np.linalg.cond(tissue.reference[index])),
                        'wallNodes': wall_rows})
    regions = {}
    for region in source['dimensions']['materials']:
        selected = tissue.regions == region
        ids = np.unique(tissue.cells[selected])
        regions[region] = {'maximumStrainRatio': float(ratio[selected].max()),
                           'maximumPrincipalStretch': float(stretches[selected, 0].max()),
                           'minimumVolumeRatio': float(volume_ratio[selected].min()),
                           'maximumDisplacement': float(np.linalg.norm(points[ids] - tissue.rest[ids], axis=1).max()),
                           'overLimitCells': int(np.sum(ratio[selected] > 1 + 1e-9))}
    displacement = points - tissue.rest
    forces = -support_stiffness[:, None] * displacement
    centers = points[inner_ids].mean(axis=1)
    meridians = np.linalg.norm(np.diff(points[inner_ids], axis=0), axis=2).sum(axis=0)
    layer_distance = np.linalg.norm(points[outer_ids] - points[inner_ids], axis=2)
    wall = {'scope': 'Matched material rows and inner/outer vertex pairs; not lumen capacity or normal wall thickness',
            'restRowCenters': rest_centers.tolist(), 'loadedRowCenters': centers.tolist(),
            'rowCenterDisplacements': np.linalg.norm(centers - rest_centers, axis=1).tolist(),
            'restMeridianLengths': rest_meridians.tolist(), 'loadedMeridianLengths': meridians.tolist(),
            'meridianLengthRatios': (meridians / rest_meridians).tolist(),
            'minimumPairedLayerDistance': float(layer_distance.min()),
            'minimumPairedLayerDistancePerRow': layer_distance.min(axis=1).tolist()}
    support = {'scope': 'Analytic force of declared rest-volume springs; excludes contact, entrance reaction, inertia and damping',
               'totalStiffnessPerAxis': float(support_stiffness.sum()),
               'netForce': forces.sum(axis=0).tolist(),
               'sumForceMagnitudes': float(np.linalg.norm(forces, axis=1).sum()),
               'storedEnergy': float(.5 * np.sum(support_stiffness * np.sum(displacement**2, axis=1)))}
    expected = report['lastAcceptedState'] if name == 'last-accepted-state.npz' else report['failure']['attemptedMeasuredState']
    for key, value in tissue.measure(points).items():
        if not np.isclose(value, expected[key], rtol=1e-10, atol=1e-12):
            raise ValueError(f'{name}: retained geometry disagrees with report metric {key}')
    results[name] = {'time': float(state['time']), 'stateHash': hashlib.sha256(path.read_bytes()).hexdigest(),
                     'regions': regions, 'largestStrainCells': details, 'wall': wall, 'support': support,
                     'nearLimitCells': {str(threshold): int(np.sum(ratio >= threshold)) for threshold in [.8, .9, .95, .99]}}
events = [json.loads(line) for line in (folder / 'native-resource-events.jsonl').read_text().splitlines()]
progress = [event for event in events if event['stage'] == 'accepted progress']
result = {'scope': 'Retained material-limit localization; uncalibrated model, not anatomical capacity',
          'grid': source['grid'], 'states': results,
          'resourceSummary': {'maximumPrivateBytes': max(event['privateBytes'] for event in events),
                              'minimumAvailableCommitBytes': min(event['availableCommitBytes'] for event in events),
                              'initial': events[0], 'final': events[-1], 'progress': progress},
          'reportHash': hashlib.sha256((folder / 'report.json').read_bytes()).hexdigest(),
          'diagnosticHash': hashlib.sha256(Path(__file__).read_bytes()).hexdigest(), 'fullLoadingAccepted': False}
(folder / 'strain-limit-localization.json').write_text(json.dumps(result, indent=2))
print(json.dumps({'grid': result['grid'], 'regions': {name: value['regions'] for name, value in results.items()},
                  'worst': results['rejected-state.npz']['largestStrainCells'][0],
                  'maximumPrivateBytes': result['resourceSummary']['maximumPrivateBytes'],
                  'minimumAvailableCommitBytes': result['resourceSummary']['minimumAvailableCommitBytes']}))
accepted = results['last-accepted-state.npz']
print(json.dumps({'acceptedWall': {key: value for key, value in accepted['wall'].items()
                                   if key not in ['restRowCenters', 'loadedRowCenters']},
                  'acceptedSupport': accepted['support'], 'nearLimitCells': accepted['nearLimitCells'],
                  'sceneCounts': [event.get('sceneCounts') for event in progress]}))
