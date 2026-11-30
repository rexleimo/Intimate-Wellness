import { readFile,writeFile } from 'node:fs/promises';
import { loadContactAnatomy } from 'file:///E:/coding/nswt/app/contact-anatomy.ts';
import { solveContactTimeline } from 'file:///E:/coding/nswt/app/contact-mechanics.ts';
import { DEFAULT_CONTACT_SETTINGS } from 'file:///E:/coding/nswt/app/contact-types.ts';
import { parseMolds } from 'file:///E:/coding/nswt/app/pelvic-mold.ts';
import { createMoldCatalog } from 'file:///E:/coding/nswt/app/pelvic-mold-catalog.ts';
import { contactShapeMetrics } from 'file:///E:/coding/nswt/app/contact-shape-metrics.ts';
globalThis.fetch=async url=>new Response(await readFile(`E:/coding/nswt/public${url}`));
const anatomy=await loadContactAnatomy('uterus',new AbortController().signal);
if(process.argv[2]==='anatomy'){
  console.log(JSON.stringify({entry:anatomy.stations[0],sections:anatomy.pelvic.sections.filter((_,index)=>index%8===0)}));process.exit(0);
}
const buffer=await readFile('E:/coding/nswt/public/models/pelvic-molds.glb');
const catalog=createMoldCatalog(await parseMolds(Uint8Array.from(buffer).buffer));
const family=process.argv[2]??'clear', mold=catalog[family]().get(family==='silver'?'standard':'M');
const started=performance.now(),timeline=solveContactTimeline(anatomy,mold,DEFAULT_CONTACT_SETTINGS,'prescribed');
const frames=[0,60,100,160,190,220,260,300].map(index=>{const frame=timeline.frames[index];return {index,advance:frame.advance,inside:frame.inside,force:frame.force,residual:frame.residual,tip:frame.tipOrgan,
  blocked:frame.blocked,limit:frame.limit,strain:frame.strain,pathLength:frame.pathLength,shape:contactShapeMetrics(mold,frame.pose,frame.advance),
  movedParts:[...frame.surfacePoints.keys()]};});
const result={family,elapsed:performance.now()-started,max:timeline.maxAdvance,frames};
await writeFile(`C:/Users/Administrator/AppData/Local/Temp/opencode/pelvic-elastic-${family}.json`,JSON.stringify(result,null,2));
console.log(JSON.stringify(result));
