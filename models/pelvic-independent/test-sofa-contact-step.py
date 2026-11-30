"""Contact correction must preserve the implicit step's position/velocity relation."""
import importlib.util
import json
from pathlib import Path
import unittest
import numpy as np
from sofa_runtime import Sofa, NativeMessages, require_native_health

ROOT = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('fixture', ROOT / 'verify-sofa-contact.py')
fixture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture)


class ContactStepTests(unittest.TestCase):
    def test_corrected_position_and_velocity_use_the_same_timestep(self):
        physics = json.loads((ROOT / 'mechanics-viscosity-candidate.json').read_text())
        dt = .001
        with NativeMessages() as messages:
            root, state, *_ = fixture.scene(physics, cycle=True, timestep=dt)
            contact = False
            try:
                for step in range(35):
                    previous = state.position.array().copy()
                    factor = min(1., max(0., (step * dt - .02) / .04))
                    root.tissue.testLoad.totalForce.value = [factor * .01, 0, -factor * .1]
                    Sofa.Simulation.animate(root, dt)
                    health = require_native_health(root, messages, ['vagina'])
                    contact |= health['maximumConstraintMultiplier'] > 1e-12
                    np.testing.assert_allclose((state.position.array() - previous) / dt,
                                               state.velocity.array(), rtol=1e-8, atol=1e-10)
                self.assertTrue(contact, 'The regression must exercise native contact correction')
            finally:
                Sofa.Simulation.unload(root)


if __name__ == '__main__':
    unittest.main()
