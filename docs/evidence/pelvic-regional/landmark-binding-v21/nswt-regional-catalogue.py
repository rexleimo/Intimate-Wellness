import concurrent.futures
import json
import subprocess
import sys
import time
from pathlib import Path

sys.stdout.reconfigure(encoding='utf-8')
run=sys.argv[1]
folder=Path('E:/coding/nswt/docs/evidence/pelvic-regional')/run
folder.mkdir(exist_ok=True,parents=True)
groups=sys.argv[2:] or ['original-focus','clear','textured','beads','gradient','silver','straight','red','surface-clear']
manifest=folder/'groups.json'
results=json.loads(manifest.read_text(encoding='utf-8')) if manifest.exists() else []
def check(group):
    started=time.monotonic()
    child=subprocess.run([sys.executable,str(Path(__file__).with_name('nswt-regional-tests.py')),group,run],
        cwd='E:/coding/nswt',stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,encoding='utf-8',errors='replace')
    return {'group':group,'exit':child.returncode,'seconds':time.monotonic()-started}
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
    pending=[pool.submit(check,group) for group in groups]
    for future in concurrent.futures.as_completed(pending):
        result=future.result();results.append(result);print(json.dumps(result),flush=True)
        (folder/'groups.json').write_text(json.dumps(results,indent=2),encoding='utf-8')
sys.exit(0 if all(result['exit']==0 for result in results) else 1)
