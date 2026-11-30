import hashlib
import json
import shutil
from pathlib import Path

root = Path('E:/coding/nswt')
temp = Path(__file__).parent
evidence = root / 'docs/evidence/pelvic-regional'

def copy_frozen(source, target):
    data = source.read_bytes()
    if target.exists():
        if target.read_bytes() != data:
            raise RuntimeError(f'Existing evidence differs: {target}')
    else:
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source, target)
    return {'path': target.relative_to(root).as_posix(), 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()}

force = evidence / 'force-clock-v19'
force_files = ['nswt-force-clock-check.json', 'nswt-force-clock-check.mjs', 'nswt-force-clock-setup.py',
    'nswt-app-preview-force-clock.ts', 'nswt-solver-v16-preview-force-clock.ts']
for name in force_files:
    copy_frozen(temp / name, force / (name + ('.txt' if name.endswith('.ts') else '')))

diagnostic = evidence / 'diagnostic-projections-v20'
patterns = ['nswt-v16-replay*.json', 'nswt-v16-stationary-peak.json', 'nswt-v16-replay.mjs', 'nswt-v16-replay-setup.py',
    'nswt-v16-bone*.mjs', 'nswt-v16-preview*', 'nswt-solver-v16-preview.ts', 'nswt-bone-*', 'nswt-batch-*',
    'nswt-coupled-projection*', 'nswt-elastic-energy*', 'nswt-energy-*', 'nswt-direct-trial*',
    'nswt-projection-summary*', 'nswt-apical-batch.ts', 'nswt-embedded-batch.ts',
    'nswt-solver-v10-batch*.ts', 'nswt-solver-v10-bone-contact.ts', 'nswt-solver-v10-bounded-elastic.ts',
    'nswt-solver-v10-contact-release.ts', 'nswt-solver-v10-energy*.ts', 'nswt-solver-v10-v16-debug.ts',
    'nswt-mechanics-energy*.ts', 'nswt-bounded-elastic-setup.py', 'nswt-contact-release-setup.py',
    'nswt-regional-job.py', 'nswt-transfer-cycle.mjs', 'nswt-transfer-*.py', 'nswt-cycle-verdict.py',
    'regional-energy-*-replay.log', 'regional-energy-bone-prefix.log', 'regional-batch*-replay.log',
    'regional-v16-bone-surface-check.log']
selected = {source for pattern in patterns for source in temp.glob(pattern) if source.is_file()}
manifest = []
for source in sorted(selected):
    manifest.append(copy_frozen(source, diagnostic / 'isolated' / (source.name + ('.txt' if source.suffix in ['.ts', '.tsx'] else ''))))
for name in ['bone-overlap.json', 'bone-overlap-surfaces.json']:
    source = evidence / 'travel-resolved-v16' / name
    manifest.append(copy_frozen(source, diagnostic / name))
copy_frozen(temp / 'nswt-archive-diagnostic-round.py', diagnostic / 'nswt-archive-diagnostic-round.py')
manifest_path = diagnostic / 'artifact-manifest.json'
serialized = json.dumps(manifest, indent=2)
if manifest_path.exists() and manifest_path.read_text(encoding='utf-8') != serialized:
    raise RuntimeError('Diagnostic manifest already frozen; use a new archive revision.')
manifest_path.write_text(serialized, encoding='utf-8')

current = evidence / 'landmark-binding-v21'
paths = [item['path'] for item in json.loads((force / 'reviewed-files.json').read_text(encoding='utf-8'))]
paths += ['app/use-contact-simulation.ts', 'app/contact-simulation.worker.ts', 'app/contact-pelvic-path.ts']
review = []
for relative in dict.fromkeys(paths):
    source = root / relative
    archive = 'source/' + relative + ('.txt' if source.suffix in ['.ts', '.tsx'] else '')
    record = copy_frozen(source, current / archive)
    review.append({'path': relative, 'archivePath': archive, 'lines': len(source.read_bytes().splitlines()), 'sha256': record['sha256']})
current_manifest = current / 'reviewed-files.json'
serialized = json.dumps(review, indent=2)
if current_manifest.exists() and current_manifest.read_text(encoding='utf-8') != serialized:
    raise RuntimeError('Current source manifest already frozen; use a new archive revision.')
current_manifest.write_text(serialized, encoding='utf-8')
for name in ['nswt-regional-tests.py', 'nswt-regional-catalogue.py', 'nswt-regional-ui.py']:
    copy_frozen(temp / name, current / name)
copy_frozen(force / 'original-mold-asset.json', current / 'original-mold-asset.json')
print(json.dumps({'diagnosticArtifacts': len(manifest), 'currentSourceFiles': len(review), 'complete': False}))
