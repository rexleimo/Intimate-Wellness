from pathlib import Path

source = Path('E:/coding/nswt/app/pelvic-contact-solver.ts').read_text(encoding='utf-8')
source = source.replace("from './", "from 'file:///E:/coding/nswt/app/")
start = source.index('      const pose = packPose(), field =')
end = source.index('      if (blocked && system.positions.every', start)
preview = "  function preview(requested = command, blocked = true, limit: ContactFrame['limit'] = 'strain') {\n" + source[start:end] + '    return frame;\n  }\n'
source = source.replace('  let stationary:', preview + '  globalThis.__pelvicDiagnostic?.({snapshot,restore,system,preview});\n  let stationary:')
output = Path(__file__).parent / 'nswt-solver-v23-preview.ts'
output.write_text(source, encoding='utf-8')
print(output)
