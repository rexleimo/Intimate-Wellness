"""Separate native/CCD cost at the unchanged first rest step; never acceptance."""
import argparse
import json
from pathlib import Path
import time
import numpy as np
from sofa_runtime import Sofa, NativeMessages, require_native_health
from sofa_scene import create_scene
from sofa_prop import SofaProp
from prop_profile import read_profile
from surface_contact import SurfaceContact

ROOT = Path(__file__).resolve().parent
parser = argparse.ArgumentParser()
parser.add_argument('--alarm', type=float)
parser.add_argument('--no-prop-self-contact', action='store_true', help='Cost isolation only; never loading acceptance')
parser.add_argument('--depth', type=int)
args = parser.parse_args()
source = json.loads((ROOT / 'output/model.json').read_text())
physics = json.loads((ROOT / 'mechanics-viscosity-rod.json').read_text())
if args.alarm is not None:
    physics['contact']['alarmDistance'] = args.alarm
profile = read_profile('original', 'S')
with NativeMessages() as messages:
    root, state, _, tissue, _ = create_scene(source, .001, physics=physics, initialize=False)
    if args.depth is not None:
        for component in root.objects:
            if component.getClassName() == 'CollisionPipeline':
                component.depth.value = args.depth
    rod = SofaProp(root, source, profile)
    if args.no_prop_self_contact:
        for component in rod.node.boundary.objects:
            if component.getClassName().endswith('CollisionModel'):
                component.selfCollision.value = False
    Sofa.Simulation.initRoot(root)
    initial = np.vstack([state.position.array(), rod.surface.position.array()]) @ tissue.basis.T
    offset = len(tissue.rest)
    boundary = {'solid': {'points': initial.tolist()}, 'parts': source['parts'] + [
        {'nodes': list(range(offset, len(initial))), 'faces': np.asarray(profile['triangles']).reshape(-1, 3).tolist()}]}
    guard = SurfaceContact(boundary)
    print(json.dumps({'event': 'native-step-start', 'alarmDistance': physics['contact']['alarmDistance'],
                      'propSelfContact': not args.no_prop_self_contact}), flush=True)
    try:
        start = time.perf_counter()
        Sofa.Simulation.animate(root, .001)
        native_seconds = time.perf_counter() - start
        native = require_native_health(root, messages, source['dimensions']['materials'])
        print(json.dumps({'event': 'native-step-end', 'seconds': native_seconds, **native}), flush=True)
        final = np.vstack([state.position.array(), rod.surface.position.array()]) @ tissue.basis.T
        start = time.perf_counter()
        guard.require_clear_segment(initial, final)
        print(json.dumps({'event': 'ccd-end', 'seconds': time.perf_counter() - start,
                          'maximumMotion': float(np.abs(final - initial).max()), 'fullLoadingAccepted': False}), flush=True)
    finally:
        Sofa.Simulation.unload(root)
