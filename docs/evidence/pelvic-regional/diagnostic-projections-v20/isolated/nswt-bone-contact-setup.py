from pathlib import Path
import sys

temp=Path(__file__).parent
batch=len(sys.argv)>1 and sys.argv[1]=='batch'
variant='batch-bone' if batch else 'bone-contact'
source=(temp/('nswt-solver-v10-batch.ts' if batch else 'nswt-solver-v10-v16-debug.ts')).read_text(encoding='utf-8')
source="import { PelvicBoneContact } from './nswt-bone-contact-candidate.ts';\n"+source
source=source.replace('  const wallSamples = pelvicWallContactSamples(rows);', '''  const wallSamples = pelvicWallContactSamples(rows);
  const boneContact = new PelvicBoneContact(globalThis.__pelvicBoneQuery, wallSamples);''')
anchor='    return { residual: Math.max(0, residual), normalForce, root, wallResidual, capResidual, embeddedResidual: embedded.residual, worstWall, worstRod };'
assert anchor in source
source=source.replace(anchor,'''    const bone = boneContact.query(system, solve ? row => rodContact.solve(row.nodes,row.gradients,row.gap,row.lambda,row.relaxation,row.maximumCorrection,row.commit) : undefined, refresh);
    return { residual: Math.max(0, residual, bone.residual), normalForce, root, wallResidual, capResidual, embeddedResidual: embedded.residual, boneResidual:bone.residual, worstBone:bone.worst, worstWall, worstRod };''')
source=source.replace('wallLambda.fill(0); capLambda.fill(0); apical.contact.lambda.fill(0);', 'wallLambda.fill(0); capLambda.fill(0); apical.contact.lambda.fill(0); boneContact.lambda.fill(0);')
source=source.replace('command, integratedTime, wallLambda:', 'command, integratedTime, boneLambda:boneContact.lambda.slice(), wallLambda:')
source=source.replace('    wallLambda = state.wallLambda; capLambda = state.capLambda;', '''    wallLambda = state.wallLambda; capLambda = state.capLambda;
    boneContact.lambda = state.boneLambda ? Float64Array.from(Object.values(state.boneLambda)) : new Float64Array(boneContact.lambda.length);''')
source=source.replace('{snapshot,restore,system});', '{snapshot,restore,system,boneContact});')
(temp/f'nswt-solver-v10-{variant}.ts').write_text(source,encoding='utf-8')
runner=(temp/'nswt-v16-replay.mjs').read_text(encoding='utf-8')
runner=runner.replace("const variant=process.argv[2]||'v16-debug';", f"const variant=process.argv[2]||'{variant}';")
runner=runner.replace('let controls;const iterations=[],trials=[],projections=[];', '''const {createBoneQuery}=await import('./nswt-bone-query-candidate.ts');
const boneQuery=await createBoneQuery(anatomy.parts);globalThis.__pelvicBoneQuery=boneQuery;
let controls;const iterations=[],trials=[],projections=[];''')
runner=runner.replace('const report={variant,', 'const report={bone:controls.boneContact.query(controls.system),variant,')
runner=runner.replace('console.log(JSON.stringify({...report,iterations:undefined,trials:undefined,projections:undefined}));', '''console.log(JSON.stringify({...report,iterations:undefined,trials:undefined,projections:undefined}));boneQuery.dispose();''')
(temp/f'nswt-{variant}-replay.mjs').write_text(runner,encoding='utf-8')
print('Isolated wall/bone contact integrated with full reset, rollback, and the unchanged residual acceptance.')
