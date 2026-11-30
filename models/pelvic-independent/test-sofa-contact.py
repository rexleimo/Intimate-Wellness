"""Regressions for candidate contact/material configuration in the real tissue scene."""
import json
import contextlib
import importlib
import io
import os
from pathlib import Path
import shutil
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from sofa_scene import create_scene, Sofa
from sofa_runtime import NativeMessages, require_native_health

ROOT = Path(__file__).resolve().parent
fixture = importlib.import_module('verify-sofa-contact')


class ContactConfigurationTests(unittest.TestCase):
    def test_candidate_configuration_reaches_native_tissue_components(self):
        source = json.loads((Path(os.environ['PELVIC_MODEL_OUTPUT']) / 'model.json').read_text())
        physics = json.loads((ROOT / 'mechanics-contact-candidate.json').read_text())
        with NativeMessages() as messages:
            root, *_ = create_scene(source, .001, physics=physics)
            try:
                self.assertEqual(root.contactDistance.contactDistance.value, 1e-6)
                for name in source['dimensions']['materials']:
                    self.assertEqual(root.tissue.getChild(name).material.materialName.value, 'NeoHookean')
                health = require_native_health(root, messages, source['dimensions']['materials'])
                self.assertEqual(health['constraints'], 0)
            finally:
                Sofa.Simulation.unload(root)
            self.assertEqual(messages.failures, [])

    def test_input_change_during_native_run_cannot_pass_verification(self):
        with tempfile.TemporaryDirectory(dir=ROOT / 'output') as temporary:
            isolated = Path(temporary)
            for name in ['verify-sofa-contact.py', 'sofa_contact.py', 'sofa_runtime.py',
                         'surface_contact.py', 'tissue.py', 'mechanics-contact-candidate.json',
                         'dimensions.json', 'requirements.txt']:
                shutil.copy2(ROOT / name, isolated / name)
            (isolated / 'output').mkdir()
            animate = Sofa.Simulation.animate
            changed = False

            def edit_input_after_step(root, timestep):
                nonlocal changed
                animate(root, timestep)
                if not changed:
                    with (isolated / 'mechanics-contact-candidate.json').open('a') as stream:
                        stream.write('\n')
                    changed = True

            args = SimpleNamespace(mechanics='mechanics-contact-candidate.json', clearance=None,
                                   cycle=False, force=.1, timestep=.001, label='drift')
            with patch.object(fixture, 'ROOT', isolated), patch.object(
                Sofa.Simulation, 'animate', side_effect=edit_input_after_step), contextlib.redirect_stdout(io.StringIO()):
                self.assertFalse(fixture.run(args))
            report = json.loads((isolated / 'output/drift.json').read_text())
            self.assertEqual(report['failure']['type'], 'InputDrift')
            self.assertEqual(report['inputDrift'], ['mechanics-contact-candidate.json'])
            self.assertEqual(report['continuousBoundarySegmentsChecked'], 200)
            self.assertFalse(report['protocolCompleted'])


if __name__ == '__main__':
    unittest.main()
