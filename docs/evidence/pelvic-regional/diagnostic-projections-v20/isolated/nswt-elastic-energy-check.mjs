import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {PelvicElasticSystem} from 'file:///E:/coding/nswt/app/pelvic-elastic-system.ts';
import {elasticEnergy,solveElasticContactStep} from './nswt-elastic-energy.ts';
const checks=[];
{
 const s=new PelvicElasticSystem(),node=s.add([0,0,0],2),dt=.01;s.anchor(node,80);s.positions[0]=.1;
 const predicted=[...s.positions],result=solveElasticContactStep(s,predicted,dt,[]);
 const expected=.1/(1+80*dt*dt/2);assert.ok(Math.abs(.1+result.movement[0]-expected)<1e-10);
 checks.push({name:'unconstrained global step matches implicit spring dynamics',iterations:result.iterations,cg:result.cgTotal});
}
{
 const s=new PelvicElasticSystem(),node=s.add([0,0,0],2),dt=.01;s.anchor(node,80);s.positions[0]=.1;
 const result=solveElasticContactStep(s,[...s.positions],dt,[{nodes:[node],gradients:[[1,0,0]],gap:.1-.105,lambda:0,unilateral:true}]);
 assert.ok(result.converged);assert.ok(Math.abs(.1+result.movement[0]-.105)<2e-7);
 const expected=2*(.105-.1)+80*dt*dt*.105;assert.ok(Math.abs(result.lambda[0]-expected)<1e-7);
 checks.push({name:'active contact matches the analytic spring and inertia reaction',iterations:result.iterations,cg:result.cgTotal});
}
{
 const s=new PelvicElasticSystem(),node=s.add([0,0,0],2),dt=.01;s.anchor(node,80);s.positions[0]=.1;
 const result=solveElasticContactStep(s,[...s.positions],dt,[{nodes:[node],gradients:[[1,0,0]],gap:.1-.05,lambda:.1,unilateral:true}]);
 assert.ok(result.converged);assert.ok(result.lambda[0]<1e-9);assert.ok(result.movement[0]<0);
 checks.push({name:'separated contact releases its old reaction and permits spring contraction',iterations:result.iterations,cg:result.cgTotal});
}
{
 const s=new PelvicElasticSystem(),a=s.add([0,0,0],1),b=s.add([1,0,0],3);s.edge(a,b,500);s.positions[3]=1.1;
 const predicted=[...s.positions],dt=.02,model=elasticEnergy(s,predicted,dt),center=predicted[0]+3*predicted[3];
 const result=solveElasticContactStep(s,predicted,dt,[]);s.positions.forEach((value,index)=>s.positions[index]=value+result.movement[index]);
 assert.ok(Math.abs(s.positions[0]+3*s.positions[3]-center)<1e-10);assert.ok(elasticEnergy(s,predicted,dt).energy<model.energy);
 checks.push({name:'internal elasticity lowers incremental energy without net linear impulse',iterations:result.iterations,cg:result.cgTotal});
}
await writeFile('C:/Users/Administrator/AppData/Local/Temp/opencode/nswt-elastic-energy-check.json',JSON.stringify({status:'PASS',checks},null,2));
console.log(JSON.stringify({status:'PASS',checks}));
