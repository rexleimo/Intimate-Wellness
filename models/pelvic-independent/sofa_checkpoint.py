"""In-process trial rollback for this memoryless native mechanics candidate.

Keep every mechanical state, including mapped coordinates and work vectors.
Native contacts/matrices are rebuilt on the next animation pass. This is not a
portable restart or support for constitutive laws with hidden material history.
"""
import numpy as np


def set_timestep(root, timestep):
    """Constraint correction reads each child context, not just root.dt."""
    pending = [root]
    while pending:
        node = pending.pop()
        node.dt.value = timestep
        pending.extend(node.children)


class NativeCheckpoint:
    def __init__(self, root):
        self.contexts, self.fields = [], []
        pending = [root]
        vectors = {'position', 'velocity', 'free_position', 'free_velocity', 'force', 'externalForce', 'dx'}
        while pending:
            node = pending.pop()
            pending.extend(node.children)
            self.contexts.append((node, float(node.time.value), float(node.dt.value)))
            for obj in node.objects:
                if obj.getClassName() != 'MechanicalObject':
                    continue
                fields = {data.getName(): data for data in obj.getDataFields()}
                if not {'position', 'velocity'} <= fields.keys():
                    raise ValueError('Mechanical checkpoint lacks position/velocity')
                for name in vectors & fields.keys():
                    data = fields[name]
                    self.fields.append((data, np.asarray(data.array()).copy()))
        if not self.fields:
            raise ValueError('No native mechanical states captured')

    def restore(self):
        for data, value in self.fields:
            data.value = value.tolist()
        for node, time, timestep in self.contexts:
            node.time.value, node.dt.value = time, timestep
        for data, value in self.fields:
            if not np.array_equal(data.array(), value):
                raise ValueError('Native rollback did not restore ' + data.getName())
