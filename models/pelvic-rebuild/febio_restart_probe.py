"""Compare real interrupted/checkpoint/resumed support dynamics with a direct run."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import shutil

import numpy as np
from febio_material_probe import read_records
from febio_runtime import DEFAULT_REPORT, ROOT, FebioRuntime
from febio_support_probe import make_supported_cube


def complete_node_records(path):
    result = {}
    blocks = re.split(r'(?m)^\*Time\s*=\s*(\S+)\s*$', path.read_text())
    for index in range(1, len(blocks), 2):
        rows = []
        try:
            for line in blocks[index+1].splitlines():
                if line.strip() and not line.startswith('*'):
                    values = re.split(r'[,\s]+', line.strip())
                    rows.append([int(values[0]), *map(float, values[1:])])
        except ValueError:
            continue
        if len(rows) == 27 and all(len(row) == 4 for row in rows):
            result[float(blocks[index])] = rows
    if not result:
        raise ValueError('No complete source checkpoint trajectory records')
    return result


def main(args):
    backend = FebioRuntime.from_report(args.build_report)
    run = ROOT/args.label
    run.mkdir(exist_ok=False)
    shutil.copy2(Path(__file__), run/'reproduce.py')
    folders = {name: run/name for name in ['direct', 'interrupted', 'resumed']}
    for folder in folders.values():
        folder.mkdir()
    content = make_supported_cube(True, -1, .001)
    for name in ['direct', 'interrupted']:
        (folders[name]/'support.feb').write_bytes(content)
    report = {'passed': False, 'scope': 'Native restart fidelity on synthetic support dynamics; no full-model acceptance'}
    (run/'startup.json').write_text(json.dumps(report, indent=2))
    direct = backend.run(folders['direct'], 'support.feb', timeout=120)
    interrupted = False
    try:
        backend.run(folders['interrupted'], 'support.feb', timeout=1, checkpoint=True)
    except RuntimeError:
        interrupted = True
    source = folders['interrupted']
    if not interrupted or not (source/'state.dmp').exists():
        raise ValueError('Probe requires a real incomplete run with an actual native checkpoint')
    protected = {path.name: hashlib.sha256(path.read_bytes()).hexdigest() for path in source.iterdir() if path.is_file()}
    resumed = folders['resumed']
    for name in ['support.feb', 'solver.log', 'state.xplt', 'state.dmp', 'elements.txt']:
        shutil.copy2(source/name, resumed/name)
    prefix = complete_node_records(source/'nodes.txt')
    with (resumed/'nodes.txt').open('w') as file:
        for instant, rows in sorted(prefix.items()):
            file.write(f'*Time = {instant:.17g}\n')
            for row in rows:
                file.write(','.join(map(str, row))+'\n')
    continued = backend.run(resumed, 'state.dmp', timeout=120, checkpoint=True, restart=True)
    reference, actual = read_records(folders['direct']/'nodes.txt'), read_records(resumed/'nodes.txt')
    errors = []
    for instant, rows in actual.items():
        if instant not in reference or len(rows) != 27:
            raise ValueError('Resumed data does not match complete direct-run times/nodes')
        errors.append(float(np.abs(np.array(rows)-np.array(reference[instant])).max()))
    source_unchanged = all(hashlib.sha256((source/name).read_bytes()).hexdigest() == digest for name, digest in protected.items())
    checks = {'directExitZero': direct.returncode == 0, 'interruptedBeforeCompletion': max(prefix) < 2,
              'restartExitZero': continued.returncode == 0, 'fullInterval': abs(max(actual)-2) < 1e-8,
              'sameSampleTimes': set(actual) == set(reference), 'nativeTrajectoryMatchesDirect': max(errors) < 1e-8,
              'sourceEvidenceUnchanged': source_unchanged}
    report.update({'passed': all(checks.values()), 'checks': checks, 'lastCompletePrefixTime': max(prefix),
                   'records': len(actual), 'maxDisplacementDifferenceMM': max(errors),
                   'checkpointSourceSHA256': protected['state.dmp']})
    (run/'report.json').write_text(json.dumps(report, indent=2))
    print(json.dumps(report))
    if not report['passed']:
        raise SystemExit(1)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--label', default='native-restart-coupon-run01')
    parser.add_argument('--build-report', type=Path, default=DEFAULT_REPORT)
    args = parser.parse_args()
    try:
        main(args)
    except Exception as error:
        run = ROOT/args.label
        if (run/'startup.json').exists() and not (run/'report.json').exists():
            report = json.loads((run/'startup.json').read_text())
            report['error'] = str(error)
            (run/'report.json').write_text(json.dumps(report, indent=2))
        raise
