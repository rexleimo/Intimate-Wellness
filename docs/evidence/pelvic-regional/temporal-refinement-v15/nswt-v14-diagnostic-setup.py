from pathlib import Path

root=Path('E:/coding/nswt/app')
temp=Path(__file__).parent
source=(root/'pelvic-contact-solver.ts').read_text(encoding='utf-8')
source=source.replace("from './", "from 'file:///E:/coding/nswt/app/")
source=source.replace('        const errors = contacts(false);', '''        const errors = contacts(false);
        if (sweep % 8 === 0) globalThis.__pelvicIteration?.({ stage: 'stabilization', sweep, errors, rod: rodLengthResidual(), strain: strainRatio(), volume: system.minimumVolumeRatio() });''')
source=source.replace('      // Resolve contact admissibility', '''      if (iteration === baseIterations - 1 || iteration === iterationLimit - 1) globalThis.__pelvicIteration?.({stage:'elastic', iteration, depth, errors:contacts(false), rod:rodLengthResidual(), strain:strainRatio(), volume:system.minimumVolumeRatio()});
      // Resolve contact admissibility''')
source=source.replace('    return pelvicConstraintLimit({ finite:', '''    const outcome = pelvicConstraintLimit({ finite:''')
source=source.replace('strainRatio: strainRatio() });\n  }', '''strainRatio: strainRatio() });
    globalThis.__pelvicTrial?.({outcome, residual:lastResidual, rod:rodLengthResidual(), strain:strainRatio(), volume:system.minimumVolumeRatio(), errors:contacts(false)});
    return outcome;
  }''')
source=source.replace('  let stationary:', '''  globalThis.__pelvicDiagnostic?.({snapshot,restore,system});
  let stationary:''')
(temp/'nswt-solver-v10-v14-debug.ts').write_text(source,encoding='utf-8')
refined=source.replace('Math.ceil(dt / DT)', 'Math.ceil(dt / (DT / 2))').replace('Math.ceil(duration / DT)', 'Math.ceil(duration / (DT / 2))')
(temp/'nswt-solver-v10-refined.ts').write_text(refined,encoding='utf-8')
print('Current v14 equations copied with diagnostic-only hooks.')
