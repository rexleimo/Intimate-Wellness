"""Load the experimental native viscosity and bind reference volume integrals."""
from pathlib import Path
import numpy as np
from sofa_runtime import SofaRuntime
from viscosity import StrainRateViscosity

ROOT = Path(__file__).resolve().parent


def add_strain_rate_viscosity(node, tissue, coefficient, *, basis=None):
    library = ROOT / 'native/build/Release/PelvicViscosity.dll'
    if not library.exists():
        raise RuntimeError('Build the independent native viscosity plugin before using this candidate')
    SofaRuntime.importPlugin(str(library))
    law = StrainRateViscosity(tissue, coefficient)
    gradients = law.gradients
    if basis is not None:
        if np.shape(basis) != (3, 3) or not np.allclose(basis.T @ basis, np.eye(3), atol=1e-12):
            raise ValueError('Viscosity coordinate basis must be orthonormal')
        gradients = gradients @ basis
    return node.addObject('StrainRateDampingForceField', name='strainRateViscosity',
                          tetrahedra=tissue.cells.tolist(), gradients=gradients.reshape(-1, 3).tolist(),
                          volumes=tissue.volumes.tolist(), shear=law.mu.tolist(), lame=law.lam.tolist(),
                          coefficient=coefficient)
