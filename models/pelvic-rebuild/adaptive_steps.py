"""Transactional BDF1 steps with native state rollback after rejected geometry."""
from pathlib import Path
from uipc import view


class AdaptiveSteps:
    def __init__(self, world, scene, states, folder, maximum_dt, minimum_dt):
        self.world, self.scene, self.states = world, scene, states
        self.folder = Path(folder)
        self.maximum_dt, self.minimum_dt = maximum_dt, minimum_dt
        self.dt = maximum_dt
        self.time = 0.
        self.successes = 0
        self.checkpoint_frame = None
        self.checkpoint_files = []
        self.previous_checkpoint_files = []
        self.rejections = []
        self.checkpoint()

    def checkpoint(self):
        if not self.world.dump():
            raise RuntimeError('Native checkpoint failed; cannot safely retry')
        frame = int(self.world.frame())
        dump = self.folder / 'dump'
        current = [file for file in dump.rglob('*') if file.is_file()
                   and (file.name.endswith(f'.{frame}') or file.name.endswith(f'.{frame}.json'))]
        if not current:
            raise RuntimeError('Native checkpoint files missing')
        # Keep the preceding dump until another step commits. A crash between
        # native dump and trajectory commit must leave the journal's dump intact.
        for file in self.previous_checkpoint_files:
            if file not in current and file not in self.checkpoint_files:
                file.unlink()
        self.previous_checkpoint_files = self.checkpoint_files
        self.checkpoint_frame, self.checkpoint_files = frame, current

    def advance(self, end_time):
        duration = min(self.dt, end_time-self.time)
        view(self.scene.config().find('dt'))[:] = duration
        for state in self.states:
            state['targetTime'] = self.time + duration
            if state['name'] != 'prop':
                geo = state['slot'].geometry()
                view(geo.vertices().find('strength_ratio'))[:] = (25. * duration)**2
        self.world.advance()
        self.world.retrieve()
        return duration

    def reject(self, duration, reason):
        self.rejections.append({'startTime': self.time, 'attemptDt': duration, 'reason': reason})
        if duration / 2 < self.minimum_dt - 1e-12:
            raise ValueError(f'Minimum integration step reached after {reason}')
        if not self.world.recover(self.checkpoint_frame):
            raise RuntimeError('Native rollback failed')
        self.world.retrieve()
        self.dt = duration / 2
        self.successes = 0

    def accept(self, duration):
        self.time += duration
        self.checkpoint()
        self.successes += 1
        if self.successes >= 8:
            self.dt = min(self.maximum_dt, self.dt * 2)
            self.successes = 0
