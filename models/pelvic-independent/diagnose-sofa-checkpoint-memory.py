"""Repeated native contact/release resource probe; never loading acceptance."""
import argparse
import importlib.util
import json
from pathlib import Path
from sofa_runtime import Sofa, NativeMessages, require_native_health
from sofa_checkpoint import NativeCheckpoint
from sofa_diagnostics import process_resources, scene_counts

ROOT = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('contact_fixture', ROOT / 'verify-sofa-contact.py')
fixture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture)
parser = argparse.ArgumentParser()
parser.add_argument('--checkpoints', action='store_true')
parser.add_argument('--cycles', type=int, default=10)
args = parser.parse_args()
physics = json.loads((ROOT / 'mechanics-feature-contact.json').read_text())
records = []
with NativeMessages() as messages:
    root, state, *_ = fixture.scene(physics, cycle=True, timestep=.001)
    try:
        records.append({'cycle': 0, **process_resources(), **scene_counts(root)})
        for cycle in range(args.cycles):
            for step in range(1000):
                now = step * .001
                factor = min(1., max(0., (now - .02) / .04)) if now < .12 else 0.
                root.tissue.testLoad.totalForce.value = [factor * .01, 0, -factor * .1]
                if args.checkpoints:
                    checkpoint = NativeCheckpoint(root)
                Sofa.Simulation.animate(root, .001)
            require_native_health(root, messages, ['vagina'])
            records.append({'cycle': cycle + 1, **process_resources(), **scene_counts(root)})
    finally:
        Sofa.Simulation.unload(root)
result = {'scope': 'Repeated single-tetrahedron contact/release memory probe only',
          'checkpoints': args.checkpoints, 'cycles': args.cycles, 'records': records,
          'nativeMessages': messages.failures, 'fullLoadingAccepted': False}
label = 'checkpoint' if args.checkpoints else 'plain'
(ROOT / 'output' / f'contact-memory-{label}.json').write_text(json.dumps(result, indent=2))
print(json.dumps(result))
