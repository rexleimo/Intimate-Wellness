from pathlib import Path
temp=Path(__file__).parent
source=Path('E:/coding/nswt/app/pelvic-contact-solver.ts').read_text(encoding='utf-8')
source=source.replace('  let stationary: { target: number; dt: number; frame: ContactFrame } | undefined;', '''  let stationary: { target: number; dt: number; frame: ContactFrame } | undefined;
  globalThis.__pelvicDiagnostic?.({ snapshot, restore, system });''')
source=source.replace('        const mechanicalLimit = constraintLimit();', '''        const mechanicalLimit = constraintLimit();
        globalThis.__pelvicTrial?.({ command, next, residual: lastResidual, rodResidual: rodLengthResidual(), strainRatio: strainRatio(), apicalStrainRatio: apical.strainRatio(),
          volume: system.minimumVolumeRatio(), parts: contacts(false), mechanicalLimit,
          worstLimit: system.lengthLimits.map((item,index)=>({index,a:item.a,b:item.b,excess:length(sub(system.point(item.a),system.point(item.b)))-item.maximum})).sort((a,b)=>b.excess-a.excess).slice(0,3) });''')
(temp/'nswt-solver-v10-diagnostic.ts').write_text(source.replace("from './","from 'file:///E:/coding/nswt/app/"),encoding='utf-8')
print('Isolated current solver with diagnostics written; production hooks unchanged.')
