"""Install a portable, project-local SOFA release for the independent FEM evaluation."""
import hashlib
import json
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
VERSION = '26.06.00'
NAME = f'SOFA_v{VERSION}_Win64'
URL = f'https://github.com/sofa-framework/sofa/releases/download/v{VERSION}/{NAME}.zip'
runtime = ROOT / 'runtime'
runtime.mkdir(exist_ok=True)
archive = runtime / f'{NAME}.zip'
temporary = archive.with_suffix('.download')
if not archive.exists():
    count = 0
    with urllib.request.urlopen(URL, timeout=60) as response, temporary.open('wb') as target:
        while chunk := response.read(1024 * 1024):
            target.write(chunk)
            count += len(chunk)
            if count % (32 * 1024 * 1024) == 0:
                print(json.dumps({'event': 'download', 'bytes': count}), flush=True)
    temporary.replace(archive)
destination = runtime / NAME
destination.mkdir(exist_ok=True)
with zipfile.ZipFile(archive) as package:
    for entry in package.infolist():
        target = (destination / entry.filename).resolve()
        if not target.is_relative_to(destination.resolve()):
            raise RuntimeError(f'Archive path escapes installation directory: {entry.filename}')
    package.extractall(destination)
digest = hashlib.file_digest(archive.open('rb'), 'sha256').hexdigest()
result = {'version': VERSION, 'url': URL, 'archiveSHA256': digest, 'path': str(destination),
          'executables': [str(path.relative_to(destination)) for path in destination.rglob('runSofa.exe')],
          'pythonPlugins': [str(path.relative_to(destination)) for path in destination.rglob('SofaRuntime*') if path.is_file()]}
(runtime / 'sofa-install.json').write_text(json.dumps(result, indent=2))
print(json.dumps(result), flush=True)
