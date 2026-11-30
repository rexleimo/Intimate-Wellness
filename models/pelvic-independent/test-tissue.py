"""Physical integration invariants and an endpoint-only inversion counterexample."""
import unittest
import numpy as np
from tissue import Tissue


def source(points, cells):
    return {'solid': {'points': points, 'elements': [{'nodes': cell, 'region': 'vagina'} for cell in cells],
                      'wallInner': [0], 'wallOuter': [1]},
            'dimensions': {'materials': {'vagina': {'density': 1000, 'maximumStrain': 1.2}}},
            'entry': {'normal': [1, 0, 0], 'tangent': [0, 1, 0], 'binormal': [0, 0, -1]}, 'grid': {'sides': 1}}


class TissueTests(unittest.TestCase):
    def setUp(self):
        self.points = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]]
        self.tissue = Tissue(source(self.points, [[0, 1, 2, 3]]))

    def test_support_integrates_affine_displacement_independently_of_edge_refinement(self):
        refined = Tissue(source(self.points + [[.5, 0, 0]], [[0, 4, 2, 3], [4, 1, 2, 3]]))
        for tissue in [self.tissue, refined]:
            force = (tissue.support_stiffness(50)[:, None] * tissue.rest).sum(axis=0)
            np.testing.assert_allclose(force, [12.5, 12.5, 12.5], atol=1e-12)
            self.assertAlmostEqual(tissue.mass.sum(), 1000 / 6)

    def test_positive_endpoints_do_not_hide_an_intermediate_zero_volume(self):
        target = self.tissue.rest * [-1, -1, 1]
        self.assertGreater(self.tissue.measure(target)['minimumVolumeRatio'], 0)
        with self.assertRaisesRegex(ValueError, 'within the proposed motion'):
            self.tissue.require_positive_segment(self.tissue.rest, target)

    def test_translation_preserves_volume_throughout_segment(self):
        minimum = self.tissue.require_positive_segment(self.tissue.rest, self.tissue.rest + [.4, -.8, .3])
        self.assertAlmostEqual(minimum, 1)


if __name__ == '__main__':
    unittest.main()
