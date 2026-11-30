"""Capture actual frozen trajectory poses through isolated browser response overrides."""
import argparse
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).parent


def prepare(label, committed_prefix=False):
    import numpy as np
    from display_geometry import DisplayGeometry
    from run_snapshot import diagnostic_snapshot
    from anatomical_references import sagittal_supports

    folder = ROOT/'output'/label
    report, trajectory = diagnostic_snapshot(folder, committed_prefix)
    anatomy = json.loads((folder/'inputs/anatomy.json').read_text())
    prop = json.loads((folder/'inputs/prop-original-S.json').read_text())
    display = DisplayGeometry(anatomy['bodies']+[prop], anatomy=anatomy)
    indices = {'rest': 0}
    for phase in ['load', 'hold', 'withdraw', 'recover']:
        candidates = [i+1 for i, frame in enumerate(report['frames']) if frame['phase'] == phase]
        if candidates:
            indices[phase] = candidates[-1]
    snapshot = f'diagnostic-prefix-{len(trajectory):06d}' if committed_prefix else 'diagnostic'
    destination = folder/snapshot
    destination.mkdir(exist_ok=True)
    for phase, index in indices.items():
        data = {'bodies': display.bodies, 'sectionBodies': display.parts, 'frontBodies': display.front_parts,
                'frameCount': 1, 'vertexCount': display.vertex_count, 'status': 'diagnostic',
                'defaultView': 'insertion', 'defaultNeighbors': True, 'revision': anatomy['revision'],
                'references': [], 'folds': [], 'supports': sagittal_supports(), 'times': [0.],
                'diagnostic': {'label': label, 'phase': phase, 'sourceFrame': index,
                               'time': report['frames'][index-1]['time'] if index else 0.}}
        np.asarray(display.positions(trajectory[index]), dtype='<f4').tofile(destination/f'{phase}.bin')
        (destination/f'{phase}.json').write_text(json.dumps(data, separators=(',', ':')))
    (destination/'phases.json').write_text(json.dumps(list(indices)))
    subprocess.run(['py', '-3.12', str(Path(__file__).resolve()), label, '--capture', '--snapshot', snapshot], check=True)


def capture(label, snapshot='diagnostic'):
    from playwright.sync_api import sync_playwright

    destination = ROOT/'output'/label/snapshot
    phases = json.loads((destination/'phases.json').read_text())
    errors, results = [], {}
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='chrome', headless=True)
        for phase in phases:
            page = browser.new_page(viewport={'width': 1440, 'height': 1000}, device_scale_factor=1)
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.route('**/output/preview.json', lambda route: route.fulfill(path=str(destination/f'{phase}.json'),
                                                                           content_type='application/json'))
            raw = (destination/f'{phase}.bin').read_bytes()
            page.route('**/output/trajectory.bin', lambda route: route.fulfill(
                status=206, body=raw, headers={'Content-Type': 'application/octet-stream',
                                               'Content-Range': f'bytes 0-{len(raw)-1}/{len(raw)}'}))
            page.goto('http://127.0.0.1:3027/')
            page.wait_for_function('window.rebuildState !== undefined', timeout=30000)
            for view in ['insertion', 'section', 'front', 'entry']:
                page.locator('#'+view).click()
                page.wait_for_function('view => window.rebuildState.view === view', arg=view)
                # Observe a rendered frame after asynchronous geometry updates.
                page.evaluate('() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
                page.locator('#viewport').screenshot(path=str(destination/f'{phase}-{view}.png'))
            results[phase] = page.evaluate('window.rebuildState')
            page.close()
        browser.close()
    if errors:
        raise RuntimeError(errors)
    (destination/'capture-check.json').write_text(json.dumps(results, indent=2))
    print(json.dumps({'diagnosticOnly': True, 'label': label, 'phases': phases, 'pageErrors': errors}))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('label')
    parser.add_argument('--capture', action='store_true')
    parser.add_argument('--committed-prefix', action='store_true', help='Capture saved frames without final acceptance')
    parser.add_argument('--snapshot', default='diagnostic')
    args = parser.parse_args()
    if args.capture:
        capture(args.label, args.snapshot)
    else:
        prepare(args.label, args.committed_prefix)
