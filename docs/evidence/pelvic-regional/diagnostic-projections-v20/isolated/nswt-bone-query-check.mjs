import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {Triangle,Vector3} from 'file:///E:/coding/nswt/node_modules/three/build/three.module.js';
import {loadContactAnatomy} from 'file:///E:/coding/nswt/app/contact-anatomy.ts';
import {createBoneQuery} from './nswt-bone-query-candidate.ts';
globalThis.fetch=async url=>new Response(await readFile(`E:/coding/nswt/public${url}`));
const anatomy=await loadContactAnatomy('uterus',new AbortController().signal);
const frame=JSON.parse(await readFile('C:/Users/Administrator/AppData/Local/Temp/opencode/nswt-v16-preview-frame.json','utf8'));
const query=await createBoneQuery(anatomy.parts),overlap=JSON.parse(await readFile('E:/coding/nswt/docs/evidence/pelvic-regional/travel-resolved-v16/bone-overlap.json','utf8'));
const moves=new Map(frame.surfacePoints),checks=[];let count=0,maxError=0;
try{
 for(const record of overlap.reports){
  const part=anatomy.parts.find(part=>part.id===record.part),bone=anatomy.parts.find(part=>part.id===record.bone);
  const triangles=bone.faces.map(face=>new Triangle(...face.map(index=>new Vector3(...bone.points[index]))));
  for(const row of record.worst){
   const point=moves.get(record.part).slice(row.vertex*3,row.vertex*3+3),hit=query.query(point).find(hit=>hit.bone===record.bone);
   assert.deepEqual(query.query(point,Infinity,record.bone),[hit]);
   assert.equal(hit.gap<0,row.loadedInside);
   assert.ok(Math.abs(-hit.gap-row.loadedDepth)<2e-7,'native signed query agrees with independent ray/triangle check');
   const step=point.map((value,axis)=>value+hit.normal[axis]*.00001),next=query.query(step).find(hit=>hit.bone===record.bone);
   assert.ok(next.gap>hit.gap+.000009,'correction normal increases signed separation');
   checks.push({bone:record.bone,vertex:row.vertex,gap:hit.gap,normal:hit.normal,normalStepGap:next.gap});
  }
  for(let index=0;index<part.points.length;index+=7){
   for(const point of [part.points[index],moves.get(part.id)?.slice(index*3,index*3+3)||part.points[index]]){
    const hit=query.query(point).find(hit=>hit.bone===record.bone),origin=new Vector3(...point),nearest=new Vector3();let expected=Infinity;
    for(const triangle of triangles){triangle.closestPointToPoint(origin,nearest);expected=Math.min(expected,nearest.distanceTo(origin));}
    const error=Math.abs(Math.abs(hit.gap)-expected);maxError=Math.max(maxError,error);assert.ok(error<2e-7);count++;
   }
  }
 }
}finally{query.dispose();query.dispose();}
assert.throws(()=>query.query([0,0,0]),/disposed/);
const report={status:'PASS',distanceComparisons:count,maximumDistanceError:maxError,penetrationChecks:checks,disposal:'idempotent and rejects further use'};
await writeFile('C:/Users/Administrator/AppData/Local/Temp/opencode/nswt-bone-query-check.json',JSON.stringify(report,null,2));
console.log(JSON.stringify(report));
