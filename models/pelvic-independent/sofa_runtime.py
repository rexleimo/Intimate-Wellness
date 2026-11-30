"""Load only the portable SOFA installation belonging to this independent model."""
import os
import sys
import math
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
installation = ROOT / 'runtime/SOFA_v26.06.00_Win64/SOFA_v26.06.00_Win64'
plugin = installation / 'plugins/SofaPython3'
if not (installation / 'bin/runSofa.exe').exists():
    raise RuntimeError('Run install-sofa.py before using the independent SOFA backend')
os.environ['SOFA_ROOT'] = str(installation)
os.environ['SOFAPYTHON3_ROOT'] = str(plugin)
sys.path.insert(0, str(plugin / 'lib/python3/site-packages'))
_dll_paths = [os.add_dll_directory(str(directory)) for directory in [installation / 'bin', plugin / 'bin']]

import Sofa
import Sofa.Core
import Sofa.Simulation
import SofaRuntime

PLUGINS = [
    'Sofa.Component.AnimationLoop', 'Sofa.Component.StateContainer',
    'Sofa.Component.ODESolver.Backward', 'Sofa.Component.LinearSolver.Direct',
    'Sofa.Component.Topology.Container.Dynamic', 'Sofa.Component.Mass',
    'Sofa.Component.SolidMechanics.FEM.HyperElastic', 'Sofa.Component.SolidMechanics.Spring',
    'Sofa.Component.Constraint.Projective', 'Sofa.Component.MechanicalLoad',
    'Sofa.Component.Collision.Detection.Algorithm', 'Sofa.Component.Collision.Detection.Intersection',
    'Sofa.Component.Collision.Geometry', 'Sofa.Component.Collision.Response.Contact',
    'Sofa.Component.Constraint.Lagrangian.Solver', 'Sofa.Component.Constraint.Lagrangian.Correction',
]
for name in PLUGINS:
    SofaRuntime.importPlugin(name)


class NativeMessages(Sofa.Helper.MessageHandler):
    """Retain native warnings/errors so invalid native states cannot silently pass checks."""
    def __init__(self):
        super().__init__()
        self.failures = []

    def process(self, message):
        if message['type'] in {'Warning', 'Error', 'Fatal'}:
            self.failures.append({key: str(message[key]) for key in ['type', 'sender', 'message']})


def components(node):
    yield from node.objects
    for child in node.children:
        yield from components(child)


def require_native_health(root, messages, regions):
    """Reject native errors and missing/invalid regional mechanics before accepting a step."""
    if messages.failures:
        raise ValueError('Native warning/error: ' + json.dumps(messages.failures))
    objects = {obj.getPathName(): obj for obj in components(root)}
    invalid = [path for path, obj in objects.items() if str(obj.componentState.value) == 'Invalid']
    if invalid:
        raise ValueError('Invalid native component: ' + ', '.join(invalid))
    for region in regions:
        path = f'/tissue/{region}/material'
        obj = objects.get(path)
        if obj is None or obj.getClassName() != 'TetrahedronHyperelasticityFEMForceField' or str(obj.componentState.value) != 'Valid':
            raise ValueError('Missing or uninitialized regional material: ' + path)
    solver = root.contactSolver
    constraints = int(solver.currentNumConstraints.value)
    error = float(solver.currentError.value)
    if constraints < 0 or not math.isfinite(error) or error < 0 or constraints and error > float(solver.tolerance.value):
        raise ValueError(f'Unconverged constraints: count={constraints}, error={error}')
    multipliers = list(solver.constraintForces.value)
    if any(not math.isfinite(value) for value in multipliers):
        raise ValueError('Non-finite native constraint multiplier')
    return {'constraints': constraints, 'constraintError': error,
            'maximumConstraintMultiplier': max((abs(value) for value in multipliers), default=0.0)}
