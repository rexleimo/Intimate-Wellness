import subprocess
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding='utf-8')
group = sys.argv[1]
patterns = {
    'regional': '^pelvic wall |^pelvic volume|^pelvic embedded|^pelvic regional|^pelvic fornices|^pelvic finite|^pelvic apical|^pelvic anatomical|^pelvic open entrance',
    'references': '^pelvic apical|^pelvic anatomical',
    'wall': '^pelvic wall |^pelvic open entrance preserves|^pelvic fornices|^pelvic accelerated|^pelvic projected|^pelvic conservative',
    'original-focus': '^pelvic shell catalogue original|^pelvic elastic|^pelvic unilateral|^pelvic inertia|^pelvic unloaded|^pelvic local|^pelvic blocked|^pelvic drive|^pelvic visible|^pelvic loaded vault|^pelvic rendered surface original|^pelvic flexible',
    'representative': '^pelvic shell catalogue original/(?:M|L) |^pelvic local|^pelvic visible|^pelvic loaded vault|^pelvic rendered surface original',
    'original-rest': '^pelvic shell catalogue original/(?:S|XL) |^pelvic elastic|^pelvic unilateral|^pelvic inertia|^pelvic unloaded|^pelvic blocked|^pelvic drive|^pelvic flexible',
    'clock': '^pelvic drive',
    'force-clock': '^pelvic elastic constraint forces',
    'core': '^pelvic elastic|^pelvic unilateral|^pelvic inertia|^pelvic unloaded|^pelvic local|^pelvic blocked|^pelvic drive',
    'primitive': '^pelvic material |^pelvic acceptance|^pelvic folded|^pelvic global|^pelvic rod mass|^pelvic rod contact|^pelvic accelerated|^pelvic projected|^pelvic conservative',
    'surface-original': '^pelvic rendered surface original|^pelvic visible|^pelvic loaded vault',
    'surface-clear': '^pelvic rendered surface clear',
    'stiffness': '^pelvic flexible',
}
pattern = patterns.get(group, f'^pelvic shell catalogue {group}(?:/| )')
target = Path('E:/coding/nswt/docs/evidence/pelvic-regional') / (sys.argv[2] if len(sys.argv) > 2 else '.')
target.mkdir(exist_ok=True, parents=True)
with (target / f'test-{group.replace("/", "-")}.txt').open('w', encoding='utf-8') as evidence:
    child = subprocess.Popen(
        ['node', '--experimental-transform-types', '--test', f'--test-name-pattern={pattern}', 'tests/pelvic-contact.test.mjs'],
        cwd='E:/coding/nswt', stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
        text=True, encoding='utf-8', errors='replace')
    for line in child.stdout:
        evidence.write(line)
        evidence.flush()
        print(line, end='', flush=True)
    code = child.wait()
    evidence.write(f'PROCESS_EXIT_CODE={code}\n')
sys.exit(code)
