import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createPelvicContactSolver as baseline} from './nswt-solver-v16-preview.ts';
import {createPelvicContactSolver as corrected} from './nswt-app-preview-force-clock.ts';
import {loadContactAnatomy} from 'file:///E:/coding/nswt/app/contact-anatomy.ts';
import {DEFAULT_CONTACT_SETTINGS} from 'file:///E:/coding/nswt/app/contact-types.ts';
import {parseMolds} from 'file:///E:/coding/nswt/app/pelvic-mold.ts';
import {createMoldCatalog} from 'file:///E:/coding/nswt/app/pelvic-mold-catalog.ts';
globalThis.fetch=async url=>new Response(await readFile(`E:/coding/nswt/public${url}`));
const anatomy=await loadContactAnatomy('uterus',new AbortController().signal),data=await readFile('E:/coding/nswt/public/models/pelvic-molds.glb');
const profile=createMoldCatalog(await parseMolds(Uint8Array.from(data).buffer)).original().get('M');
const saved=JSON.parse(await readFile('C:/Users/Administrator/AppData/Local/Temp/opencode/nswt-v16-stationary-peak.json','utf8'));
function evaluate(factory){
 let controls;globalThis.__pelvicDiagnostic=value=>controls=value;factory(anatomy,profile,DEFAULT_CONTACT_SETTINGS,'prescribed');
 const initial=controls.snapshot(),state=structuredClone(saved);
 for(const key of ['wallLambda','capLambda','embeddedLambda']){const values=Object.values(state[key]);state[key]=new Float64Array(initial[key].length);state[key].set(values.slice(0,initial[key].length));}
 controls.restore(state);const first=controls.preview(),before=controls.snapshot();
 controls.restore({...state,timeStep:state.timeStep/2});const second=controls.preview(),after=controls.snapshot();
 for(const key of ['positions','previous','inverseMass','edges','volumes','anchors','bends','couplings','lengthLimits','previousStep','integratedTime'])assert.deepEqual(after[key],before[key],key);
 assert.deepEqual(first.pose,second.pose);assert.deepEqual(first.surfacePoints,second.surfacePoints);
 return {first,second,scheduledStep:state.timeStep,multiplierStep:state.previousStep};
}
const old=evaluate(baseline),next=evaluate(corrected);
assert.notEqual(old.first.vaultLoad,old.second.vaultLoad,'old load readout spuriously depends on a new trial time step');
assert.equal(next.first.force,next.second.force);assert.equal(next.first.vaultLoad,next.second.vaultLoad);assert.deepEqual(next.first.field,next.second.field);
assert.deepEqual(old.first.pose,next.first.pose);assert.deepEqual(old.first.surfacePoints,next.first.surfacePoints);
const pick=result=>({scheduledStep:result.scheduledStep,multiplierStep:result.multiplierStep,
 force:[result.first.force,result.second.force],vaultLoad:[result.first.vaultLoad,result.second.vaultLoad]});
const report={status:'PASS',baseline:pick(old),corrected:pick(next),geometryUnchanged:true,
 invariant:'Changing a pending integration time step without accepting a new mechanical state must not rescale retained forces or pressures.'};
await writeFile('C:/Users/Administrator/AppData/Local/Temp/opencode/nswt-force-clock-check.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
