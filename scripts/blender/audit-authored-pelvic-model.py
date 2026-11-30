"""Independent triangle-level geometry checks using Blender BVHs."""
import argparse
import json
import sys
from pathlib import Path
from mathutils.bvhtree import BVHTree

folder = Path(__file__).resolve().parents[2] / 'assets' / 'pelvic-self-built'
parser = argparse.ArgumentParser()
parser.add_argument('--input', type=Path, default=folder / 'model.json')
parser.add_argument('--output', type=Path, default=folder / 'triangle-audit.json')
args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
model = json.loads(args.input.read_text(encoding='utf-8'))
checks = []
pair_checks = []
for frame in model.get('frames', [model]):
    trees = []
    for part in frame['parts']:
        tree = BVHTree.FromPolygons(part['points'], part['faces'], all_triangles=True, epsilon=0)
        intersections = [(a, b) for a, b in tree.overlap(tree) if a < b and not set(part['faces'][a]).intersection(part['faces'][b])]
        checks.append({'frame': frame.get('index', 0), 'part': part['id'], 'nonadjacentIntersections': len(intersections), 'pairs': intersections[:30]})
        trees.append((part, tree))
    for index, (left, a_tree) in enumerate(trees):
        for right, b_tree in trees[index + 1:]:
            keys = lambda part: [tuple(round(value, 8) for value in point) for point in part['points']]
            a_keys, b_keys = keys(left), keys(right)
            intersections = [(a, b) for a, b in a_tree.overlap(b_tree)
                             if not {a_keys[node] for node in left['faces'][a]}.intersection(b_keys[node] for node in right['faces'][b])]
            pair_checks.append({'frame': frame.get('index', 0), 'parts': [left['id'], right['id']],
                                'nonadjacentIntersections': len(intersections), 'pairs': intersections[:30]})
result = {'checks': checks, 'passed': all(check['nonadjacentIntersections'] == 0 for check in checks),
          'organPairs': pair_checks,
          'organPairsPassed': all(check['nonadjacentIntersections'] == 0 for check in pair_checks),
          'scope': 'Triangle intersections in supplied snapshots. Excludes faces sharing a vertex (cross-organ coordinates rounded to 1e-8 m); does not detect containment, prove continuous collision freedom or full-cycle acceptance.'}
args.output.write_text(json.dumps(result, indent=2), encoding='utf-8')
print(json.dumps(result))
if not result['passed'] or not result['organPairsPassed']:
    raise RuntimeError('Authored tissue contains nonadjacent triangle intersections')
