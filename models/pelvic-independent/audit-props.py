"""Independently check all exported source vertex hashes, triangle indices and lengths."""
import hashlib
import json
from pathlib import Path
import numpy as np
from compile import OUTPUT

catalog_bytes = (Path(__file__).resolve().parent / 'inputs/props.json').read_bytes()
catalog = json.loads(catalog_bytes)
profiles = []
for profile in catalog['profiles']:
    vertices = np.asarray(profile['positions'], dtype='<f4').reshape(-1, 3)
    triangles = np.asarray(profile['triangles'], dtype=np.int64).reshape(-1, 3)
    digest = hashlib.sha256(vertices.tobytes()).hexdigest()
    measured_length = float(vertices[:, 2].max() - vertices[:, 2].min())
    passed = (np.isfinite(vertices).all() and digest == profile['geometryHash']
              and abs(measured_length - profile['length']) < 1e-7
              and triangles.min() >= 0 and triangles.max() < len(vertices))
    profiles.append({'family': profile['family'], 'size': profile['size'], 'length': profile['length'],
                     'measuredLength': measured_length, 'vertices': len(vertices), 'triangles': len(triangles),
                     'geometryHash': digest, 'passed': bool(passed)})
result = {'inputHash': hashlib.sha256(catalog_bytes).hexdigest(), 'profiles': profiles,
          'passed': len(profiles) == 24 and all(profile['passed'] for profile in profiles),
          'scope': 'Original export integrity only; no dynamics or anatomical acceptance'}
(OUTPUT / 'prop-integrity.json').write_text(json.dumps(result, indent=2))
print(json.dumps({'profilesChecked': len(profiles), 'inputHash': result['inputHash'], 'passed': result['passed']}))
if not result['passed']:
    raise SystemExit(1)
