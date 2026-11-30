"""Native exceptions must not mislabel the last accepted geometry as rejected."""
import argparse
import importlib.util
import json
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('loading_runner', ROOT / 'verify-sofa-loading.py')
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)


class FailureEvidenceTests(unittest.TestCase):
    def test_native_exception_keeps_only_genuinely_measured_geometry(self):
        for operation, owner, name in [('capture native checkpoint', runner, 'NativeCheckpoint'),
                                       ('native animation', runner.Sofa.Simulation, 'animate')]:
            with self.subTest(operation=operation), tempfile.TemporaryDirectory(dir=ROOT / 'output') as directory:
                output = Path(directory)
                shutil.copyfile(ROOT / 'output/model.json', output / 'model.json')
                args = argparse.Namespace(mechanics='mechanics-feature-contact.json', family='original', size='S',
                                          label='injected-allocation-failure', timestep=.001,
                                          minimum_timestep=.00003125, adaptive=True)
                with patch.object(runner, 'OUTPUT', output), patch.object(owner, name, side_effect=MemoryError('injected allocation failure')):
                    self.assertFalse(runner.run(args))
                folder = output / args.label
                report = json.loads((folder / 'report.json').read_text())
                self.assertEqual(report['failure']['stage'], operation)
                self.assertEqual(report['failure']['type'], 'MemoryError')
                self.assertIn('injected allocation failure', report['failure']['traceback'])
                self.assertIsNone(report['failure']['attemptedMeasuredState'])
                self.assertIsNone(report['failure']['rejectedStateFile'])
                self.assertFalse((folder / 'rejected-state.npz').exists())
                self.assertTrue((folder / 'last-accepted-state.npz').exists())
                self.assertEqual(report['lastAcceptedState']['time'], 0)
                self.assertFalse(report['protocolCompleted'])
                self.assertGreater(report['failure']['lastResourceRecord']['privateBytes'], 0)


if __name__ == '__main__':
    unittest.main()
