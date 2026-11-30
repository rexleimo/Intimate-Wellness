from pathlib import Path

temp = Path(__file__).parent
source = Path('E:/coding/nswt/app/pelvic-contact-solver.ts').read_text(encoding='utf-8').replace("from './", "from 'file:///E:/coding/nswt/app/")
start = source.index('      const pose = packPose(), field =')
end = source.index('      if (blocked && system.positions.every', start)
preview = "  function preview(requested = command, blocked = true, limit: ContactFrame['limit'] = 'strain') {\n" + source[start:end] + '    return frame;\n  }\n'
source = source.replace('  let stationary:', preview + '  globalThis.__pelvicDiagnostic?.({snapshot,restore,system,preview});\n  let stationary:')
(temp / 'nswt-solver-landmark-preview.ts').write_text(source, encoding='utf-8')
print('Current-source read-only preview generated; no altered physics or new simulation step.')
