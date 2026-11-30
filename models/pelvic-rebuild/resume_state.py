"""Resume only a committed native checkpoint with matching source and geometry."""
import hashlib
import json
import shutil
import numpy as np
from trajectory_store import read_trajectory


def load_resume(root, label, hashes, args):
    folder = root / 'output' / label
    report_path = folder / 'report.json'
    interrupted = not report_path.exists()
    if interrupted:
        report_path = folder / 'run.json'
        if not report_path.exists():
            raise ValueError('Interrupted run has no startup provenance; cannot infer resume settings')
    report = json.loads(report_path.read_text())
    original = {name.replace('\\', '/'): value for name, value in report['inputs'].items()}
    current = {name.replace('\\', '/'): value for name, value in hashes.items()}
    if original != current or report.get('inputDrift'):
        raise ValueError('Resume requires identical source and geometry hashes')
    if interrupted:
        for name, expected in original.items():
            frozen = folder / 'inputs' / name.rsplit('/', 1)[-1]
            if not frozen.is_file() or hashlib.sha256(frozen.read_bytes()).hexdigest() != expected:
                raise ValueError(f'Interrupted run frozen input mismatch: {name}')
    for name in ['dt', 'travel', 'stiffness', 'rest']:
        if report['args'][name] != getattr(args, name):
            raise ValueError(f'Resume cannot change {name}')
    if report['args'].get('contact_distance', .000005) != args.contact_distance:
        raise ValueError('Resume cannot change contact_distance')
    for name, default in [('contact_resistance', 3e13), ('native_cfl', False)]:
        if report['args'].get(name, default) != getattr(args, name, default):
            raise ValueError(f'Resume cannot change {name}')
    manifest = json.loads((folder / 'trajectory.json').read_text())
    checkpoint = manifest['checkpoint']
    if not checkpoint or checkpoint['time'] >= args.duration:
        raise ValueError('Resume needs a checkpoint before the requested end time')
    positions = read_trajectory(folder, committed_only=interrupted)
    # A process may die after appending data/journal but before manifest replace.
    # Only the manifest prefix is committed; ignore an interrupted tail.
    with (folder / 'frames.ndjson').open(encoding='utf-8') as journal:
        if interrupted:
            records = [json.loads(journal.readline()) for _ in range(len(positions))]
        else:
            records = [json.loads(line) for line in journal]
    if len(records) < 2 or len(records) != len(positions) or records[-1]['checkpoint'] != checkpoint:
        raise ValueError('Resume journal and native checkpoint do not match')
    validate_journal(records)
    return {'folder': folder, 'report': report, 'positions': positions, 'records': records,
            'checkpoint': checkpoint, 'interrupted': interrupted}


def validate_journal(records):
    previous_time = 0.
    previous_native_frame = 0
    for index, record in enumerate(records):
        if record['index'] != index:
            raise ValueError('Resume journal frame indices are not contiguous')
        if index == 0:
            if record['frame'] is not None or record['checkpoint'] is not None:
                raise ValueError('Resume journal must begin with the rest pose')
            continue
        frame, checkpoint = record['frame'], record['checkpoint']
        if not frame or not checkpoint:
            raise ValueError('Resume journal is missing a frame or checkpoint')
        clock = np.array([frame['time'], frame['dt'], checkpoint['time'], checkpoint['nextDt']], dtype=float)
        if (not np.isfinite(clock).all() or frame['dt'] <= 0 or checkpoint['nextDt'] <= 0
                or not np.isclose(frame['time'] - previous_time, frame['dt'], rtol=0, atol=1e-10)
                or not np.isclose(frame['time'], checkpoint['time'], rtol=0, atol=1e-10)
                or checkpoint['nativeFrame'] <= previous_native_frame):
            raise ValueError('Resume journal has inconsistent physical time or native frame')
        previous_time, previous_native_frame = frame['time'], checkpoint['nativeFrame']


def restore_native(resume, output, world, states, store):
    frame = resume['checkpoint']['nativeFrame']
    source = resume['folder'] / 'engine' / 'dump'
    paths = [file for file in source.rglob('*') if file.is_file()
             and (file.name.endswith(f'.{frame}') or file.name.endswith(f'.{frame}.json'))]
    if not paths:
        raise ValueError('Resume native checkpoint files missing')
    for file in paths:
        target = output / 'engine' / 'dump' / file.relative_to(source)
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(file, target)
    if not world.recover(frame):
        raise RuntimeError('Native resume recovery failed')
    world.retrieve()
    current = np.concatenate([np.asarray(state['slot'].geometry().positions().view()).reshape(-1, 3) for state in states])
    if not np.allclose(current, resume['positions'][-1], rtol=0, atol=1e-12):
        raise RuntimeError('Native resumed coordinates differ from committed trajectory')
    for position, record in zip(resume['positions'], resume['records']):
        store.append(position, record['frame'], record['checkpoint'])
    offset = 0
    last_dt = resume['records'][-1]['frame']['dt']
    for state in states:
        count = len(state['rest'])
        state['last'] = np.array(current[offset:offset+count])
        state['velocity'] = (state['last'] - resume['positions'][-2, offset:offset+count]) / last_dt
        offset += count
    return current
