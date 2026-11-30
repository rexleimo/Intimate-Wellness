"""Regression checks for native stiffness assembly, exact props and restart continuity."""
import unittest
import xml.etree.ElementTree as ET
import mujoco
import numpy as np
from compile import OUTPUT, load_scene
from prop import append_prop, prop_reading, read_profile
from native_step import NativeStepper


class NativeModelTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.source, cls.model = load_scene()

    def test_entrance_constraint_keeps_all_tissue_stiffness_assembled(self):
        model, source = self.model, self.source
        data = mujoco.MjData(model)
        ids = np.asarray([mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_BODY, f'node_{i}') for i in range(len(source['solid']['points']))])
        collar = ids[source['solid']['collar']]
        data.xfrc_applied[collar, 1] = .1 / len(collar)
        for _ in range(3):
            mujoco.mj_step(model, data)
            self.assertFalse(any(w.number for w in data.warning))
        self.assertEqual(data.nefmdof, len(ids), 'two-slider nodes regress to incomplete native stiffness assembly')
        mujoco.mj_kinematics(model, data)
        displacement = data.xpos[ids] - np.asarray(source['solid']['points'])
        self.assertGreater(np.linalg.norm(displacement, axis=1).max(), 1e-7)
        entrance = source['solid']['wallInner'][:source['grid']['sides']] + source['solid']['wallOuter'][:source['grid']['sides']]
        self.assertLess(np.max(np.abs(displacement[entrance] @ np.asarray(source['entry']['tangent']))), 2e-7)

    def test_native_checkpoint_retains_force_velocity_and_warmstart(self):
        model = self.model
        data = mujoco.MjData(model)
        body = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_BODY, f"node_{self.source['solid']['collar'][0]}")
        data.xfrc_applied[body, 1] = .001
        mujoco.mj_step(model, data)
        spec = mujoco.mjtState.mjSTATE_INTEGRATION
        saved = np.empty(mujoco.mj_stateSize(model, spec))
        mujoco.mj_getState(model, data, saved, spec)
        resumed = mujoco.MjData(model)
        mujoco.mj_setState(model, resumed, saved, spec)
        mujoco.mj_step(model, data)
        mujoco.mj_step(model, resumed)
        np.testing.assert_allclose(resumed.qpos, data.qpos, atol=1e-14, rtol=0)
        np.testing.assert_allclose(resumed.qvel, data.qvel, atol=1e-13, rtol=0)
        self.assertEqual(resumed.time, data.time)

    def test_entrance_rejects_axial_load_within_plane_tolerance(self):
        # Approximate rest inverse weights drifted >1 micrometre under this load.
        model, source = self.model, self.source
        data = mujoco.MjData(model)
        node = source['solid']['wallInner'][0]
        body = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_BODY, f'node_{node}')
        tangent = np.asarray(source['entry']['tangent'])
        rest = np.asarray(source['solid']['points'][node])
        data.xfrc_applied[body, :3] = .1 * tangent
        for _ in range(5):
            mujoco.mj_step(model, data)
            mujoco.mj_kinematics(model, data)
            self.assertFalse(any(w.number for w in data.warning))
            self.assertLess(abs(float((data.xpos[body] - rest) @ tangent)), 2e-7)

    def test_original_prop_surface_and_inextensible_bending(self):
        root = ET.parse(OUTPUT / 'tissue.xml').getroot()
        profile = read_profile('original', 'S')
        metadata = append_prop(root, self.source, profile)
        model = mujoco.MjModel.from_xml_string(ET.tostring(root).decode())
        data = mujoco.MjData(model)
        mujoco.mj_kinematics(model, data)
        mujoco.mj_flex(model, data)
        surface = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_FLEX, 'prop_surface')
        offset = model.flex_vertadr[surface]
        body = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_BODY, 'prop_0')
        expected = np.asarray(profile['positions']).reshape(-1, 3) @ data.xmat[body].reshape(3, 3).T + data.xpos[body]
        np.testing.assert_allclose(data.flexvert_xpos[offset:offset + len(expected)], expected, atol=1e-12, rtol=0)
        hinge = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_JOINT, 'prop_bend_8')
        address = model.jnt_qposadr[hinge]
        data.qpos[address:address + 4] = [np.cos(.15), np.sin(.15), 0, 0]
        mujoco.mj_kinematics(model, data)
        reading = prop_reading(model, data, self.source, metadata)
        self.assertLess(reading['rodStrain'], 1e-12)
        self.assertAlmostEqual(reading['inside'] + reading['outside'], .22, places=12)
        directions = np.diff(reading['centers'], axis=0)
        self.assertGreater(np.linalg.norm(np.cross(directions[7], directions[8])), 1e-6)


class NativeStepTests(unittest.TestCase):
    def make_model(self):
        return mujoco.MjModel.from_xml_string('''<mujoco>
          <option gravity="0 0 0" timestep="0.001"/>
          <worldbody><body><joint name="slide" type="slide" axis="1 0 0"/>
          <geom type="sphere" size=".01" mass="1"/></body></worldbody>
          <actuator><motor joint="slide"/></actuator></mujoco>''')

    def test_rejected_step_does_not_duplicate_time_or_impulse(self):
        model = self.make_model()
        data = mujoco.MjData(model)
        data.qvel[0], data.ctrl[0] = 1, .1
        stepper = NativeStepper(model, .001, .00025)

        def inspect(candidate):
            return float(candidate.time), {'reason': 'refine test interval'} if model.opt.timestep > .0006 else None

        data, observed, failure = stepper.advance(data, inspect, remaining=1)
        direct = mujoco.MjData(model)
        direct.qvel[0], direct.ctrl[0] = 1, .1
        mujoco.mj_step(model, direct)
        self.assertIsNone(failure)
        self.assertEqual(observed, .0005)
        np.testing.assert_array_equal(data.qpos, direct.qpos)
        np.testing.assert_array_equal(data.qvel, direct.qvel)
        self.assertEqual(len(stepper.rejected), 1)
        resumed = NativeStepper(model, .001, .00025)
        resumed.restore(stepper.report())
        self.assertEqual(resumed.report(), stepper.report())

    def test_failure_at_minimum_step_remains_failed(self):
        model = self.make_model()
        data = mujoco.MjData(model)
        data.qvel[0] = 1
        stepper = NativeStepper(model, .001, .00025)
        data, _, failure = stepper.advance(data, lambda candidate: (None, {'reason': 'unresolved contact'}), remaining=1)
        self.assertEqual(failure['reason'], 'unresolved contact')
        self.assertEqual(stepper.accepted_steps, 0)
        self.assertEqual(data.time, .00025)
        self.assertEqual([attempt['timestep'] for attempt in stepper.rejected], [.001, .0005, .00025])


if __name__ == '__main__':
    unittest.main()
