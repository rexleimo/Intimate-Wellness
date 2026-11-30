from pathlib import Path

root=Path('E:/coding/nswt/app')
temp=Path(__file__).parent
source=(root/'pelvic-contact-solver.ts').read_text(encoding='utf-8')
source=source.replace("from './", "from 'file:///E:/coding/nswt/app/")
source=source.replace('  function advance(depth: number) {','  function advance(depth: number, allowRefinement = false) {')
source=source.replace('        restore(checkpoint);\n      }', '        restore(checkpoint);\n        if (allowRefinement) return false;\n      }')
source=source.replace('  function snapshot() {', '''  function advanceTrial(depth: number) {
    const before = snapshot(), originalStep = timeStep;
    if (advance(depth, true) !== false) return;
    restore(before);
    timeStep = originalStep / 2;
    advance(command + (depth - command) / 2);
    if (!constraintLimit()) {
      advance(depth);
      if (!constraintLimit()) return;
    }
    restore(before);
    advance(depth);
  }
  function snapshot() {''')
# Keep the last accepted solve's timeStep for multiplier-to-force conversion. The outer schedule remains fixed.
source=source.replace('        const before = snapshot();', '        timeStep = dt / steps;\n        const before = snapshot();')
source=source.replace('dt - step * timeStep', 'dt - step * (dt / steps)')
source=source.replace('        advance(next);', '        advanceTrial(next);')
source=source.replace('  let stationary:', '  globalThis.__pelvicDiagnostic?.({snapshot,restore,system});\n  let stationary:')
(temp/'nswt-solver-v10-adaptive.ts').write_text(source,encoding='utf-8')
mechanics=(root/'contact-mechanics.ts').read_text(encoding='utf-8').replace("from './pelvic-contact-solver.ts'", "from './nswt-solver-v10-adaptive.ts'")
mechanics=mechanics.replace("from './contact-", "from 'file:///E:/coding/nswt/app/contact-")
(temp/'nswt-mechanics-adaptive.ts').write_text(mechanics,encoding='utf-8')
print('One-level substep refinement candidate; failed refinement restores the original full-iteration path.')
