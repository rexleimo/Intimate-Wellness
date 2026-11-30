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
const start=performance.now();let controls,finishes=0;
globalThis.__pelvicDiagnostic=value=>controls=value;globalThis.__pelvicSweep=()=>finishes++;
const result=solveContactTimeline(anatomy,profile,DEFAULT_CONTACT_SETTINGS,'prescribed',(done)=>{if((done-1)%20===0)console.log(JSON.stringify({family,size,done,ms:performance.now()-start}));});
const rows=result.frames.map((frame,index)=>({index,advance:frame.advance,inside:frame.inside,limit:frame.limit,strain:frame.strain,residual:frame.residual,bulge:frame.bulge}));
const surfaces=[];
for(const index of new Set([50,...Array.from({length:36},(_v,i)=>60+i),result.peakFrame,160,191,195,205,215,230,240,300])){
 const frame=result.frames[index];surfaces.push({index,...Object.fromEntries(['vagina','cervix','uterus'].map(id=>[id,pelvicSurfaceGap(anatomy.parts.find(part=>part.id===id),frame,profile)]))});
}
const final=result.frames.at(-1),report={variant,family,size,ms:performance.now()-start,finishes,elapsed:controls.snapshot().integratedTime,maxAdvance:result.maxAdvance,peakFrame:result.peakFrame,
 inside:final.inside,wallMoved:final.surfacePoints.has('vagina'),solverFrames:rows.filter(row=>row.limit==='solver').map(row=>row.index),surfaces,rows};
await writeFile(`C:/Users/Administrator/AppData/Local/Temp/opencode/nswt-cycle-${variant}-${family}-${size}.json`,JSON.stringify(report,null,2));
console.log(JSON.stringify({...report,rows:undefined,surfaces:undefined}));
assert.equal(final.inside,0);assert.equal(final.surfacePoints.has('vagina'),false);
assert.ok(rows.every(row=>row.residual<=.0001&&row.strain<=1.2+1e-7));
assert.ok(surfaces.every(row=>['vagina','cervix','uterus'].every(id=>row[id]>=-.00015)));
assert.ok(Math.abs(report.elapsed-301/48)<1e-10);
assert.notEqual(result.frames[result.peakFrame].limit,'solver','peak contact must not be a numerical failure');
