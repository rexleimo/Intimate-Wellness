"""Interrupted-run recovery must preserve provenance and the committed clock."""
import hashlib
import json
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
import numpy as np
from resume_state import load_resume
from run_snapshot import diagnostic_snapshot
from trajectory_store import TrajectoryStore, read_trajectory


class InterruptedResumeChecks(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.folder = self.root / 'output/run'
        (self.folder / 'inputs').mkdir(parents=True)
        source = self.folder / 'inputs/simulate.py'
        source.write_text('frozen solver')
        self.hashes = {'simulate.py': hashlib.sha256(source.read_bytes()).hexdigest()}
        self.args = SimpleNamespace(dt=.01, travel=.06, stiffness=1., rest=False, contact_distance=.0001,
                                    contact_resistance=-1., native_cfl=True, duration=.03)
        self.metadata = {'inputs': self.hashes, 'args': vars(self.args), 'accepted': False}
        (self.folder / 'run.json').write_text(json.dumps(self.metadata))
        self.positions = np.arange(9, dtype=float).reshape(3, 3)
        writer = TrajectoryStore(self.folder, [3])
        writer.append(self.positions)
        writer.append(self.positions + .001, {'time': .01, 'dt': .01},
                      {'nativeFrame': 1, 'time': .01, 'nextDt': .01, 'successes': 1})
        writer.close()

    def load(self):
        return load_resume(self.root, 'run', self.hashes, self.args)

    def test_recovers_without_final_report_and_does_not_claim_acceptance(self):
        result = self.load()
        self.assertTrue(result['interrupted'])
        self.assertFalse(result['report']['accepted'])
        self.assertEqual(result['checkpoint']['time'], .01)
        np.testing.assert_array_equal(result['positions'][-1], self.positions + .001)
        del result
        self.assertFalse((self.folder / 'report.json').exists())

    def test_ignores_only_uncommitted_tail_after_interruption(self):
        with (self.folder / 'trajectory.f64').open('ab') as stream:
            stream.write(b'incomplete next frame')
        with (self.folder / 'frames.ndjson').open('a') as journal:
            journal.write('{"index": 2, "frame":')
        with self.assertRaisesRegex(ValueError, 'file length'):
            read_trajectory(self.folder)
        result = self.load()
        self.assertEqual(len(result['positions']), 2)
        self.assertEqual(len(result['records']), 2)
        del result

    def test_completed_report_does_not_allow_uncommitted_tail(self):
        (self.folder / 'report.json').write_text(json.dumps(self.metadata))
        with (self.folder / 'trajectory.f64').open('ab') as stream:
            stream.write(b'extra bytes')
        with self.assertRaisesRegex(ValueError, 'file length'):
            self.load()

    def test_live_diagnostic_reads_committed_prefix_without_accepting_run(self):
        with (self.folder / 'frames.ndjson').open('a') as journal:
            journal.write('{"index": 2, "frame":')
        report, positions = diagnostic_snapshot(self.folder, committed_prefix=True)
        self.assertFalse(report['accepted'])
        self.assertTrue(report['diagnosticOnly'])
        self.assertEqual(report['committedFrameCount'], 2)
        self.assertEqual([frame['time'] for frame in report['frames']], [.01])
        self.assertEqual(len(positions), 2)
        del positions
        self.assertFalse((self.folder / 'report.json').exists())

    def test_rejects_missing_startup_provenance(self):
        (self.folder / 'run.json').unlink()
        with self.assertRaisesRegex(ValueError, 'no startup provenance'):
            self.load()

    def test_rejects_modified_frozen_input(self):
        (self.folder / 'inputs/simulate.py').write_text('changed solver')
        with self.assertRaisesRegex(ValueError, 'frozen input mismatch'):
            self.load()

    def test_rejects_changed_contact_policy_for_interrupted_run(self):
        self.args.native_cfl = False
        with self.assertRaisesRegex(ValueError, 'native_cfl'):
            self.load()

    def test_rejects_missing_committed_data(self):
        with (self.folder / 'trajectory.f64').open('r+b') as stream:
            stream.truncate(8)
        with self.assertRaisesRegex(ValueError, 'file length'):
            self.load()

    def test_rejects_inconsistent_time_or_frame_order(self):
        journal = self.folder / 'frames.ndjson'
        original = journal.read_text()
        for field, value in [('index', 7), ('dt', .005), ('time', float('nan'))]:
            with self.subTest(field=field):
                records = [json.loads(line) for line in original.splitlines()]
                if field == 'index':
                    records[-1]['index'] = value
                else:
                    records[-1]['frame'][field] = value
                journal.write_text(''.join(json.dumps(record) + '\n' for record in records))
                with self.assertRaisesRegex(ValueError, 'indices|physical time'):
                    self.load()


if __name__ == '__main__':
    unittest.main(verbosity=2)
