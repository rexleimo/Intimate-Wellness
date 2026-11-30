"""Objective Green-strain-rate viscosity for an experimental finite-strain solid.

R = beta*V*(mu*Edot:Edot + lambda/2*tr(Edot)^2),
Edot = sym(F.T*Fdot). The velocity Hessian is positive semidefinite for the
declared Lamé coefficients. This replaces tangent-Hessian Rayleigh damping;
equal beta does not make the two laws equivalent at finite deformation.
"""
import numpy as np
from scipy.sparse import coo_matrix


class StrainRateViscosity:
    def __init__(self, tissue, coefficient):
        if not np.isfinite(coefficient) or coefficient < 0:
            raise ValueError('Viscosity coefficient must be finite and nonnegative')
        self.tissue = tissue
        self.coefficient = coefficient
        self.gradients = np.concatenate([-tissue.inverse.sum(axis=1)[:, None, :], tissue.inverse], axis=1)
        materials = tissue.source['dimensions']['materials']
        young = np.asarray([materials[region]['young'] for region in tissue.regions])
        poisson = np.asarray([materials[region]['poisson'] for region in tissue.regions])
        self.mu = young / (2 * (1 + poisson))
        self.lam = young * poisson / ((1 + poisson) * (1 - 2 * poisson))
        if np.any(self.mu <= 0) or np.any(self.lam < 0):
            raise ValueError('This candidate requires positive shear and nonnegative Lamé lambda')
        self.dofs = (3 * tissue.cells[:, :, None] + np.arange(3)).reshape(-1, 12)

    def matrix(self, positions):
        deformation = self.tissue.matrices(positions) @ self.tissue.inverse
        # B maps twelve element velocities to nine symmetric strain-rate entries.
        b = np.empty((len(deformation), 9, 12))
        for vertex in range(4):
            gradient = self.gradients[:, vertex]
            for axis in range(3):
                term = np.einsum('ti,tj->tij', deformation[:, axis], gradient)
                b[:, :, 3 * vertex + axis] = ((term + term.swapaxes(1, 2)) / 2).reshape(-1, 9)
        trace = b[:, [0, 4, 8]].sum(axis=1)
        local = (2 * self.mu[:, None, None] * np.einsum('tki,tkj->tij', b, b) +
                 self.lam[:, None, None] * np.einsum('ti,tj->tij', trace, trace))
        local *= (self.coefficient * self.tissue.volumes)[:, None, None]
        rows = np.repeat(self.dofs, 12, axis=1).ravel()
        columns = np.tile(self.dofs, (1, 12)).ravel()
        size = self.tissue.rest.size
        return coo_matrix((local.ravel(), (rows, columns)), shape=(size, size)).tocsr()

    def power(self, positions, velocity):
        deformation = self.tissue.matrices(positions) @ self.tissue.inverse
        rate = self.tissue.matrices(velocity) @ self.tissue.inverse
        strain_rate = deformation.swapaxes(1, 2) @ rate
        strain_rate = (strain_rate + strain_rate.swapaxes(1, 2)) / 2
        density = 2 * self.mu * np.sum(strain_rate**2, axis=(1, 2)) + self.lam * np.trace(strain_rate, axis1=1, axis2=2)**2
        return float(self.coefficient * np.sum(self.tissue.volumes * density))
