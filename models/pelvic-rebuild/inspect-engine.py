"""Print installed engine configuration and authored mesh sizes."""
import json
from pathlib import Path

model = json.loads((Path(__file__).parent / 'output/anatomy.json').read_text())
print(json.dumps([{'name': body['name'], 'vertices': len(body['points']),
                   'tetrahedra': len(body['tetrahedra']), 'surface': len(body['faces'])}
                  for body in model['bodies']]))
import ipctk
for name in ['CollisionMesh', 'has_intersections', 'is_step_collision_free']:
    print(name, (getattr(ipctk, name).__doc__ or '')[:3500])
props = json.loads((Path(__file__).parent / 'inputs/props.json').read_text())
prop = next(p for p in props['profiles'] if p['family'] == 'original' and p['size'] == 'S')
import numpy as np
points = np.array(prop['positions']).reshape(-1, 3)
print('prop bounds', points.min(axis=0), points.max(axis=0), 'rigid', prop['rigid'])
