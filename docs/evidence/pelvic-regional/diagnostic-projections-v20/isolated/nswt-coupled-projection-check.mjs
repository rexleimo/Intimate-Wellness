import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {PelvicElasticSystem} from 'file:///E:/coding/nswt/app/pelvic-elastic-system.ts';
import {projectCoupledConstraints} from './nswt-coupled-projection.ts';
const options={maximumCorrection:Infinity,relaxation:1,sweeps:4096,tolerance:1e-10},checks=[];
{
 const s=new PelvicElasticSystem(),fixed=s.add([0,0,0],0),tissue=s.add([1,0,0],1),prop=s.add([.5,0,0],1),multipliers=[];
 const result=projectCoupledConstraints(s,[
  {nodes:[fixed,tissue],gradients:[[1,0,0],[-1,0,0]],gap:0,lambda:0,unilateral:true,commit:value=>multipliers[0]=value},
  {nodes:[tissue,prop],gradients:[[1,0,0],[-1,0,0]],gap:-.1,lambda:0,unilateral:true,commit:value=>multipliers[1]=value}],options);
 assert.ok(result.converged);assert.ok(Math.abs(s.point(tissue)[0]-1)<1e-9);assert.ok(Math.abs(s.point(prop)[0]-.4)<1e-9);
 assert.ok(multipliers.every(value=>Math.abs(value-.1)<1e-9));checks.push({name:'blocked tissue transfers correction to mobile prop',result});
}
{
 const s=new PelvicElasticSystem(),fixed=s.add([0,0,0],0),tissue=s.add([1,0,0],1),prop=s.add([1.1,0,0],1),multipliers=[];
 const result=projectCoupledConstraints(s,[
  {nodes:[fixed,tissue],gradients:[[1,0,0],[-1,0,0]],gap:0,lambda:.2,unilateral:true,commit:value=>multipliers[0]=value},
  {nodes:[tissue,prop],gradients:[[-1,0,0],[1,0,0]],gap:-.5,lambda:0,unilateral:true,commit:value=>multipliers[1]=value}],options);
 assert.ok(result.converged);assert.equal(multipliers[0],0);assert.ok(Math.abs(s.point(tissue)[0]-.85)<1e-9);assert.ok(Math.abs(s.point(prop)[0]-1.45)<1e-9);
 checks.push({name:'active material multiplier releases during contraction',result});
}
{
 const s=new PelvicElasticSystem(),node=s.add([0,0,0],1);
 const result=projectCoupledConstraints(s,[{nodes:[node,node],gradients:[[1,0,0],[1,0,0]],gap:-.1,lambda:0,unilateral:true}],options);
 assert.ok(result.converged);assert.ok(Math.abs(s.point(node)[0]-.05)<1e-12);checks.push({name:'shared-node Jacobians combine before mobility',result});
}
{
 const s=new PelvicElasticSystem(),rod=s.add([1,0,0],.1),upper=s.add([1,.2,0],1),lower=s.add([1,-.2,0],1);
 const result=projectCoupledConstraints(s,[
  {nodes:[rod],gradients:[[1,0,0]],gap:0,lambda:0,unilateral:false},
  {nodes:[upper,rod],gradients:[[0,1,0],[0,-1,0]],gap:-.1,lambda:0,unilateral:true},
  {nodes:[lower,rod],gradients:[[0,-1,0],[0,1,0]],gap:-.1,lambda:0,unilateral:true}],options);
 assert.ok(result.converged);assert.ok(Math.abs(s.point(rod)[0]-1)<1e-12);assert.ok(Math.abs(s.point(rod)[1])<1e-9);
 assert.ok(Math.abs(s.point(upper)[1]-.3)<1e-9);assert.ok(Math.abs(s.point(lower)[1]+.3)<1e-9);
 assert.ok(Math.abs(.1*s.point(rod)[1]+s.point(upper)[1]+s.point(lower)[1])<1e-12);
 checks.push({name:'opposed contacts retain rod-length equality and internal momentum',result});
}
{
 const s=new PelvicElasticSystem(),node=s.add([0,0,0],0);
 const result=projectCoupledConstraints(s,[{nodes:[node],gradients:[[1,0,0]],gap:-.1,lambda:0,unilateral:true}],options);
 assert.equal(result.converged,false);assert.deepEqual(s.point(node),[0,0,0]);checks.push({name:'immobile incompatibility remains a failed projection',result});
}
await writeFile('C:/Users/Administrator/AppData/Local/Temp/opencode/nswt-coupled-projection-check.json',JSON.stringify({status:'PASS',checks},null,2));
console.log(JSON.stringify({status:'PASS',checks}));
