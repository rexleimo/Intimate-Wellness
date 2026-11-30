"""Check that the independent CCD backend rejects tunneling despite clear endpoints."""
import unittest
import ipctk
import numpy as np
from surface_contact import SurfaceContact


class ContinuousContactTests(unittest.TestCase):
    def test_two_clear_triangles_cannot_pass_through_each_other(self):
        points = np.asarray([[-1, -1, 0], [1, -1, 0], [0, 1, 0],
                             [-.2, -.2, 1], [.2, -.2, 1], [0, .2, 1]], dtype=float)
        source = {'solid': {'points': points.tolist()}, 'parts': [
            {'nodes': list(range(6)), 'faces': [[0, 1, 2], [3, 4, 5]]}]}
        guard = SurfaceContact(source)
        target = points.copy()
        target[3:, 2] = -1
        self.assertFalse(ipctk.has_intersections(guard.mesh, target))
        with self.assertRaisesRegex(ValueError, 'Continuous boundary collision'):
            guard.require_clear_segment(points, target)
        self.assertEqual(guard.checked_segments, 0)

    def test_separated_motion_is_accepted(self):
        points = np.asarray([[0, 0, 0], [1, 0, 0], [0, 1, 0],
                             [0, 0, 1], [1, 0, 1], [0, 1, 1]], dtype=float)
        source = {'solid': {'points': points.tolist()}, 'parts': [
            {'nodes': list(range(6)), 'faces': [[0, 1, 2], [3, 4, 5]]}]}
        guard = SurfaceContact(source)
        guard.require_clear_segment(points, points + [0, 0, .25])
        self.assertEqual(guard.checked_segments, 1)

    def test_close_approach_is_certified_with_unchanged_ccd_parameters(self):
        points = np.asarray([[0, 0, 0], [.01, 0, 0], [0, .01, 0],
                             [.001, .001, .0008], [.002, .001, .0008], [.001, .002, .0008]])
        target = points.copy()
        target[3:, 2] = 13e-6
        rotation = np.asarray([[1, 0, 0], [0, .6, -.8], [0, .8, .6]])
        points, target = points @ rotation.T, target @ rotation.T
        source = {'solid': {'points': points.tolist()}, 'parts': [
            {'nodes': list(range(6)), 'faces': [[0, 1, 2], [3, 4, 5]]}]}
        guard = SurfaceContact(source)
        # Separation is exactly linear and remains >=13 micrometres throughout.
        # The default broad query conservatively stops at 100 micrometres.
        self.assertFalse(ipctk.is_step_collision_free(guard.mesh, points, target))
        guard.require_clear_segment(points, target)
        self.assertEqual(guard.checked_segments, 1)

    def test_contact_at_final_endpoint_is_rejected(self):
        points = np.asarray([[0, 0, 0], [.01, 0, 0], [0, .01, 0],
                             [.001, .001, .0008], [.002, .001, .0008], [.001, .002, .0008]])
        source = {'solid': {'points': points.tolist()}, 'parts': [
            {'nodes': list(range(6)), 'faces': [[0, 1, 2], [3, 4, 5]]}]}
        guard = SurfaceContact(source)
        target = points.copy()
        target[3:, 2] = 0
        with self.assertRaisesRegex(ValueError, 'Continuous boundary collision'):
            guard.require_clear_segment(points, target)
        self.assertEqual(guard.checked_segments, 0)


if __name__ == '__main__':
    unittest.main()
