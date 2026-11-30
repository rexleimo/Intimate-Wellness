"""Behavioral checks for anatomical spaces and the product-only boundary."""
import json
from pathlib import Path
import unittest
import tempfile
from types import SimpleNamespace
from unittest.mock import patch
import numpy as np
from scipy.spatial import cKDTree
from mesh_checks import collision_mesh, step_is_separated
from section_geometry import tissue_section
import prepare_view
from trajectory_store import TrajectoryStore, read_trajectory
from display_geometry import DisplayGeometry, material_section
from resume_state import load_resume
from build_prop import surface_fidelity

ROOT = Path(__file__).parent


def inside_tissue(body, point):
    point = np.array(point)
    vertices = np.array(body['points'])[np.array(body['tetrahedra'])]
    possible = np.all(point >= vertices.min(axis=1) - 1e-10, axis=1) & np.all(point <= vertices.max(axis=1) + 1e-10, axis=1)
    v = vertices[possible]
    matrix = np.stack([v[:, i] - v[:, 0] for i in [1, 2, 3]], axis=2)
    bary = np.linalg.solve(matrix, (point - v[:, 0])[..., None])[..., 0]
    return bool(np.any((bary.min(axis=1) >= -1e-7) & (bary.sum(axis=1) <= 1 + 1e-7)))


class AnatomyChecks(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.model = json.loads((ROOT / 'output/anatomy.json').read_text())
        cls.body = cls.model['bodies'][0]

    def test_vaginal_lumen_is_empty_but_wall_is_solid(self):
        self.assertFalse(inside_tissue(self.body, [0, -.012, .040]))
        self.assertTrue(inside_tissue(self.body, [.0155, -.012, .040]))

    def test_cervix_has_solid_projection_and_small_canal(self):
        self.assertTrue(inside_tissue(self.body, [.005, -.012, .070]))
        self.assertFalse(inside_tissue(self.body, [0, -.013, .070]))

    def test_uterine_cavity_has_closed_fundus(self):
        self.assertFalse(inside_tissue(self.body, [0, .037, .107]))
        self.assertTrue(inside_tissue(self.body, [0, .055, .108]))

    def test_entry_surround_shares_nodes_and_remote_anchors_leave_lumen_free(self):
        cells, regions = np.asarray(self.body['tetrahedra']), np.asarray(self.body['regions'])
        surround = np.unique(cells[regions == 'perineum'])
        wall = np.unique(cells[regions == 'vagina'])
        self.assertGreater(len(np.intersect1d(surround, wall)), 50)
        anchors = np.asarray(self.body['fixedNodes'])
        self.assertGreater(len(anchors), 20)
        self.assertTrue(np.all(np.linalg.norm(np.asarray(self.body['points'])[anchors], axis=1) > .03))

    def test_tissue_cut_preserves_open_lumen(self):
        section = tissue_section(self.body)
        triangles = np.asarray(section['points'])[section['faces']][:, :, 1:]
        for yz, expected in [([-.012, .040], False), ([-.018, .040], True)]:
            vectors = np.stack([triangles[:, i]-triangles[:, 0] for i in [1, 2]], axis=2)
            valid = np.abs(np.linalg.det(vectors)) > 1e-15
            bary = np.linalg.solve(vectors[valid], (np.asarray(yz)-triangles[valid, 0])[..., None])[..., 0]
            covered = np.any((bary.min(axis=1) >= -1e-7) & (bary.sum(axis=1) <= 1+1e-7))
            self.assertEqual(bool(covered), expected, f'Section coverage at {yz}')

    def test_collision_mesh_excludes_internal_fem_nodes(self):
        mesh, full = collision_mesh(self.model['bodies'])
        boundary_count = sum(len(np.unique(b['faces'])) for b in self.model['bodies'])
        self.assertEqual(len(mesh.vertices(full)), boundary_count)
        self.assertLess(boundary_count, len(full))

    def test_original_prop_surface_is_retained(self):
        catalogue = json.loads((ROOT / 'inputs/props.json').read_text())
        self.assertEqual(len(catalogue['profiles']), 24)
        source = next(p for p in catalogue['profiles'] if p['family'] == 'original' and p['size'] == 'S')
        prop = json.loads((ROOT / 'output/prop-original-S.json').read_text())
        self.assertEqual(prop['length'], .22)
        self.assertEqual(prop['geometryHash'], source['geometryHash'])
        axis = np.array(prop['axis'])
        theta = np.arctan2(-axis[1], axis[2])
        rotation = np.array([[1, 0, 0], [0, np.cos(theta), -np.sin(theta)], [0, np.sin(theta), np.cos(theta)]])
        expected = np.array(source['positions']).reshape(-1, 3) @ rotation.T - axis * (.22 + prop['initialGap'])
        surface = np.array(prop['points'])[np.unique(prop['faces'])]
        distance, _ = cKDTree(surface).query(expected)
        self.assertLess(float(distance.max()), 1e-9)
        reverse, _ = cKDTree(expected).query(surface)
        self.assertLess(float(reverse.max()), 1e-9)

    def test_cross_section_has_closed_outer_and_inner_wall_loops(self):
        section = tissue_section(self.body, axis=2, coordinate=.04)
        faces = np.asarray(section['faces'])
        edges, count = np.unique(np.sort(np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]]), axis=1), axis=0, return_counts=True)
        boundary = edges[count == 1]
        nodes, degree = np.unique(boundary, return_counts=True)
        self.assertTrue(np.all(degree == 2), 'Cross-section boundary is open or branched')
        remaining = set(nodes)
        loops = 0
        while remaining:
            pending = [remaining.pop()]
            loops += 1
            while pending:
                node = pending.pop()
                for neighbor in boundary[np.any(boundary == node, axis=1)].reshape(-1):
                    if neighbor in remaining:
                        remaining.remove(neighbor)
                        pending.append(neighbor)
        self.assertEqual(loops, 2, 'Expected closed outer wall and hollow inner lumen')

    def test_viewer_export_rejects_geometry_from_another_run(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / 'output/run').mkdir(parents=True)
            (root / 'output/anatomy.json').write_text('{"bodies": []}')
            (root / 'output/run/report.json').write_text(json.dumps({'inputs': {'output/anatomy.json': 'wrong-hash'}}))
            with patch.object(prepare_view, 'ROOT', root):
                with self.assertRaisesRegex(ValueError, 'Geometry changed'):
                    prepare_view.export('run')
            self.assertFalse((root / 'output/preview.json').exists())


class PropSurfaceChecks(unittest.TestCase):
    def setUp(self):
        self.source = np.array([[0., 0, 0], [1., 0, 0], [0., 1., 0]])
        self.points = np.vstack([self.source, [[1/3, 1/3, 0]]])
        self.faces = np.array([[0, 1, 3], [1, 2, 3], [2, 0, 3]])

    def test_planar_subdivision_preserves_original_surface(self):
        result = surface_fidelity(self.source, [[0, 1, 2]], self.points, self.faces, [1, 1, 1])
        self.assertTrue(result['sourceSurfacePreserved'])

    def test_rejects_out_of_plane_and_coplanar_surface_distortions(self):
        for moved in [[1/3, 1/3, .00001], [1.2, .3, 0]]:
            points = self.points.copy()
            points[3] = moved
            with self.assertRaisesRegex(ValueError, 'leaves the original'):
                surface_fidelity(self.source, [[0, 1, 2]], points, self.faces, [1, 1, 1])

    def test_rejects_incomplete_or_duplicated_facet_coverage(self):
        for faces in [self.faces[:2], np.concatenate([self.faces, self.faces[:1]])]:
            with self.assertRaisesRegex(ValueError, 'cover every original facet'):
                surface_fidelity(self.source, [[0, 1, 2]], self.points, faces, [1]*len(faces))


class MaterialDisplayChecks(unittest.TestCase):
    def setUp(self):
        self.body = {'name': 'reproductive', 'points': [[-1., 0, 0], [1., 0, 0], [0., 1, 0], [0., 0, 1]],
                     'tetrahedra': [[0, 1, 2, 3]], 'faces': [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]],
                     'regions': ['vagina']}

    def test_cut_remains_attached_under_affine_deformation_with_multiple_bodies(self):
        neighbor = {**self.body, 'name': 'bladder', 'points': (np.asarray(self.body['points'])+[0, 4, 0]).tolist()}
        display = DisplayGeometry([self.body, neighbor])
        rest = np.concatenate([self.body['points'], neighbor['points']])
        matrix = np.array([[1.2, .1, .3], [.1, .7, 0], [0, .2, 1.5]])
        expected = display.positions(rest) @ matrix.T+[.2, .3, .4]
        np.testing.assert_allclose(display.positions(rest @ matrix.T+[.2, .3, .4]), expected, atol=1e-12)
        self.assertEqual(len(expected), display.vertex_count)

    def test_cut_normals_face_removed_tissue_and_keep_open_boundary_connected(self):
        parts = material_section(self.body)
        cap = next(part for part in parts if part['kind'] == 'cut')
        points = np.asarray(cap['points']).reshape(-1, 3)
        triangles = points[np.asarray(cap['faces']).reshape(-1, 3)]
        normals = np.cross(triangles[:, 1]-triangles[:, 0], triangles[:, 2]-triangles[:, 0])
        self.assertTrue(np.all(normals[:, 0] < 0))
        self.assertTrue(np.allclose(points[:, 0], 0))


class ContinuousSeparationChecks(unittest.TestCase):
    def setUp(self):
        self.previous = np.array([[0, 0, 0], [.001, 0, 0], [0, .001, 0],
                                  [.0001, .0001, .0005], [.0011, .0001, .0005], [.0001, .0011, .0005]])
        self.mesh, _ = collision_mesh([{'points': self.previous.tolist(), 'faces': [[0, 1, 2], [3, 4, 5]]}])

    def test_accepts_resolved_contact_without_fractional_gap_inflation(self):
        current = self.previous.copy()
        current[3:, 2] = 4e-6
        self.assertTrue(step_is_separated(self.mesh, self.previous, current))

    def test_rejects_interior_crossing_with_separate_endpoints(self):
        current = self.previous.copy()
        current[3:, 2] = -4e-6
        self.assertFalse(step_is_separated(self.mesh, self.previous, current))

    def test_rejects_positive_gap_below_absolute_minimum(self):
        current = self.previous.copy()
        current[3:, 2] = 1e-9
        self.assertFalse(step_is_separated(self.mesh, self.previous, current))

    def test_stream_export_checks_the_rendered_float32_segment(self):
        body = {'points': self.previous.tolist(), 'faces': [[0, 1, 2], [3, 4, 5]]}
        with tempfile.TemporaryDirectory() as temporary:
            folder = Path(temporary)
            current = self.previous.copy()
            current[3:, 2] = 4e-6
            prepare_view.write_display_frames(folder/'clear.bin', [self.previous, current], list(range(6)), [body], True)
            self.assertEqual((folder/'clear.bin').stat().st_size, 2*6*3*4)
            current[3:, 2] = -4e-6
            with self.assertRaisesRegex(ValueError, 'Float32 display segment'):
                prepare_view.write_display_frames(folder/'crossing.bin', [self.previous, current], list(range(6)), [body], True)


class DiskTrajectoryChecks(unittest.TestCase):
    def test_static_export_cannot_remove_published_playback(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / 'output').mkdir()
            metadata = '{"frameCount": 962, "status": "cycle"}'
            (root / 'output/preview.json').write_text(metadata)
            (root / 'output/trajectory.bin').write_bytes(b'existing playable trajectory')
            with patch.object(prepare_view, 'ROOT', root):
                with self.assertRaisesRegex(ValueError, 'remove existing playback'):
                    prepare_view.export()
            self.assertEqual((root / 'output/preview.json').read_text(), metadata)
            self.assertEqual((root / 'output/trajectory.bin').read_bytes(), b'existing playable trajectory')

    def test_resume_rejects_changed_native_contact_policy(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            folder = root/'output/run'
            folder.mkdir(parents=True)
            original = {'dt': .01, 'travel': .06, 'stiffness': 1., 'rest': False,
                        'contact_distance': .0001, 'contact_resistance': 3e13, 'native_cfl': False}
            (folder/'report.json').write_text(json.dumps({'inputs': {}, 'args': original}))
            for name, value in [('contact_resistance', -1.), ('native_cfl', True)]:
                with self.subTest(setting=name):
                    args = SimpleNamespace(**{**original, name: value})
                    with self.assertRaisesRegex(ValueError, name):
                        load_resume(root, 'run', {}, args)

    def test_resume_rejects_changed_contact_activation_distance(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            folder = root/'output/run'
            folder.mkdir(parents=True)
            original = {'dt': .01, 'travel': .06, 'stiffness': 1., 'rest': False, 'contact_distance': .000005}
            (folder/'report.json').write_text(json.dumps({'inputs': {}, 'args': original}))
            args = SimpleNamespace(**{**original, 'contact_distance': .0001})
            with self.assertRaisesRegex(ValueError, 'contact_distance'):
                load_resume(root, 'run', {}, args)

    def test_frames_survive_close_and_load_as_memory_map(self):
        with tempfile.TemporaryDirectory() as temporary:
            folder = Path(temporary)
            writer = TrajectoryStore(folder, [2, 1])
            positions = np.arange(9, dtype=float).reshape(3, 3)
            writer.append(positions)
            writer.append(positions+1, {'time': .005}, {'nativeFrame': 1, 'time': .005})
            writer.close()
            result = read_trajectory(folder)
            self.assertIsInstance(result, np.memmap)
            np.testing.assert_array_equal(result[0], positions)
            np.testing.assert_array_equal(result[1], positions+1)
            self.assertEqual(json.loads((folder/'trajectory.json').read_text())['checkpoint']['nativeFrame'], 1)
            del result

    def test_rejects_truncated_committed_trajectory(self):
        with tempfile.TemporaryDirectory() as temporary:
            folder = Path(temporary)
            writer = TrajectoryStore(folder, [3])
            writer.append(np.zeros((3, 3)))
            writer.close()
            with (folder/'trajectory.f64').open('r+b') as file:
                file.truncate(8)
            with self.assertRaisesRegex(ValueError, 'file length'):
                read_trajectory(folder)

    def test_display_export_reads_frames_individually_and_preserves_coordinates(self):
        with tempfile.TemporaryDirectory() as temporary:
            folder = Path(temporary)
            writer = TrajectoryStore(folder, [3])
            positions = np.arange(9, dtype=float).reshape(3, 3)*.001
            writer.append(positions)
            writer.append(positions+.0001)
            writer.close()
            trajectory = read_trajectory(folder)
            output = folder/'display.bin'
            prepare_view.write_display_frames(output, trajectory, [0, 2], [], False)
            exported = np.fromfile(output, dtype='<f4').reshape(2, 2, 3)
            np.testing.assert_array_equal(exported[0], positions[[0, 2]].astype('<f4'))
            np.testing.assert_array_equal(exported[1], (positions+.0001)[[0, 2]].astype('<f4'))
            del trajectory


if __name__ == '__main__':
    unittest.main(verbosity=2)
