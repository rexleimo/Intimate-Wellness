import subprocess
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding='utf-8')
folder=Path(__file__).with_name('uterine-evidence')
folder.mkdir(exist_ok=True)
group=sys.argv[1]
families={
    'original-textured':'^full-length playback (original|textured)',
    'beads-gradient':'^full-length playback (beads|gradient)',
    'clear':'^full-length playback clear',
    'silver-straight':'^full-length playback (silver|straight)',
    'red':'^full-length playback red',
    'catalogue':'^full-length catalogue',
}
if group in families:
    target='tests/pelvic-study.test.mjs';flag=f'--test-name-pattern={families[group]}'
elif group=='pelvic-core':
    target='tests/pelvic-study.test.mjs';flag='--test-skip-pattern=^full-length'
elif group=='organs':
    target='tests/organ-study.test.mjs';flag='--test-name-pattern=.'
elif group=='shared':
    target='tests/contact-mechanics.test.mjs';flag='--test-name-pattern=^full-length'
elif group=='contact-core':
    target='tests/contact-mechanics.test.mjs';flag='--test-skip-pattern=all 24|^full-length'
else:
    target='tests/contact-mechanics.test.mjs';flag='--test-name-pattern=all 24'
result=subprocess.run(['node','--experimental-transform-types','--test',flag,target],capture_output=True,text=True,encoding='utf-8',errors='replace')
output=result.stdout+result.stderr
(folder/f'{group}.txt').write_text(output,encoding='utf-8')
print(output)
sys.exit(result.returncode)
