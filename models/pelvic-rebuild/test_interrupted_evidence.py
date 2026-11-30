"""Interrupted reports must retain provenance and remain explicitly unaccepted."""
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
import numpy as np
from recover_interrupted import recover
from trajectory_store import TrajectoryStore


class InterruptedEvidenceChecks(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.folder = self.root/'output/interrupted'
        (self.folder/'inputs').mkdir(parents=True)
        (self.root/'output/base').mkdir()
        source = b'fixture source'
        (self.root/'simulate.py').write_bytes(source)
        (self.folder/'inputs/simulate.py').write_bytes(source)
        self.args = {'label': 'interrupted', 'resume': 'base', 'duration': 1.3,
                     'dt': .01, 'travel': .06, 'stiffness': 1., 'rest': False,
                     'contact_distance': .0001, 'contact_resistance': -1., 'native_cfl': True}
        parent = {'inputs': {'simulate.py': hashlib.sha256(source).hexdigest()},
                  'args': {**self.args, 'label': 'base', 'resume': None, 'duration': .02},
                  'config': {'dt': .01}, 'verification': {'minimumSeparationM': 1e-8},
                  'contactActivationByBodyM': {'reproductive': .0001}}
        (self.root/'output/base/report.json').write_text(json.dumps(parent))
        store = TrajectoryStore(self.folder, [1])
        store.append(np.zeros((1, 3)))
        store.append(np.ones((1, 3))*.0001, {'time': .01, 'dt': .01},
                     {'time': .01, 'nativeFrame': 1, 'nextDt': .01, 'successes': 1})
        store.close()
        self.dump = self.folder/'engine/dump'
        (self.dump/'common/sim_engine.cpp').mkdir(parents=True)
        (self.dump/'common/sim_engine.cpp/state.1.json').write_text('{"frame":1}')
        for name in ['positions', 'q', 'q_prev', 'q_v']:
            (self.dump/f'{name}.1').write_bytes(b'fixture checkpoint; native restore still required')
        (self.root/'output/interrupted.log').write_text('{"step":1,"elapsed":0.5}\n')

    def test_recovery_does_not_claim_native_status_or_success_and_refuses_overwrite(self):
        report = recover(self.root, 'interrupted', 'base', self.args)
        self.assertFalse(report['accepted'])
        self.assertFalse(report['nativeStatusObserved'])
        self.assertTrue(report['recoveryEvidence']['nativeCoordinatesRequireRestoreVerification'])
        self.assertEqual(report['frames'][-1]['time'], .01)
        original = (self.folder/'report.json').read_bytes()
        with self.assertRaises(FileExistsError):
            recover(self.root, 'interrupted', 'base', self.args)
        self.assertEqual((self.folder/'report.json').read_bytes(), original)

    def test_changed_frozen_input_blocks_reconstruction(self):
        (self.folder/'inputs/simulate.py').write_bytes(b'changed')
        with self.assertRaisesRegex(ValueError, 'Frozen input mismatch'):
            recover(self.root, 'interrupted', 'base', self.args)
        self.assertFalse((self.folder/'report.json').exists())

    def test_missing_native_velocity_blocks_reconstruction(self):
        (self.dump/'q_v.1').unlink()
        with self.assertRaisesRegex(ValueError, 'checkpoint files are missing'):
            recover(self.root, 'interrupted', 'base', self.args)
        self.assertFalse((self.folder/'report.json').exists())

    def test_noncontiguous_journal_blocks_reconstruction(self):
        path = self.folder/'frames.ndjson'
        records = [json.loads(line) for line in path.read_text().splitlines()]
        records[-1]['index'] = 3
        path.write_text(''.join(json.dumps(record)+'\n' for record in records))
        with self.assertRaisesRegex(ValueError, 'indices are incomplete'):
            recover(self.root, 'interrupted', 'base', self.args)
        self.assertFalse((self.folder/'report.json').exists())


if __name__ == '__main__':
    unittest.main(verbosity=2)
