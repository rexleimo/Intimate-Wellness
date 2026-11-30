from pathlib import Path

temp=Path(__file__).parent
source=Path('E:/coding/nswt/docs/evidence/pelvic-regional/travel-resolved-v16/candidate-source/nswt-solver-v10-travel-resolved.ts.txt').read_text(encoding='utf-8')
source=source.replace('  function advance(depth: number) {', '''  function diagnostics(stage: string, iteration: number) {
    return {stage, iteration, timeStep, command, errors:contacts(false), rod:rodLengthResidual(), strain:strainRatio(), volume:system.minimumVolumeRatio(),
      material:system.lengthLimits.map((limit,index)=>({index,a:limit.a,b:limit.b,ratio:length(sub(system.point(limit.a),system.point(limit.b)))/limit.maximum,lambda:limit.lambda}))
        .sort((a,b)=>b.ratio-a.ratio).slice(0,5)};
  }
  function advance(depth: number) {''')
source=source.replace('        const errors = contacts(false);', '''        const errors = contacts(false);
        if (sweep % 8 === 0) globalThis.__pelvicIteration?.(diagnostics('stabilize',sweep));''')
source=source.replace('      // Resolve contact admissibility', '''      if (iteration === baseIterations-1 || iteration === iterationLimit-1) globalThis.__pelvicIteration?.(diagnostics('elastic',iteration));
      // Resolve contact admissibility''')
source=source.replace('    lastResidual = result.residual; lastNormal = result.normalForce; lastRootReaction = result.root;', '''    lastResidual = result.residual; lastNormal = result.normalForce; lastRootReaction = result.root;
    globalThis.__pelvicTrial?.(diagnostics('final',-1));''')
(temp/'nswt-solver-v10-v16-debug.ts').write_text(source,encoding='utf-8')
print('Frozen v16 equations copied with diagnostic-only hooks.')
