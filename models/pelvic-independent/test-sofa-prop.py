"""Real native rod checks before tissue contact is attempted."""
import json
from pathlib import Path
import unittest
import numpy as np
from sofa_runtime import Sofa, PLUGINS, NativeMessages, SofaRuntime, require_native_health
from sofa_prop import SofaProp
from prop_profile import read_profile

ROOT = Path(__file__).resolve().parent


class RodTests(unittest.TestCase):
    def test_original_surface_and_axial_force_transmission(self):
        source = json.loads((ROOT / 'output/model.json').read_text())
        profile = read_profile('original', 'S')
        with NativeMessages() as messages:
            root = Sofa.Core.Node('rod_test')
            root.gravity = [0, 0, 0]
            root.dt = .001
            root.addObject('RequiredPlugin', pluginName=PLUGINS)
            root.addObject('FreeMotionAnimationLoop')
            root.addObject('BlockGaussSeidelConstraintSolver', name='contactSolver', tolerance=1e-10,
                           maxIterations=10000, scaleTolerance=False, allVerified=False, computeConstraintForces=True)
            rod = SofaProp(root, source, profile, collisions=False)
            try:
                Sofa.Simulation.initRoot(root)
                require_native_health(root, messages, [])
                expected = np.asarray(profile['positions']).reshape(-1, 3) @ rod.frame.T + rod.base
                np.testing.assert_allclose(rod.surface.position.array(), expected, rtol=0, atol=1e-12)
                self.assertEqual(rod.metadata['links'], 28)
                force = .1
                rod.drive.totalForce.value = [0, force, 0, 0, 0, 0]
                for _ in range(40):
                    Sofa.Simulation.animate(root, .001)
                    require_native_health(root, messages, [])
                    self.assertLess(rod.reading()['rodStrain'], source['dimensions']['acceptance']['maximumRodStrain'])
                expected_speed = force * .04 / rod.metadata['totalMass']
                np.testing.assert_allclose(rod.state.velocity.array()[:, 1], expected_speed, rtol=1e-5, atol=1e-8)
                self.assertGreater(rod.reading()['advance'], rod.initial)
                tip_before = rod.endpoints.position.array()[-1].copy()
                rod.node.addObject('ConstantForceField', name='lateralTestLoad',
                                   indices=[rod.metadata['links'] - 1], totalForce=[.001, 0, 0, 0, 0, 0]).init()
                rod.drive.totalForce.value = [0] * 6
                for _ in range(40):
                    Sofa.Simulation.animate(root, .001)
                    require_native_health(root, messages, [])
                    self.assertLess(rod.reading()['rodStrain'], source['dimensions']['acceptance']['maximumRodStrain'])
                self.assertGreater(rod.endpoints.position.array()[-1, 0] - tip_before[0], 1e-8)
            finally:
                Sofa.Simulation.unload(root)
            self.assertEqual(messages.failures, [])

    def test_assembled_joint_matches_native_matrix_free_integration(self):
        SofaRuntime.importPlugin('Sofa.Component.LinearSolver.Iterative')
        SofaRuntime.importPlugin(str(ROOT / 'native/build/Release/PelvicRod.dll'))
        results = []
        for assembled in [False, True]:
            with NativeMessages() as messages:
                root = Sofa.Core.Node('joint_derivative_test')
                root.gravity = [0, 0, 0]
                root.dt = .001
                root.addObject('RequiredPlugin', pluginName=PLUGINS + ['Sofa.Component.LinearSolver.Iterative'])
                root.addObject('DefaultAnimationLoop')
                root.addObject('EulerImplicitSolver', rayleighMass=0, rayleighStiffness=0)
                if assembled:
                    root.addObject('SparseLDLSolver', template='CompressedRowSparseMatrixd')
                else:
                    root.addObject('CGLinearSolver', template='GraphScattered', iterations=100,
                                   tolerance=1e-14, threshold=1e-30)
                state = root.addObject('MechanicalObject', template='Rigid3d',
                                       position=[[0, 0, 0, 0, 0, 0, 1], [.01, 0, 0, .12, -.08, .05, .9882813374]],
                                       velocity=[[0, 0, 0, .2, -.1, .3], [0, 0, 0, -.1, .4, -.2]])
                root.addObject('UniformMass', template='Rigid3d', vertexMass='.002 .000002 [0.0001 0 0,0 0.0001 0,0 0 0.0001]')
                root.addObject('AssembledJointSpringForceField' if assembled else 'JointSpringForceField',
                               spring='BEGIN_SPRING 0 1 FREE_AXIS 1 1 1 1 1 1 KS_T 0 0 KS_R .001 .001 KD 0 END_SPRING')
                try:
                    Sofa.Simulation.initRoot(root)
                    history = []
                    for _ in range(5):
                        Sofa.Simulation.animate(root, .001)
                        history.append(state.velocity.array().copy())
                    results.append(history)
                finally:
                    Sofa.Simulation.unload(root)
                self.assertEqual(messages.failures, [])
        np.testing.assert_allclose(results[0], results[1], rtol=1e-9, atol=1e-11)


if __name__ == '__main__':
    unittest.main()
