"""Behavioral checks for candidate dissipation and native implicit assembly."""
import unittest
import numpy as np
from tissue import Tissue
from viscosity import StrainRateViscosity
from sofa_runtime import Sofa, PLUGINS, NativeMessages
from sofa_viscosity import add_strain_rate_viscosity


def reference(*, shared_face=False):
    points = [[0, 0, 0], [.01, 0, 0], [0, .01, 0], [0, 0, .01]]
    elements = [{'nodes': [0, 1, 2, 3], 'region': 'vagina'}]
    if shared_face:
        points.append([.01, .01, .01])
        elements.append({'nodes': [1, 2, 3, 4], 'region': 'vagina'})
    return Tissue({'solid': {'points': points,
                            'elements': elements, 'wallInner': [], 'wallOuter': []},
                   'dimensions': {'materials': {'vagina': {'young': 20000, 'poisson': .45, 'density': 1000, 'maximumStrain': 1.2}}},
                   'grid': {'sides': 0}, 'entry': {'normal': [1, 0, 0], 'tangent': [0, 1, 0], 'binormal': [0, 0, -1]}})


class ViscosityTests(unittest.TestCase):
    def setUp(self):
        self.tissue = reference()
        self.law = StrainRateViscosity(self.tissue, .01)

    def test_dissipation_and_matrix_agree_under_large_deformation(self):
        random = np.random.default_rng(137)
        for _ in range(20):
            deformation = np.diag(np.exp(random.uniform(-2, 1, size=3)))
            deformation[0, 1] = random.uniform(-1, 1)
            points = self.tissue.rest @ deformation.T
            velocity = random.normal(size=(4, 3))
            matrix = self.law.matrix(points).toarray()
            self.assertGreaterEqual(np.linalg.eigvalsh(matrix).min(), -1e-10)
            self.assertAlmostEqual(velocity.ravel() @ matrix @ velocity.ravel(), self.law.power(points, velocity), places=10)

    def test_rigid_translation_and_rotation_have_no_internal_drag(self):
        points = self.tissue.rest @ np.asarray([[.4, .3, 0], [0, 1, 0], [0, 0, 1.5]])
        velocity = np.cross([2., -1., 3.], points) + [.3, -.2, .1]
        np.testing.assert_allclose(self.law.matrix(points) @ velocity.ravel(), 0, atol=1e-13)
        self.assertLess(self.law.power(points, velocity), 1e-25)

    def test_native_step_matches_implicit_velocity_system(self):
        for deformation in [np.eye(3), np.diag([.4, 1., 1.5]),
                            np.asarray([[1., .6, 0], [0, .7, 0], [0, 0, 1.2]])]:
            with self.subTest(deformation=deformation.tolist()):
                self.check_native_step(deformation)

    def test_free_motion_constraint_path_matches_implicit_velocity_system(self):
        self.check_native_step(np.asarray([[.8, .3, 0], [0, 1.2, 0], [0, 0, .6]]), free_motion=True)

    def test_native_material_frame_rotation_preserves_damping(self):
        basis = np.asarray([[0., 1., 0.], [0., 0., 1.], [1., 0., 0.]])
        self.check_native_step(np.diag([.4, 1., 1.5]), basis=basis)

    def test_shared_face_assembly_sums_both_element_contributions(self):
        self.tissue = reference(shared_face=True)
        self.law = StrainRateViscosity(self.tissue, .01)
        self.check_native_step(np.asarray([[.7, .4, 0], [0, 1.2, .3], [0, 0, .9]]), free_motion=True)

    def check_native_step(self, deformation, *, free_motion=False, basis=None):
        transform = np.eye(3) if basis is None else basis
        random = np.random.default_rng(29)
        velocity = random.normal(size=self.tissue.rest.shape) * .01
        dt = .001
        mass = np.repeat(self.tissue.mass, 3)
        points = self.tissue.rest @ deformation.T
        with NativeMessages() as messages:
            root = Sofa.Core.Node('viscosity_assembly')
            root.gravity = [0, 0, 0]
            root.dt = dt
            root.addObject('RequiredPlugin', pluginName=PLUGINS)
            root.addObject('FreeMotionAnimationLoop' if free_motion else 'DefaultAnimationLoop')
            if free_motion:
                root.addObject('BlockGaussSeidelConstraintSolver', tolerance=1e-10, maxIterations=10000,
                               allVerified=False, scaleTolerance=False)
            root.addObject('EulerImplicitSolver', rayleighMass=0, rayleighStiffness=0)
            root.addObject('SparseLDLSolver', name='solver', template='CompressedRowSparseMatrixMat3x3d')
            root.addObject('TetrahedronSetTopologyContainer', position=(self.tissue.rest @ transform).tolist(),
                           tetrahedra=self.tissue.cells.tolist())
            state = root.addObject('MechanicalObject', template='Vec3d', position=(self.tissue.rest @ transform).tolist(),
                                   velocity=(velocity @ transform).tolist())
            if free_motion:
                root.addObject('LinearSolverConstraintCorrection', linearSolver='@solver')
            root.addObject('DiagonalMass', vertexMass=self.tissue.mass.tolist())
            add_strain_rate_viscosity(root, self.tissue, .01, basis=basis)
            try:
                Sofa.Simulation.initRoot(root)
                state.position.value = (points @ transform).tolist()
                for _ in range(5):
                    old_velocity = (state.velocity.array().copy() @ transform.T).ravel()
                    matrix = self.law.matrix(state.position.array() @ transform.T).toarray()
                    expected = np.linalg.solve(np.diag(mass) + dt * matrix, mass * old_velocity)
                    Sofa.Simulation.animate(root, dt)
                    np.testing.assert_allclose((state.velocity.array() @ transform.T).ravel(), expected, rtol=1e-9, atol=1e-12)
                    self.assertLess(np.sum(mass * expected**2), np.sum(mass * old_velocity**2))
            finally:
                Sofa.Simulation.unload(root)
            self.assertEqual(messages.failures, [])


if __name__ == '__main__':
    unittest.main()
