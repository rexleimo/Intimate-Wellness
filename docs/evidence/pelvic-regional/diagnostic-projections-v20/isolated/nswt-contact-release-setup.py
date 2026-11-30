from pathlib import Path

temp=Path(__file__).parent
source=(temp/'nswt-solver-v10-v16-debug.ts').read_text(encoding='utf-8')
anchor='contacts(true, sweep % 4 === 0, true);'
assert source.count(anchor)==1
source=source.replace(anchor,'contacts(true, sweep % 4 === 0, false);')
(temp/'nswt-solver-v10-contact-release.ts').write_text(source,encoding='utf-8')
print('Isolated stabilization keeps unilateral multiplier release for separated active wall/cap/solid contacts.')
