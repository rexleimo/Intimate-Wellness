"""Independent constitutive reference; not installed in the pelvic scene.

W = -mu*Jm/2*log(1-(Ibar-3)/Jm) + K/4*(J**2-1-2*log(J)),
Ibar = J**(-2/3)*(F:F). Jm is an explicit, uncalibrated material input;
it is not read from a principal-stretch acceptance limit.
"""
from dataclasses import dataclass
import numpy as np


@dataclass(frozen=True)
class GentCandidate:
    young: float
    poisson: float
    jm: float

    def __post_init__(self):
        if not np.isfinite([self.young, self.poisson, self.jm]).all() or not (
                self.young > 0 and -1 < self.poisson < .5 and self.jm > 0):
            raise ValueError('Gent requires finite E > 0, -1 < nu < 0.5 and Jm > 0')

    @property
    def shear(self):
        return self.young / (2 * (1 + self.poisson))

    @property
    def bulk(self):
        return self.young / (3 * (1 - 2 * self.poisson))

    def _state(self, deformation):
        f = np.asarray(deformation, dtype=float)
        if f.shape != (3, 3) or not np.isfinite(f).all():
            raise ValueError('Gent requires a finite 3x3 deformation gradient')
        j = float(np.linalg.det(f))
        if not np.isfinite(j) or j <= 0:
            raise ValueError('Gent requires positive volume')
        scale, i1 = j ** (-2 / 3), float(np.sum(f * f))
        fraction = (scale * i1 - 3) / self.jm
        if not np.isfinite(fraction) or fraction >= 1:
            raise ValueError('Gent limiting invariant reached')
        return f, j, scale, i1, fraction, np.linalg.inv(f).T

    def energy(self, deformation):
        _, j, _, _, fraction, _ = self._state(deformation)
        logj = np.log(j)
        return float(-.5 * self.shear * self.jm * np.log1p(-fraction)
                     + .25 * self.bulk * (np.expm1(2 * logj) - 2 * logj))

    def stress(self, deformation):
        """First Piola stress (Pa), derivative of reference-volume energy."""
        f, j, scale, i1, fraction, inverse_t = self._state(deformation)
        return (self.shear * scale / (1 - fraction) * (f - i1 / 3 * inverse_t)
                + .5 * self.bulk * (j*j - 1) * inverse_t)

    def tangent(self, deformation, direction):
        """Exact directional derivative dP/dF[direction]; no PSD projection."""
        f, j, scale, i1, fraction, inverse_t = self._state(deformation)
        h = np.asarray(direction, dtype=float)
        if h.shape != (3, 3) or not np.isfinite(h).all():
            raise ValueError('Gent requires a finite 3x3 tangent direction')
        trace = np.sum(inverse_t * h)
        di1 = 2 * np.sum(f * h)
        dinverse = -inverse_t @ h.T @ inverse_t
        dibar = scale * (di1 - 2 / 3 * i1 * trace)
        a = self.shear * scale / (1 - fraction)
        da = a * (-2 / 3 * trace + dibar / (self.jm * (1 - fraction)))
        b, db = .5 * self.bulk * (j*j - 1), self.bulk * j*j * trace
        return (da * (f - i1 / 3 * inverse_t)
                + a * (h - di1 / 3 * inverse_t - i1 / 3 * dinverse)
                + db * inverse_t + b * dinverse)
