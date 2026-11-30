"""Engine-independent reference integrals and acceptance measurements for the tissue volume."""
import numpy as np


class Tissue:
    def __init__(self, source):
        self.source = source
        self.rest = np.asarray(source['solid']['points'], dtype=float)
        self.cells = np.asarray([element['nodes'] for element in source['solid']['elements']])
        self.regions = np.asarray([element['region'] for element in source['solid']['elements']])
        self.reference = self.matrices(self.rest)
        self.determinants = np.linalg.det(self.reference)
        if np.any(self.determinants <= 0):
            raise ValueError('Reference tissue contains inverted or degenerate tetrahedra')
        self.inverse = np.linalg.inv(self.reference)
        self.volumes = self.determinants / 6
        self.nodal_volume = np.zeros(len(self.rest))
        self.mass = np.zeros(len(self.rest))
        materials = source['dimensions']['materials']
        density = np.asarray([materials[region]['density'] for region in self.regions])
        for side in range(4):
            np.add.at(self.nodal_volume, self.cells[:, side], self.volumes / 4)
            np.add.at(self.mass, self.cells[:, side], density * self.volumes / 4)
        self.strain_limits = np.asarray([materials[region]['maximumStrain'] for region in self.regions])
        entry = source['entry']
        self.basis = np.stack([entry['normal'], entry['tangent'], -np.asarray(entry['binormal'])], axis=1)
        if not np.allclose(self.basis.T @ self.basis, np.eye(3), atol=1e-12):
            raise ValueError('Entrance reference frame must be orthonormal')
        sides = source['grid']['sides']
        self.entrance = source['solid']['wallInner'][:sides] + source['solid']['wallOuter'][:sides]

    def matrices(self, positions):
        vertices = positions[self.cells]
        return np.stack([vertices[:, side] - vertices[:, 0] for side in [1, 2, 3]], axis=2)

    def support_stiffness(self, total):
        return total * self.nodal_volume / self.nodal_volume.sum()

    def require_positive_segment(self, start, end):
        """Check the full cubic determinant along the linear motion, including its extrema."""
        matrix = self.matrices(start)
        delta = self.matrices(end) - matrix
        a, b, c = (matrix[:, :, index] for index in range(3))
        da, db, dc = (delta[:, :, index] for index in range(3))
        det = lambda x, y, z: np.einsum('ij,ij->i', x, np.cross(y, z))
        coefficients = np.asarray([det(a, b, c),
                                   det(da, b, c) + det(a, db, c) + det(a, b, dc),
                                   det(da, db, c) + det(da, b, dc) + det(a, db, dc),
                                   det(da, db, dc)]) / self.determinants
        c0, c1, c2, c3 = coefficients
        minimum = np.minimum(c0, coefficients.sum(axis=0))
        qa, qb, qc = 3 * c3, 2 * c2, c1
        discriminant = qb * qb - 4 * qa * qc
        quadratic = (qa != 0) & (discriminant >= 0)
        q = -.5 * (qb + np.where(qb >= 0, 1, -1) * np.sqrt(np.maximum(0, discriminant)))
        roots = [np.divide(q, qa, out=np.full_like(qa, np.nan), where=quadratic),
                 np.divide(qc, q, out=np.full_like(qa, np.nan), where=quadratic & (q != 0)),
                 np.divide(-qc, qb, out=np.full_like(qa, np.nan), where=(qa == 0) & (qb != 0))]
        for root in roots:
            value = ((c3 * root + c2) * root + c1) * root + c0
            minimum = np.minimum(minimum, np.where((root > 0) & (root < 1), value, np.inf))
        result = float(minimum.min())
        if not np.isfinite(result) or result <= 0:
            raise ValueError('Tetrahedron inverts or degenerates within the proposed motion segment')
        return result

    def measure(self, positions):
        matrix = self.matrices(positions)
        principal = np.linalg.svd(matrix @ self.inverse, compute_uv=False)
        return {'maximumDisplacement': float(np.max(np.linalg.norm(positions - self.rest, axis=1))),
                'minimumVolumeRatio': float(np.min(np.linalg.det(matrix) / self.determinants)),
                'strainRatio': float(np.max(np.maximum(0, principal[:, 0] - 1) / self.strain_limits)),
                'maximumPrincipalStretch': float(np.max(principal[:, 0]))}
