"""Isolate native damping power at identical deformed states.

These prescribed states are constitutive fixtures, not loading trajectories.
Subtracting the stationary-state force removes elastic force and exposes the
velocity-dependent force. Passive damping must not supply positive power.
"""
import hashlib
import importlib
import json
from pathlib import Path
import numpy as np
from sofa_runtime import Sofa, PLUGINS, NativeMessages

ROOT = Path(__file__).resolve().parent
constitutive = importlib.import_module('verify-sofa-materials')


def native_force(physics, material, deformation, velocity):
    root = Sofa.Core.Node('dissipation_fixture')
    root.gravity = [0, 0, 0]
    root.addObject('RequiredPlugin', pluginName=PLUGINS)
    root.addObject('DefaultAnimationLoop')
    root.addObject('EulerImplicitSolver', rayleighMass=physics['support']['massDamping'],
                   rayleighStiffness=physics['support']['stiffnessDamping'])
    root.addObject('SparseLDLSolver', template='CompressedRowSparseMatrixMat3x3d')
    root.addObject('TetrahedronSetTopologyContainer', position=constitutive.REST.tolist(), tetrahedra=[[0, 1, 2, 3]])
    state = root.addObject('MechanicalObject', template='Vec3d', position=constitutive.REST.tolist())
    mass = material['density'] * constitutive.VOLUME / 4
    root.addObject('DiagonalMass', vertexMass=[mass] * 4)
    young, poisson = material['young'], material['poisson']
    root.addObject('TetrahedronHyperelasticityFEMForceField', materialName=physics['materialLaw'],
                   ParameterSet=[young / (2 * (1 + poisson)),
                                 young * poisson / ((1 + poisson) * (1 - 2 * poisson))])
    try:
        Sofa.Simulation.initRoot(root)
        state.position.value = (constitutive.REST @ deformation.T).tolist()
        state.velocity.value = velocity.tolist()
        dt = 1e-12
        Sofa.Simulation.animate(root, dt)
        return mass * (state.velocity.array().copy() - velocity) / dt
    finally:
        Sofa.Simulation.unload(root)


if __name__ == '__main__':
    physics = json.loads((ROOT / 'mechanics.json').read_text())
    material = json.loads((ROOT / 'dimensions.json').read_text())['materials']['vagina']
    records = []
    with NativeMessages() as messages:
        for law in ['StVenantKirchhoff', 'NeoHookean']:
            physics['materialLaw'] = law
            for compression in [1., .9, .5]:
                deformation = np.diag([compression, 1., 1.])
                points = constitutive.REST @ deformation.T
                spin = np.cross([0., 0., 1.], points - points.mean(axis=0))
                for beta in [.01, 0.]:
                    physics['support']['stiffnessDamping'] = beta
                    stationary = native_force(physics, material, deformation, np.zeros_like(points))
                    moving = native_force(physics, material, deformation, spin)
                    power = float(np.sum((moving - stationary) * spin))
                    mass_power = -physics['support']['massDamping'] * material['density'] * constitutive.VOLUME / 4 * float(np.sum(spin * spin))
                    records.append({'law': law, 'compression': compression, 'stiffnessDamping': beta,
                                    'dampingPower': power, 'expectedMassDampingPower': mass_power,
                                    'passive': bool(np.isfinite(power) and power <= 1e-12),
                                    'massPowerMatches': bool(np.isclose(power, mass_power, rtol=1e-5, atol=1e-12)) if not beta else None})
        report = {'scope': 'Damping power for rigid spin of a compressed tetrahedron; no loading evidence',
                  'codeHashes': {name: hashlib.sha256((ROOT / name).read_bytes()).hexdigest() for name in
                                 ['verify-sofa-dissipation.py', 'verify-sofa-materials.py', 'sofa_runtime.py',
                                  'mechanics.json', 'dimensions.json']},
                  'nativeMessages': messages.failures, 'records': records,
                  'tangentRayleighPassive': all(r['passive'] for r in records if r['stiffnessDamping']),
                  'massDampingPassive': all(r['passive'] for r in records if not r['stiffnessDamping']),
                  'massPowerMatches': all(r['massPowerMatches'] for r in records if not r['stiffnessDamping']),
                  'fullLoadingAccepted': False}
    output = ROOT / 'output/sofa-dissipation-fixtures.json'
    if output.exists():
        previous = output.read_bytes()
        archive = ROOT / 'output/runs' / ('sofa-dissipation-' + hashlib.sha256(previous).hexdigest()[:16] + '.json')
        archive.parent.mkdir(parents=True, exist_ok=True)
        if not archive.exists():
            archive.write_bytes(previous)
    output.write_text(json.dumps(report, indent=2))
    print(json.dumps(report))
    raise SystemExit(0 if not messages.failures and report['massDampingPassive'] and report['massPowerMatches'] else 1)
