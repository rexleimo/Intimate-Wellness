"""Independent nearby masses must both receive contact, then release naturally."""
import json
from pathlib import Path
import unittest
import numpy as np
from sofa_runtime import Sofa, PLUGINS, NativeMessages, require_native_health
from sofa_contact import add_contact_pipeline

ROOT = Path(__file__).resolve().parent


def impact(preserve):
    physics = json.loads((ROOT / 'mechanics-feature-contact.json').read_text())
    physics['contact']['preserveContactFeatures'] = preserve
    root = Sofa.Core.Node('nearby_contact_features')
    root.gravity = [0, 0, 0]
    root.dt = .001
    root.addObject('RequiredPlugin', pluginName=PLUGINS)
    add_contact_pipeline(root, physics)
    points = [[0, 0, 1e-6], [5e-5, 0, 2e-7]]
    body = root.addChild('masses')
    body.addObject('EulerImplicitSolver', rayleighMass=0, rayleighStiffness=0)
    body.addObject('SparseLDLSolver', name='solver', template='CompressedRowSparseMatrixMat3x3d')
    body.addObject('PointSetTopologyContainer', position=points)
    state = body.addObject('MechanicalObject', template='Vec3d', position=points,
                           velocity=[[0, 0, -.001]] * 2)
    body.addObject('UniformMass', totalMass=.02)
    body.addObject('LinearSolverConstraintCorrection', linearSolver='@solver')
    load = body.addObject('ConstantForceField', indices=[0, 1], totalForce=[0, 0, 0])
    body.addObject('PointCollisionModel', selfCollision=True)
    plane = root.addChild('plane')
    plane_points = [[-.01, -.01, 0], [.03, -.01, 0], [-.01, .03, 0]]
    plane.addObject('TriangleSetTopologyContainer', position=plane_points, triangles=[[0, 1, 2]])
    plane.addObject('MechanicalObject', template='Vec3d', position=plane_points)
    plane.addObject('TriangleCollisionModel', simulated=False, moving=False)
    with NativeMessages() as messages:
        try:
            Sofa.Simulation.initRoot(root)
            Sofa.Simulation.animate(root, .001)
            health = require_native_health(root, messages, [])
            result = {'points': state.position.array().copy(), 'health': health}
            if preserve:
                load.totalForce.value = [0, 0, .002]
                for _ in range(200):
                    before = state.position.array().copy()
                    Sofa.Simulation.animate(root, .001)
                    health = require_native_health(root, messages, [])
                    np.testing.assert_allclose((state.position.array() - before) / .001,
                                               state.velocity.array(), rtol=0, atol=1e-10)
                    assert state.position.array()[:, 2].min() >= 1e-6 - 1e-10
                result.update(released=health['constraints'] == 0,
                              finalHeight=float(state.position.array()[:, 2].min()))
            return result
        finally:
            Sofa.Simulation.unload(root)


class ContactFeatureTests(unittest.TestCase):
    def test_nearby_independent_contacts_are_not_spatially_merged(self):
        native = impact(False)
        self.assertLess(float(native['points'][:, 2].min()), 0,
                        'Control must expose the native spatial-merge defect')
        fixed = impact(True)
        self.assertGreaterEqual(float(fixed['points'][:, 2].min()), 1e-6 - 1e-10)
        self.assertEqual(fixed['health']['constraints'], 6)
        self.assertGreater(fixed['health']['maximumConstraintMultiplier'], 1e-12)
        self.assertTrue(fixed['released'])
        self.assertGreater(fixed['finalHeight'], .0005)


if __name__ == '__main__':
    unittest.main()
