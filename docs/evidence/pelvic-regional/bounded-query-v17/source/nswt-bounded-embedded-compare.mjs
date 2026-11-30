import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {PelvicEmbeddedContact as Baseline} from './nswt-embedded-v14-baseline.ts';
import {PelvicEmbeddedContact} from 'file:///E:/coding/nswt/app/pelvic-embedded-contact.ts';
import {PelvicRodContact} from 'file:///E:/coding/nswt/app/pelvic-rod-contact.ts';
import {PelvicRodQuery} from 'file:///E:/coding/nswt/app/pelvic-rod-query.ts';
import {loadContactAnatomy} from 'file:///E:/coding/nswt/app/contact-anatomy.ts';
import {createContactSolver} from 'file:///E:/coding/nswt/app/contact-mechanics.ts';
import {DEFAULT_CONTACT_SETTINGS} from 'file:///E:/coding/nswt/app/contact-types.ts';
import {parseMolds} from 'file:///E:/coding/nswt/app/pelvic-mold.ts';
import {createMoldCatalog} from 'file:///E:/coding/nswt/app/pelvic-mold-catalog.ts';
globalThis.fetch=async url=>new Response(await readFile(`E:/coding/nswt/public${url}`));
const anatomy=await loadContactAnatomy('uterus',new AbortController().signal);
const data=await readFile('E:/coding/nswt/public/models/pelvic-molds.glb');
const profile=createMoldCatalog(await parseMolds(Uint8Array.from(data).buffer)).original().get('M');
let context,current;
const originalQuery=PelvicEmbeddedContact.prototype.query;
PelvicEmbeddedContact.prototype.query=function(options){context=options;current=this;return originalQuery.call(this,options);};
createContactSolver(anatomy,profile,DEFAULT_CONTACT_SETTINGS,'prescribed').step(-.018);
PelvicEmbeddedContact.prototype.query=originalQuery;
let QueryType=PelvicRodQuery;
if(process.argv[2]==='candidate'){
 const candidate=await import('./nswt-embedded-bounded-candidate.ts'),rodCandidate=await import('./nswt-rod-bounded-candidate.ts');
 current=Object.assign(Object.create(candidate.PelvicEmbeddedContact.prototype),structuredClone(current));
 QueryType=rodCandidate.PelvicRodQuery;
}
const baseline=Object.assign(Object.create(Baseline.prototype),structuredClone(current));
const {system,rod}=context,initial=system.positions.slice(),masses=system.inverseMass.slice();
let random=71;
const next=()=>((random=(1664525*random+1013904223)>>>0)/2**32);
const rows=[];
for(let index=0;index<48;index++){
 const positions=initial.slice(),scale=[0,.002,.006][index%3],depth=.02+index*.004;
 for(let node=0;node<rod[0];node++)if(masses[node])for(let axis=0;axis<3;axis++)positions[node*3+axis]+=(next()-.5)*scale;
 for(let at=0;at<rod.length;at++)for(let axis=0;axis<3;axis++)positions[rod[at]*3+axis]+=(depth+.018)*anatomy.stations[0].tangent[axis]+(axis===0?.001*Math.sin(at*.3):0);
 system.inverseMass.splice(0,masses.length,...masses);
 if(index<6)for(const node of rod)system.inverseMass[node]=0;
 const evaluate=surface=>{
  system.positions.splice(0,positions.length,...positions);system.edges.forEach(edge=>{edge.lambda=0;});surface.lambda.fill(0);
  if(index>=24)for(let at=0;at<surface.lambda.length;at+=1037)surface.lambda[at]=.000001;
  const points=rod.map(node=>system.point(node)),Query=surface===current?QueryType:PelvicRodQuery,query=new Query(points,profile.length/(rod.length-1)),contact=new PelvicRodContact(system,rod);
  const updateRod=()=>{rod.forEach((node,at)=>{for(let axis=0;axis<3;axis++)points[at][axis]=system.positions[node*3+axis];});query.refreshMany(points.map((_point,at)=>at));};
  const values=[],start=performance.now();let solved=0;
  for(const solve of [false,true,false,true,false])values.push(surface.query({system,rod,points,profile,query,contact,solve,
   refresh:!solve||solved++===0,penetrationsOnly:index%2===0,dt:1/120,updateRod}));
  return {positions:new Float64Array(system.positions),lambda:surface.lambda.slice(),edges:system.edges.map(edge=>edge.lambda),values,ms:performance.now()-start};
 };
 const before=evaluate(baseline),after=evaluate(current);
 assert.deepEqual(after.positions,before.positions,`positions case ${index}`);
 assert.deepEqual(after.lambda,before.lambda,`multipliers case ${index}`);
 assert.deepEqual(after.edges,before.edges,`rod reactions case ${index}`);
 assert.deepEqual(after.values,before.values,`query residuals and reactions case ${index}`);
 rows.push({index,depth,perturbation:scale,frozenRod:index<6,baselineMs:before.ms,optimizedMs:after.ms,loaded:after.lambda.some(value=>value!==0)});
}
assert.ok(rows.some(row=>row.loaded),'include loaded contact corrections');
const result={status:'PASS',cases:rows.length,queries:rows.length*5*2,samples:current.samples.length,
 comparison:'Exact numeric equality of every particle coordinate, contact multiplier, rod reaction multiplier and query result.',
 baselineMs:rows.reduce((sum,row)=>sum+row.baselineMs,0),optimizedMs:rows.reduce((sum,row)=>sum+row.optimizedMs,0),rows};
const folder=`E:/coding/nswt/docs/evidence/pelvic-regional/${process.argv[3]||'query-perf-v9'}`;await mkdir(folder,{recursive:true});
await writeFile(`${folder}/numerical-equivalence${process.argv[2]==='candidate'?'-candidate':''}.json`,JSON.stringify(result,null,2));
console.log(JSON.stringify({...result,rows:undefined}));
