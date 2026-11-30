from pathlib import Path

temp = Path(__file__).parent
projection = (temp / 'nswt-coupled-projection.ts').read_text(encoding='utf-8')
projection = projection.replace('  let largest=0;', '  const unscaledResidual=residual();\n  let largest=0;')
projection = projection.replace('converged:linearResidual<=options.tolerance', 'unscaledResidual, largest, converged:linearResidual<=options.tolerance')
(temp / 'nswt-coupled-projection-diagnostic.ts').write_text(projection, encoding='utf-8')
for name in ['batch', 'batch-bone']:
    source = (temp / f'nswt-solver-v10-{name}.ts').read_text(encoding='utf-8')
    source = source.replace("from './nswt-coupled-projection.ts'", "from './nswt-coupled-projection-diagnostic.ts'")
    source = source.replace('    const result=projectCoupledConstraints(system,constraints);', '    const before=diagnostics("before-batch",-1);\n    const result=projectCoupledConstraints(system,constraints);')
    source = source.replace('({...result,rows:constraints.length})', '({...result,rows:constraints.length,before,after:diagnostics("after-batch",-1)})')
    source = source.replace('      if(!profile.rigid){system.solveChainLengths(timeStep,rodFirst);system.solveChainLengths(timeStep,rodFirst);}', '''      if(!profile.rigid){system.solveChainLengths(timeStep,rodFirst);system.solveChainLengths(timeStep,rodFirst);}
      globalThis.__pelvicRepair?.(diagnostics('after-repairs',sweep));''')
    source = source.replace('{snapshot,restore,system});', '{snapshot,restore,system,advance});')
    source = source.replace('{snapshot,restore,system,boneContact});', '{snapshot,restore,system,boneContact,advance});')
    (temp / f'nswt-solver-v10-{name}-diagnostic.ts').write_text(source, encoding='utf-8')
print('Telemetry-only batch candidates created; record unscaled residual, applied fraction and post-repair errors.')
