import {readFile,writeFile} from 'node:fs/promises';
import {loadContactAnatomy} from 'file:///E:/coding/nswt/app/contact-anatomy.ts';
import {DEFAULT_CONTACT_SETTINGS} from 'file:///E:/coding/nswt/app/contact-types.ts';
import {parseMolds} from 'file:///E:/coding/nswt/app/pelvic-mold.ts';
import {createMoldCatalog} from 'file:///E:/coding/nswt/app/pelvic-mold-catalog.ts';
import {smooth} from 'file:///E:/coding/nswt/app/contact-math.ts';
import {createBoneQuery} from './nswt-bone-query-candidate.ts';
const variant=process.argv[2]||'energy-bone-guard',limit=Number(process.argv[3]||80);
const {createPelvicContactSolver}=await import(`./nswt-solver-v10-${variant}.ts`);
globalThis.fetch=async url=>new Response(await readFile(`E:/coding/nswt/public${url}`));
const anatomy=await loadContactAnatomy('uterus',new AbortController().signal),data=await readFile('E:/coding/nswt/public/models/pelvic-molds.glb');
const profile=createMoldCatalog(await parseMolds(Uint8Array.from(data).buffer)).original().get('M'),boneQuery=await createBoneQuery(anatomy.parts);
globalThis.__pelvicBoneQuery=boneQuery;let controls,projections=[];
globalThis.__pelvicDiagnostic=value=>controls=value;
globalThis.__pelvicProjection=value=>projections.push(value);
const solver=createPelvicContactSolver(anatomy,profile,DEFAULT_CONTACT_SETTINGS,'prescribed'),target=Math.min(profile.length+.008,solver.end+.001),rows=[],started=performance.now();
let status='RUNNING';
const save=async()=>writeFile(`C:/Users/Administrator/AppData/Local/Temp/opencode/nswt-energy-prefix-${variant}.json`,JSON.stringify({variant,status,complete:false,frames:rows.length,milliseconds:performance.now()-started,elapsed:solver.elapsed,rows},null,2));
try{
 for(let index=0;index<=limit;index++){
  const requested=-.018+(target+.018)*smooth((index-20)/140),before=controls.snapshot(),stepStart=performance.now();projections=[];
  const frame=solver.step(requested);
  const row={index,advance:frame.advance,inside:frame.inside,limit:frame.limit,strain:frame.strain,residual:frame.residual,force:frame.force,bulge:frame.bulge,
    milliseconds:performance.now()-stepStart,nonlinearIterations:projections.length,last:projections.at(-1)};
  rows.push(row);console.log(JSON.stringify({variant,...row,last:undefined}));await save();
  if(frame.limit==='solver'){
   status='NUMERICAL_FAILURE';
   await writeFile(`C:/Users/Administrator/AppData/Local/Temp/opencode/nswt-energy-prefix-${variant}-before.json`,JSON.stringify(before));
   await writeFile(`C:/Users/Administrator/AppData/Local/Temp/opencode/nswt-energy-prefix-${variant}-trace.json`,JSON.stringify(projections,null,2));break;
  }
 }
 if(status==='RUNNING')status='PREFIX_PASS';await save();
}finally{boneQuery.dispose();}
console.log(JSON.stringify({variant,status,frames:rows.length,milliseconds:performance.now()-started,complete:false}));
if(status!=='PREFIX_PASS')process.exitCode=1;
