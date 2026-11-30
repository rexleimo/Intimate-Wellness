"""Native sparse implicit FEM scene with shared regional material nodes and boundary contact."""
import json
from pathlib import Path
import numpy as np
from sofa_runtime import Sofa, PLUGINS
from sofa_contact import add_contact_pipeline
from tissue import Tissue

ROOT = Path(__file__).resolve().parent


def create_scene(source, timestep, *, uniform_support=False, physics=None, initialize=True):
    if physics is None:
        physics = json.loads((ROOT / 'mechanics.json').read_text())
    damping_law = physics['support'].get('dampingLaw', 'tangent-rayleigh')
    if damping_law not in ['tangent-rayleigh', 'green-strain-rate']:
        raise ValueError('Unknown tissue damping law')
    rayleigh = physics['support']['stiffnessDamping'] if damping_law == 'tangent-rayleigh' else 0
    tissue = Tissue(source)
    positions = tissue.rest @ tissue.basis
    root = Sofa.Core.Node('independent_pelvis')
    root.gravity = [0, 0, 0]
    root.dt = timestep
    root.addObject('RequiredPlugin', pluginName=PLUGINS)
    add_contact_pipeline(root, physics)
    body = root.addChild('tissue')
    body.addObject('EulerImplicitSolver', rayleighStiffness=rayleigh,
                   rayleighMass=physics['support']['massDamping'])
    body.addObject('SparseLDLSolver', name='solver', template='CompressedRowSparseMatrixMat3x3d')
    body.addObject('TetrahedronSetTopologyContainer', name='volume', position=positions.tolist(), tetrahedra=tissue.cells.tolist())
    state = body.addObject('MechanicalObject', name='dofs', template='Vec3d', position=positions.tolist())
    body.addObject('DiagonalMass', vertexMass=tissue.mass.tolist())
    stiffness = (np.full(len(positions), physics['support']['totalTranslationalStiffness'] / len(positions))
                 if uniform_support else tissue.support_stiffness(physics['support']['totalTranslationalStiffness']))
    body.addObject('RestShapeSpringsForceField', name='surroundingSupport', stiffness=stiffness.tolist(),
                   points=list(range(len(positions))), recompute_indices=False)
    # Global Rayleigh supplies beta*(K_tissue + K_support). Cancel only the
    # extra support term in both force and implicit derivative, retaining the
    # declared D = alpha*M + beta*K_tissue. This is not negative physical drag.
    correction = -rayleigh * stiffness
    body.addObject('DiagonalVelocityDampingForceField', name='cancelSupportRayleigh',
                   dampingCoefficient=np.repeat(correction[:, None], 3, axis=1).tolist())
    if damping_law == 'green-strain-rate':
        from sofa_viscosity import add_strain_rate_viscosity
        add_strain_rate_viscosity(body, tissue, physics['support']['stiffnessDamping'], basis=tissue.basis)
    body.addObject('PartialFixedProjectiveConstraint', indices=tissue.entrance, fixedDirections=[0, 1, 0])
    body.addObject('LinearSolverConstraintCorrection', linearSolver='@solver')
    load = body.addObject('ConstantForceField', name='testLoad', indices=source['solid']['collar'], totalForce=[0, 0, 0])
    for region, material in source['dimensions']['materials'].items():
        part = body.addChild(region)
        cells = tissue.cells[tissue.regions == region]
        part.addObject('TetrahedronSetTopologyContainer', name='topology', position=positions.tolist(), tetrahedra=cells.tolist())
        young, poisson = material['young'], material['poisson']
        mu = young / (2 * (1 + poisson))
        lam = young * poisson / ((1 + poisson) * (1 - 2 * poisson))
        part.addObject('TetrahedronHyperelasticityFEMForceField', name='material',
                       materialName=physics['materialLaw'], ParameterSet=[mu, lam],
                        rayleighStiffness=0.0)
    boundary = body.addChild('boundary')
    faces = [[part['nodes'][node] for node in face] for part in source['parts'] for face in part['faces']]
    boundary.addObject('TriangleSetTopologyContainer', position=positions.tolist(), triangles=faces)
    for kind in ['Triangle', 'Line', 'Point']:
        boundary.addObject(f'{kind}CollisionModel', selfCollision=True)
    if initialize:
        Sofa.Simulation.initRoot(root)
    return root, state, load, tissue, physics
