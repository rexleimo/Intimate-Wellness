import { readFile, writeFile } from 'node:fs/promises';
import { loadContactAnatomy } from 'file:///E:/coding/nswt/app/contact-anatomy.ts';
import { solveContactTimeline } from 'file:///E:/coding/nswt/app/contact-mechanics.ts';
import { DEFAULT_CONTACT_SETTINGS } from 'file:///E:/coding/nswt/app/contact-types.ts';
import { parseMolds } from 'file:///E:/coding/nswt/app/pelvic-mold.ts';
import { createMoldCatalog } from 'file:///E:/coding/nswt/app/pelvic-mold-catalog.ts';
import { contactShapeMetrics } from 'file:///E:/coding/nswt/app/contact-shape-metrics.ts';
globalThis.fetch=async url=>new Response(await readFile(`E:/coding/nswt/public${url}`));
const original=await loadContactAnatomy('uterus',new AbortController().signal);
const buffer=await readFile('E:/coding/nswt/public/models/pelvic-molds.glb');
const catalog=createMoldCatalog(await parseMolds(Uint8Array.from(buffer).buffer));
const result=[];
for(const lift of [0,24,40,60])for(const [family,mold] of [['clearS',catalog.clear().get('S')],['clearM',catalog.clear().get('M')],['originalM',catalog.original().get('M')]]){
 const anatomy={...original,pelvic:{...original.pelvic,maxLift:lift/1000}};
 const timeline=solveContactTimeline(anatomy,mold,DEFAULT_CONTACT_SETTINGS,'prescribed');
 const frame=timeline.frames[160];
 const shape=contactShapeMetrics(mold,frame.pose,frame.advance);
 result.push({family,lift,restLengthMM:original.length*1000,pathLengthMM:frame.pathLength*1000,lengthMM:mold.length*1000,insideMM:frame.inside*1000,fullyInside:frame.fullyInside,tip:frame.tipOrgan,turnDegrees:shape.turnDegrees,minRadiusMM:Number.isFinite(shape.minimumRadius)?shape.minimumRadius*1000:null,fold:shape.sectionFold,force:frame.force});
}
await writeFile('C:/Users/Administrator/AppData/Local/Temp/opencode/uterine-vault-probe.json',JSON.stringify(result,null,2));
console.log(JSON.stringify(result));
