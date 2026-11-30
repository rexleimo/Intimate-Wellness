import {spawnSync} from 'node:child_process';
import {readFile,writeFile} from 'node:fs/promises';
const pid=Number(process.argv[2]),variant=process.argv[3];
if(!Number.isSafeInteger(pid)||!['energy-capped','energy-guard'].includes(variant))throw new Error('Expected owned energy replay');
const processInfo=spawnSync('powershell',['-NoProfile','-NonInteractive','-Command',`Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}' | Select-Object CommandLine | ConvertTo-Json -Compress`],{encoding:'utf8'});
const owned=JSON.parse(processInfo.stdout||'null'),expected=`C:/Users/Administrator/AppData/Local/Temp/opencode/nswt-v16-replay.mjs ${variant} C:/Users/Administrator/AppData/Local/Temp/opencode/nswt-v16-stationary-peak.json`;
if(!String(owned?.CommandLine).replaceAll('\\','/').endsWith(expected))throw new Error('Owned energy replay identity mismatch');
process._debugProcess(pid);await new Promise(resolve=>setTimeout(resolve,500));
const log=await readFile(`C:/Users/Administrator/AppData/Local/Temp/opencode/regional-${variant}-replay.log`,'utf8'),identity=[...log.matchAll(/Debugger listening on ws:\/\/127\.0\.0\.1:9229\/([\w-]+)/g)].at(-1)?.[1];
const target=(await(await fetch('http://127.0.0.1:9229/json/list')).json()).find(target=>target.id===identity);
if(!target)throw new Error('Owned inspector target mismatch');
const socket=new WebSocket(target.webSocketDebuggerUrl);await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
let serial=0,paused=false,resolvePause;const pending=new Map(),pause=new Promise(resolve=>resolvePause=resolve);
socket.onmessage=event=>{const message=JSON.parse(event.data);if(message.method==='Debugger.paused'){paused=true;resolvePause(message.params);}if(message.id){const task=pending.get(message.id);if(task){pending.delete(message.id);clearTimeout(task.timer);message.error?task.reject(message.error):task.resolve(message.result);}}};
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++serial,timer=setTimeout(()=>reject(new Error(`Inspector timeout ${method}`)),5000);pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}));});
try{
 await send('Debugger.enable');await send('Debugger.pause');
 const {callFrames}=await Promise.race([pause,new Promise((_,reject)=>setTimeout(()=>reject(new Error('Pause timed out')),5000))]);
 const report={pid,variant,stack:callFrames.map(frame=>({function:frame.functionName,url:frame.url,line:frame.location.lineNumber}))};
 const frame=callFrames.find(frame=>frame.functionName==='solveElasticContactStep');
 if(frame){const value=await send('Debugger.evaluateOnCallFrame',{callFrameId:frame.callFrameId,expression:'({iterations,cgTotal,primal,dualMovement,count,hard:hard.length,soft:model.rows.length})',returnByValue:true});report.linear=value.result?.value||value.exceptionDetails;}
 const replay=callFrames.findLast(frame=>frame.functionName==='');
 if(replay){const value=await send('Debugger.evaluateOnCallFrame',{callFrameId:replay.callFrameId,expression:'({count:projections.length,last:projections.slice(-3),trials:trials.length})',returnByValue:true});report.nonlinear=value.result?.value||value.exceptionDetails;}
 const advance=callFrames.find(frame=>frame.functionName==='advance');
 if(advance){const value=await send('Debugger.evaluateOnCallFrame',{callFrameId:advance.callFrameId,expression:'({iteration})',returnByValue:true});report.outer=value.result?.value||value.exceptionDetails;}
 await writeFile(`C:/Users/Administrator/AppData/Local/Temp/opencode/nswt-energy-owned-${variant}.json`,JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{if(paused)try{await send('Debugger.resume');}catch{}try{await send('Debugger.disable');}catch{}socket.close();}
