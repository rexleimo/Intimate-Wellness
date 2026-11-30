"""Unscaled catalogue input shared by independent simulation backends."""
import hashlib
import json
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parent


def read_profile(family, size):
    catalog = json.loads((ROOT / 'inputs/props.json').read_text())
    if len(catalog['profiles']) != 24:
        raise RuntimeError('Original 24-profile input is incomplete')
    profile = next(p for p in catalog['profiles'] if p['family'] == family and p['size'] == size)
    vertices = np.asarray(profile['positions'], dtype='<f4').reshape(-1, 3)
    if hashlib.sha256(vertices.tobytes()).hexdigest() != profile['geometryHash']:
        raise RuntimeError('Original prop vertex checksum differs from its export')
    if abs(float(vertices[:, 2].max() - vertices[:, 2].min()) - profile['length']) > 1e-7:
        raise RuntimeError('Original prop length differs from its vertices')
    return profile
