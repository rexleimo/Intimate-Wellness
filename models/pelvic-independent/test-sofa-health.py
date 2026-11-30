"""Native integration checks: missing materials and native diagnostics must fail closed."""
import json
import os
from pathlib import Path
import unittest
import numpy as np
from sofa_scene import create_scene, Sofa
import Sofa.Helper
from sofa_runtime import NativeMessages, require_native_health


class NativeHealthTests(unittest.TestCase):
    def setUp(self):
        self.source = json.loads((Path(os.environ['PELVIC_MODEL_OUTPUT']) / 'model.json').read_text())
        self.messages = NativeMessages()
        self.messages.__enter__()
        self.root, *_ = create_scene(self.source, .001)

    def tearDown(self):
        Sofa.Simulation.unload(self.root)
        self.messages.__exit__(None, None, None)

    def check(self):
        return require_native_health(self.root, self.messages, self.source['dimensions']['materials'])

    def test_valid_scene_has_all_materials_and_no_contact(self):
        self.assertEqual(self.check()['constraints'], 0)

    def test_missing_material_cannot_be_reported_as_valid(self):
        node = self.root.tissue.vagina
        node.removeObject(node.material)
        with self.assertRaisesRegex(ValueError, 'regional material'):
            self.check()

    def test_native_error_cannot_be_reported_as_valid(self):
        Sofa.Helper.msg_error(self.root.tissue.dofs, 'deliberate regression-test native error')
        with self.assertRaisesRegex(ValueError, 'Native warning/error'):
            self.check()

    def test_rigid_translation_has_only_declared_mass_drag(self):
        state = self.root.tissue.dofs
        velocity = np.tile([.01, 0, 0], (len(self.source['solid']['points']), 1))
        state.velocity.value = velocity.tolist()
        dt = 1e-10
        Sofa.Simulation.animate(self.root, dt)
        actual = (state.velocity.array() - velocity) / dt
        expected = -22.2222 * velocity
        np.testing.assert_allclose(actual, expected, atol=1e-7, rtol=1e-5)
        self.check()


if __name__ == '__main__':
    unittest.main()
