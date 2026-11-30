"""Append accepted full precision frames to disk; read them without loading all frames."""
import json
from pathlib import Path
import numpy as np


class TrajectoryStore:
    def __init__(self, folder, counts):
        self.folder = Path(folder)
        self.counts = list(counts)
        self.vertices = sum(counts)
        self.frames = 0
        self.stream = (self.folder / 'trajectory.f64').open('xb')
        self.journal = (self.folder / 'frames.ndjson').open('x', encoding='utf-8')

    def append(self, positions, frame=None, checkpoint=None):
        positions = np.asarray(positions, dtype='<f8')
        if positions.shape != (self.vertices, 3):
            raise ValueError(f'Trajectory frame shape mismatch: {positions.shape}')
        positions.tofile(self.stream)
        self.stream.flush()
        self.journal.write(json.dumps({'index': self.frames, 'frame': frame, 'checkpoint': checkpoint}) + '\n')
        self.journal.flush()
        self.frames += 1
        manifest = {'format': 'raw-full-f64', 'dtype': '<f8', 'shape': [self.frames, self.vertices, 3],
                    'counts': self.counts, 'file': 'trajectory.f64', 'checkpoint': checkpoint}
        temporary = self.folder / 'trajectory.pending.json'
        temporary.write_text(json.dumps(manifest))
        temporary.replace(self.folder / 'trajectory.json')

    def close(self):
        self.stream.close()
        self.journal.close()


def read_trajectory(folder, *, committed_only=False):
    folder = Path(folder)
    manifest_path = folder / 'trajectory.json'
    if manifest_path.exists():
        manifest = json.loads(manifest_path.read_text())
        path = folder / manifest['file']
        expected = int(np.prod(manifest['shape'])) * np.dtype(manifest['dtype']).itemsize
        size = path.stat().st_size
        if size < expected or (size != expected and not committed_only):
            raise ValueError('Trajectory file length does not match committed manifest')
        return np.memmap(path, mode='r', dtype=manifest['dtype'], shape=tuple(manifest['shape']))
    with np.load(folder / 'trajectory.npz') as legacy:
        return legacy['positions']
