import json
import subprocess
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding='utf-8')
root=Path('E:/coding/nswt')
folder=Path(__file__).with_name('pelvic-entry-contact')
folder.mkdir(exist_ok=True)
checks=[]
for task in ['check','lint','build']:
    result=subprocess.run(['npm.cmd','run',task],cwd=root,capture_output=True,text=True,encoding='utf-8',errors='replace')
    (folder/f'{task}.txt').write_text(result.stdout+result.stderr,encoding='utf-8')
    checks.append({'command':f'npm run {task}','status':'PASS' if result.returncode==0 else 'FAIL','exitCode':result.returncode})
    print(json.dumps(checks[-1]),flush=True)
(folder/'checks.json').write_text(json.dumps(checks,indent=2),encoding='utf-8')
sys.exit(0 if all(check['status']=='PASS' for check in checks) else 1)
