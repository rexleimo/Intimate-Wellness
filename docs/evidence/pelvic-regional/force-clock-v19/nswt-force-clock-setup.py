from pathlib import Path

temp=Path(__file__).parent
source=(temp/'nswt-solver-v16-preview.ts').read_text(encoding='utf-8')
assert '/ (timeStep * timeStep)' in source
source=source.replace('/ (timeStep * timeStep)', '/ (system.previousStep * system.previousStep)')
source=source.replace('dt: timeStep, updateRod', 'dt: system.previousStep, updateRod')
(temp/'nswt-solver-v16-preview-force-clock.ts').write_text(source,encoding='utf-8')
current=Path('E:/coding/nswt/app/pelvic-contact-solver.ts').read_text(encoding='utf-8').replace("from './", "from 'file:///E:/coding/nswt/app/")
start=current.index('      const pose = packPose(), field =')
end=current.index('      if (blocked && system.positions.every',start)
preview="  function preview(requested = command, blocked = true, limit: ContactFrame['limit'] = 'strain') {\n"+current[start:end]+'    return frame;\n  }\n'
current=current.replace('  let stationary:',preview+'  globalThis.__pelvicDiagnostic?.({snapshot,restore,system,preview});\n  let stationary:')
(temp/'nswt-app-preview-force-clock.ts').write_text(current,encoding='utf-8')
print('Isolated force conversion uses the time step that generated the retained multipliers.')
