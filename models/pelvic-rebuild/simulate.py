"""Coupled CUDA FEM/IPC loading with independently checked output frames."""
import argparse
import hashlib
import json
import time
from pathlib import Path
import ipctk
import numpy as np
from uipc import Logger, view
from uipc.core import Engine, World, Scene
from uipc.geometry import tetmesh, label_surface, label_triangle_orient, compute_mesh_d_hat
from uipc.constitution import ElasticModuli, StableNeoHookean, SoftPositionConstraint, FiniteElementExternalForce
from mesh_checks import collision_mesh, step_is_separated, CCD_TOLERANCE, MINIMUM_SEPARATION
from adaptive_steps import AdaptiveSteps
from trajectory_store import TrajectoryStore
from resume_state import load_resume, restore_native

ROOT = Path(__file__).parent


def support_mask(body):
    p = np.array(body['points'])
    if body['name'] == 'reproductive':
        return (np.abs(p[:, 0]) > .024) & (p[:, 2] > .096)
    if body['name'] == 'bladder':
        return p[:, 1] > .042
    if body['name'] == 'rectum':
        return (p[:, 2] < .014) | (p[:, 2] > .116)
    result = np.zeros(len(p), dtype=bool)
    result[body['baseNodes']] = True
    return result


def drive(time_value, travel):
    # Only the external handle is controlled. Tissue targets remain at rest.
    if time_value <= .1:
        return 0., 'settle'
    if time_value < 1.1:
        u = (time_value - .1)
        return travel * (3*u*u - 2*u*u*u), 'load'
    if time_value < 1.3:
        return travel, 'hold'
    if time_value < 2.3:
        u = time_value - 1.3
        return travel * (1 - 3*u*u + 2*u*u*u), 'withdraw'
    return 0., 'recover'


def make_body(scene, body, materials, args):
    rest = np.array(body['points'], dtype=float)
    cells = np.array(body['tetrahedra'], dtype=np.int32)
    geometry = tetmesh(rest, cells)
    label_surface(geometry)
    label_triangle_orient(geometry)
    activation = compute_mesh_d_hat(geometry, args.contact_distance)
    activation_distance = float(view(activation).reshape(-1)[0])
    StableNeoHookean().apply_to(geometry, ElasticModuli.youngs_poisson(20000 * args.stiffness, .45), 1000)
    regions = body.get('regions', [body['name']] * len(cells))
    mu = view(geometry.tetrahedra().find('mu')).reshape(-1)
    lam = view(geometry.tetrahedra().find('lambda')).reshape(-1)
    for region in set(regions):
        material = materials[region]
        young, poisson = material['young'] * args.stiffness, material['poisson']
        shear = young / (2 * (1 + poisson))
        mask = np.array(regions) == region
        mu[mask] = shear
        lam[mask] = young * poisson / ((1 + poisson) * (1 - 2 * poisson)) + shear
    vertices = rest[cells]
    dm = np.stack([vertices[:, i] - vertices[:, 0] for i in [1, 2, 3]], axis=2)
    volume = np.linalg.det(dm) / 6
    mass = np.zeros(len(rest))
    for i in range(4):
        np.add.at(mass, cells[:, i], volume * 1000 / 4)
    SoftPositionConstraint().apply_to(geometry, 100. if body['name'] == 'prop' else (25. * args.dt)**2)
    view(geometry.vertices().find('is_constrained')).reshape(-1)[:] = support_mask(body)
    if body.get('fixedNodes'):
        view(geometry.vertices().find('is_fixed')).reshape(-1)[body['fixedNodes']] = 1
    FiniteElementExternalForce().apply_to(geometry, np.zeros((3, 1)))
    scene.contact_tabular().default_element().apply_to(geometry)
    obj = scene.objects().create(body['name'])
    slot, _ = obj.geometries().create(geometry)
    state = {'name': body['name'], 'rest': rest, 'cells': cells, 'inverse': np.linalg.inv(dm),
             'contactActivationM': activation_distance,
             'mass': mass, 'slot': slot, 'last': rest.copy(), 'velocity': np.zeros_like(rest),
             'targetTime': 0., 'mask': support_mask(body)}

    def update(info):
        geo = info.geo_slots()[0].geometry()
        view(geo.vertices().find('external_force')).reshape(-1, 3)[:] = -15. * mass[:, None] * state['velocity']
        if body['name'] == 'prop':
            shift, _ = drive(state['targetTime'], args.travel)
            view(geo.vertices().find('aim_position')).reshape(-1, 3)[:] = rest + shift * np.array(body['axis'])

    scene.animator().insert(obj, update)
    return state


def metrics(state, positions):
    min_j, max_strain = float('inf'), 0.
    for start in range(0, len(state['cells']), 16384):
        stop = start+16384
        v = positions[state['cells'][start:stop]]
        ds = np.stack([v[:, i] - v[:, 0] for i in [1, 2, 3]], axis=2)
        deformation = ds @ state['inverse'][start:stop]
        min_j = min(min_j, float(np.linalg.det(deformation).min()))
        stretch = np.linalg.svd(deformation, compute_uv=False)
        max_strain = max(max_strain, float(np.abs(stretch-1).max()))
    return {'minJ': min_j, 'maxStrain': max_strain,
            'maxDisplacementMM': float(np.linalg.norm(positions - state['rest'], axis=1).max() * 1000),
            'maxSpeed': float(np.linalg.norm(state['velocity'], axis=1).max()),
             'dampingPower': float(-15 * np.sum(state['mass'][:, None] * state['velocity']**2))}


def combined_native_status(engine, previous=None):
    current = engine.status().to_json()
    previous = previous or {}
    return {kind: previous.get(kind, []) + current.get(kind, []) for kind in current.keys() | previous.keys()}


def run(args):
    output = ROOT / 'output' / args.label
    if output.exists():
        raise FileExistsError(f'Use a new evidence label: {output}')
    output.mkdir()
    inputs = [ROOT / 'anatomy.py', ROOT / 'simulate.py', ROOT / 'mesh_checks.py', ROOT / 'adaptive_steps.py', ROOT / 'trajectory_store.py', ROOT / 'resume_state.py',
              ROOT / 'output/anatomy.json', ROOT / 'output/prop-original-S.json']
    hashes = {str(p.relative_to(ROOT)): hashlib.sha256(p.read_bytes()).hexdigest() for p in inputs}
    resume = load_resume(ROOT, args.resume, hashes, args) if args.resume else None
    frozen = output / 'inputs'
    frozen.mkdir()
    for source in inputs:
        (frozen / source.name).write_bytes(source.read_bytes())
    anatomy = json.loads((ROOT / 'output/anatomy.json').read_text())
    bodies = anatomy['bodies']
    if not args.rest:
        bodies.append(json.loads((ROOT / 'output/prop-original-S.json').read_text()))
    materials = {**anatomy['materials'], 'prop': {'young': 250000, 'poisson': .45, 'density': 1000}}
    cm, previous = collision_mesh(bodies)
    if ipctk.has_intersections(cm, cm.vertices(previous)):
        raise ValueError('Initial surface intersections')
    Logger.set_level(Logger.Level.Warn)
    config = Scene.default_config()
    config['dt'] = args.dt
    config['cfl']['enable'] = int(args.native_cfl)
    config['gravity'] = [[0.], [0.], [0.]]
    config['contact']['d_hat'] = args.contact_distance
    config['contact']['eps_velocity'] = .0001
    config['newton']['velocity_tol'] = .0001
    config['newton']['semi_implicit']['enable'] = 0
    config['line_search']['max_iter'] = 32
    config['extras']['strict_mode']['enable'] = 1
    scene = Scene(config)
    scene.contact_tabular().default_model(.1, args.contact_resistance)
    engine = Engine('cuda', str(output / 'engine'))
    world = World(engine)
    states = [make_body(scene, b, materials, args) for b in bodies]
    report = {'inputs': hashes, 'args': vars(args), 'config': config, 'accepted': False, 'frames': [],
              'contactActivationByBodyM': {state['name']: state['contactActivationM'] for state in states},
              'verification': {'ccd': 'Tight Inclusion', 'toleranceM': CCD_TOLERANCE,
                               'minimumSeparationM': MINIMUM_SEPARATION, 'conservativeRescaling': 1.0},
               'scope': 'Frame geometry verification only; uncalibrated materials and supports; base-displacement drive; not overall model acceptance'}
    # Persist provenance before initialization; final report may never be reached
    # after a killed process, driver failure or machine restart.
    (output / 'run.json').write_text(json.dumps(report, indent=2))
    saved = TrajectoryStore(output, [len(body['points']) for body in bodies])
    if not resume:
        saved.append(previous)
    current, measures, step, stepping = previous, {}, 0, None
    started = time.perf_counter()
    try:
        world.init(scene)
        if not world.is_valid():
            raise RuntimeError(f'Native initialization failed: {engine.status().to_json()}')
        if resume:
            previous = restore_native(resume, output, world, states, saved)
            current = previous
            report['frames'] = [record['frame'] for record in resume['records'] if record['frame'] is not None]
            report['resumedFrom'] = {'label': args.resume, 'interrupted': resume['interrupted'], **resume['checkpoint']}
            prior_status = (resume['checkpoint'].get('nativeStatus') if resume['interrupted']
                            else resume['report'].get('nativeStatus'))
            report['nativeStatusObserved'] = (prior_status is not None
                                              and resume['checkpoint'].get('nativeStatusObserved',
                                                                           resume['report'].get('nativeStatusObserved', True)))
            report['nativeStatusBeforeResume'] = prior_status
        stepping = AdaptiveSteps(world, scene, states, output / 'engine', args.dt, args.min_dt)
        if resume:
            stepping.time = resume['checkpoint']['time']
            stepping.dt = min(args.dt, resume['checkpoint']['nextDt'])
            stepping.successes = resume['checkpoint']['successes']
            stepping.rejections = resume['checkpoint'].get('adaptiveRejections',
                                                          resume['report'].get('adaptiveRejections', [])).copy()
        while stepping.time < args.duration - 1e-10:
            duration = stepping.advance(args.duration)
            step += 1
            if not world.is_valid() or engine.status().has_error():
                raise RuntimeError(f'Native solve rejected: {engine.status().to_json()}')
            positions = [np.array(s['slot'].geometry().positions().view()).reshape(-1, 3) for s in states]
            current = np.concatenate(positions)
            if not np.isfinite(current).all():
                raise ValueError('Non-finite state')
            measures = {}
            velocities = []
            for state, p in zip(states, positions):
                velocities.append(state['velocity'].copy())
                state['velocity'] = (p - state['last']) / duration
                measures[state['name']] = metrics(state, p)
                if measures[state['name']]['minJ'] <= 0:
                    raise ValueError(f'Inverted tetrahedron: {state["name"]}')
            if not step_is_separated(cm, previous, current):
                for state, velocity in zip(states, velocities):
                    state['velocity'] = velocity
                stepping.reject(duration, 'Independent continuous surface check')
                print(json.dumps({'retryAt': stepping.time, 'newDt': stepping.dt}), flush=True)
                continue
            travel, phase = drive(stepping.time + duration, args.travel)
            record = {'time': stepping.time + duration, 'dt': duration,
                      'phase': phase, 'handleTargetMM': travel * 1000, 'bodies': measures}
            previous = current
            for state, p in zip(states, positions):
                state['last'] = p.copy()
            stepping.accept(duration)
            saved.append(current, record, {'nativeFrame': int(world.frame()), 'time': stepping.time,
                                          'nextDt': stepping.dt, 'successes': stepping.successes,
                                          'adaptiveRejections': stepping.rejections.copy(),
                                          'nativeStatusObserved': report.get('nativeStatusObserved', True),
                                          'nativeStatus': combined_native_status(engine, report.get('nativeStatusBeforeResume'))})
            report['frames'].append(record)
            if step % 10 == 0:
                print(json.dumps({'step': step, 'phase': phase, 'elapsed': round(time.perf_counter() - started, 2),
                                  'tissue': measures['reproductive']}), flush=True)
        report['accepted'] = True
    except Exception as error:
        report['error'] = f'{type(error).__name__}: {error}'
        report['rejectedStep'] = step
        report['rejectedMetrics'] = measures
        np.save(output / 'rejected.npy', current)
        print(report['error'], flush=True)
    finally:
        report['elapsedSeconds'] = time.perf_counter() - started
        report['adaptiveRejections'] = stepping.rejections if stepping else []
        report['inputDrift'] = [str(p.relative_to(ROOT)) for p in inputs if hashlib.sha256(p.read_bytes()).hexdigest() != hashes[str(p.relative_to(ROOT))]]
        if report['inputDrift']:
            report['accepted'] = False
        report['nativeStatus'] = combined_native_status(engine, report.get('nativeStatusBeforeResume'))
        report['trajectory'] = {'format': 'raw-full-f64', 'manifest': 'trajectory.json', 'frames': saved.frames}
        saved.close()
        pending = output / 'report.pending.json'
        pending.write_text(json.dumps(report, indent=2))
        pending.replace(output / 'report.json')
        print(json.dumps({k: v for k, v in report.items() if k not in ['frames', 'inputs', 'config']}), flush=True)
    if not report['accepted']:
        raise SystemExit(1)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--label', required=True)
    parser.add_argument('--dt', type=float, default=.01)
    parser.add_argument('--min-dt', type=float, default=.0003125)
    parser.add_argument('--duration', type=float, default=3.3)
    parser.add_argument('--travel', type=float, default=.12)
    parser.add_argument('--stiffness', type=float, default=1.)
    parser.add_argument('--contact-distance', type=float, default=.000005,
                        help='Native barrier activation distance in metres; independent CCD separation stays fixed')
    parser.add_argument('--contact-resistance', type=float, default=3e13,
                        help='Native contact resistance; negative values opt into native adaptive contact')
    parser.add_argument('--native-cfl', action='store_true', help='Use native Newton-step CFL safeguard')
    parser.add_argument('--rest', action='store_true')
    parser.add_argument('--resume')
    args = parser.parse_args()
    if args.contact_distance <= MINIMUM_SEPARATION:
        parser.error('--contact-distance must exceed independent CCD minimum separation')
    run(args)
