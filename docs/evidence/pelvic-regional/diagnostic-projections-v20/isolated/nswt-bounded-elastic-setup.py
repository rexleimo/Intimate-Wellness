from pathlib import Path

temp=Path(__file__).parent
source=(temp/'nswt-solver-v10-v16-debug.ts').read_text(encoding='utf-8')
anchor='  function advance(depth: number) {'
source=source.replace(anchor,'''  function solveElasticStep() {
    const before={positions:system.positions.slice(),edges:system.edges.map(item=>item.lambda),volumes:system.volumes.map(item=>item.lambda),
      anchors:system.anchors.map(item=>[...item.lambda]),bends:system.bends.map(item=>[...item.lambda]),couplings:system.couplings.map(item=>[...item.lambda])};
    system.solve(timeStep);
    let maximum=0;
    for(let node=0;node<system.inverseMass.length;node++)maximum=Math.max(maximum,Math.hypot(...[0,1,2].map(axis=>system.positions[node*3+axis]-before.positions[node*3+axis])));
    const fraction=Math.min(1,.0005/Math.max(1e-30,maximum));
    if(fraction===1)return;
    for(let at=0;at<system.positions.length;at++)system.positions[at]=before.positions[at]+fraction*(system.positions[at]-before.positions[at]);
    system.edges.forEach((item,index)=>item.lambda=before.edges[index]+fraction*(item.lambda-before.edges[index]));
    system.volumes.forEach((item,index)=>item.lambda=before.volumes[index]+fraction*(item.lambda-before.volumes[index]));
    for(const kind of ['anchors','bends','couplings'] as const)system[kind].forEach((item,index)=>item.lambda.forEach((value,axis)=>item.lambda[axis]=before[kind][index][axis]+fraction*(value-before[kind][index][axis])));
  }
  function advance(depth: number) {''')
source=source.replace('      system.solve(timeStep);', '      solveElasticStep();')
(temp/'nswt-solver-v10-bounded-elastic.ts').write_text(source,encoding='utf-8')
print('Isolated damping of the elastic block; positions and every affected multiplier use one common fraction.')
