import json
import subprocess
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding='utf-8')
folder=Path(__file__).with_name('pelvic-evidence-reassessment')
folder.mkdir(exist_ok=True)
checks=[]
for task in ['check','lint','build']:
    completed=subprocess.run(['npm.cmd','run',task],cwd='E:/coding/nswt',capture_output=True,text=True,encoding='utf-8',errors='replace')
    (folder/f'{task}.txt').write_text(completed.stdout+completed.stderr,encoding='utf-8')
    checks.append({'command':f'npm run {task}','status':'PASS' if completed.returncode==0 else 'FAIL','exitCode':completed.returncode})
    print(json.dumps(checks[-1]),flush=True)
(folder/'checks.json').write_text(json.dumps(checks,indent=2),encoding='utf-8')
sys.exit(0 if all(item['status']=='PASS' for item in checks) else 1)
