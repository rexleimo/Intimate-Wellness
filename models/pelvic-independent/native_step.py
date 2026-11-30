"""Refine native integration steps without modifying accepted positions or velocities."""
import mujoco
import numpy as np


class NativeStepper:
    def __init__(self, model, maximum, minimum):
        if not 0 < minimum <= maximum:
            raise ValueError('Require 0 < minimum timestep <= maximum timestep')
        self.model = model
        self.maximum, self.minimum = maximum, minimum
        self.next_timestep = maximum
        self.quiet_steps = 0
        self.rejected = []
        self.accepted_steps = 0
        self.smallest_accepted = maximum
        self.spec = mujoco.mjtState.mjSTATE_INTEGRATION
        self.state = np.empty(mujoco.mj_stateSize(model, self.spec))

    def advance(self, data, inspect, *, remaining):
        """inspect returns observation and failure; invalid attempts never become accepted state.

        Refinement enforces the supplied numerical bounds. It does not establish
        temporal convergence or turn a physical/material failure into a valid stop.
        """
        mujoco.mj_getState(self.model, data, self.state, self.spec)
        start = float(data.time)
        dt = min(self.next_timestep, remaining)
        while True:
            self.model.opt.timestep = dt
            mujoco.mj_step(self.model, data)
            observation, failure = inspect(data)
            if abs(data.time - start - dt) > 1e-9:
                failure = {'reason': 'native integrator changed or reset simulation time'}
            if failure is None:
                self.accepted_steps += 1
                self.smallest_accepted = min(self.smallest_accepted, dt)
                self.quiet_steps += 1
                self.next_timestep = dt
                if self.quiet_steps >= 16:
                    self.next_timestep = min(self.maximum, dt * 2)
                    self.quiet_steps = 0
                return data, observation, None
            self.rejected.append({'startTime': start, 'timestep': dt, **failure})
            self.quiet_steps = 0
            if dt <= self.minimum * (1 + 1e-9):
                return data, observation, failure
            dt = max(self.minimum, dt / 2)
            # Fresh data clears native warnings and all derived caches. The native
            # integration state restores applied forces, controls and warm starts.
            data = mujoco.MjData(self.model)
            mujoco.mj_setState(self.model, data, self.state, self.spec)

    def report(self):
        return {'maximumTimestep': self.maximum, 'minimumTimestep': self.minimum,
                'nextTimestep': self.next_timestep, 'quietSteps': self.quiet_steps,
                'acceptedSteps': self.accepted_steps, 'smallestAccepted': self.smallest_accepted,
                'rejected': self.rejected}

    def restore(self, saved):
        if (saved['maximumTimestep'], saved['minimumTimestep']) != (self.maximum, self.minimum):
            raise ValueError('Adaptive step settings changed since checkpoint')
        self.next_timestep = saved['nextTimestep']
        self.quiet_steps = saved['quietSteps']
        self.accepted_steps = saved['acceptedSteps']
        self.smallest_accepted = saved['smallestAccepted']
        self.rejected = saved['rejected']
