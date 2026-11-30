"""Shared native contact setup for tissue scenes and their contact experiments."""
import math
from pathlib import Path


def native_contact_inputs(physics):
    """Native sources and binary that must accompany feature-preserving runs."""
    return (['native/feature-friction-contact.cpp', 'native/build/Release/PelvicContact.dll']
            if physics['contact'].get('preserveContactFeatures', False) else [])


def add_contact_pipeline(root, physics, *, clearance=None):
    contact = physics['contact']
    distance = contact['contactDistance'] if clearance is None else clearance
    alarm, friction = contact['alarmDistance'], contact['friction']
    if not all(math.isfinite(value) for value in [distance, alarm, friction]):
        raise ValueError('Contact parameters must be finite')
    if not 0 <= distance <= 1e-6 or alarm <= distance or friction < 0:
        raise ValueError('Invalid contact clearance, alarm distance or friction')
    root.addObject('FreeMotionAnimationLoop')
    root.addObject('BlockGaussSeidelConstraintSolver', name='contactSolver', tolerance=1e-10,
                   maxIterations=10000, scaleTolerance=False, allVerified=False,
                   computeConstraintForces=True)
    root.addObject('CollisionPipeline', depth=contact.get('bvhDepth', 6))
    root.addObject('BruteForceBroadPhase')
    root.addObject('BVHNarrowPhase')
    # Clearance regularizes the native solve; it neither moves the reference mesh
    # nor relaxes the independent zero-intersection acceptance check.
    root.addObject('LocalMinDistance', name='contactDistance', alarmDistance=alarm,
                    contactDistance=distance, filterIntersection=contact.get('filterIntersection', True))
    response = 'FrictionContactConstraint'
    if contact.get('preserveContactFeatures', False):
        from sofa_runtime import SofaRuntime
        SofaRuntime.importPlugin(str(Path(__file__).resolve().parent / native_contact_inputs(physics)[1]))
        response = 'FeatureFrictionContactConstraint'
    root.addObject('CollisionResponse', response=response,
                    responseParams=f'mu={friction}')
    return distance
