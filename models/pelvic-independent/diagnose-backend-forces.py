"""Compare native forces at identical prescribed diagnostic states, independent of time integration."""
import hashlib
import json
from pathlib import Path
import numpy as np
import mujoco
from sofa_scene import create_scene, Sofa
from sofa_runtime import NativeMessages, require_native_health

ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / 'output'


if __name__ == '__main__':
    source = json.loads((OUTPUT / 'model.json').read_text())
    trajectory = np.load(OUTPUT / 'free-response.npz')
    model = mujoco.MjModel.from_xml_path(str(OUTPUT / 'tissue.xml'))
    data = mujoco.MjData(model)
    addresses = np.asarray([[model.jnt_qposadr[mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_JOINT, f'node_{node}_{axis}')]
                             for axis in range(3)] for node in range(len(source['solid']['points']))])
    dofs = np.asarray([[model.jnt_dofadr[mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_JOINT, f'node_{node}_{axis}')]
                       for axis in range(3)] for node in range(len(source['solid']['points']))])
    records = []
    with NativeMessages() as messages:
        for requested_time, moving in [(0, False), (.05, False), (.1, False), (.05, True), (.1, True)]:
            index = int(np.argmin(abs(trajectory['time'] - requested_time)))
            positions = trajectory['points'][index]
            root, state, load, tissue, _ = create_scene(source, .001, uniform_support=True)
            try:
                require_native_health(root, messages, source['dimensions']['materials'])
                native_mass = np.asarray(root.tissue.DiagonalMass.vertexMass.value)
                state.position.value = (positions @ tissue.basis).tolist()
                velocity = ((trajectory['points'][index + 1] - trajectory['points'][index - 1]) /
                            (trajectory['time'][index + 1] - trajectory['time'][index - 1]) if moving else np.zeros_like(positions))
                velocity[tissue.entrance] -= (velocity[tissue.entrance] @ np.asarray(source['entry']['tangent']))[:, None] * np.asarray(source['entry']['tangent'])
                state.velocity.value = (velocity @ tissue.basis).tolist()
                dt = 1e-12
                Sofa.Simulation.animate(root, dt)
                sofa_force = ((state.velocity.array() - velocity @ tissue.basis) @ tissue.basis.T) * native_mass[:, None] / dt
                mujoco.mj_resetData(model, data)
                data.qpos[addresses] = positions - tissue.rest
                data.qvel[dofs] = velocity
                mujoco.mj_forward(model, data)
                mujoco_force = (data.qfrc_passive + data.qfrc_actuator)[dofs].copy()
                tangent = np.asarray(source['entry']['tangent'])
                mujoco_force[tissue.entrance] -= (mujoco_force[tissue.entrance] @ tangent)[:, None] * tangent
                error = np.linalg.norm(sofa_force - mujoco_force, axis=1)
                records.append({'snapshotTime': float(trajectory['time'][index]),
                                'moving': moving,
                                'maximumNodalForceDifference': float(error.max()),
                                'sofaForceNorm': float(np.linalg.norm(sofa_force)),
                                'mujocoForceNorm': float(np.linalg.norm(mujoco_force)),
                                'relativeForceNormDifference': float(np.linalg.norm(sofa_force - mujoco_force) / np.linalg.norm(mujoco_force)) if np.linalg.norm(mujoco_force) > 1e-10 else None,
                                'maximumNodalMassDifference': float(np.max(abs(native_mass - tissue.mass))),
                                'worstNode': int(np.argmax(error))})
            finally:
                Sofa.Simulation.unload(root)
        report = {'scope': 'Prescribed identical positions and velocities, no external load; free DOFs only',
                  'scriptHash': hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
                  'modelHash': hashlib.sha256((OUTPUT / 'model.json').read_bytes()).hexdigest(),
                  'sceneHash': hashlib.sha256((OUTPUT / 'tissue.xml').read_bytes()).hexdigest(),
                  'trajectoryHash': hashlib.sha256((OUTPUT / 'free-response.npz').read_bytes()).hexdigest(),
                  'nativeMessages': messages.failures, 'records': records, 'fullLoadingAccepted': False}
    (OUTPUT / 'backend-force-comparison.json').write_text(json.dumps(report, indent=2))
    print(json.dumps(report))
    if messages.failures:
        raise SystemExit(1)
