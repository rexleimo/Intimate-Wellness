"""Export only real surface vertices, retaining simulation-frame correspondence."""
import argparse
import hashlib
import json
from pathlib import Path
from uuid import uuid4
import numpy as np
from anatomical_references import create_references, mucosal_folds, sagittal_supports
from section_geometry import posterior_dissection
from verify_cycle import verify
from mesh_checks import collision_mesh, step_is_separated
from trajectory_store import read_trajectory
from display_geometry import DisplayGeometry

ROOT = Path(__file__).parent


def write_display_frames(path, trajectory, selected, bodies, verify_segments, display=None):
    mesh = collision_mesh(bodies)[0] if verify_segments else None
    previous = None
    with path.open('xb') as file:
        for index, native in enumerate(trajectory):
            quantized = np.asarray(native, dtype='<f4')
            # WebGL stores millimetre positions in another float32 buffer.
            # Certify that final rounding too, not only the file's metre values.
            current = (np.asarray(quantized.astype(float)*1000, dtype='<f4').astype(float)/1000
                       if verify_segments else None)
            if index and verify_segments and not step_is_separated(mesh, previous, current):
                raise ValueError(f'Float32 display segment {index} fails continuous separation')
            shown = np.asarray(display.positions(native), dtype='<f4') if display else quantized[selected]
            shown.tofile(file)
            previous = current


def export(run=None):
    published = ROOT / 'output/preview.json'
    if not run and published.exists() and json.loads(published.read_text()).get('frameCount', 1) > 1:
        raise ValueError('Static export would remove existing playback; build the candidate in an isolated directory')
    anatomy = json.loads((ROOT / 'output/anatomy.json').read_text())
    bodies = anatomy['bodies']
    if run:
        report_path = ROOT / 'output' / run / 'report.json'
        report = json.loads(report_path.read_text())
        input_hashes = {filename.replace('\\', '/'): digest for filename, digest in report['inputs'].items()}
        for filename in ['output/anatomy.json', 'output/prop-original-S.json']:
            actual = hashlib.sha256((ROOT / filename).read_bytes()).hexdigest()
            if actual != input_hashes[filename]:
                raise ValueError(f'Geometry changed since simulation: {filename}')
        if report.get('inputDrift'):
            raise ValueError('Cannot display a run with input drift')
        cycle = verify(run)
        if not cycle['playbackAccepted']:
            raise ValueError('Cycle not accepted for playback; inspect cycle-check.json')
        trajectory = read_trajectory(report_path.parent)
        if not report['args']['rest']:
            bodies.append(json.loads((ROOT / 'output/prop-original-S.json').read_text()))
    else:
        report = None
        cycle = None
        bodies.append(json.loads((ROOT / 'output/prop-original-S.json').read_text()))
        trajectory = np.array([np.concatenate([b['points'] for b in bodies])])
    display = DisplayGeometry(bodies, anatomy=anatomy)
    selected = display.selected
    dataset = {'bodies': display.bodies, 'sectionBodies': display.parts, 'frontBodies': display.front_parts,
               'frameCount': len(trajectory), 'vertexCount': display.vertex_count,
               'references': create_references() if not run else [],
               'sections': [],
               'dissection': posterior_dissection(bodies[0], anatomy['dissectionMidline']) if not run and not anatomy.get('uterineAxisMM') else None,
               'folds': mucosal_folds(anatomy['vaginalLumenMM']) if not run else [],
               'supports': sagittal_supports(),
               'landmarks': anatomy.get('landmarks', {}), 'revision': anatomy.get('revision', 'appearance-01'),
               'defaultView': 'insertion', 'defaultNeighbors': True,
               'wallGeometry': 'complete annular tissue solid; lumen open at entry',
               'sectionGeometry': 'Material cut bound to FEM edge weights; updated from actual nodes for every frame',
               'visualAcceptance': 'unreviewed',
               'propGeometryHash': next((b['geometryHash'] for b in bodies if b['name'] == 'prop'), None),
               'dt': report['args']['dt'] if report else 0,
               'times': [0.] + [frame['time'] for frame in report['frames']] if report else [0.],
               'displayVerification': 'Every segment checked after file and WebGL millimetre float32 rounding' if run else 'Static assembly',
               'status': 'cycle' if report and report['accepted'] and report['args']['duration'] >= 3.3 else 'partial' if report else 'geometry',
               'run': run, 'report': report, 'anatomyHash': hashlib.sha256((ROOT / 'output/anatomy.json').read_bytes()).hexdigest(),
               'cycleCheck': cycle,
               'label': 'Authored geometry and actual simulation nodes; no display deformation'}
    identifier = uuid4().hex
    pending = ROOT / 'output' / f'trajectory-{identifier}.pending.bin'
    pending_json = pending.with_suffix('.json')
    try:
        write_display_frames(pending, trajectory, selected, bodies, bool(run), display)
        pending_json.write_text(json.dumps(dataset, separators=(',', ':')))
        pending.replace(ROOT / 'output/trajectory.bin')
        pending_json.replace(ROOT / 'output/preview.json')
    finally:
        pending.unlink(missing_ok=True)
        pending_json.unlink(missing_ok=True)
    print(json.dumps({'frames': len(trajectory), 'vertices': display.vertex_count,
                      'bytes': len(trajectory)*display.vertex_count*12, 'status': dataset['status']}))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--run')
    export(parser.parse_args().run)
