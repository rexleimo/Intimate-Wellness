import {readFile,writeFile} from 'node:fs/promises';
import {loadContactAnatomy} from 'file:///E:/coding/nswt/app/contact-anatomy.ts';
import {createContactSolver} from 'file:///E:/coding/nswt/app/contact-mechanics.ts';
import {PelvicElasticSystem} from 'file:///E:/coding/nswt/app/pelvic-elastic-system.ts';
import {DEFAULT_CONTACT_SETTINGS} from 'file:///E:/coding/nswt/app/contact-types.ts';
import {parseMolds} from 'file:///E:/coding/nswt/app/pelvic-mold.ts';
import {createMoldCatalog} from 'file:///E:/coding/nswt/app/pelvic-mold-catalog.ts';
globalThis.fetch=async url=>new Response(await readFile(`E:/coding/nswt/public${url}`));
const anatomy=await loadContactAnatomy('uterus',new AbortController().signal);
const data=await readFile('E:/coding/nswt/public/models/pelvic-molds.glb');
const catalog=createMoldCatalog(await parseMolds(Uint8Array.from(data).buffer));
let system;const add=PelvicElasticSystem.prototype.add;
PelvicElasticSystem.prototype.add=function(...args){system=this;return add.apply(this,args);};
const family=process.argv[2]||'clear',mold=catalog[family]().get('M');
const solver=createContactSolver(anatomy,mold,DEFAULT_CONTACT_SETTINGS,'prescribed');
PelvicElasticSystem.prototype.add=add;
const counts=anatomy.parts.map(part=>({id:part.id,vertices:part.points.length,faces:part.faces.length}));
const rest=anatomy.pelvic.sections.map((axes,i)=>({i,axes,perimeter:anatomy.pelvic.materialPerimeters[i]}));
const distance=(a,b)=>Math.hypot(...a.map((value,i)=>value-b[i]));
const output=[];
for(let i=0;i<80;i++){
 const frame=solver.step(-.018+i*.001);
 if(i%10===0||frame.blocked){
  const strains=system.edges.filter(edge=>edge.a<228&&edge.b<228).map(edge=>({a:edge.a,b:edge.b,rows:[Math.floor(edge.a/12),Math.floor(edge.b/12)],
   rest:edge.rest,strain:distance(system.point(edge.a),system.point(edge.b))/edge.rest-1})).sort((a,b)=>b.strain-a.strain).slice(0,4);
  output.push({i,advance:frame.advance,limit:frame.limit,strain:frame.strain,strains});
 }
 if(frame.blocked)break;
}
const result={family,counts,rest,output};
await writeFile(`C:/Users/Administrator/AppData/Local/Temp/opencode/nswt-diagnose-${family}.json`,JSON.stringify(result,null,2));
console.log(JSON.stringify({family,counts,last:output.at(-1),entry:rest.slice(0,5)}));
