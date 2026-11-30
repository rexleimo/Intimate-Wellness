"""Native rigid-link candidate carrying the exact exported catalogue surface.

Ball joints are bilateral constraints on mapped endpoints. Their numerical gap
is measured, not repaired. Isotropic rotational springs use EI/L. Neither this
prototype rod nor its lumped circular mass model has physical calibration.
"""
import math
from pathlib import Path
import numpy as np
from scipy.spatial.transform import Rotation
from sofa_runtime import SofaRuntime


class SofaProp:
    def __init__(self, root, source, profile, *, collisions=True):
        plugins = ['Sofa.Component.Mapping.NonLinear', 'Sofa.Component.Constraint.Lagrangian.Model']
        for plugin in plugins:
            SofaRuntime.importPlugin(plugin)
        root.addObject('RequiredPlugin', name='rodPlugins', pluginName=plugins)
        SofaRuntime.importPlugin(str(Path(__file__).resolve().parent / 'native/build/Release/PelvicRod.dll'))
        length = profile['length']
        count = 1 if profile['rigid'] else max(2, math.ceil(length / .008))
        spacing = length / count
        self.basis = np.stack([source['entry']['normal'], source['entry']['tangent'],
                              -np.asarray(source['entry']['binormal'])], axis=1)
        self.entry = np.asarray(source['entry']['point']) @ self.basis
        frame = self.basis.T @ np.column_stack([source['entry']['normal'], source['entry']['binormal'],
                                                source['entry']['tangent']])
        self.frame = frame
        self.initial = -.018
        self.base = self.entry + (self.initial - length) * frame[:, 2]
        centers = self.base + (np.arange(count)[:, None] + .5) * spacing * frame[:, 2]
        rotations = np.tile(Rotation.from_matrix(frame).as_quat(), (count, 1))
        node = root.addChild('prop')
        self.node = node
        node.addObject('EulerImplicitSolver', rayleighMass=0, rayleighStiffness=0)
        node.addObject('SparseLDLSolver', name='solver', template='CompressedRowSparseMatrixd')
        node.addObject('PointSetTopologyContainer', name='topology', position=centers.tolist())
        self.state = node.addObject('MechanicalObject', name='dofs', template='Rigid3d',
                                    position=np.column_stack([centers, rotations]).tolist())
        heights = [ring['height'] for ring in profile['rings']]
        radii = [ring['radius'] for ring in profile['rings']]
        masses, mass_text = [], []
        for index in range(count):
            radius = float(np.interp((index + .5) * spacing, heights, radii))
            mass = 1000 * math.pi * radius**2 * spacing
            inertia = (3 * radius**2 + spacing**2) / 12
            masses.append(mass)
            mass_text.append(f'{mass:.17g} {mass/1000:.17g} [{inertia:.17g} 0 0,0 {inertia:.17g} 0,0 0 {radius**2/2:.17g}]')
        for index, value in enumerate(mass_text):
            node.addChild(f'linkMass{index}').addObject('UniformMass', template='Rigid3d', indices=[index], vertexMass=value)
        node.addObject('PartialFixedProjectiveConstraint', indices=[0], fixedDirections=[1, 0, 1, 1, 1, 1])
        node.addObject('LinearSolverConstraintCorrection', linearSolver='@solver')
        self.drive = node.addObject('ConstantForceField', name='drive', indices=[0], totalForce=[0] * 6)
        endpoints = np.tile([[0, 0, -spacing / 2], [0, 0, spacing / 2]], (count, 1))
        joints = node.addChild('joints')
        self.endpoints = joints.addObject('MechanicalObject', name='points', template='Vec3d', position=endpoints.tolist())
        joints.addObject('RigidMapping', input='@../dofs', output='@points',
                         rigidIndexPerPoint=np.repeat(np.arange(count), 2).tolist(), globalToLocalCoords=False)
        if count > 1:
            joints.addObject('BilateralLagrangianConstraint', template='Vec3d', object1='@points', object2='@points',
                             first_point=list(range(1, 2 * count - 1, 2)), second_point=list(range(2, 2 * count, 2)),
                             rest_vector=[[0, 0, 0]] * (count - 1))
            springs = []
            for index in range(1, count):
                radius = float(np.interp(index * spacing, heights, radii))
                stiffness = 300000 * math.pi * radius**4 / (4 * spacing)
                springs.append(f'BEGIN_SPRING {index-1} {index} FREE_AXIS 1 1 1 1 1 1 '
                               f'KS_T 0 0 KS_R {stiffness:.17g} {stiffness:.17g} KD 0 END_SPRING')
            node.addObject('AssembledJointSpringForceField', name='bending', spring=' '.join(springs))
        vertices = np.asarray(profile['positions']).reshape(-1, 3)
        owners = np.minimum(count - 1, np.floor(np.maximum(0, vertices[:, 2]) / spacing).astype(int))
        local = vertices.copy()
        local[:, 2] -= (owners + .5) * spacing
        boundary = node.addChild('boundary')
        boundary.addObject('TriangleSetTopologyContainer', position=local.tolist(),
                           triangles=np.asarray(profile['triangles']).reshape(-1, 3).tolist())
        self.surface = boundary.addObject('MechanicalObject', name='points', template='Vec3d', position=local.tolist())
        boundary.addObject('RigidMapping', input='@../dofs', output='@points', rigidIndexPerPoint=owners.tolist(),
                           globalToLocalCoords=False)
        if collisions:
            for kind in ['Triangle', 'Line', 'Point']:
                boundary.addObject(f'{kind}CollisionModel', selfCollision=True)
        self.metadata = {'family': profile['family'], 'size': profile['size'], 'length': length,
                         'initialAdvance': self.initial, 'links': count, 'spacing': spacing,
                         'geometryHash': profile['geometryHash'], 'vertices': len(profile['positions']) // 3,
                         'triangles': len(profile['triangles']) // 3, 'young': 300000,
                         'maximumDriveForce': 10., 'driveStiffness': 5000., 'driveDamping': 10.,
                         'totalMass': sum(masses), 'material': 'rigid links with bilateral ball joints and EI/L rotational springs',
                         'fixture': 'base transverse translation and rotation fixed; axial force drive'}

    def set_target(self, advance):
        current = self.reading()['advance']
        speed = float(self.state.velocity.array()[0, 1])
        force = float(np.clip(5000 * (advance - current) - 10 * speed, -10, 10))
        self.drive.totalForce.value = [0, force, 0, 0, 0, 0]
        return force

    def reading(self):
        points = self.endpoints.position.array().copy()
        starts, ends = points[::2], points[1::2]
        spans = np.linalg.norm(ends - starts, axis=1)
        signed_start, signed_end = (starts - self.entry)[:, 1], (ends - self.entry)[:, 1]
        crossed = (signed_start * signed_end < 0)
        fractions = np.where(np.minimum(signed_start, signed_end) >= 0, 1., 0.)
        fractions[crossed] = np.maximum(signed_start[crossed], signed_end[crossed]) / np.abs(signed_end[crossed] - signed_start[crossed])
        inside = float(spans @ fractions)
        spacing = self.metadata['spacing']
        gap = float(np.linalg.norm(ends[:-1] - starts[1:], axis=1).max(initial=0))
        centers = np.vstack([starts, ends[-1]])
        strain = float(np.max(np.abs(np.linalg.norm(np.diff(centers, axis=0), axis=1) / spacing - 1)))
        return {'advance': float(starts[0, 1] - self.entry[1] + self.metadata['length']),
                'inside': inside, 'outside': self.metadata['length'] - inside,
                'rodStrain': strain, 'jointGap': gap,
                'driveForce': float(self.drive.totalForce.value[1]), 'centers': centers @ self.basis.T}
