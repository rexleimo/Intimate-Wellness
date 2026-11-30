import hashlib
import json
import shutil
from pathlib import Path

root=Path('E:/coding/nswt')
temp=Path(__file__).parent
folder=root/'docs/evidence/pelvic-regional/wall-contact-v11'
folder.mkdir(parents=True,exist_ok=True)
previous=json.loads((root/'docs/evidence/pelvic-regional/query-perf-v9/reviewed-files.json').read_text(encoding='utf-8'))
paths=[item['path'] for item in previous]+['app/pelvic-wall-contact.ts','app/contact-mechanics.ts',
    'tests/fixtures/pelvic-wall-fornix-bend.json']
review=[]
for relative in dict.fromkeys(paths):
    source=root/relative
    data=source.read_bytes()
    review.append({'path':relative,'lines':len(data.splitlines()),'sha256':hashlib.sha256(data).hexdigest()})
    target=folder/'source'/relative
    target.parent.mkdir(parents=True,exist_ok=True)
    target.write_bytes(data)
(folder/'reviewed-files.json').write_text(json.dumps(review,indent=2),encoding='utf-8')
for name in ['nswt-regional-tests.py','nswt-regional-catalogue.py','nswt-regional-ui.py',
    'nswt-diagnostic-v10-setup.py','nswt-probe-v10.mjs','nswt-wall-prefix.mjs','nswt-regional-v11-evidence.py']:
    shutil.copy2(temp/name,folder/name)
diagnostics=folder/'diagnostics'
diagnostics.mkdir(exist_ok=True)
for size,index,delta in [('M',74,'0.00125'),('L',191,'-0.001')]:
    for variant in ['diagnostic','joint-outer']:
        name=f'nswt-probe-{size}-{index}-{variant}-{delta}.json'
        source=temp/name
        if source.exists():shutil.copy2(source,diagnostics/name)
    for state in ['before','after']:
        name=f'frame-{index}-{state}.json'
        shutil.copy2(temp/f'nswt-v10-{size}-baseline'/name,diagnostics/f'old-{size}-{name}')
    shutil.copy2(temp/f'nswt-v10-{size}-baseline/result.json',diagnostics/f'old-{size}-cycle.json')
shutil.copy2(temp/'nswt-solver-v10-diagnostic.ts',diagnostics/'current-diagnostic-solver.ts')
regression=temp/'regional-wall-contact-v11-regression.log'
if regression.exists() and '\u2139 fail 0' in regression.read_text(encoding='utf-8'):
    shutil.copy2(regression,folder/'shared-bowel-organ-regression.txt')
print(json.dumps({'folder':str(folder),'sourceFiles':len(review),'regressionArchived':(folder/'shared-bowel-organ-regression.txt').exists()}))
