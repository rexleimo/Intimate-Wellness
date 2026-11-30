"""Recover real CUDA state after process death between dump and journal commit."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest
import numpy as np
from uipc import Logger
from uipc.core import Engine, Scene, World
from uipc.geometry import tetmesh, label_surface, label_triangle_orient
from uipc.constitution import StableNeoHookean, ElasticModuli, SoftPositionConstraint
from adaptive_steps import AdaptiveSteps
from resume_state import load_resume, restore_native
from trajectory_store import TrajectoryStore


def create_world(folder):
    Logger.set_level(Logger.Level.Warn)
    config = Scene.default_config()
    config['dt'], config['gravity'] = .01, [[0.], [0.], [-1.]]
    config['newton']['semi_implicit']['enable'] = 0
    config['newton']['velocity_tol'] = 1e-5
    scene = Scene(config)
    rest = np.array([[0., 0, 0], [.01, 0, 0], [0, .01, 0], [0, 0, .01]])
    geometry = tetmesh(rest, np.array([[0, 1, 2, 3]], dtype=np.int32))
    label_surface(geometry)
    label_triangle_orient(geometry)
    StableNeoHookean().apply_to(geometry, ElasticModuli.youngs_poisson(2e4, .4))
    SoftPositionConstraint().apply_to(geometry, .0625)
    scene.contact_tabular().default_element().apply_to(geometry)
    obj = scene.objects().create('interrupted recovery test')
    slot, _ = obj.geometries().create(geometry)
    engine = Engine('cuda', str(folder / 'engine'))
    world = World(engine)
    world.init(scene)
    return engine, world, scene, {'name': 'reproductive', 'rest': rest, 'slot': slot}


def crash_after_dump(root):
    folder = root / 'output/run'
    (folder / 'inputs').mkdir(parents=True)
    source = Path(__file__).read_bytes()
    (folder / 'inputs/test_native_resume.py').write_bytes(source)
    args = dict(dt=.01, travel=0., stiffness=1., rest=True, contact_distance=.000005,
                contact_resistance=3e13, native_cfl=False)
    metadata = {'inputs': {'test_native_resume.py': hashlib.sha256(source).hexdigest()},
                'args': args, 'accepted': False}
    (folder / 'run.json').write_text(json.dumps(metadata))
    engine, world, scene, state = create_world(folder)
    store = TrajectoryStore(folder, [4])
    store.append(state['rest'])
    steps = AdaptiveSteps(world, scene, [state], folder / 'engine', .01, .0025)
    duration = steps.advance(.03)
    steps.accept(duration)
    store.append(np.array(state['slot'].geometry().positions().view()).reshape(-1, 3),
                 {'time': .01, 'dt': .01},
                 {'nativeFrame': int(world.frame()), 'time': .01, 'nextDt': .01, 'successes': 1})
    store.close()
    duration = steps.advance(.03)
    steps.accept(duration)
    # Simulate a driver/process failure before trajectory and clock commit.
    os._exit(23)


class NativeInterruptedResumeChecks(unittest.TestCase):
    def test_process_death_recovers_committed_native_state_and_continues(self):
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent / 'output', prefix='native-interrupt-') as temporary:
            root = Path(temporary)
            child = subprocess.run([sys.executable, str(Path(__file__)), '--crash', str(root)],
                                   capture_output=True, text=True, timeout=60)
            self.assertEqual(child.returncode, 23, child.stdout + child.stderr)
            folder = root / 'output/run'
            metadata = json.loads((folder / 'run.json').read_text())
            args = SimpleNamespace(**metadata['args'], duration=.03)
            resume = load_resume(root, 'run', metadata['inputs'], args)
            self.assertTrue(resume['interrupted'])
            self.assertEqual(resume['checkpoint']['nativeFrame'], 1)
            native_folder = folder / 'engine/dump/common/sim_engine.cpp'
            self.assertTrue((native_folder / 'state.1.json').exists())
            self.assertTrue((native_folder / 'state.2.json').exists())
            output = root / 'output/continued'
            output.mkdir()
            engine, world, scene, state = create_world(output)
            store = TrajectoryStore(output, [4])
            restored = restore_native(resume, output, world, [state], store)
            np.testing.assert_allclose(restored, resume['positions'][-1], rtol=0, atol=1e-12)
            np.testing.assert_allclose(state['velocity'], (resume['positions'][-1] - resume['positions'][-2]) / .01)
            steps = AdaptiveSteps(world, scene, [state], output / 'engine', .01, .0025)
            steps.time = resume['checkpoint']['time']
            duration = steps.advance(.03)
            steps.accept(duration)
            current = np.array(state['slot'].geometry().positions().view()).reshape(-1, 3)
            self.assertTrue(world.is_valid())
            self.assertFalse(engine.status().has_error())
            self.assertEqual(world.frame(), 2)
            self.assertAlmostEqual(steps.time, .02)
            self.assertGreater(np.max(np.abs(current - restored)), 1e-8)
            store.close()
            del resume


if __name__ == '__main__':
    if len(sys.argv) == 3 and sys.argv[1] == '--crash':
        crash_after_dump(Path(sys.argv[2]))
    else:
        unittest.main(verbosity=2)
