"""Independent exact-surface acceptance guard for every proposed tissue motion segment."""
import ipctk
import numpy as np


class SurfaceContact:
    def __init__(self, source):
        self.faces = np.asarray([[part['nodes'][node] for node in face]
                                 for part in source['parts'] for face in part['faces']], dtype=np.int32)
        self.rest = np.asarray(source['solid']['points'], dtype=float)
        self.mesh = ipctk.CollisionMesh(self.rest, ipctk.edges(self.faces), self.faces)
        if ipctk.has_intersections(self.mesh, self.rest):
            raise ValueError('Independent IPC boundary audit found rest intersections')
        self.checked_segments = 0
        self.refined_segments = 0
        self.maximum_subdivision_depth = 0

    def require_clear_segment(self, start, end):
        if not np.isfinite(start).all() or not np.isfinite(end).all():
            raise ValueError('Non-finite boundary motion')
        pending = [(start, end, 0)]
        deepest = 0
        while pending:
            left, right, depth = pending.pop()
            deepest = max(deepest, depth)
            if ipctk.is_step_collision_free(self.mesh, left, right):
                continue
            # IPC 1.6.1 adds up to 100 um of conservative separation based on
            # each query's initial gap. Partition the SAME linear path, using
            # unchanged CCD defaults on every subsegment. Accept only their
            # complete union; an unresolved leaf always rejects the whole step.
            if depth == 12:
                raise ValueError('Continuous boundary collision or unresolved conservative proximity; proposed motion is not accepted')
            midpoint = (left + right) * .5
            pending.extend([(midpoint, right, depth + 1), (left, midpoint, depth + 1)])
        self.checked_segments += 1
        self.refined_segments += int(deepest > 0)
        self.maximum_subdivision_depth = max(self.maximum_subdivision_depth, deepest)
