"""Measure energy and damping definiteness in the isolated contact cycle.

This diagnostic does not modify accepted coordinates or acceptance thresholds.
Its analytic Hessian is evaluated outside SOFA callbacks and is never used to
advance the simulation. Negative Rayleigh power denotes energy injection.
"""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import numpy as np
from sofa_runtime import Sofa, PLUGINS, NativeMessages, require_native_health
from surface_contact import SurfaceContact

ROOT = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('contact_fixture', ROOT / 'verify-sofa-contact.py')
fixture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture)


class ElementEnergy:
    def __init__(self, tissue, physics):
        self.rest = tissue.rest
        self.inverse = np.linalg.inv((self.rest[1:] - self.rest[0]).T)
        self.volume = np.linalg.det((self.rest[1:] - self.rest[0]).T) / 6
        self.gradients = np.vstack([-self.inverse.sum(axis=0), self.inverse])
        material = tissue.source['dimensions']['materials']['vagina']
        young, poisson = material['young'], material['poisson']
        self.mu = young / (2 * (1 + poisson))
        self.lam = young * poisson / ((1 + poisson) * (1 - 2 * poisson))
        self.mass = tissue.mass
        self.physics = physics

    def elastic(self, points):
        deformation = (points[1:] - points[0]).T @ self.inverse
        determinant = np.linalg.det(deformation)
        if determinant <= 0:
            raise ValueError('Elastic energy outside positive determinant domain')
        mu, lam = self.mu, self.lam
        if self.physics['materialLaw'] == 'NeoHookean':
            logj = np.log(determinant)
            stress = mu * deformation + (lam * logj - mu) * np.linalg.inv(deformation).T
            density = mu / 2 * (np.sum(deformation**2) - 3) - mu * logj + lam / 2 * logj**2
        elif self.physics['materialLaw'] == 'StVenantKirchhoff':
            strain = (deformation.T @ deformation - np.eye(3)) / 2
            stress = deformation @ (2 * mu * strain + lam * np.trace(strain) * np.eye(3))
            density = mu * np.sum(strain**2) + lam / 2 * np.trace(strain)**2
        else:
            raise ValueError('Unsupported diagnostic material law')
        return density * self.volume, -self.volume * self.gradients @ stress.T

    def measure(self, points, velocity):
        energy, _ = self.elastic(points)
        hessian = np.zeros((12, 12))
        epsilon = 1e-8
        for index in range(12):
            delta = np.zeros((4, 3))
            delta.flat[index] = epsilon
            hessian[:, index] = -(self.elastic(points + delta)[1] - self.elastic(points - delta)[1]).ravel() / (2 * epsilon)
        symmetry = float(np.max(np.abs(hessian - hessian.T)))
        hessian = (hessian + hessian.T) / 2
        alpha, beta = [self.physics['support'][key] for key in ['massDamping', 'stiffnessDamping']]
        mass_drag = np.diag(np.repeat(alpha * self.mass, 3))
        drag = mass_drag + beta * hessian
        v = velocity.ravel()
        return {'elasticEnergy': float(energy),
                'kineticEnergy': float(.5 * np.sum(self.mass[:, None] * velocity**2)),
                'supportEnergy': float(.5 * .125 * np.sum((points - self.rest)**2)),
                'minimumDampingEigenvalue': float(np.linalg.eigvalsh(drag).min()),
                'massDampingPower': float(v @ mass_drag @ v),
                'stiffnessDampingPower': float(beta * v @ hessian @ v),
                'totalDampingPower': float(v @ drag @ v), 'hessianSymmetryError': symmetry}


def native_force(energy, points, velocity):
    """Probe unconstrained native force at one prescribed state, outside callbacks."""
    root = Sofa.Core.Node('damping_force_probe')
    root.gravity = [0, 0, 0]
    root.addObject('RequiredPlugin', pluginName=PLUGINS)
    root.addObject('DefaultAnimationLoop')
    root.addObject('EulerImplicitSolver', rayleighMass=energy.physics['support']['massDamping'],
                   rayleighStiffness=energy.physics['support']['stiffnessDamping'])
    root.addObject('SparseLDLSolver', template='CompressedRowSparseMatrixMat3x3d')
    root.addObject('TetrahedronSetTopologyContainer', position=energy.rest.tolist(), tetrahedra=[[0, 1, 2, 3]])
    state = root.addObject('MechanicalObject', template='Vec3d', position=energy.rest.tolist())
    root.addObject('DiagonalMass', vertexMass=energy.mass.tolist())
    root.addObject('TetrahedronHyperelasticityFEMForceField', materialName=energy.physics['materialLaw'],
                   ParameterSet=[energy.mu, energy.lam], rayleighStiffness=0)
    try:
        Sofa.Simulation.initRoot(root)
        state.position.value = points.tolist()
        state.velocity.value = velocity.tolist()
        dt = 1e-10
        Sofa.Simulation.animate(root, dt)
        return energy.mass[:, None] * (state.velocity.array().copy() - velocity) / dt
    finally:
        Sofa.Simulation.unload(root)


def run(args):
    names = ['diagnose-sofa-contact-energy.py', 'verify-sofa-contact.py', 'sofa_contact.py',
             'sofa_runtime.py', 'tissue.py', 'surface_contact.py', 'dimensions.json', args.mechanics]
    hashes = {name: hashlib.sha256((ROOT / name).read_bytes()).hexdigest() for name in names}
    physics = json.loads((ROOT / args.mechanics).read_text())
    records, failure, root = [], None, None
    first_injection, native_probe = None, None
    with NativeMessages() as messages:
        try:
            root, state, source, tissue, _ = fixture.scene(physics, cycle=True, timestep=args.timestep)
            energy = ElementEnergy(tissue, physics)
            guard = SurfaceContact(source)
            previous = guard.rest.copy()
            for step in range(round(1 / args.timestep) + 1):
                points, velocity = state.position.array().copy(), state.velocity.array().copy()
                combined = np.vstack([points, guard.rest[4:]])
                record = {'time': float(root.time.value), **tissue.measure(points),
                          'constraints': int(root.contactSolver.currentNumConstraints.value),
                          'constraintError': float(root.contactSolver.currentError.value),
                          'constraintIterations': int(root.contactSolver.currentIterations.value),
                          'minimumPlaneGap': float(points[:, 2].min())}
                records.append(record)
                record.update(energy.measure(points, velocity))
                if first_injection is None and record['totalDampingPower'] < -1e-12:
                    first_injection = (points.copy(), velocity.copy(), record.copy())
                require_native_health(root, messages, ['vagina'])
                if record['strainRatio'] > 1 + 1e-9:
                    raise ValueError('Material strain bound')
                if step:
                    tissue.require_positive_segment(previous[:4], points)
                    guard.require_clear_segment(previous, combined)
                previous = combined
                now = step * args.timestep
                if now >= 1:
                    break
                factor = min(1.0, max(0.0, (now - .02) / .04)) if now < .12 else 0.0
                root.tissue.testLoad.totalForce.value = [factor * .01, 0, -factor * .1]
                Sofa.Simulation.animate(root, args.timestep)
        except Exception as error:
            failure = {'type': type(error).__name__, 'reason': str(error)}
        finally:
            if root is not None:
                Sofa.Simulation.unload(root)
        if first_injection is not None:
            points, velocity, record = first_injection
            still = native_force(energy, points, np.zeros_like(velocity))
            moving = native_force(energy, points, velocity)
            power = float(np.sum((still - moving) * velocity))
            analytic_power = record['totalDampingPower']
            native_probe = {'snapshotTime': record['time'], 'analyticPower': analytic_power,
                            'nativePower': power, 'relativePowerDifference': abs(power - analytic_power) / abs(analytic_power),
                            'elasticForceMaximumError': float(np.max(np.abs(still - energy.elastic(points)[1]))),
                            'nativeConfirmsInjection': bool(power < 0 and np.isclose(power, analytic_power, rtol=1e-4, atol=1e-9))}
    drift = [name for name, digest in hashes.items() if hashlib.sha256((ROOT / name).read_bytes()).hexdigest() != digest]
    negative = [record for record in records if record.get('totalDampingPower', 0) < -1e-12]
    report = {'scope': 'Single-tetrahedron energy diagnostic; no loading acceptance',
              'codeHashes': hashes, 'inputDrift': drift, 'mechanics': physics, 'timestep': args.timestep,
              'nativeMessages': messages.failures, 'failure': failure,
              'negativeDampingPowerStates': len(negative), 'firstNegativeDampingPower': next(iter(negative), None),
              'nativeForceProbe': native_probe,
              'lastState': records[-1] if records else None, 'fullLoadingAccepted': False, 'records': records}
    output = ROOT / 'output' / f'{args.label}.json'
    if output.exists():
        old = output.read_bytes()
        archive = ROOT / 'output/runs' / (args.label + '-' + hashlib.sha256(old).hexdigest()[:16] + '.json')
        archive.parent.mkdir(parents=True, exist_ok=True)
        archive.write_bytes(old)
    output.write_text(json.dumps(report, indent=2, allow_nan=False))
    print(json.dumps({key: value for key, value in report.items() if key != 'records'}))
    return not drift and not messages.failures


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--mechanics', default='mechanics-contact-candidate.json')
    parser.add_argument('--timestep', type=float, default=.001)
    parser.add_argument('--label', default='sofa-contact-energy')
    args = parser.parse_args()
    if Path(args.mechanics).name != args.mechanics or Path(args.label).name != args.label:
        parser.error('Inputs and labels must be local filenames')
    if not np.isfinite(args.timestep) or args.timestep <= 0 or any(
            not np.isclose(t / args.timestep, round(t / args.timestep)) for t in [.02, .06, .12, 1]):
        parser.error('Timestep must divide all protocol switching times')
    raise SystemExit(0 if run(args) else 1)
