import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {loadContactAnatomy} from 'file:///E:/coding/nswt/app/contact-anatomy.ts';
import {DEFAULT_CONTACT_SETTINGS} from 'file:///E:/coding/nswt/app/contact-types.ts';
import {parseMolds} from 'file:///E:/coding/nswt/app/pelvic-mold.ts';
import {createMoldCatalog} from 'file:///E:/coding/nswt/app/pelvic-mold-catalog.ts';
import {pelvicSurfaceGap} from 'file:///E:/coding/nswt/tests/helpers/pelvic-surface-gap.mjs';

const variant=process.argv[2]||'batch-bone';
const runName=variant+(process.argv[4]?`-${process.argv[4]}`:'');
const {createPelvicContactSolver}=await import(`./nswt-solver-v10-${variant}.ts`);
globalThis.fetch=async url=>new Response(await readFile(`E:/coding/nswt/public${url}`));
const anatomy=await loadContactAnatomy('uterus',new AbortController().signal);
const data=await readFile('E:/coding/nswt/public/models/pelvic-molds.glb');
const profile=createMoldCatalog(await parseMolds(Uint8Array.from(data).buffer)).original().get('M');
const {createBoneQuery}=await import('./nswt-bone-query-candidate.ts');
const boneQuery=await createBoneQuery(anatomy.parts);globalThis.__pelvicBoneQuery=boneQuery;
let controls;const iterations=[],trials=[],projections=[];
globalThis.__pelvicDiagnostic=value=>controls=value;
globalThis.__pelvicIteration=value=>iterations.push(value);
globalThis.__pelvicTrial=value=>trials.push(value);
globalThis.__pelvicProjection=value=>projections.push(value);
const solver=createPelvicContactSolver(anatomy,profile,DEFAULT_CONTACT_SETTINGS,'prescribed');
const path=process.argv[3]||'E:/coding/nswt/docs/evidence/pelvic-regional/travel-resolved-v16/diagnostics/owned-state-6188.json';
const saved=JSON.parse(await readFile(path,'utf8')),initial=controls.snapshot();
for(const key of ['wallLambda','capLambda','embeddedLambda']){
  const values=Object.values(saved[key]);saved[key]=new Float64Array(initial[key].length);saved[key].set(values.slice(0,initial[key].length));
}
controls.restore(saved);
const preparation=[];
if(process.argv[4]==='settle'){
  for(let index=0;index<4;index++){
    const before=controls.snapshot(),frame=solver.step(profile.length+.008),after=controls.snapshot();
    const difference=Math.max(...after.positions.map((value,at)=>Math.abs(value-after.previous[at])));
    const movement=Math.max(...after.positions.map((value,at)=>Math.abs(value-before.positions[at])));
    preparation.push({index,advance:frame.advance,limit:frame.limit,previousDifference:difference,movement});
    if(index>0&&difference===0&&movement===0)break;
  }
  await writeFile('C:/Users/Administrator/AppData/Local/Temp/opencode/nswt-v16-stationary-peak.json',JSON.stringify(controls.snapshot()));
}
const fraction=.02, smooth=fraction*fraction*(3-2*fraction), requested=saved.command+(-.018-saved.command)*smooth;
const initialElapsed=solver.elapsed,started=performance.now(),frame=solver.step(requested);
const gaps=Object.fromEntries(['vagina','cervix','uterus'].map(id=>[id,pelvicSurfaceGap(anatomy.parts.find(part=>part.id===id),frame,profile)]));
const report={bone:controls.boneContact.query(controls.system),variant,sourceState:path,milliseconds:performance.now()-started,requested,initial:saved.command,advance:frame.advance,
  limit:frame.limit,elapsed:solver.elapsed-initialElapsed,residual:frame.residual,strain:frame.strain,gaps,preparation,
  previousDifference:Math.max(...saved.positions.map((value,index)=>Math.abs(value-saved.previous[index]))),iterations,trials,projections};
await writeFile(`C:/Users/Administrator/AppData/Local/Temp/opencode/nswt-v16-replay-${runName}.json`,JSON.stringify(report,null,2));
await writeFile(`C:/Users/Administrator/AppData/Local/Temp/opencode/nswt-v16-replay-${runName}-state.json`,JSON.stringify(controls.snapshot()));
console.log(JSON.stringify({...report,iterations:undefined,trials:undefined,projections:undefined}));boneQuery.dispose();
assert.ok(Math.abs(report.elapsed-1/48)<1e-10);
