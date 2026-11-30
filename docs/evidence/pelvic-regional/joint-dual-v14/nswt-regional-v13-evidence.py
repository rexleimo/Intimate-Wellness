import hashlib
import json
import shutil
import sys
from pathlib import Path

root=Path('E:/coding/nswt')
temp=Path(__file__).parent
folder=root/'docs/evidence/pelvic-regional'/(sys.argv[1] if len(sys.argv)>1 else 'joint-stabilized-v13')
folder.mkdir(exist_ok=True,parents=True)
previous=json.loads((root/'docs/evidence/pelvic-regional/query-perf-v9/reviewed-files.json').read_text(encoding='utf-8'))
paths=[item['path'] for item in previous]+[
    'app/pelvic-wall-contact.ts','app/pelvic-material-contact.ts','app/pelvic-abdomen-view.ts',
    'app/contact-mechanics.ts','app/contact-profile.ts','app/contact-math.ts','app/contact-deformation.ts',
    'app/pelvic-mold.ts','app/pelvic-mold-catalog.ts','app/pelvic-extended-molds.ts',
    'app/pelvic-textured-mold.ts','app/pelvic-bead-mold.ts','app/pelvic-gradient-mold.ts',
    'tests/fixtures/pelvic-wall-fornix-bend.json']
review=[]
for relative in dict.fromkeys(paths):
    source=root/relative
    data=source.read_bytes()
    archive='source/'+relative+('.txt' if source.suffix in ['.ts','.tsx'] else '')
    review.append({'path':relative,'archivePath':archive,'lines':len(data.splitlines()),'sha256':hashlib.sha256(data).hexdigest()})
manifest=folder/'reviewed-files.json'
if manifest.exists():
    if json.loads(manifest.read_text(encoding='utf-8'))!=review:raise RuntimeError('Frozen source changed; use a new evidence version.')
else:
    for item in review:
        target=folder/item['archivePath'];target.parent.mkdir(exist_ok=True,parents=True);shutil.copy2(root/item['path'],target)
    manifest.write_text(json.dumps(review,indent=2),encoding='utf-8')
    for name in ['nswt-regional-tests.py','nswt-regional-catalogue.py','nswt-regional-ui.py','nswt-regional-v13-evidence.py']:
        shutil.copy2(temp/name,folder/name)
    model=root/'public/models/pelvic-molds.glb'
    (folder/'original-mold-asset.json').write_text(json.dumps({'path':model.relative_to(root).as_posix(),'sha256':hashlib.sha256(model.read_bytes()).hexdigest()},indent=2),encoding='utf-8')
print(json.dumps({'folder':str(folder),'sourceFiles':len(review),'frozen':True}))
