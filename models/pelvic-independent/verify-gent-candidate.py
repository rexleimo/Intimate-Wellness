"""Isolated shear specimen and retained-state sensitivity; never pelvic acceptance."""
import argparse
import hashlib
import json
from pathlib import Path
import numpy as np
import scipy
from scipy.integrate import solve_ivp
from gent_candidate import GentCandidate
from tissue import Tissue

ROOT = Path(__file__).resolve().parent


def specimen(jm):
    material = GentCandidate(20000, .45, jm)
    height, area, density = .01, .0001, 1000.
    volume = area * height
    mass = density * volume / 3  # Integral of squared affine shear velocity shape.
    lame = material.bulk - 2 * material.shear / 3
    applied = 3 * material.shear * area
    records, state = [], np.zeros(4)
    for start, end, force in [(0., .02, 0.), (.02, .52, applied), (.52, 2., 0.)]:
        def rhs(_, state):
            displacement, velocity = state[:2]
            gamma = displacement / height
            f = np.eye(3)
            f[0, 1] = gamma
            elastic = area * material.stress(f)[0, 1]
            # Exact reduction of the existing Green-strain-rate Rayleigh function.
            damping = .01 * volume / height**2 * (material.shear + (2*material.shear + lame)*gamma**2) + 22.2222*mass
            return [velocity, (force - elastic - damping*velocity)/mass,
                    force*velocity, damping*velocity**2]
        times = np.linspace(start, end, round((end-start)/.002)+1)
        solution = solve_ivp(rhs, (start, end), state, method='Radau', t_eval=times,
                             rtol=1e-9, atol=[1e-12, 1e-10, 1e-12, 1e-12], max_step=.002)
        if not solution.success:
            raise RuntimeError(solution.message)
        state = solution.y[:, -1]
        for at, values in zip(solution.t[1:] if records else solution.t,
                              solution.y.T[1:] if records else solution.y.T):
            displacement, velocity, work, dissipation = values
            f = np.eye(3)
            f[0, 1] = displacement / height
            energy = volume * material.energy(f) + .5 * mass * velocity**2
            records.append({'time': float(at), 'displacement': float(displacement), 'velocity': float(velocity),
                            'externalForce': force, 'energy': energy, 'work': float(work),
                            'dissipation': float(dissipation), 'balanceError': float(energy + dissipation - work)})
    free = [row for row in records if row['time'] >= .52]
    peak_energy = max(row['energy'] for row in records)
    balance = max(abs(row['balanceError']) for row in records) / peak_energy
    free_increase = max(np.diff([row['energy'] for row in free]))
    passed = bool(balance < 1e-7 and free_increase < 1e-10 and abs(records[-1]['displacement']) < 1e-6)
    return {'jm': jm, 'height': height, 'area': area, 'mass': mass, 'force': applied,
            'scope': 'One affine simple-shear mode with constrained normal motion; no tetrahedral, contact or pelvic integration',
            'peakDisplacement': max(abs(row['displacement']) for row in records),
            'finalDisplacement': records[-1]['displacement'], 'relativeEnergyBalanceError': balance,
            'maximumFreeEnergyIncrement': float(free_increase), 'passed': passed, 'records': records}


def retained_sensitivity(snapshot):
    folder = snapshot / 'output/loading-sofa-original-S'
    model_path, report_path, state_path = snapshot / 'output/model.json', folder / 'report.json', folder / 'last-accepted-state.npz'
    report = json.loads(report_path.read_text())
    if hashlib.sha256(model_path.read_bytes()).hexdigest() != report['identity']['model']:
        raise ValueError('Snapshot model hash disagrees with loading report')
    source = json.loads(model_path.read_text())
    tissue = Tissue(source)
    with np.load(state_path) as state:
        deformation = tissue.matrices(state['points']) @ tissue.inverse
    determinants = np.linalg.det(deformation)
    ibar_minus_three = np.sum(deformation**2, axis=(1, 2)) * determinants**(-2/3) - 3
    regions = {}
    for region, properties in source['dimensions']['materials'].items():
        selected = tissue.regions == region
        regions[region] = {'maximumIsochoricInvariantMinusThree': float(ibar_minus_three[selected].max()),
                           'jmSensitivity': [{'jm': jm, 'outsideGentDomainCells': int(np.sum(ibar_minus_three[selected] >= jm))}
                                             for jm in [2., 5., 20.]]}
    return {'scope': 'Postprocessing retained Neo-Hookean deformation, not a new material simulation or equilibrium',
            'regions': regions, 'inputHashes': {str(path.relative_to(snapshot)): hashlib.sha256(path.read_bytes()).hexdigest()
                                               for path in [model_path, report_path, state_path]}}


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--snapshot', type=Path, required=True)
    args = parser.parse_args()
    files = ['gent_candidate.py', 'test_gent_candidate.py', 'verify-gent-candidate.py', 'tissue.py']
    hashes = {name: hashlib.sha256((ROOT / name).read_bytes()).hexdigest() for name in files}
    specimens = [specimen(jm) for jm in [2., 5., 20.]]
    report = {'scope': 'Mathematical candidate only; no selected/calibrated Jm and no native pelvic integration',
              'law': 'Isochoric Gent plus K/4*(J^2-1-2*log(J)) volumetric energy',
              'parameters': {'young': 20000, 'poisson': .45, 'jmSweep': [2., 5., 20.],
                             'provenance': 'Dimensionless exploratory sweep, not fitted to loading or tissue data'},
              'codeHashes': hashes, 'libraries': {'numpy': np.__version__, 'scipy': scipy.__version__},
              'specimens': specimens, 'retainedState': retained_sensitivity(args.snapshot.resolve()),
              'fullLoadingAccepted': False}
    report['inputDrift'] = [name for name, digest in hashes.items()
                            if hashlib.sha256((ROOT / name).read_bytes()).hexdigest() != digest]
    report['specimenChecksPassed'] = all(item['passed'] for item in specimens) and not report['inputDrift']
    (ROOT / 'output/gent-candidate-diagnostic.json').write_text(json.dumps(report, indent=2, allow_nan=False))
    print(json.dumps({**report, 'specimens': [{key: value for key, value in item.items() if key != 'records'} for item in specimens]}))
    raise SystemExit(0 if report['specimenChecksPassed'] else 1)
