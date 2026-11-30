import json
import subprocess
import sys
from pathlib import Path

folder=Path(__file__).with_name('pelvic-entry-contact')
folder.mkdir(exist_ok=True)
if len(sys.argv)==1:
    with (folder/'clear-ui-runner.txt').open('w',encoding='utf-8') as output:
        process=subprocess.Popen([sys.executable,__file__,'run'],stdin=subprocess.DEVNULL,stdout=output,stderr=subprocess.STDOUT,
                                 creationflags=subprocess.DETACHED_PROCESS|subprocess.CREATE_NEW_PROCESS_GROUP)
    print(json.dumps({'launched':True,'pid':process.pid,'result':str(folder/'clear-ui-runner.json')}))
else:
    try:
        completed=subprocess.run([sys.executable,str(Path(__file__).with_name('nswt-pelvic-elastic-ui.py')),'clear'],
                                 cwd='E:/coding/nswt',timeout=150,check=False)
        result={'status':'PASS' if completed.returncode==0 else 'FAIL','exitCode':completed.returncode}
    except subprocess.TimeoutExpired:
        result={'status':'TIMEOUT','timeoutSeconds':150}
    (folder/'clear-ui-runner.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
