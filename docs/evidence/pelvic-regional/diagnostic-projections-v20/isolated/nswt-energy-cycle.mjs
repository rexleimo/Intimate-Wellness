import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {loadContactAnatomy} from 'file:///E:/coding/nswt/app/contact-anatomy.ts';
import {DEFAULT_CONTACT_SETTINGS} from 'file:///E:/coding/nswt/app/contact-types.ts';
import {parseMolds} from 'file:///E:/coding/nswt/app/pelvic-mold.ts';
import {createMoldCatalog} from 'file:///E:/coding/nswt/app/pelvic-mold-catalog.ts';
import {pelvicSurfaceGap} from 'file:///E:/coding/nswt/tests/helpers/pelvic-surface-gap.mjs';
const family=process.argv[2]||'original',size=process.argv[3]||'M';
const variant=process.argv[4]||'joint-transfer';
const {solveContactTimeline}=await import(`./nswt-mechanics-${variant}.ts`);
globalThis.fetch=async url=>new Response(await readFile(`E:/coding/nswt/public${url}`));
const anatomy=await loadContactAnatomy('uterus',new AbortController().signal),data=await readFile('E:/coding/nswt/public/models/pelvic-molds.glb');
const profile=createMoldCatalog(await parseMolds(Uint8Array.from(data).buffer))[family]().get(size);
const start=performance.now();
const {createBoneQuery}=await import('./nswt-bone-query-candidate.ts');
const boneQuery=await createBoneQuery(anatomy.parts);globalThis.__pelvicBoneQuery=boneQuery;
let controls,finishes=0;
globalThis.__pelvicDiagnostic=value=>controls=value;globalThis.__pelvicSweep=()=>finishes++;
const result=solveContactTimeline(anatomy,profile,DEFAULT_CONTACT_SETTINGS,'prescribed',(done)=>{if((done-1)%20===0)console.log(JSON.stringify({family,size,done,ms:performance.now()-start}));});
const boneSurfaces=[];
for(const index of new Set([50,...Array.from({length:36},(_v,i)=>60+i),result.peakFrame,160,191,195,205,215,230,240,300])){
 const frame=result.frames[index];let minimum=Infinity;
 for(const part of anatomy.parts.filter(part=>['vagina','cervix','uterus'].includes(part.id))){
  const data=frame.surfacePoints.get(part.id)||new Float32Array(part.points.flat());
  const vertices=part.points.map((_point,vertex)=>Array.from(data.subarray(vertex*3,vertex*3+3))),points=[...vertices];
  for(const face of part.faces){points.push([0,1,2].map(axis=>face.reduce((sum,vertex)=>sum+vertices[vertex][axis]/3,0)));
   for(let edge=0;edge<3;edge++)points.push([0,1,2].map(axis=>(vertices[face[edge]][axis]+vertices[face[(edge+1)%3]][axis])/2));}
  for(const point of points)for(const hit of boneQuery.query(point,.002))minimum=Math.min(minimum,hit.gap);
 }
 boneSurfaces.push({index,minimum});
}
const rows=result.frames.map((frame,index)=>({index,advance:frame.advance,inside:frame.inside,limit:frame.limit,strain:frame.strain,residual:frame.residual,bulge:frame.bulge}));
const surfaces=[];
for(const index of new Set([50,...Array.from({length:36},(_v,i)=>60+i),result.peakFrame,160,191,195,205,215,230,240,300])){
 const frame=result.frames[index];surfaces.push({index,...Object.fromEntries(['vagina','cervix','uterus'].map(id=>[id,pelvicSurfaceGap(anatomy.parts.find(part=>part.id===id),frame,profile)]))});
}
const final=result.frames.at(-1),report={variant,family,size,ms:performance.now()-start,finishes,elapsed:controls.snapshot().integratedTime,maxAdvance:result.maxAdvance,peakFrame:result.peakFrame,
 inside:final.inside,wallMoved:final.surfacePoints.has('vagina'),boneSurfaces,solverFrames:rows.filter(row=>row.limit==='solver').map(row=>row.index),surfaces,rows};
await writeFile(`C:/Users/Administrator/AppData/Local/Temp/opencode/nswt-cycle-${variant}-${family}-${size}.json`,JSON.stringify(report,null,2));
console.log(JSON.stringify({...report,rows:undefined,surfaces:undefined}));
boneQuery.dispose();
assert.equal(final.inside,0);assert.equal(final.surfacePoints.has('vagina'),false);
assert.ok(rows.every(row=>row.residual<=.0001&&row.strain<=1.2+1e-7));
assert.ok(surfaces.every(row=>['vagina','cervix','uterus'].every(id=>row[id]>=-.00015)));
assert.ok(Math.abs(report.elapsed-301/48)<1e-10);
assert.notEqual(result.frames[result.peakFrame].limit,'solver','peak contact must not be a numerical failure');
assert.ok(boneSurfaces.every(row=>row.minimum>=-.0001),'displayed tissue penetrates a fixed bone');
assert.ok(!report.solverFrames.length,`numerical failure at frames ${report.solverFrames}`);
assert.ok(report.ms<=900000,'preparation exceeds 900 seconds');
