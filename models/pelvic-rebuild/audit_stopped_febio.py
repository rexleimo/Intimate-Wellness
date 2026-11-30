"""Finalize evidence for an interrupted FEBio entry probe without rerunning it."""
import argparse
import hashlib
import json

from febio_entry_probe import verify
from febio_mesh_probe import DEFAULT_MESH
from febio_runtime import ROOT


def main(label, output_name):
    run = ROOT/label
    output = run/output_name
    if output.exists():
        raise FileExistsError(f'Existing report is preserved: {output}')
    report = json.loads((run/'startup.json').read_text())
    process = json.loads((run/'backend-process.json').read_text())
    if not process.get('timedOut') and process.get('completed'):
        raise ValueError('Use the normal completed-run verification path')
    if hashlib.sha256((run/'entry.feb').read_bytes()).hexdigest() != process['inputSHA256']:
        raise ValueError('Native input changed since launch')
    prop_path = DEFAULT_MESH.parent/'prop-original-S.json'
    if (hashlib.sha256(DEFAULT_MESH.read_bytes()).hexdigest() != report['anatomySHA256']
            or hashlib.sha256(prop_path.read_bytes()).hexdigest() != report['propSHA256']):
        raise ValueError('Frozen native source geometry changed')
    model, prop = json.loads(DEFAULT_MESH.read_text()), json.loads(prop_path.read_text())
    report.update(verify(run, model, prop, report['duration'], None))
    report['interruption'] = {'timedOut': process.get('timedOut', False),
                              'timeoutSeconds': process.get('timeoutSeconds'),
                              'classification': 'External process deadline; no normal solver termination'}
    checkpoint = run/'state.dmp'
    if checkpoint.exists():
        report['checkpoint'] = {'file': str(checkpoint), 'bytes': checkpoint.stat().st_size,
                                'sha256': hashlib.sha256(checkpoint.read_bytes()).hexdigest(),
                                'loadabilityVerified': False}
    report['passed'] = False
    output.write_text(json.dumps(report, indent=2))
    print(json.dumps(report))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('label')
    parser.add_argument('--output', choices=['report.json', 'prefix-audit-v2.json'], default='report.json')
    args = parser.parse_args()
    main(args.label, args.output)
