import {readFile,writeFile} from 'node:fs/promises';
import {loadContactAnatomy} from 'file:///E:/coding/nswt/app/contact-anatomy.ts';
import {DEFAULT_CONTACT_SETTINGS} from 'file:///E:/coding/nswt/app/contact-types.ts';
import {parseMolds} from 'file:///E:/coding/nswt/app/pelvic-mold.ts';
import {createMoldCatalog} from 'file:///E:/coding/nswt/app/pelvic-mold-catalog.ts';
import {pelvicSurfaceGap} from 'file:///E:/coding/nswt/tests/helpers/pelvic-surface-gap.mjs';
const size=process.argv[2]||'L',index=Number(process.argv[3]||191),variant=process.argv[4]||'polish',delta=Number(process.argv[5]||-.001);
const {createPelvicContactSolver}=await import(`./nswt-solver-v10-${variant}.ts`);
globalThis.fetch=async url=>new Response(await readFile(`E:/coding/nswt/public${url}`));
const anatomy=await loadContactAnatomy('uterus',new AbortController().signal),data=await readFile('E:/coding/nswt/public/models/pelvic-molds.glb');
const profile=createMoldCatalog(await parseMolds(Uint8Array.from(data).buffer)).original().get(size);
let controls,trial,finishes=0;const trials=[],iterations=[],projections=[];
globalThis.__pelvicProjection=value=>projections.push(value);
globalThis.__pelvicIteration=value=>iterations.push(value);
globalThis.__pelvicSweep=()=>finishes++;
globalThis.__pelvicDiagnostic=value=>controls=value;
globalThis.__pelvicTrial=value=>{trial=value;trials.push(value);};
const solver=createPelvicContactSolver(anatomy,profile,DEFAULT_CONTACT_SETTINGS,'prescribed');
const restored=JSON.parse(await readFile(process.argv[6]||`C:/Users/Administrator/AppData/Local/Temp/opencode/nswt-v10-${size}-baseline/frame-${index}-before.json`,'utf8'));
const initial=controls.snapshot();
for(const key of ['wallLambda','capLambda','embeddedLambda']){
 const values=Object.values(restored[key]);restored[key]=new Float64Array(initial[key].length);restored[key].set(values.slice(0,initial[key].length));
}
controls.restore(restored);
const start=performance.now(),frame=solver.step(restored.command+delta);
await writeFile(`C:/Users/Administrator/AppData/Local/Temp/opencode/nswt-probe-${size}-${index}-${variant}-${delta}-state.json`,JSON.stringify(controls.snapshot()));
const result={size,index,variant,delta,ms:performance.now()-start,finishes,iterations,projections,elapsed:solver.elapsed-restored.integratedTime,advance:frame.advance,inside:frame.inside,limit:frame.limit,residual:frame.residual,strain:frame.strain,
 gaps:Object.fromEntries(['vagina','cervix','uterus'].map(id=>[id,pelvicSurfaceGap(anatomy.parts.find(part=>part.id===id),frame,profile)])),trials};
await writeFile(`C:/Users/Administrator/AppData/Local/Temp/opencode/nswt-probe-${size}-${index}-${variant}-${delta}.json`,JSON.stringify(result,null,2));
console.log(JSON.stringify(result));
