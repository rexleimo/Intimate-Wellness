from pathlib import Path

temp=Path(__file__).parent
source=Path('E:/coding/nswt/docs/evidence/pelvic-regional/travel-resolved-v16/candidate-source/nswt-solver-v10-travel-resolved.ts.txt').read_text(encoding='utf-8')
start=source.index('      const pose = packPose(), field =')
end=source.index('      if (blocked && system.positions.every',start)
body=source[start:end]
preview="  function preview(requested = command, blocked = true, limit: ContactFrame['limit'] = 'strain') {\n"+body+'    return frame;\n  }\n'
source=source.replace('  globalThis.__pelvicDiagnostic?.({snapshot,restore,system});',preview+'  globalThis.__pelvicDiagnostic?.({snapshot,restore,system,preview});')
(temp/'nswt-solver-v16-preview.ts').write_text(source,encoding='utf-8')
print('Read-only frame packing exposed in isolated frozen-state renderer.')
