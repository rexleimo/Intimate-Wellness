"""Constitutive correctness and explicit limits; not pelvic loading tests."""
import unittest
import numpy as np
from gent_candidate import GentCandidate


class GentTests(unittest.TestCase):
    def setUp(self):
        self.material = GentCandidate(20000, .45, 5)
        self.rng = np.random.default_rng(37)

    def test_rest_and_linear_moduli_for_all_regions(self):
        for young in [20000, 80000, 30000]:
            for jm in [2, 5, 20]:
                material = GentCandidate(young, .45, jm)
                self.assertEqual(material.energy(np.eye(3)), 0)
                np.testing.assert_allclose(material.stress(np.eye(3)), 0, atol=1e-10)
                for _ in range(6):
                    h = self.rng.normal(size=(3, 3))
                    lame = material.bulk - 2 * material.shear / 3
                    expected = material.shear * (h + h.T) + lame * np.trace(h) * np.eye(3)
                    np.testing.assert_allclose(material.tangent(np.eye(3), h), expected, rtol=1e-12, atol=1e-9)

    def test_energy_gradient_and_stress_tangent(self):
        states = [np.diag([.75, 1.1, 1.15]), np.diag([1.8, .8, .8]),
                  np.array([[1, 2.05, .1], [0, 1, 0], [0, 0, 1]])]
        for f in states:
            for _ in range(6):
                h = self.rng.normal(size=(3, 3))
                h /= np.linalg.norm(h)
                step = 1e-6
                dw = (self.material.energy(f + step*h) - self.material.energy(f - step*h)) / (2*step)
                expected = float(np.sum(self.material.stress(f)*h))
                self.assertAlmostEqual(dw / max(1, abs(expected)), expected / max(1, abs(expected)), delta=2e-7)
                dp = (self.material.stress(f + step*h) - self.material.stress(f - step*h)) / (2*step)
                np.testing.assert_allclose(self.material.tangent(f, h), dp, rtol=2e-7, atol=2e-4)

    def test_objectivity_isotropy_and_energy_hessian_symmetry(self):
        q, _ = np.linalg.qr(self.rng.normal(size=(3, 3)))
        r, _ = np.linalg.qr(self.rng.normal(size=(3, 3)))
        f = np.array([[1.4, .3, 0], [0, .8, .2], [0, 0, .95]])
        self.assertAlmostEqual(self.material.energy(q @ f @ r), self.material.energy(f), delta=1e-8)
        np.testing.assert_allclose(self.material.stress(q @ f @ r), q @ self.material.stress(f) @ r, rtol=1e-12, atol=1e-8)
        h, g = self.rng.normal(size=(2, 3, 3))
        np.testing.assert_allclose(self.material.tangent(q @ f @ r, q @ h @ r),
                                   q @ self.material.tangent(f, h) @ r, rtol=1e-12, atol=1e-8)
        self.assertAlmostEqual(float(np.sum(h*self.material.tangent(f, g))),
                               float(np.sum(g*self.material.tangent(f, h))), delta=1e-8)

    def test_closed_form_simple_shear_stiffening(self):
        previous_stiffness = 0
        for fraction in [.01, .25, .8, .99, .9999]:
            gamma = np.sqrt(self.material.jm * fraction)
            f = np.eye(3)
            f[0, 1] = gamma
            h = np.zeros((3, 3))
            h[0, 1] = 1
            expected_stress = self.material.shear * gamma / (1-fraction)
            expected_stiffness = self.material.shear * (1+fraction) / (1-fraction)**2
            self.assertAlmostEqual(self.material.stress(f)[0, 1] / expected_stress, 1, delta=1e-10)
            stiffness = self.material.tangent(f, h)[0, 1]
            self.assertAlmostEqual(stiffness / expected_stiffness, 1, delta=1e-10)
            self.assertGreater(stiffness, previous_stiffness)
            previous_stiffness = stiffness

    def test_invalid_material_and_deformation_rejected(self):
        for inputs in [(0, .45, 5), (20000, .5, 5), (20000, -1, 5), (20000, .45, 0), (20000, .45, np.nan)]:
            with self.assertRaises(ValueError):
                GentCandidate(*inputs)
        invalid = [np.zeros((3, 3)), np.diag([-1, 1, 1]), np.full((3, 3), np.nan),
                   np.array([[1, 3, 0], [0, 1, 0], [0, 0, 1]])]
        for f in invalid:
            for method in [self.material.energy, self.material.stress]:
                with self.assertRaises(ValueError):
                    method(f)

    def test_invariant_limit_does_not_bound_principal_stretch(self):
        # Pure dilation has Ibar=3 at any scale. A finite Jm is not a 2.2 stretch gate.
        f = 3 * np.eye(3)
        self.assertGreater(np.linalg.svd(f, compute_uv=False).max(), 2.2)
        self.assertTrue(np.isfinite(self.material.energy(f)))
        self.assertTrue(np.isfinite(self.material.stress(f)).all())


if __name__ == '__main__':
    unittest.main()
