"""Continue a verified entry prefix in a copy, preserving all source evidence."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import shutil
import time

import numpy as np
from febio_entry_probe import verify
from febio_material_probe import read_records
from febio_mesh_probe import DEFAULT_MESH
from febio_runtime import ROOT, FebioRuntime

COPIED_FILES = ['entry.feb', 'solver.log', 'nodes.txt', 'elements.txt', 'state.xplt', 'state.dmp']
PHYSICAL_CHECKS = ['absoluteGapCCD', 'noEndpointIntersections', 'positiveTetrahedra',
                   'regionalStrainLimits', 'fixedTissueBoundaries', 'handleMatchesDrive']


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def prepare(args):
    source = ROOT/args.source
    report = json.loads((source/'report.json').read_text())
    process = json.loads((source/'backend-process.json').read_text())
    if not all(report['checks'].get(key) is True for key in PHYSICAL_CHECKS):
        raise ValueError('Source prefix fails independent physical gates; do not resume its checkpoint')
    if report['checks']['fullRequestedInterval']:
        raise ValueError('Requested interval already exists; inspect its result instead of repeating it')
    if not process.get('timedOut'):
        raise ValueError('This path only resumes a stopped process with a recorded external timeout')
    if digest(source/'entry.feb') != process['inputSHA256']:
        raise ValueError('Source native XML changed since launch')
    prop_path = DEFAULT_MESH.parent/'prop-original-S.json'
    if digest(DEFAULT_MESH) != report['anatomySHA256'] or digest(prop_path) != report['propSHA256']:
        raise ValueError('Frozen anatomy or original prop changed')
    backend = FebioRuntime.from_report(process['buildReport'])
    if digest(backend.binary) != process['binarySHA256']:
        raise ValueError('Checkpoint continuation requires the exact same native binary')
    nodes = read_records(source/'nodes.txt')
    last = report['history'][-1]['time']
    if max(nodes) != last:
        raise ValueError('Source node records and verified prefix end at different times')
    text = (source/'solver.log').read_text(errors='replace')
    checkpoint_marker = text.rfind('Restart point created.')
    subsequent_records = re.findall(r'(?m)^Time = (\S+)', text[checkpoint_marker:])
    if checkpoint_marker < 0 or not subsequent_records or abs(float(subsequent_records[0])-last) > 1e-10:
        raise ValueError('Latest checkpoint does not have the verified final complete data record')
    hashes = {name: digest(source/name) for name in [*COPIED_FILES, 'report.json', 'backend-process.json']}
    needed = sum((source/name).stat().st_size for name in COPIED_FILES)
    if shutil.disk_usage(ROOT).free < 2*needed:
        raise OSError('Insufficient space for isolated checkpoint copy and continuing output')
    destination = ROOT/args.label
    destination.mkdir(exist_ok=False)
    for name in COPIED_FILES:
        shutil.copy2(source/name, destination/name)
        if digest(destination/name) != hashes[name]:
            raise ValueError(f'Continuation copy mismatch: {name}')
    snapshots = destination/'sources'
    snapshots.mkdir()
    for name in ['resume_febio_entry.py', 'febio_runtime.py', 'febio_entry_probe.py',
                 'febio_material_probe.py', 'febio_mesh_probe.py', 'febio_mesh_audit.py', 'mesh_checks.py']:
        shutil.copy2(Path(__file__).parent/name, snapshots/name)
    evidence = {'source': str(source), 'sourceHashes': hashes, 'sourceLastVerifiedTime': last,
                'checkpointSHA256': hashes['state.dmp'], 'nativeTimeoutSeconds': args.timeout,
                'sourceNativeSeconds': report.get('nativeSeconds'),
                'sameNativeInput': True, 'sourcePrefixPassedIndependentPhysicalChecks': True}
    report.update({'passed': False, 'continuation': evidence})
    report.pop('nativeProcessError', None)
    report.pop('history', None)
    report.pop('checks', None)
    report.pop('nativeSeconds', None)
    (destination/'startup.json').write_text(json.dumps(report, indent=2))
    model, prop = json.loads(DEFAULT_MESH.read_text()), json.loads(prop_path.read_text())
    return source, destination, backend, report, nodes, model, prop


def main(args):
    source, run, backend, report, prefix, model, prop = prepare(args)
    started, exit_code = time.monotonic(), None
    try:
        result = backend.run(run, 'state.dmp', timeout=args.timeout, checkpoint=True, restart=True)
        exit_code = result.returncode
    except RuntimeError as error:
        report['nativeProcessError'] = str(error)
    report['nativeSeconds'] = time.monotonic()-started
    # Always check that continuation did not write through a serialized source path.
    report['sourceEvidenceUnchanged'] = all(digest(source/name) == value
                                            for name, value in report['continuation']['sourceHashes'].items())
    try:
        report.update(verify(run, model, prop, report['duration'], exit_code))
        actual = read_records(run/'nodes.txt')
        prefix_error = max(float(np.abs(np.asarray(actual[instant])-np.asarray(rows)).max())
                           for instant, rows in prefix.items())
        text = (run/'solver.log').read_text(errors='replace')
        matches = re.findall(r'Restarting from time\s+([0-9.eE+-]+)', text)
        restart_time = float(matches[-1].rstrip('.')) if matches else None
        report['continuation'].update({'nativeRestartTimeObserved': restart_time,
                                       'maximumSavedPrefixDifferenceMM': prefix_error})
        checks = report['checks']
        checks['sourceEvidenceUnchanged'] = report['sourceEvidenceUnchanged']
        checks['savedPrefixUnchanged'] = prefix_error == 0
        checks['nativeRestartAtVerifiedTime'] = (restart_time is not None
                                                and abs(restart_time-max(prefix)) < 5e-7)
        report['passed'] = all(checks.values())
    except Exception as error:
        report.update({'passed': False, 'verificationError': str(error)})
    (run/'report.json').write_text(json.dumps(report, indent=2))
    print(json.dumps(report))
    if not report['passed']:
        raise SystemExit(1)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--source', default='first-contact-offset50-main03')
    parser.add_argument('--label', default='first-contact-offset50-resume-main04')
    parser.add_argument('--timeout', type=int, choices=[1800, 7200], default=7200)
    main(parser.parse_args())
