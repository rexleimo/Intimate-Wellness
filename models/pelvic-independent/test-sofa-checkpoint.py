"""Native trial rollback must match a clean branch during active frictional contact."""
import importlib.util
import json
from pathlib import Path
import unittest
import numpy as np
from sofa_runtime import Sofa, NativeMessages, require_native_health
from sofa_checkpoint import NativeCheckpoint, set_timestep

ROOT = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('contact_fixture', ROOT / 'verify-sofa-contact.py')
fixture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture)


def branch(trial, mechanics='mechanics-viscosity-rod.json'):
    physics = json.loads((ROOT / mechanics).read_text())
    with NativeMessages() as messages:
        root, state, *_ = fixture.scene(physics, cycle=True, timestep=.001)
        try:
            for step in range(40):
                factor = min(1., max(0., (step * .001 - .02) / .04))
                root.tissue.testLoad.totalForce.value = [factor * .01, 0, -factor * .1]
                Sofa.Simulation.animate(root, .001)
                require_native_health(root, messages, ['vagina'])
            checkpoint = NativeCheckpoint(root)
            assert np.max(np.abs(root.contactSolver.constraintForces.value)) > 1e-12, 'Fixture must exercise contact'
            if trial:
                set_timestep(root, .002)
                Sofa.Simulation.animate(root, .002)
                checkpoint.restore()
            set_timestep(root, .0005)
            for _ in range(8):
                before = state.position.array().copy()
                Sofa.Simulation.animate(root, .0005)
                require_native_health(root, messages, ['vagina'])
                np.testing.assert_allclose((state.position.array() - before) / .0005, state.velocity.array(), atol=1e-10)
            return state.position.array().copy(), state.velocity.array().copy()
        finally:
            Sofa.Simulation.unload(root)


class CheckpointTests(unittest.TestCase):
    def test_contact_branch_after_rollback_matches_clean_smaller_steps(self):
        clean, retried = branch(False), branch(True)
        np.testing.assert_allclose(retried[0], clean[0], rtol=0, atol=2e-10)
        np.testing.assert_allclose(retried[1], clean[1], rtol=0, atol=4e-7)

    def test_feature_preserving_contact_rollback_matches_clean_branch(self):
        clean, retried = [branch(trial, 'mechanics-feature-contact.json') for trial in [False, True]]
        np.testing.assert_allclose(retried[0], clean[0], rtol=0, atol=2e-10)
        np.testing.assert_allclose(retried[1], clean[1], rtol=0, atol=4e-7)


if __name__ == '__main__':
    unittest.main()
