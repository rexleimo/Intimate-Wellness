from pathlib import Path

root=Path('E:/coding/nswt/app')
temp=Path(__file__).parent
embedded=(root/'pelvic-embedded-contact.ts').read_text(encoding='utf-8').replace("from './", "from 'file:///E:/coding/nswt/app/")
embedded="import type { ProjectionContact } from './nswt-coupled-projection.ts';\n"+embedded
embedded=embedded.replace("import type { PelvicRodContact } from 'file:///E:/coding/nswt/app/pelvic-rod-contact.ts';\n",'')
embedded=embedded.replace('contact: PelvicRodContact;', 'contact: ProjectionContact;')
anchor='this.lambda[index] = contact.solve(sample.constraintNodes, sample.gradients, gap, this.lambda[index], 0.65, 0.0005);'
assert anchor in embedded
embedded=embedded.replace(anchor,'this.lambda[index] = contact.solve(sample.constraintNodes, sample.gradients, gap, this.lambda[index], 0.65, 0.0005, value => this.lambda[index] = value);')
(temp/'nswt-embedded-batch.ts').write_text(embedded,encoding='utf-8')
apical=(root/'pelvic-apical-body.ts').read_text(encoding='utf-8').replace("from './", "from 'file:///E:/coding/nswt/app/")
apical=apical.replace("from 'file:///E:/coding/nswt/app/pelvic-embedded-contact.ts'", "from './nswt-embedded-batch.ts'")
(temp/'nswt-apical-batch.ts').write_text(apical,encoding='utf-8')
source=(temp/'nswt-solver-v10-v16-debug.ts').read_text(encoding='utf-8')
source="import { CollectingContact, projectCoupledConstraints, type ProjectionContact, type ProjectionRow } from './nswt-coupled-projection.ts';\n"+source
source=source.replace("from 'file:///E:/coding/nswt/app/pelvic-apical-body.ts'", "from './nswt-apical-batch.ts'")
source=source.replace('let rodContact = new PelvicRodContact(system, rod);','let rodContact: ProjectionContact = new PelvicRodContact(system, rod);')
source=source.replace('gap, wallLambda[index], 0.65, 0.0005);', 'gap, wallLambda[index], 0.65, 0.0005, value => wallLambda[index] = value);')
source=source.replace('gap, previous, 0.65, 0.0005);', 'gap, previous, 0.65, 0.0005, value => capLambda[index] = value);')
start=source.index('  function stabilizeContacts() {')
end=source.index('  function diagnostics(',start)
source=source[:start]+'''  function projectContactBatch() {
    const collector=new CollectingContact(),previous=rodContact;
    rodContact=collector;
    try { contacts(true,true,false); } finally { rodContact=previous; }
    const constraints:ProjectionRow[]=collector.rows;
    for(const item of system.lengthLimits){
      const offset=sub(system.point(item.b),system.point(item.a)),distance=length(offset),gap=item.maximum-distance;
      if(distance<1e-12 || gap>.001 && item.lambda===0)continue;
      const normal=mul(offset,1/distance);
      constraints.push({nodes:[item.a,item.b],gradients:[normal,mul(normal,-1)],gap,lambda:item.lambda,unilateral:true,commit:value=>item.lambda=value});
    }
    for(const edge of rodEdges){
      const offset=sub(system.point(edge.b),system.point(edge.a)),distance=length(offset),normal=mul(offset,1/Math.max(1e-12,distance));
      constraints.push({nodes:[edge.a,edge.b],gradients:[mul(normal,-1),normal],gap:distance-edge.rest,lambda:edge.lambda,unilateral:false,commit:value=>edge.lambda=value});
    }
    for(const node of shell[0])constraints.push({nodes:[node],gradients:[entry.tangent],gap:dot(sub(system.point(node),entry.point),entry.tangent),lambda:0,unilateral:false});
    for(const axis of [entry.normal,entry.binormal])constraints.push({nodes:shell[0],gradients:shell[0].map(()=>mul(axis,1/SIDES)),gap:dot(sub(center(0),entry.point),axis),lambda:0,unilateral:false});
    const collar=shell.at(-1)!,a=collar[0],b=collar.reduce((best,node)=>length(sub(system.point(node),system.point(a)))>length(sub(system.point(best),system.point(a)))?node:best,a);
    const ab=sub(system.point(b),system.point(a)),c=collar.reduce((best,node)=>length(cross(ab,sub(system.point(node),system.point(a))))>length(cross(ab,sub(system.point(best),system.point(a))))?node:best,a);
    const ac=sub(system.point(c),system.point(a)),normal=cross(ab,ac),area=length(normal);
    if(area>1e-12)for(const d of collar)if(d!==a&&d!==b&&d!==c){
      const ad=sub(system.point(d),system.point(a)),gb=mul(cross(ac,ad),1/area),gc=mul(cross(ad,ab),1/area),gd=mul(normal,1/area);
      constraints.push({nodes:[a,b,c,d],gradients:[mul(add(add(gb,gc),gd),-1),gb,gc,gd],gap:dot(normal,ad)/area,lambda:0,unilateral:false});
    }
    const result=projectCoupledConstraints(system,constraints);
    globalThis.__pelvicProjection?.({...result,rows:constraints.length});
  }
  function stabilizeContacts() {
    for(let sweep=0;sweep<48;sweep++){
      const errors=contacts(false);
      if(sweep%8===0)globalThis.__pelvicIteration?.(diagnostics('batch',sweep));
      if(errors.residual<=CONTACT_TOLERANCE/2&&rodLengthResidual()<.001&&strainRatio()<=1&&system.minimumVolumeRatio()>0&&system.positions.every(Number.isFinite))return true;
      projectContactBatch();
      for(let material=0;material<8;material++){system.solveLengthLimits();projectEntrance();projectCervicalFace();}
      if(!profile.rigid){system.solveChainLengths(timeStep,rodFirst);system.solveChainLengths(timeStep,rodFirst);}
    }
    return contacts(false).residual<=CONTACT_TOLERANCE/2&&rodLengthResidual()<.001&&strainRatio()<=1&&system.minimumVolumeRatio()>0&&system.positions.every(Number.isFinite);
  }
'''+source[end:]
(temp/'nswt-solver-v10-batch.ts').write_text(source,encoding='utf-8')
print('Isolated whole-contact/material/rod/kinematic projection created; original limits, target and time retained.')
