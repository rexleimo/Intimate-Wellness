import hashlib
import json
import re
import shutil
from pathlib import Path

root = Path('E:/coding/nswt')
temp = Path(__file__).parent
evidence = root / 'docs/evidence/pelvic-regional'
current = evidence / 'landmark-binding-v21'
files = ['nswt-landmark-preview-setup.py', 'nswt-landmark-preview-check.mjs', 'nswt-landmark-preview-check.json',
    'nswt-landmark-preview-frame.json', 'nswt-solver-landmark-preview.ts', 'nswt-landmark-viewport-check.py', 'nswt-close-diagnostic-round.py']
artifacts = []
for name in files:
    source = temp / name
    target = current / (name + ('.txt' if source.suffix == '.ts' else ''))
    data = source.read_bytes()
    if target.exists() and target.read_bytes() != data:
        raise RuntimeError(f'Existing evidence differs: {target}')
    if not target.exists():
        shutil.copy2(source, target)
    artifacts.append({'path': target.relative_to(root).as_posix(), 'sha256': hashlib.sha256(data).hexdigest(), 'bytes': len(data)})

source_manifest = json.loads((current / 'reviewed-files.json').read_text(encoding='utf-8'))
for record in source_manifest:
    source = root / record['path']
    archived = current / record['archivePath']
    assert hashlib.sha256(source.read_bytes()).hexdigest() == record['sha256'], f'Current source differs: {source}'
    assert archived.read_bytes() == source.read_bytes(), f'Source archive differs: {archived}'

diagnostic_manifest = json.loads((evidence / 'diagnostic-projections-v20/artifact-manifest.json').read_text(encoding='utf-8'))
for record in diagnostic_manifest:
    assert hashlib.sha256((root / record['path']).read_bytes()).hexdigest() == record['sha256'], record['path']

groups = {'regional': 16, 'primitive': 15, 'force-clock': 1}
for group, count in groups.items():
    text = (current / f'test-{group}.txt').read_text(encoding='utf-8')
    assert 'PROCESS_EXIT_CODE=0' in text and re.search(rf'pass\s+{count}\b', text) and re.search(r'fail\s+0\b', text), group

for name in ['nswt-landmark-preview-check.json', 'viewport-reference-check.json']:
    report = json.loads((current / name).read_text(encoding='utf-8'))
    assert report['status'] == 'PASS' and report['complete'] is False, name

documents = [root / 'docs/verification/pelvic-regional-contact.md', root / 'docs/adr/0010-pelvic-regional-contact.md',
    current / 'README.md', current / 'verdict.md', evidence / 'diagnostic-projections-v20/README.md']
link_count = 0
for document in documents:
    text = document.read_text(encoding='utf-8')
    for reference in re.findall(r'\]\(([^)]+)\)', text):
        if re.match(r'[a-z]+:', reference) or reference.startswith('#'):
            continue
        target = reference.split('#', 1)[0]
        assert (document.parent / target).exists(), f'Broken link {document}: {reference}'
        link_count += 1
verdict = (current / 'verdict.md').read_text(encoding='utf-8')
for section in ['FILES_REVIEWED', 'CHECKS', 'CODE', 'VALIDATION']:
    assert re.search(rf'^{section}:\s*\n\s*\S', verdict, re.MULTILINE), section
assert 'REJECTED — score: 0.0, complete: false.' in verdict
assert json.loads((root / 'package.json').read_text(encoding='utf-8'))['version'] == '0.1.0'
report = {'status': 'PASS', 'complete': False, 'sourceFilesVerified': len(source_manifest),
    'diagnosticArtifactsVerified': len(diagnostic_manifest), 'newPreviewArtifacts': artifacts,
    'testGroups': groups, 'localDocumentLinksChecked': link_count, 'overallEffect': 'REJECTED',
    'graphLimit': 'Relevant source targets unindexed; no Git metadata; direct source and consumer review used.'}
(current / 'round-integrity.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps({key: value for key, value in report.items() if key != 'newPreviewArtifacts'}))
