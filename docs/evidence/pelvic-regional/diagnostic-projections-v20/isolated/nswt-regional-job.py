import subprocess
import sys
from pathlib import Path

folder=Path(__file__).parent
label=sys.argv[1]
with (folder/f'{label}.log').open('w',encoding='utf-8') as output:
    child=subprocess.Popen(sys.argv[2:],cwd='E:/coding/nswt',stdout=output,stderr=subprocess.STDOUT,
        creationflags=subprocess.CREATE_NO_WINDOW)
print(f'{label}: PID {child.pid}, log {folder / (label + ".log")}')
