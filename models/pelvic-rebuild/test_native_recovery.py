"""Real CUDA integration check for transactional adaptive stepping."""
from pathlib import Path
import tempfile
import unittest
import numpy as np
from uipc import Logger
from uipc.core import Scene, Engine, World
from uipc.geometry import tetmesh, label_surface, label_triangle_orient
from uipc.constitution import StableNeoHookean, ElasticModuli, SoftPositionConstraint
from adaptive_steps import AdaptiveSteps


class NativeRecoveryChecks(unittest.TestCase):
    def test_rejected_step_restores_native_state_and_can_retry(self):
        root = Path(__file__).parent / 'output'
        with tempfile.TemporaryDirectory(dir=root, prefix='native-recovery-check-') as temporary:
            config = Scene.default_config()
            config['dt'], config['gravity'] = .01, [[0.], [0.], [-1.]]
            config['newton']['semi_implicit']['enable'] = 0
            config['newton']['velocity_tol'] = 1e-5
            scene = Scene(config)
            geometry = tetmesh(np.array([[0., 0, 0], [.01, 0, 0], [0, .01, 0], [0, 0, .01]]),
                               np.array([[0, 1, 2, 3]], dtype=np.int32))
            label_surface(geometry)
            label_triangle_orient(geometry)
            StableNeoHookean().apply_to(geometry, ElasticModuli.youngs_poisson(2e4, .4))
            SoftPositionConstraint().apply_to(geometry, .0625)
            scene.contact_tabular().default_element().apply_to(geometry)
            obj = scene.objects().create('recovery integration check')
            slot, _ = obj.geometries().create(geometry)
            Logger.set_level(Logger.Level.Warn)
            engine = Engine('cuda', temporary)
            world = World(engine)
            world.init(scene)
            state = {'name': 'reproductive', 'slot': slot}
            steps = AdaptiveSteps(world, scene, [state], temporary, .01, .0025)
            before = np.array(slot.geometry().positions().view())
            duration = steps.advance(.03)
            self.assertGreater(np.max(np.abs(before-np.array(slot.geometry().positions().view()))), 1e-8)
            steps.reject(duration, 'injected geometric rejection')
            self.assertLess(np.max(np.abs(before-np.array(slot.geometry().positions().view()))), 1e-12)
            self.assertEqual(steps.time, 0)
            self.assertEqual(steps.dt, .005)
            duration = steps.advance(.03)
            half = np.array(slot.geometry().positions().view())
            steps.accept(duration)
            checkpoint_files = list(steps.checkpoint_files)
            self.assertAlmostEqual(steps.time, .005)
            duration = steps.advance(.03)
            steps.reject(duration, 'second injected rejection')
            self.assertLess(np.max(np.abs(half-np.array(slot.geometry().positions().view()))), 1e-12)
            self.assertTrue(all(file.exists() for file in checkpoint_files))
            self.assertEqual(steps.dt, .0025)
            duration = steps.advance(.03)
            with self.assertRaisesRegex(ValueError, 'Minimum integration step'):
                steps.reject(duration, 'third injected rejection')


if __name__ == '__main__':
    unittest.main(verbosity=2)
