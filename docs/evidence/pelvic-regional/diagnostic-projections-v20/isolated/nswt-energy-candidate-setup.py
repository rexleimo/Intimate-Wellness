from pathlib import Path
import sys

temp=Path(__file__).parent
bone=len(sys.argv)>1 and sys.argv[1]=='bone'
base=(temp/('nswt-solver-v10-batch-bone.ts' if bone else 'nswt-solver-v10-batch.ts')).read_text(encoding='utf-8')
base=base.replace('CollectingContact, projectCoupledConstraints, type ProjectionContact, type ProjectionRow','CollectingContact, type ProjectionContact, type ProjectionRow')
base="import { elasticEnergy, solveElasticContactStep } from './nswt-elastic-energy.ts';\n"+base
base=base.replace('  function projectContactBatch() {', '  function collectConstraints() {')
start=base.index('    const result=projectCoupledConstraints(system,constraints);')
end=base.index('  function diagnostics(',start)
base=base[:start]+'''    return constraints;
  }
'''+base[end:]
advanceStart=base.index('  function advance(depth: number) {')
predict=base.index('    system.predict(timeStep);',advanceStart)
snapshot=base.index('  function snapshot() {',predict)
base=base[:predict]+'''    system.predict(timeStep); pinRod(depth); wallLambda.fill(0); capLambda.fill(0); apical.contact.lambda.fill(0);
    const predicted=[...system.positions];lastEquilibrium=false;
    for(let iteration=0;iteration<48;iteration++){
      const constraints=collectConstraints(),result=solveElasticContactStep(system,predicted,timeStep,constraints);
      let maximum=0;for(let node=0;node<system.inverseMass.length;node++)maximum=Math.max(maximum,Math.hypot(...result.movement.subarray(node*3,node*3+3)));
      if(!Number.isFinite(maximum)||!result.lambda.every(Number.isFinite))break;
      const before=[...system.positions];let fraction=Math.min(1,.0005/Math.max(1e-30,maximum));
      for(let backtrack=0;backtrack<12;backtrack++){
        for(let at=0;at<before.length;at++)system.positions[at]=before[at]+fraction*result.movement[at];
        if(system.minimumVolumeRatio()>0)break;
        fraction*=.5;
      }
      if(system.minimumVolumeRatio()<=0)break;
      constraints.forEach((row,index)=>row.commit?.(row.lambda+fraction*(result.lambda[index]-row.lambda)));
      elasticEnergy(system,predicted,timeStep).commit();
      projectEntrance();projectCervicalFace();
      // MATERIAL_REPAIR
      const errors=contacts(false);
      globalThis.__pelvicProjection?.({iteration,rows:constraints.length,maximum,fraction,innerIterations:result.iterations,cg:result.cgTotal,primal:result.primal,dual:result.dualMovement,linearConverged:result.converged,errors,strain:strainRatio(),rod:rodLengthResidual()});
      if(iteration>0&&result.converged&&fraction===1&&maximum<POSITION_TOLERANCE&&errors.residual<=CONTACT_TOLERANCE/2&&rodLengthResidual()<.001){lastEquilibrium=true;break;}
    }
    const result=contacts(false);lastResidual=result.residual;lastNormal=result.normalForce;lastRootReaction=result.root;
    globalThis.__pelvicTrial?.(diagnostics('energy-final',-1));
  }
'''+base[snapshot:]
base=base.replace('  let stationary:', '  let lastEquilibrium=true;\n  let stationary:')
base=base.replace('command, integratedTime,', 'command, integratedTime, lastEquilibrium,')
base=base.replace('    system.previousStep = state.previousStep;', '    lastEquilibrium = state.lastEquilibrium ?? true;\n    system.previousStep = state.previousStep;')
base=base.replace('  function constraintLimit() {\n', "  function constraintLimit() {\n    if(!lastEquilibrium)return 'solver' as const;\n")
base=base.replace('/ (timeStep * timeStep)', '/ (system.previousStep * system.previousStep)').replace('dt: timeStep, updateRod','dt: system.previousStep, updateRod')
base=base.replace('{snapshot,restore,system});','{snapshot,restore,system,collectConstraints});')
base=base.replace('{snapshot,restore,system,boneContact});','{snapshot,restore,system,boneContact,collectConstraints});')
if bone:
    base=base.replace('    const predicted=[...system.positions];lastEquilibrium=false;', '    boneContact.lambda.fill(0);\n    const predicted=[...system.positions];lastEquilibrium=false;')
for name,material in [('capped',True),('guard',False)]:
    variant='energy-'+('bone-' if bone else '')+name
    source=base
    if material:
        source=source.replace('// MATERIAL_REPAIR', 'for(let pass=0;pass<64&&strainRatio()>1;pass++){system.solveLengthLimits();projectEntrance();projectCervicalFace();}')
    else:
        start=source.index('    for(const item of system.lengthLimits){')
        end=source.index('    for(const edge of rodEdges){',start)
        source=source[:start]+source[end:]
        source=source.replace('// MATERIAL_REPAIR','// Material bounds remain the unchanged final admissibility guard.')
    (temp/f'nswt-solver-v10-{variant}.ts').write_text(source,encoding='utf-8')
    mechanics=Path('E:/coding/nswt/app/contact-mechanics.ts').read_text(encoding='utf-8').replace("from './pelvic-contact-solver.ts'",f"from './nswt-solver-v10-{variant}.ts'")
    mechanics=mechanics.replace("from './contact-", "from 'file:///E:/coding/nswt/app/contact-")
    (temp/f'nswt-mechanics-{variant}.ts').write_text(mechanics,encoding='utf-8')
print('Isolated incremental-energy/contact candidates built with explicit equilibrium acceptance; no production solver replacement.')
