import hashlib
import json
from pathlib import Path

root = Path('E:/coding/nswt')
paths = [
    'app/pelvic-contact-solver.ts',
    'app/pelvic-rod-query.ts',
    'app/pelvic-embedded-contact.ts',
    'app/pelvic-wall-contact.ts',
    'app/pelvic-bone-query.ts',
    'app/pelvic-bone-contact.ts',
    'app/contact-mechanics.ts',
    'app/contact-simulation.worker.ts',
    'tests/pelvic-contact.test.mjs',
]
records = []
for relative in paths:
    data = (root / relative).read_bytes()
    records.append({
        'path': relative,
        'lines': len(data.decode('utf-8').splitlines()),
        'sha256': hashlib.sha256(data).hexdigest(),
    })
output = root / 'docs/evidence/pelvic-regional/contact-guard-v23/reviewed-files.json'
output.write_text(json.dumps(records, indent=2) + '\n', encoding='utf-8')
print(json.dumps(records, indent=2))
