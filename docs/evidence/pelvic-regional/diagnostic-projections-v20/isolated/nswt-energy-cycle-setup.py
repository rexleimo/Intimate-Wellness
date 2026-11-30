from pathlib import Path

temp=Path(__file__).parent
source=(temp/'nswt-transfer-cycle.mjs').read_text(encoding='utf-8')
source=source.replace('const start=performance.now();let controls,finishes=0;', '''const start=performance.now();
const {createBoneQuery}=await import('./nswt-bone-query-candidate.ts');
const boneQuery=await createBoneQuery(anatomy.parts);globalThis.__pelvicBoneQuery=boneQuery;
let controls,finishes=0;''')
source=source.replace("assert.notEqual(result.frames[result.peakFrame].limit,'solver','peak contact must not be a numerical failure');", '''assert.notEqual(result.frames[result.peakFrame].limit,'solver','peak contact must not be a numerical failure');
assert.ok(!report.solverFrames.length,`numerical failure at frames ${report.solverFrames}`);
assert.ok(report.ms<=900000,'preparation exceeds 900 seconds');''')
source=source.replace('const rows=result.frames.map(', '''const boneSurfaces=[];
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
const rows=result.frames.map(''')
source=source.replace('solverFrames:rows.filter', 'boneSurfaces,solverFrames:rows.filter')
source=source.replace('assert.equal(final.inside,0);', 'boneQuery.dispose();\nassert.equal(final.inside,0);')
source=source.replace('assert.ok(!report.solverFrames.length,', "assert.ok(boneSurfaces.every(row=>row.minimum>=-.0001),'displayed tissue penetrates a fixed bone');\nassert.ok(!report.solverFrames.length,")
(temp/'nswt-energy-cycle.mjs').write_text(source,encoding='utf-8')
print('Strict isolated energy/bone full-cycle validator created; all numerical frames and displayed bone gaps are gated.')
