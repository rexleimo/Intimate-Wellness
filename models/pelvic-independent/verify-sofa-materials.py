"""Constitutive fixtures only: compare native tetra forces with analytic stress laws.

The prescribed homogeneous states below are isolated test inputs, never a tissue
loading/recovery trajectory. Passing verifies parameter interpretation and force
assembly, not biological calibration or a globally inversion-safe integrator.
"""
import hashlib
import json
from pathlib import Path
import numpy as np
from sofa_runtime import Sofa, PLUGINS, NativeMessages

ROOT = Path(__file__).resolve().parent
REST = np.asarray([[0, 0, 0], [.01, 0, 0], [0, .01, 0], [0, 0, .01]])
GRADIENTS = np.asarray([[-1, -1, -1], [1, 0, 0], [0, 1, 0], [0, 0, 1]]) / .01
VOLUME = .01 ** 3 / 6


def analytic(law, deformation, young, poisson):
    mu = young / (2 * (1 + poisson))
    lam = young * poisson / ((1 + poisson) * (1 - 2 * poisson))
    if law == 'StVenantKirchhoff':
        strain = (deformation.T @ deformation - np.eye(3)) / 2
        stress = deformation @ (2 * mu * strain + lam * np.trace(strain) * np.eye(3))
        energy = mu * np.sum(strain * strain) + lam * np.trace(strain) ** 2 / 2
    elif law == 'NeoHookean':
        logj = np.log(np.linalg.det(deformation))
        stress = mu * deformation + (lam * logj - mu) * np.linalg.inv(deformation).T
        energy = mu / 2 * (np.sum(deformation * deformation) - 3) - mu * logj + lam / 2 * logj ** 2
    else:
        raise ValueError('Unsupported diagnostic material')
    return -VOLUME * GRADIENTS @ stress.T, float(energy)


def fixture(law, material, deformation):
    root = Sofa.Core.Node('constitutive_fixture')
    root.gravity = [0, 0, 0]
    root.addObject('RequiredPlugin', pluginName=PLUGINS)
    root.addObject('DefaultAnimationLoop')
    root.addObject('EulerImplicitSolver', rayleighMass=0, rayleighStiffness=0)
    root.addObject('SparseLDLSolver', template='CompressedRowSparseMatrixMat3x3d')
    root.addObject('TetrahedronSetTopologyContainer', position=REST.tolist(), tetrahedra=[[0, 1, 2, 3]])
    state = root.addObject('MechanicalObject', template='Vec3d', position=REST.tolist())
    root.addObject('DiagonalMass', vertexMass=[1, 1, 1, 1])
    young, poisson = material['young'], material['poisson']
    forcefield = root.addObject('TetrahedronHyperelasticityFEMForceField', materialName=law,
                               ParameterSet=[young / (2 * (1 + poisson)), young * poisson / ((1 + poisson) * (1 - 2 * poisson))])
    try:
        Sofa.Simulation.initRoot(root)
        if str(forcefield.componentState.value) != 'Valid':
            raise ValueError('Native material fixture did not initialize')
        state.position.value = (REST @ deformation.T).tolist()
        dt = 1e-12
        Sofa.Simulation.animate(root, dt)
        # Unit nodal masses and negligible time step make M*dv/dt the native
        # assembled force, without relying on internal force-buffer lifetimes.
        return state.velocity.array().copy() / dt
    finally:
        Sofa.Simulation.unload(root)


if __name__ == '__main__':
    materials = json.loads((ROOT / 'dimensions.json').read_text())['materials']
    deformations = [('compression-' + str(s), np.diag([s, 1., 1.])) for s in [1, .99, .9, .5, .1, .01, .001]]
    deformations += [('shear', np.asarray([[1., .2, 0], [0, 1, 0], [0, 0, 1]])),
                     ('rotation', np.asarray([[0., -1, 0], [1, 0, 0], [0, 0, 1]]))]
    records = []
    with NativeMessages() as messages:
        for law in ['StVenantKirchhoff', 'NeoHookean']:
            for region, material in materials.items():
                for name, deformation in deformations:
                    expected, energy = analytic(law, deformation, material['young'], material['poisson'])
                    actual = fixture(law, material, deformation)
                    error = float(np.max(np.abs(actual - expected)))
                    passed = bool(np.isfinite(actual).all() and np.allclose(actual, expected, rtol=1e-5, atol=1e-8))
                    records.append({'law': law, 'region': region, 'fixture': name,
                                    'determinant': float(np.linalg.det(deformation)), 'energyDensity': energy,
                                    'maximumForce': float(np.max(np.abs(actual))), 'maximumForceError': error, 'passed': passed})
        report = {'scope': 'Isolated constitutive fixtures; no prop loading or recovery evidence',
                  'scriptHash': hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
                  'materialInputHash': hashlib.sha256((ROOT / 'dimensions.json').read_bytes()).hexdigest(),
                  'nativeMessages': messages.failures, 'passed': not messages.failures and all(r['passed'] for r in records),
                  'materialChangeAdopted': False, 'fullLoadingAccepted': False, 'records': records}
    (ROOT / 'output/sofa-material-fixtures.json').write_text(json.dumps(report, indent=2))
    print(json.dumps({key: value for key, value in report.items() if key != 'records'}))
    raise SystemExit(0 if report['passed'] else 1)
