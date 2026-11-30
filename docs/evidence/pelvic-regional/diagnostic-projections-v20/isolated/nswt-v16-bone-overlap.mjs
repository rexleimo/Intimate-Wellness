import {readFile,writeFile} from 'node:fs/promises';
import {Ray,Triangle,Vector3,Box3} from 'file:///E:/coding/nswt/node_modules/three/build/three.module.js';
import {loadContactAnatomy} from 'file:///E:/coding/nswt/app/contact-anatomy.ts';
globalThis.fetch=async url=>new Response(await readFile(`E:/coding/nswt/public${url}`));
const anatomy=await loadContactAnatomy('uterus',new AbortController().signal);
const frame=JSON.parse(await readFile('C:/Users/Administrator/AppData/Local/Temp/opencode/nswt-v16-preview-frame.json','utf8'));
const moved=new Map(frame.surfacePoints),reports=[];
const directions=[[1,.173,.297],[.231,1,.317],[.127,.379,1]].map(point=>new Vector3(...point).normalize());
for(const boneID of ['pubis','sacrum']){
  const bone=anatomy.parts.find(part=>part.id===boneID),vertices=bone.points.map(point=>new Vector3(...point));
  const triangles=bone.faces.map(face=>new Triangle(...face.map(index=>vertices[index])));
  const box=new Box3().setFromPoints(vertices),canonical=new Map(),ids=[];
  for(const point of bone.points){const key=point.map(value=>Math.round(value*1e8)).join('/');if(!canonical.has(key))canonical.set(key,canonical.size);ids.push(canonical.get(key));}
  const edges=new Map();for(const face of bone.faces)for(let at=0;at<3;at++){const a=ids[face[at]],b=ids[face[(at+1)%3]],key=a<b?`${a}/${b}`:`${b}/${a}`;edges.set(key,(edges.get(key)||0)+1);}
  const boundaryEdges=[...edges.values()].filter(count=>count!==2).length;
  const inside=point=>{
    if(!box.containsPoint(point))return false;
    for(const direction of directions){
      const ray=new Ray(point,direction),hit=new Vector3(),distances=[];
      for(const triangle of triangles)if(ray.intersectTriangle(triangle.a,triangle.b,triangle.c,false,hit)){
        const distance=hit.distanceTo(point);if(distance>1e-8)distances.push(distance);else return false;
      }
      distances.sort((a,b)=>a-b);let unique=0,last=-Infinity;
      for(const distance of distances)if(distance-last>1e-8){unique++;last=distance;}
      if(unique%2!==1)return false;
    }
    return true;
  };
  for(const partID of ['vagina','cervix','uterus']){
    const part=anatomy.parts.find(part=>part.id===partID),positions=moved.get(partID)||part.points.flat(),rows=[];
    for(let vertex=0;vertex<part.points.length;vertex++){
      const rest=new Vector3(...part.points[vertex]),point=new Vector3(...positions.slice(vertex*3,vertex*3+3));
      const restInside=inside(rest),loadedInside=inside(point);
      if(!restInside&&!loadedInside)continue;
      const nearest=new Vector3();let depth=Infinity;
      if(loadedInside)for(const triangle of triangles){triangle.closestPointToPoint(point,nearest);depth=Math.min(depth,nearest.distanceTo(point));}
      rows.push({vertex,restInside,loadedInside,loadedDepth:loadedInside?depth:0});
    }
    reports.push({bone:boneID,part:partID,boneTriangles:triangles.length,weldedBoundaryOrNonmanifoldEdges:boundaryEdges,
      caveat:boundaryEdges?'Open or nonmanifold source: parity is diagnostic, not a certified solid containment test.':null,
      restInside:rows.filter(row=>row.restInside).length,loadedInside:rows.filter(row=>row.loadedInside).length,
      newlyInside:rows.filter(row=>row.loadedInside&&!row.restInside).length,maxLoadedDepth:Math.max(0,...rows.map(row=>row.loadedDepth)),
      worst:rows.sort((a,b)=>b.loadedDepth-a.loadedDepth).slice(0,8)});
  }
}
await writeFile('E:/coding/nswt/docs/evidence/pelvic-regional/travel-resolved-v16/bone-overlap.json',JSON.stringify({scope:'Independent rest-versus-loaded vertex containment diagnostic on the saved v16 peak. No simulation changes.',reports},null,2));
console.log(JSON.stringify(reports.map(({worst,...report})=>report)));
