"""Measure entry drift and actual prop motion separately from a requested handle shift."""
import argparse
import json
from pathlib import Path
import numpy as np
from run_snapshot import diagnostic_snapshot
from display_geometry import material_section

ROOT = Path(__file__).parent


def boundary_loops(faces):
    edges, count = np.unique(np.sort(np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]]), axis=1),
                             axis=0, return_counts=True)
    edges = edges[count == 1]
    neighbors = {}
    for a, b in edges:
        neighbors.setdefault(int(a), []).append(int(b))
        neighbors.setdefault(int(b), []).append(int(a))
    if any(len(items) != 2 for items in neighbors.values()):
        raise ValueError('Entry boundary is open or branched')
    remaining, loops = set(neighbors), []
    while remaining:
        start = min(remaining)
        loop, previous, current = [], None, start
        while current in remaining:
            remaining.remove(current)
            loop.append(current)
            following = next(node for node in neighbors[current] if node != previous)
            previous, current = current, following
        if current != start:
            raise ValueError('Entry boundary did not close')
        loops.append(np.asarray(loop))
    return loops


def projected_area(points):
    return float(np.linalg.norm(np.cross(points, np.roll(points, -1, axis=0)).sum(axis=0))/2)


def local_motion(body, current):
    rest = np.asarray(body['points'])
    shift = current-rest
    cells = np.asarray(body['tetrahedra'])
    result = {}
    for region in sorted(set(body['regions'])):
        indices = np.unique(cells[np.asarray(body['regions']) == region])
        before, after = rest[indices], current[indices]
        centroid_shift = after.mean(axis=0)-before.mean(axis=0)
        u, _, vt = np.linalg.svd((before-before.mean(axis=0)).T @ (after-after.mean(axis=0)))
        rotation = u @ vt
        if np.linalg.det(rotation) < 0:
            u[:, -1] *= -1
            rotation = u @ vt
        fit = (before-before.mean(axis=0)) @ rotation+after.mean(axis=0)
        result[region] = {'centroidShiftMM': (centroid_shift*1000).tolist(),
                          'maxNodeShiftMM': float(np.linalg.norm(shift[indices], axis=1).max()*1000),
                          'rmsDeformationAfterRigidFitMM': float(np.sqrt(np.mean(np.sum((after-fit)**2, axis=1)))*1000)}
    return result


def lumen_sections(body, anatomy, current):
    rest = np.asarray(body['points'])
    result = []
    profile = np.asarray(anatomy['vaginalLumenMM'])
    for height in [15., 30., 40., 55.]:
        parts = material_section(body, distances=rest[:, 2]-height*.001)
        cap = next(part for part in parts if part['kind'] == 'cut')
        points = np.asarray(cap['points']).reshape(-1, 3)
        loops = boundary_loops(np.asarray(cap['faces']).reshape(-1, 3))
        outer = max(loops, key=lambda loop: projected_area(points[loop]))
        center = np.array([0, np.interp(height, profile[:, 0], profile[:, 1])*.001, height*.001])
        inner = min([loop for loop in loops if loop is not outer],
                    key=lambda loop: np.linalg.norm(points[loop].mean(axis=0)-center))
        binding = cap['bindings'][inner]
        a, b, w = binding[:, 0].astype(int), binding[:, 1].astype(int), binding[:, 2, None]
        moved = current[a]*(1-w)+current[b]*w
        result.append({'restHeightMM': height, 'areaRestMM2': projected_area(points[inner])*1e6,
                       'areaPeakMM2': projected_area(moved)*1e6,
                       'centroidShiftMM': ((moved.mean(axis=0)-points[inner].mean(axis=0))*1000).tolist()})
    return result


def audit(label, handle_target_mm=None, committed_prefix=False):
    folder = ROOT / 'output' / label
    anatomy = json.loads((folder/'inputs/anatomy.json').read_text())
    prop = json.loads((folder/'inputs/prop-original-S.json').read_text())
    report, trajectory = diagnostic_snapshot(folder, committed_prefix)
    body = anatomy['bodies'][0]
    rest, faces = np.asarray(body['points']), np.asarray(body['faces'])
    entry_z = anatomy['landmarks']['entry'][2]
    ring = faces[np.all(np.abs(rest[faces, 2]-entry_z) < 1e-7, axis=1)]
    loops = boundary_loops(ring)
    if len(loops) < 2:
        raise ValueError(f'Expected an outer boundary and an open lumen, got {len(loops)}')
    outer = max(loops, key=lambda loop: projected_area(rest[loop]))
    holes = [loop for loop in loops if loop is not outer]
    entry_point = np.asarray(anatomy['landmarks']['entry'])
    inner = min(holes, key=lambda loop: np.linalg.norm(rest[loop].mean(axis=0)-entry_point))
    if handle_target_mm is None:
        peak = 1 + int(np.argmax([frame['handleTargetMM'] for frame in report['frames']]))
    else:
        loading = [i for i, frame in enumerate(report['frames']) if frame['phase'] == 'load']
        peak = 1 + min(loading, key=lambda i: abs(report['frames'][i]['handleTargetMM']-handle_target_mm))
    positions = trajectory[peak]
    axis = np.asarray(prop['axis'])
    tip_index = sum(len(item['points']) for item in anatomy['bodies']) + prop['tipNode']
    entry_before, entry_after = trajectory[0, inner].mean(axis=0), positions[inner].mean(axis=0)
    tip_before, tip_after = trajectory[0, tip_index], positions[tip_index]
    ringshift = float(np.dot(entry_after-entry_before, axis)*1000)
    tipshift = float(np.dot(tip_after-tip_before, axis)*1000)
    result = {'label': label, 'frame': peak, 'time': report['frames'][peak-1]['time'],
              'requestedIntervalCompleted': report['accepted'], 'requestedHandleTargetMM': handle_target_mm,
              'handleTargetMM': report['frames'][peak-1]['handleTargetMM'],
              'entryAxialShiftMM': ringshift, 'tipAxialShiftMM': tipshift,
              'tipRelativeToMovingEntryMM': float(np.dot(tip_after-entry_after, axis)*1000),
              'entryShareOfTipTravel': ringshift/tipshift if tipshift else None,
              'entryAreaRestMM2': projected_area(trajectory[0, inner])*1e6,
              'entryAreaPeakMM2': projected_area(positions[inner])*1e6,
              'regionalMotionAtPeak': local_motion(body, positions[:len(rest)]),
              'lumenSectionsAtPeak': lumen_sections(body, anatomy, positions[:len(rest)]),
              'fixedBoundaryMaxShiftMM': float(np.linalg.norm(positions[body['fixedNodes']]-rest[body['fixedNodes']], axis=1).max()*1000)
                  if body.get('fixedNodes') else None,
              'scope': 'Material-loop centroid and projected area; axial relation is not full anatomical insertion arclength'}
    suffix = f'-at-handle{handle_target_mm:.3f}mm' if handle_target_mm is not None else ''
    if committed_prefix:
        result['diagnosticOnly'] = True
        result['committedFrameCount'] = len(trajectory)
        suffix += f'-prefix-{len(trajectory):06d}'
    (folder/f'entry-motion{suffix}-audit.json').write_text(json.dumps(result, indent=2))
    print(json.dumps(result))
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('label')
    parser.add_argument('--at-handle', type=float)
    parser.add_argument('--committed-prefix', action='store_true', help='Inspect saved frames without final acceptance')
    args = parser.parse_args()
    audit(args.label, args.at_handle, args.committed_prefix)
