import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {loadContactAnatomy} from 'file:///E:/coding/nswt/app/contact-anatomy.ts';
import {createContactSolver} from 'file:///E:/coding/nswt/app/contact-mechanics.ts';
import {DEFAULT_CONTACT_SETTINGS} from 'file:///E:/coding/nswt/app/contact-types.ts';
import {parseMolds} from 'file:///E:/coding/nswt/app/pelvic-mold.ts';
import {createMoldCatalog} from 'file:///E:/coding/nswt/app/pelvic-mold-catalog.ts';
import {profileRadius} from 'file:///E:/coding/nswt/app/contact-profile.ts';
import {add,cross,dot,length,mul,sub,unit,smooth} from 'file:///E:/coding/nswt/app/contact-math.ts';
import {pelvicWallGeometry,pelvicWallPoints,PELVIC_ROWS,PELVIC_SIDES} from 'file:///E:/coding/nswt/app/pelvic-wall-geometry.ts';
globalThis.fetch=async url=>new Response(await readFile(`E:/coding/nswt/public${url}`));
const anatomy=await loadContactAnatomy('uterus',new AbortController().signal);
const data=await readFile('E:/coding/nswt/public/models/pelvic-molds.glb');
const profile=createMoldCatalog(await parseMolds(Uint8Array.from(data).buffer)).original().get('M');
const part=anatomy.parts.find(part=>part.id==='vagina'),count=PELVIC_ROWS*PELVIC_SIDES;
const solver=createContactSolver(anatomy,profile,DEFAULT_CONTACT_SETTINGS,'prescribed');
let frame;const start=performance.now();
if(process.argv[2]){
 const state=JSON.parse(await readFile(process.argv[2],'utf8'));
 const rodCount=Math.min(49,Math.max(17,Math.ceil(profile.length/.009)+1)),spacing=profile.length/(rodCount-1),first=state.positions.length-rodCount*3;
 const pose=new Float32Array(profile.rings.length*9);
 profile.rings.forEach((ring,index)=>{
  const coordinate=ring.height/spacing,before=Math.min(rodCount-2,Math.floor(coordinate)),w=Math.min(1,coordinate-before);
  for(let axis=0;axis<3;axis++)pose[index*9+axis]=state.positions[first+before*3+axis]*(1-w)+state.positions[first+(before+1)*3+axis]*w;
 });
 const contactOutline=new Float32Array(state.positions.slice(0,count*3)),points=Array.from({length:count},(_v,i)=>Array.from(contactOutline.subarray(i*3,i*3+3)));
 const rows=pelvicWallGeometry(anatomy.stations,anatomy.pelvic.sections,anatomy.pelvic.fornix).rows;
 frame={advance:state.command,pose,contactOutline,surfacePoints:new Map([['vagina',new Float32Array(pelvicWallPoints(points,rows).flat())]])};
}else for(let i=0;i<=63;i++)frame=solver.step(-.018+(profile.length+.026)*smooth((i-20)/140));
function gap(positions){
 const vertices=part.points.map((_point,index)=>Array.from(positions.subarray(index*3,index*3+3)));
 const points=vertices.map((point,index)=>({point,tag:`vertex:${index}`}));
 part.faces.forEach((face,index)=>{
  points.push({point:[0,1,2].map(axis=>face.reduce((sum,at)=>sum+vertices[at][axis]/3,0)),tag:`face:${index}`,vertices:face});
  for(let edge=0;edge<3;edge++)points.push({point:[0,1,2].map(axis=>(vertices[face[edge]][axis]+vertices[face[(edge+1)%3]][axis])/2),tag:`edge:${index}:${edge}`,vertices:face});
 });
 let result={gap:Infinity};
 for(const sample of points){
  const {point}=sample;let best=Infinity,selected=-1,weight=0,raw=0;
  for(let segment=0;segment<profile.rings.length-1;segment++){
   const at=segment*9,dx=frame.pose[at+9]-frame.pose[at],dy=frame.pose[at+10]-frame.pose[at+1],dz=frame.pose[at+11]-frame.pose[at+2];
   const t=((point[0]-frame.pose[at])*dx+(point[1]-frame.pose[at+1])*dy+(point[2]-frame.pose[at+2])*dz)/Math.max(1e-12,dx*dx+dy*dy+dz*dz),w=Math.max(0,Math.min(1,t));
   const distance=Math.hypot(point[0]-frame.pose[at]-w*dx,point[1]-frame.pose[at+1]-w*dy,point[2]-frame.pose[at+2]-w*dz);
   if(distance<best){best=distance;selected=segment;weight=w;raw=t;}
  }
  if(selected===0&&raw<0||selected===profile.rings.length-2&&raw>1)continue;
  const height=profile.rings[selected].height*(1-weight)+profile.rings[selected+1].height*weight,value=best-profileRadius(profile,height);
  if(value<result.gap)result={...sample,gap:value,height,segment:selected};
 }
 return result;
}
const inner=Array.from({length:count},(_value,index)=>Array.from(frame.contactOutline.subarray(index*3,index*3+3)));
const rows=pelvicWallGeometry(anatomy.stations,anatomy.pelvic.sections,anatomy.pelvic.fornix).rows;
function normalsCandidate(weighted){
 const points=pelvicWallPoints(inner,rows),normals=inner.map(()=>[0,0,0]);
 if(weighted)for(const face of part.faces.filter(face=>face.every(index=>index<count)||face.includes(count*2))){
  const [a,b,c]=face.map(index=>points[index]),normal=cross(sub(c,a),sub(b,a));
  for(const index of face)if(index<count)normals[index]=add(normals[index],normal);
 }
 inner.forEach((point,index)=>{
  const row=Math.floor(index/PELVIC_SIDES),side=index%PELVIC_SIDES;
  const along=sub(inner[Math.min(rows.length-1,row+1)*PELVIC_SIDES+side],inner[Math.max(0,row-1)*PELVIC_SIDES+side]);
  const around=sub(inner[row*PELVIC_SIDES+(side+1)%PELVIC_SIDES],inner[row*PELVIC_SIDES+(side+PELVIC_SIDES-1)%PELVIC_SIDES]);
  let normal=weighted?normals[index]:cross(around,along);
  if(row===0)normal=sub(normal,mul(rows[0].tangent,dot(normal,rows[0].tangent)));
  points[count+index]=add(point,mul(unit(normal),rows[row].thickness));
 });
 return new Float32Array(points.flat());
}
const positions=frame.surfacePoints.get('vagina')||new Float32Array(part.points.flat());
const result={ms:performance.now()-start,advance:frame.advance,residual:frame.residual,original:gap(positions),normal:gap(normalsCandidate(false)),areaWeighted:gap(normalsCandidate(true))};
const folder=`E:/coding/nswt/docs/evidence/pelvic-regional/${process.argv[3]||'wall-prefix'}`;await mkdir(folder,{recursive:true});
await writeFile(`${folder}/frame-63.json`,JSON.stringify({advance:frame.advance,contactOutline:Array.from(frame.contactOutline),pose:Array.from(frame.pose),positions:Array.from(positions)}));
await writeFile(`${folder}/comparison.json`,JSON.stringify(result,null,2));
console.log(JSON.stringify(result));
