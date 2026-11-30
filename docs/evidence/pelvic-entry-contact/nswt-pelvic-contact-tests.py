import subprocess
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding='utf-8')
folder=Path(__file__).with_name('pelvic-elastic')
folder.mkdir(exist_ok=True)
group=sys.argv[1]
pattern={'core':'^pelvic elastic|^pelvic unilateral|^pelvic inertia|^pelvic unloaded|^pelvic local|^pelvic blocked',
    'primitive':'^pelvic folded|^pelvic global|^pelvic rod mass|^pelvic accelerated',
    'surface-original':'^pelvic rendered surface original|^pelvic visible|^pelvic closed vault',
    'surface-clear':'^pelvic rendered surface clear',
    'stiffness':'^pelvic flexible'}.get(group,f'^pelvic shell catalogue {group}(?:/| )')
result=subprocess.run(['node','--experimental-transform-types','--test',f'--test-name-pattern={pattern}','tests/pelvic-contact.test.mjs'],capture_output=True,text=True,encoding='utf-8',errors='replace')
text=result.stdout+result.stderr
(folder/f'test-{group.replace("/","-")}.txt').write_text(text,encoding='utf-8')
print(text)
sys.exit(result.returncode)
