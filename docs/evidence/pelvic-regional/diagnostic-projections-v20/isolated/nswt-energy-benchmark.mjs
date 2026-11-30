import {readFile,writeFile} from 'node:fs/promises';
import {loadContactAnatomy} from 'file:///E:/coding/nswt/app/contact-anatomy.ts';
import {DEFAULT_CONTACT_SETTINGS} from 'file:///E:/coding/nswt/app/contact-types.ts';
import {parseMolds} from 'file:///E:/coding/nswt/app/pelvic-mold.ts';
import {createMoldCatalog} from 'file:///E:/coding/nswt/app/pelvic-mold-catalog.ts';
import {solveElasticContactStep} from './nswt-elastic-energy.ts';
const variant=process.argv[2]||'energy-capped';
const {createPelvicContactSolver}=await import(`./nswt-solver-v10-${variant}.ts`);
globalThis.fetch=async url=>new Response(await readFile(`E:/coding/nswt/public${url}`));
const anatomy=await loadContactAnatomy('uterus',new AbortController().signal),data=await readFile('E:/coding/nswt/public/models/pelvic-molds.glb');
const profile=createMoldCatalog(await parseMolds(Uint8Array.from(data).buffer)).original().get('M');let controls;
globalThis.__pelvicDiagnostic=value=>controls=value;createPelvicContactSolver(anatomy,profile,DEFAULT_CONTACT_SETTINGS,'prescribed');
const state=JSON.parse(await readFile('C:/Users/Administrator/AppData/Local/Temp/opencode/nswt-v16-stationary-peak.json','utf8')),initial=controls.snapshot();
for(const key of ['wallLambda','capLambda','embeddedLambda']){state[key]=new Float64Array(initial[key].length);}
controls.restore(state);controls.system.predict(1/240);
const constraints=controls.collectConstraints(),start=performance.now(),result=solveElasticContactStep(controls.system,[...controls.system.positions],1/240,constraints,{iterations:5,cgIterations:20,tolerance:1e-7});
const report={variant,milliseconds:performance.now()-start,particles:controls.system.inverseMass.length,elasticRows:result.model.rows.length,hardRows:constraints.length,
 iterations:result.iterations,cg:result.cgTotal,primal:result.primal,dual:result.dualMovement,maximumMovement:Math.max(...result.movement.map(Math.abs))};
await writeFile(`C:/Users/Administrator/AppData/Local/Temp/opencode/nswt-energy-benchmark-${variant}.json`,JSON.stringify(report,null,2));console.log(JSON.stringify(report));
