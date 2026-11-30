from pathlib import Path
source = Path('E:/coding/nswt/docs/evidence/pelvic-regional/diagnostic-projections-v20/isolated/nswt-bone-query-candidate.ts.txt').read_text(encoding='utf-8')
output = Path(__file__).parent / 'nswt-bone-query-v23.ts'
output.write_text(source, encoding='utf-8')
print(output)
