import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, Repeat, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ORGANS, type Reference } from './pelvic-reference.ts';
import { STEPS, type Vec } from './pelvic-solver.ts';
import { openPelvicViewport } from './pelvic-viewport.ts';
import { playbackRenderScale, playbackStep } from './pelvic-playback.ts';
import { buildRoute, ileocecalBoundary, ILEOCECAL_REGION, TERMINAL_ILEUM } from './pelvic-route.ts';
import { buildDistanceRoute, type DistanceSegmentId } from './pelvic-distance-route.ts';
import { parseMolds, type MoldSize } from './pelvic-mold.ts';
import { PelvicMoldControls } from './pelvic-mold-controls.tsx';
import { createMoldCatalog, DEFAULT_MOLD_SELECTION, type MoldCatalog, type MoldFamily, type MoldSelection } from './pelvic-mold-catalog.ts';
import { DEFAULT_CONTACT_SETTINGS, type ContactSettings } from './contact-types.ts';
import type { InsertionOptions } from './pelvic-insertion.ts';
import type { SimulationOptions } from './pelvic-simulation.worker.ts';
import { usePelvicSimulation } from './pelvic-simulation.ts';
import { loadOrganTracks, saveOrganTracks, type EditableSegment } from './pelvic-organ-motion.ts';
import { PelvicMotionEditor } from './pelvic-motion-editor.tsx';
import { PelvicSegmentOverlay } from './pelvic-segment-overlay.tsx';
import { ContactMedicalEvidence } from './contact-medical-evidence.tsx';
import { contactShapeMetrics } from './contact-shape-metrics.ts';
import { APPROACH_END, RECIPROCATION_PARTIAL_PEAK } from './pelvic-reciprocation.ts';
import { DEFAULT_POSTURE, LONG_MOLD_LENGTH, moldFramingPoints, type PelvicPosture } from './pelvic-view-posture.ts';
import './pelvic-study.css';
import { publicUrl } from './public-url.ts';
import { StudyLanguageControl, usePelvicLanguage } from './pelvic-language.tsx';

const SEGMENTS = [
  {id:'anal',label:'肛管',ids:['anal'],note:'金圈标出会阴体表上估计的入口截面，圈径随入口张开变化。示意管壁连接入口和直肠下端。'},
  {id:'0524',label:'直肠',ids:['0524'],note:'直肠位于骶骨前方，下端接肛管，上端续接乙状结肠。'},
  {id:'0525',label:'乙状结肠',ids:['0525'],note:'乙状结肠有系膜且活动度较大，连接直肠和降结肠。'},
  {id:'0521',label:'降结肠',ids:['0521','0526'],note:'降结肠沿左侧腹上升，经结肠左曲转为横结肠。'},
  {id:'0518',label:'横结肠',ids:['0518'],note:'横结肠横跨上腹部，两端分别为结肠左曲和右曲。'},
  {id:'0519',label:'升结肠',ids:['0517','0519'],note:'升结肠位于右侧腹，自盲肠向上至结肠右曲。'},
  {id:'0523',label:'盲肠与回盲部',ids:['0523','0514'],note:'回肠末端通过回盲瓣与盲肠相接，是小肠和大肠的连接处。'},
  {id:'0514',label:'回肠末端',ids:['0514'],note:'回肠管径较小，黏膜皱襞与结肠不同；此处只显示解剖位置。'},
] as const;
const mm = (metres: number) => Math.round(metres * 1000);
const displacement = (metres: number) => (metres * 1000).toFixed(1);
const defaultScenario: SimulationOptions['scenario'] = 'length';
const scenarios = [
  { id: 'length', label: '全长走行', note: '按道具原尺寸播放完整进退。柔性款沿图谱弯曲，硬质款整件移动。' },
  { id: 'reciprocating', label: '变幅往复', note: '在浅位与最深位置之间往复。' },
  { id: 'full', label: '接触模拟', note: '显示道具形状、局部接触和组织外扩。' },
  { id: 'reference', label: '参考路径', note: '按原参考走行演示，保留体外底座。' },
] as const;
const READOUT_INTERVAL_MS = 1000 / 8;

function abdomenRegion(peak: Vec | undefined) {
  if (!peak) return '—';
  const [, lateral, height] = peak;
  const side = lateral < -0.037 ? '左侧' : lateral > 0.037 ? '右侧' : '';
  return side + (height < 0.159 ? '下腹' : height < 0.252 ? '中腹' : '上腹');
}

async function loadAssets(signal: AbortSignal) {
  const [reference, molds] = await Promise.all([
    fetch(publicUrl('/models/pelvic-reference.json'), { signal }),
    fetch(publicUrl('/models/pelvic-molds.glb'), { signal }),
  ]);
  if (!reference.ok || !molds.ok) throw new Error(`Reference HTTP ${reference.status}, model HTTP ${molds.status}`);
  return {
    reference: await reference.json() as Reference,
    molds: createMoldCatalog(await parseMolds(await molds.arrayBuffer())),
  };
}

type StudyControls = { selection?: MoldSelection; onSelectionChange?: (value: MoldSelection) => void;
  contactSettings?: ContactSettings; onContactSettingsChange?: (value: ContactSettings) => void;
  abdomenScale?: number; onAbdomenScaleChange?: (value: number) => void;
  step?: number; onStepChange?: (value: number) => void; playing?: boolean; onPlayingChange?: (value: boolean) => void;
  initialPosture?: PelvicPosture };

export function PelvicStudy(controls: StudyControls = {}) {
  const { language, t } = usePelvicLanguage();
  const [assets,setAssets] = useState<Awaited<ReturnType<typeof loadAssets>>>();
  const [error,setError] = useState('');
  const [attempt,setAttempt] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    loadAssets(abort.signal)
      .then(data => {if(!abort.signal.aborted)setAssets(data);})
      .catch(cause => {
        if (abort.signal.aborted) return;
        console.warn('Pelvic assets unavailable', cause);
        setError('解剖图谱或道具模型加载失败。');
      });
    return () => abort.abort();
  },[attempt]);
  return <section className="pelvic-study" lang={language} aria-labelledby="pelvic-heading">
    <div className="pelvic-shell">
      <header className="pelvic-header">
        <div className="pelvic-heading-row"><h1 id="pelvic-heading">{t('盆腔与肠段学习')}</h1>
          <StudyLanguageControl/>
        </div>
        <span className="pelvic-tag">{t('内部原型 · 未经临床审核')}</span>
        <p>{t('观察往复过程中的道具弯曲、肠段位移和腹壁回弹。')}</p>
      </header>
      {assets ? <InteractiveStudy {...assets} {...controls}/> : <div className="pelvic-placeholder">
        <p role={error?'alert':'status'}>{t(error||'正在加载解剖图谱和道具模型…')}</p>
        {error && <Button variant="outline" onClick={()=>{setError('');setAttempt(n=>n+1);}}>{t('重试')}</Button>}
      </div>}
      <footer className="pelvic-footer">
        <span>{t('腹壁以参考皮肤形状为基线。组织运动和关键帧用于教学演示。')}</span>
        <a href="https://humanatlas.io/3d-reference-library" target="_blank" rel="noreferrer">Female HRA · CC BY 4.0 ↗</a>
      </footer>
    </div>
  </section>;
}

function InteractiveStudy({reference,molds,selection,onSelectionChange,contactSettings,onContactSettingsChange,abdomenScale: controlledScale,
  onAbdomenScaleChange,step: controlledStep,onStepChange,playing: controlledPlaying,onPlayingChange,initialPosture}:{reference:Reference;molds:MoldCatalog} & StudyControls) {
  const { language, t } = usePelvicLanguage();
  const host=useRef<HTMLDivElement>(null);
  const viewport=useRef<ReturnType<typeof openPelvicViewport>>(null);
  const [localSelection,setLocalSelection]=useState(DEFAULT_MOLD_SELECTION);
  const {family,size}=selection ?? localSelection;
  const setSelection=onSelectionChange ?? setLocalSelection;
  const [localScale,setLocalScale]=useState(1);
  const abdomenScale=controlledScale ?? localScale, setAbdomenScale=onAbdomenScaleChange ?? setLocalScale;
  const [scenario,setScenario]=useState<SimulationOptions['scenario']>(defaultScenario);
  const [response,setResponse]=useState<InsertionOptions['response']>('flexible');
  const [showAbdomen,setShowAbdomen]=useState(true);
  const [showOutline,setShowOutline]=useState(false);
  const [showEditor,setShowEditor]=useState(false);
  const [motionSegment,setMotionSegment]=useState<EditableSegment>('0524');
  const [tracks,setTracks]=useState(loadOrganTracks);
  const [xray,setXray]=useState(true);
  const [posture,setPosture]=useState<PelvicPosture>(initialPosture ?? DEFAULT_POSTURE);
  const [framing,setFraming]=useState<'auto'|'anatomy'|'overview'>('auto');
  const [speed,setSpeed]=useState(1);
  const [localStep,setLocalStep]=useState(0), [localPlaying,setLocalPlaying]=useState(false);
  const step=controlledStep ?? localStep, setStep=onStepChange ?? setLocalStep;
  const playing=controlledPlaying ?? localPlaying, setPlaying=onPlayingChange ?? setLocalPlaying;
  const [visible,setVisible]=useState(()=>typeof document==='undefined'||!document.hidden);
  const renderScale=useRef(1);
  const [loop,setLoop]=useState(true);
  const [region,setRegion]=useState<number|null>(null);
  const [inspectedSegment,setInspectedSegment]=useState<DistanceSegmentId|null>(null);
  const [showLengthPoint,setShowLengthPoint]=useState<boolean>();
  const [tourPlaying,setTourPlaying]=useState(false);
  const [viewError,setViewError]=useState<'unavailable'|'interrupted'>();
  const [viewAttempt,setViewAttempt]=useState(0);
  const sizes=molds[family]();
  const selectedMold=sizes.get(size)!;
  const route=useMemo(()=>buildRoute(reference),[reference]);
  const distanceRoute=useMemo(()=>buildDistanceRoute(reference,route),[reference,route]);
  const request=useMemo(()=>({mold:selectedMold,options:scenario==='length' ? {scenario,contactSettings} : {scenario,response,tracks}}),
    [selectedMold,scenario,response,tracks,contactSettings]);
  const { result, pending, error: calculationError, retry }=usePelvicSimulation(reference,request);
  const simulation=result?.simulation;
  const lengthOnly=result?.request.options.scenario==='length';
  const loopStart=simulation?.loopStart ?? 0;
  const mold=result?.request.mold;
  const lengthPoint=useMemo(()=>mold&&distanceRoute.locate(mold.length),[mold,distanceRoute]);
  const lengthPointVisible=Boolean(lengthPoint&&region===null&&(xray||!showAbdomen)&&
    (showLengthPoint??(lengthPoint.distance>ileocecalBoundary(route))));
  const moldBounds=useMemo(()=>mold?.rigid&&simulation ? moldFramingPoints(mold,simulation.frames) : undefined,
    [mold,simulation]);
  const longMold=(mold?.length ?? 0)>=LONG_MOLD_LENGTH;
  const closeUp=framing==='anatomy'||(framing==='auto'&&longMold);
  const ready=Boolean(result);
  const motionTrace=useMemo(()=>showEditor&&!lengthOnly ? simulation?.frames.map(value=>value.organCenters.get(motionSegment)!) : undefined,
    [showEditor,lengthOnly,simulation,motionSegment]);
  const frame=simulation?.frames[step];
  const stepRef=useRef(step);
  const drawFrame=useRef<(step: number) => void>(null);
  const stopPlayback=useCallback(()=>{
    setPlaying(false);setStep(stepRef.current);
  },[setPlaying,setStep]);

  useEffect(()=>{
    const change=()=>{setStep(stepRef.current);setVisible(!document.hidden);};
    document.addEventListener('visibilitychange',change);
    return ()=>document.removeEventListener('visibilitychange',change);
  },[]);

  useEffect(()=>{
    if(!host.current)return;
    let view:ReturnType<typeof openPelvicViewport>|undefined;
    try{
      view=openPelvicViewport(host.current,reference,route,()=>{
        stopPlayback();setTourPlaying(false);setViewError('interrupted');
      });
      viewport.current=view;
      return ()=>{viewport.current=null;view?.dispose();};
    }catch(error){
      view?.dispose();
      console.warn('Pelvic view unavailable',error);
      setViewError('unavailable');
    }
  },[reference,route,ready,viewAttempt,stopPlayback]);

  useEffect(()=>{
    if(!mold||!simulation)return;
    const { trailPoints }=simulation;
    drawFrame.current=index=>viewport.current?.update({mold,frame:simulation.frames[index],xray,closeUp,lengthOnly,language,
      showAbdomen,abdomenScale,showOutline,trailPoints,inspectedSegment,posture,moldBounds,
      lengthPoint:lengthPointVisible?lengthPoint:undefined,
      organTrace:motionTrace ? {points:motionTrace,current:index} : undefined,
      tourIds:region===null?undefined:SEGMENTS[region].ids});
    drawFrame.current(stepRef.current);
    return ()=>{drawFrame.current=null;};
  },[mold,simulation,xray,closeUp,lengthOnly,language,showAbdomen,abdomenScale,showOutline,motionTrace,region,viewAttempt,inspectedSegment,posture,moldBounds,
    lengthPoint,lengthPointVisible]);

  useEffect(()=>saveOrganTracks(tracks),[tracks]);

  useEffect(()=>{
    if(!tourPlaying||region===null)return;
    const timer=window.setTimeout(()=>{
      if(region===SEGMENTS.length-1)setTourPlaying(false);
      else setRegion(region+1);
    },1600/speed);
    return ()=>window.clearTimeout(timer);
  },[tourPlaying,region,speed]);

  useEffect(()=>{
    if(!playing||pending||!visible)return;
    const offset=stepRef.current,started=performance.now();
    const chooseScale=playbackRenderScale(renderScale.current);
    let lastReadout=started;
    let token=0;
    const tick=(now:number)=>{
      if(document.hidden)return;
      const next=playbackStep(offset,started,now,speed,loop,loopStart);
      const changed=next!==stepRef.current;
      renderScale.current=chooseScale(now);
      viewport.current?.setRenderScale(renderScale.current,!changed);
      if(changed){
        stepRef.current=next;
        drawFrame.current?.(next);
      }
      if(!loop&&next===STEPS){stopPlayback();return;}
      if(now-lastReadout>=READOUT_INTERVAL_MS){
        setStep(next);
        lastReadout=now;
      }
      token=requestAnimationFrame(tick);
    };
    token=requestAnimationFrame(tick);
    return ()=>{
      cancelAnimationFrame(token);
      viewport.current?.setRenderScale(1);
    };
  },[playing,pending,visible,speed,loop,loopStart,stopPlayback]);

  const seek=useCallback((value:number)=>{
    const next=Math.min(STEPS,Math.max(0,value));
    stepRef.current=next;
    stopPlayback();setTourPlaying(false);setRegion(null);
    if(region===null)drawFrame.current?.(next);
  },[stopPlayback,region]);
  const togglePlay=()=>{
    if(pending)return;
    if(playing){stopPlayback();return;}
    setRegion(null);setTourPlaying(false);
    if(stepRef.current===STEPS)seek(loop ? loopStart : 0);
    setPlaying(true);
  };
  const reset=()=>{
    seek(0);setSelection(DEFAULT_MOLD_SELECTION);setScenario(defaultScenario);setResponse('flexible');setShowAbdomen(true);setShowOutline(false);setAbdomenScale(1);
    onContactSettingsChange?.(DEFAULT_CONTACT_SETTINGS);
    setInspectedSegment(null);
    setShowLengthPoint(undefined);
    setXray(true);setFraming('auto');setPosture(initialPosture ?? DEFAULT_POSTURE);setSpeed(1);setLoop(true);
    viewport.current?.resetView();
  };
  const startFullCycle=useCallback(()=>{
    seek(0);setScenario(defaultScenario);setShowEditor(false);setPlaying(!viewError);setLoop(true);
    setXray(true);setInspectedSegment(null);setShowLengthPoint(undefined);setFraming('auto');
  },[seek,viewError]);
  const selectFamily=useCallback((value:MoldFamily)=>{
    startFullCycle();
    const nextSizes=molds[value]();
    setSelection({family:value,size:nextSizes.has(size)?size:nextSizes.has('M')?'M':nextSizes.keys().next().value!});
    setResponse(value==='textured'?'firm':'flexible');
  },[startFullCycle,molds,size,setSelection]);
  const selectSize=useCallback((value:MoldSize)=>{startFullCycle();setSelection({family,size:value});},[startFullCycle,setSelection,family]);

  if(!result||!simulation||!mold||!frame)return <div className="pelvic-placeholder">
    <p role={calculationError?'alert':'status'}>{t(calculationError?'模拟计算失败。':'正在计算模拟…')}</p>
    {calculationError && <Button type="button" variant="outline" onClick={retry}>{t('重试计算')}</Button>}
  </div>;

  const displayedScenario=result.request.options.scenario;
  const reciprocating=displayedScenario==='reciprocating';
  const exceedsRoute=mold.length>(lengthOnly?simulation.routeLength:simulation.modeledTravel);
  const restricted=exceedsRoute||simulation.bendLimited||simulation.junctionLimited;
  const depth=mm(frame.inside);
  const outside=mm(mold.length)-depth;
  const outsideText=outside===0&&frame.outside>0?'<1 mm':`${outside} mm`;
  const occupiedSegments=frame.segments.filter(segment=>segment.occupied>0.00005);
  const firstOccupied=occupiedSegments[0];
  const lastOccupied=occupiedSegments.at(-1);
  const occupiedRange=firstOccupied===lastOccupied ? t(firstOccupied?.organ??'体外') : `${t(firstOccupied!.organ)} → ${t(lastOccupied!.organ)}`;
  const tipId=frame.tipSegment?.id;
  const smallBowelStatus=lengthOnly&&(tipId===TERMINAL_ILEUM||tipId==='0513'||tipId==='0512')?'示意尖端位于小肠':
    frame.atIleocecalBoundary?'尖端抵达回盲瓣边界，通行未建模':
    frame.tipSegment?.id===ILEOCECAL_REGION?'尖端位于盲肠与回盲部，仍在大肠':'当前未进入小肠';
  const baseLocation=frame.fullyInside?`${t('入口内侧')}${firstOccupied?` · ${t(firstOccupied.organ)}`:''}`:
    t(frame.baseCrossesEntry||frame.outside===0?'跨入口':'体外');
  const progress=Math.round(step/STEPS*100);
  const { holdStart, withdrawStart }=simulation;
  const hold=simulation.frames[holdStart];
  const fullTarget=displayedScenario==='full'||lengthOnly;
  const limitedHold=fullTarget&&!hold.fullyInside&&step>=holdStart&&step<=withdrawStart;
  const delta=frame.advance-simulation.frames[Math.max(0,step-1)].advance;
  const fullHold=frame.fullyInside&&step>=holdStart&&step<=withdrawStart;
  const reciprocalPhase=fullHold?'全入停留':step<APPROACH_END?'接近入口':Math.abs(delta)<0.00005?'短暂停留':
    delta<0?'向外回移':frame.fullyInside?'完整进入':'向内移动';
  const fullPhase=lengthOnly?'全长停留':'全入停留';
  const phase=limitedHold?'到达模型限制':reciprocating ? reciprocalPhase :
    step===STEPS?'已退出':step>withdrawStart&&frame.inside===0?'回弹':step>withdrawStart?'退出':
    step>=holdStart?(frame.fullyInside?fullPhase:'保持'):frame.fullyInside?'完整进入':step<APPROACH_END?'接近入口':'推进';
  const recoilFrame=reciprocating ? -1 : simulation.frames.findIndex((value,index)=>index>withdrawStart&&value.inside===0);
  const chapters=[['起点',0],['入口',APPROACH_END],
    ...(reciprocating ? [['浅位',loopStart],['部分进入',RECIPROCATION_PARTIAL_PEAK]] as const : []),
    ['肛管',simulation.frames.findIndex(value=>value.tipSegment?.id==='anal'&&value.inside>=0.012)],
    ...SEGMENTS.slice(1).map(segment=>[segment.label,simulation.frames.findIndex(value=>value.tipSegment?.id===segment.id)] as const),
    [hold.fullyInside?fullPhase:'最深',holdStart],
    ...(reciprocating ? [] :
      [['退出中',Math.round((withdrawStart+recoilFrame)/2)],['回弹',recoilFrame],['已退出',STEPS]] as const)] as const;
  const modeText=lengthOnly&&mold.rigid?'刚体款保持直线和原尺寸，两个模式使用同一走向、接触及腹壁响应。':lengthOnly&&exceedsRoute?'道具全长超过图谱可测路径。':
    exceedsRoute?'道具长于回盲瓣前的模拟路径，超出的部分留在体外。':
    simulation.junctionLimited?'推进范围止于回盲瓣边界。':
    mold.rigid&&simulation.bendLimited?'透明款保持原形，达到模型几何约束时停止。':
    reciprocating&&simulation.bendLimited?'在浅位与最深位置之间往复，深位受模型弯曲约束。':
    fullTarget&&!hold.fullyInside?'本场景推进至模型上限，底座仍有部分留在入口外。':
      scenarios.find(value=>value.id===displayedScenario)!.note;
  const shape=contactShapeMetrics(mold,frame.pose,frame.advance);
  const selectScenario=(value:SimulationOptions['scenario'])=>{
    if(value!==scenario) {
      seek(0);
      if(value==='length') {
        setShowEditor(false);
        setPlaying(!viewError);
      }
    }
    setScenario(value);
  };
  const inspectSegment=(id:DistanceSegmentId)=>{
    setInspectedSegment(current=>current===id?null:id);
    setRegion(null);setTourPlaying(false);setXray(true);
  };
  const setMotionKey=(offset?:Vec)=>{
    seek(step);
    setTracks(previous=>{
      const keys=(previous[motionSegment] ?? []).filter(value=>value.frame!==step);
      if (offset) keys.push({frame:step,offset});
      return {...previous,[motionSegment]:keys.sort((a,b)=>a.frame-b.frame)};
    });
  };

  return <div className="pelvic-grid pelvic-grid-single">
    <div className="pelvic-main">
      <section className="pelvic-scenario" aria-label={t('路径场景')}>
        <div className="pelvic-chapters" role="group" aria-label={t('选择路径场景')}>
          {scenarios.map(({id,label})=><button key={id} type="button" aria-pressed={scenario===id}
            onClick={()=>selectScenario(id)}>{t(label)}</button>)}
        </div>
        <p role={calculationError?'alert':pending?'status':undefined}>
          {t(calculationError?'模拟更新失败。':pending?'正在更新模拟…':modeText)}
          {calculationError && <> <Button type="button" variant="ghost" onClick={retry}>{t('重试计算')}</Button></>}
        </p>
        <div className="pelvic-chapters pelvic-posture-choices" role="group" aria-label={t('体位视角')}>
          <button type="button" aria-pressed={posture==='kneeling'} onClick={()=>setPosture('kneeling')}>{t('俯身侧位')}</button>
          <button type="button" aria-pressed={posture==='upright'} onClick={()=>setPosture('upright')}>{t('立位斜视')}</button>
        </div>
      </section>
      <div className="pelvic-stage" data-snap>
        <div className="pelvic-canvas" ref={host}/>
        <PelvicSegmentOverlay frame={frame} selected={inspectedSegment} onSelect={inspectSegment}/>
        {viewError && <div className="pelvic-view-error">
          <p role="status">{t('3D 视图已中断，动画已暂停。')}</p>
          <Button type="button" variant="outline" onClick={()=>{setViewError(undefined);setViewAttempt(n=>n+1);}}>{t('恢复 3D 视图')}</Button>
        </div>}
        <div className="pelvic-view-controls">
          <button type="button" aria-pressed={xray} title={t('关闭透视可单独查看腹壁外观')} onClick={()=>setXray(value=>!value)}>{t('透视组织')}</button>
          <button type="button" aria-pressed={longMold?!closeUp:closeUp}
            title={longMold?t('切换整件道具全景和腹部近景'):undefined}
            onClick={()=>setFraming(closeUp?'overview':'anatomy')}>{t(longMold?'道具全景':'盆腔近景')}</button>
          <button type="button" aria-pressed={showAbdomen} onClick={()=>setShowAbdomen(value=>!value)}>{t('腹壁表面')}</button>
          <button type="button" aria-pressed={showOutline} title={t('显示帮助辨认体位的外轮廓')} onClick={()=>setShowOutline(value=>!value)}>{t('体位轮廓')}</button>
          <button type="button" aria-pressed={region!==null} onClick={()=>{stopPlayback();setRegion(region===null?0:null);setTourPlaying(false);}}>{t('定位')}</button>
        </div>
        <div className="pelvic-view-key" hidden={region!==null}>
           {lengthOnly && <span>{t('原尺寸道具走行')}</span>}
           {lengthOnly && !mold.rigid && <span>{t('柔性弯曲为路径贴合示意，角度不是人体实测。')}</span>}
          {xray && !reciprocating && !lengthOnly && <span className="pelvic-key-trail"><i/>{t('尖端轨迹')}</span>}
          {xray && showEditor && !lengthOnly && <span className="pelvic-key-organ"><i/>{t('所选肠段轨迹')}</span>}
          {(xray || !showAbdomen) && <span className="pelvic-key-entry"><i/>{t('入口截面')}</span>}
          {showAbdomen && <span className="pelvic-key-rest"><i/>{t('腹壁原轮廓')}</span>}
          {showAbdomen && <span className="pelvic-key-live"><i/>{t('腹壁隆起')} ×{abdomenScale} · {t(abdomenScale===1?'原比例':'示意放大')}</span>}
          {showOutline && <span className="pelvic-key-posture"><i/>{t(posture==='kneeling'?'体位轮廓':'体表轮廓')}</span>}
        </div>
      </div>
      <section className="pelvic-timeline" aria-label={t('推进时间轴')} data-snap>
        <div className="pelvic-transport">
          <Button type="button" className="pelvic-play" disabled={!!viewError||pending} onClick={togglePlay}>{playing?<Pause/>:<Play/>}{t(playing?'暂停':step===STEPS?'重播':'播放')}</Button>
          <Button type="button" variant="ghost" onClick={reset} aria-label={t('复位')}><RotateCcw/></Button>
          <Button type="button" variant="ghost" className="pelvic-loop" aria-pressed={loop} aria-label={t('循环播放')} title={t(loop?'循环播放：开':'循环播放：关')} onClick={()=>setLoop(value=>!value)}><Repeat/></Button>
          <div className="pelvic-progress"><label htmlFor="pelvic-progress">{t('动画进度')}</label><output>{progress}%</output></div>
        </div>
        <input id="pelvic-progress" type="range" min={0} max={STEPS} value={step} onChange={event=>seek(event.target.valueAsNumber)} aria-valuetext={`${progress}% · ${t(phase)}`}/>
        <p className="pelvic-mobile-depth">{t('已进入')} <strong>{depth} / {mm(mold.length)} mm</strong> · {t('体外')} <strong>{outsideText}</strong></p>
        <div className="pelvic-chapters" aria-label={t('跳转到阶段')}>
          {chapters.filter(([,frameNumber])=>frameNumber>=0).map(([text,frameNumber])=><button key={text} type="button" onClick={()=>{
            seek(frameNumber);
            if (!longMold && frameNumber===holdStart && hold.fullyInside) setFraming('anatomy');
            if (!longMold && (frameNumber===0 || frameNumber===STEPS)) setFraming('auto');
          }} aria-pressed={step===frameNumber}>{t(text)}</button>)}
        </div>
      </section>
      {shape.sectionFold && <p className="contact-loading-note" data-geometric-fold>{t('当前局部弯曲半径小于道具截面半径，形状仅可用于路径定位，不能解释为可实现的材料形变。')}</p>}
      <ContactMedicalEvidence/>
      {!lengthOnly && <details className="pelvic-movement pelvic-motion-panel" onToggle={event=>{
        const open=event.currentTarget.open;
        setShowEditor(open);
        if (open) { stopPlayback();setTourPlaying(false);setRegion(null);setXray(true); }
      }}>
        <summary>{t('器官轨迹')}</summary>
        {showEditor && <PelvicMotionEditor segment={motionSegment} onSegment={setMotionSegment} frame={step} loopStart={loopStart}
          keys={tracks[motionSegment] ?? []} applied={frame.organOffsets.get(motionSegment)!} motionFraction={frame.motionFraction} onSeek={seek}
          onSave={setMotionKey} onRemove={()=>setMotionKey()}/>}
      </details>}
      <section className="pelvic-movement bowel-tour" aria-label={t('肠段定位')}>
        <div className="tour-heading"><h2>{t('肠段定位')}</h2><button type="button" disabled={!!viewError} onClick={()=>{
          stopPlayback();
          if(!tourPlaying&&(region===null||region===SEGMENTS.length-1))setRegion(0);
          setTourPlaying(!tourPlaying);
        }}>{t(tourPlaying?'暂停定位':'播放肠段定位')}</button></div>
        <div className="pelvic-chapters">{SEGMENTS.map((segment,index)=><button type="button" key={segment.id} aria-pressed={region===index}
          onClick={()=>{stopPlayback();setTourPlaying(false);setRegion(region===index?null:index);}}>{t(segment.label)}</button>)}</div>
        <p>{t(region===null?'肛管接直肠和结肠。回肠末端通过回盲瓣接盲肠。选择肠段查看位置。':SEGMENTS[region].note)}</p>
      </section>
    </div>
    <aside className="pelvic-inspector" aria-label={t('参数与读数')}>
      <div className="pelvic-inspector-section">
        <h2>{t('道具参数')}</h2>
        <PelvicMoldControls family={family} size={size} mold={selectedMold} sizes={sizes} onFamily={selectFamily}
          onSize={selectSize}/>
        {!selectedMold.rigid && scenario!=='length' && <>
          <label className="pelvic-target-label" htmlFor="bend-response">{t('弯曲响应')}</label>
          <select id="bend-response" value={response} onChange={event=>{stopPlayback();setResponse(event.target.value as InsertionOptions['response']);}}>
            <option value="flexible">{t('较柔顺')}</option><option value="firm">{t('偏硬 · 延迟弯曲')}</option>
          </select>
        </>}
        <label className="pelvic-target-label" htmlFor="study-speed">{t('播放速度')}</label>
        <select id="study-speed" value={speed} onChange={event=>setSpeed(Number(event.target.value))}>
          {[0.5,1,1.5,2].map(value=><option key={value} value={value}>{value}×</option>)}
        </select>
        <label className="pelvic-target-label" htmlFor="length-abdomen-scale">{t('腹壁显示比例')}</label>
        <select id="length-abdomen-scale" value={abdomenScale} onChange={event=>setAbdomenScale(Number(event.target.value))}>
          <option value={1}>{t('原比例 · 1×')}</option><option value={5}>{t('放大观察 · 5×')}</option>
        </select>
      </div>
      <div className="pelvic-inspector-section" data-snap>
        <h2>{t('当前帧读数')}</h2>
        <dl className="pelvic-status">
          <div><dt>{t('体内轴线最大转向 · 显示值')}</dt><dd data-bend-angle>{shape.turnDegrees.toFixed(1)}°</dd></div>
          <div><dt>{t('局部最小弯曲半径 · 显示值')}</dt><dd data-bend-radius>{Number.isFinite(shape.minimumRadius)?`${(shape.minimumRadius*1000).toFixed(1)} mm`:'—'}</dd></div>
          <div><dt>{t(lengthOnly?'走行长度 / 全长':'已进入 / 全长')}</dt><dd><span data-inside>{depth}</span> / <span data-total>{mm(mold.length)} mm</span></dd></div>
          <div><dt>{t('体外轴向长度')}</dt><dd data-outside>{outsideText}</dd></div>
          <div><dt>{t(lengthOnly?'示意尖端位置':'模拟尖端位置')}</dt><dd data-tip>{t(frame.tipSegment?.organ ?? '体外')}</dd></div>
          <div><dt>{t('底座位置')}</dt><dd data-base>{baseLocation}</dd></div>
          <div className="pelvic-wide pelvic-length-location"><dt>{t('沿图谱量到道具全长')}</dt>
            <dd data-length-location>{lengthPoint ? `${mm(lengthPoint.distance)} mm · ${t(lengthPoint.segment.organ)} (${t('估算')})` :
              `${mm(mold.length)} mm · ${t('超出可定位路径')}`}</dd>
            {lengthPoint && <button type="button" aria-pressed={lengthPointVisible} onClick={()=>{
              setShowLengthPoint(!lengthPointVisible);
              if(!lengthPointVisible){setRegion(null);setTourPlaying(false);setXray(true);}
            }}>{t('图中标记')}</button>}
          </div>
          <div className="pelvic-wide"><dt>{t(lengthOnly?'走行结果':'全入判定')}</dt><dd data-full-entry>{t(frame.fullyInside?
            (lengthOnly?'已走完道具全长':'当前已全入'):hold.fullyInside?'底座尚未完全越过入口':'本场景未达到全入')}</dd></div>
          <div className="pelvic-wide"><dt>{t('占据范围')}</dt><dd data-occupied-range>{occupiedRange}</dd></div>
          <div className="pelvic-wide"><dt>{t('小肠状态')}</dt><dd data-small-bowel>{t(smallBowelStatus)}</dd></div>
          {!lengthOnly && !mold.rigid && <div><dt>{t('弯曲滞后位移')}</dt><dd data-bend>{displacement(frame.bendOffset)} mm</dd></div>}
          <div><dt>{t('当前阶段')}</dt><dd data-phase>{t(phase)}</dd></div>
          {restricted && <div><dt>{t(lengthOnly?'可测图谱路径':'回盲瓣前路径')}</dt>
            <dd data-route-length>{mm(lengthOnly?simulation.routeLength:simulation.modeledTravel)} mm</dd></div>}
          {restricted && <div><dt>{t('尖端最远路径')}</dt><dd data-max-advance>{mm(simulation.maxAdvance)} mm</dd></div>}
          <div><dt>{t('腹壁隆起位置')}</dt><dd data-bulge-region>{t(abdomenRegion(frame.abdomenPeak))}</dd></div>
          {!lengthOnly && <div className="pelvic-wide"><dt>{t(mold.rigid?'入口处道具截面直径':'入口处道具截面（自由 → 受压）')}</dt>
            <dd data-entry-width>{frame.entryWidth ? (mold.rigid ? `${mm(frame.entryWidth[0])} mm` :
              `${mm(frame.entryWidth[0])} → ${mm(frame.entryWidth[1])} mm`) : '—'}</dd></div>}
        </dl>
        <p className="pelvic-hint">{t(lengthOnly?'原尺寸道具推动局部肠壁外扩，退出后回弹。材料与组织响应尚未实测校准。':
          '回盲瓣连接盲肠和小肠末端。图谱显示连接位置，当前模拟无法判断这件道具能否通过。')}</p>
        {simulation.bendLimited && <p className="pelvic-hint">{t(mold.rigid?'本场景止于刚体与肠道走行的几何约束。':'本场景止于模型的弯曲约束。')}</p>}
        {!restricted && displayedScenario==='reference' && <p className="pelvic-hint">{t('参考路径保留体外底座余量。')}</p>}
      </div>
      <details className="pelvic-inspector-section">
        <summary>{t('参考结构')}</summary>
        <ul className="pelvic-legend">{ORGANS.map(organ=><li key={organ.id}><span style={{background:organ.color}}/>{t(organ.label)}</li>)}</ul>
        <p className="pelvic-hint">{t('腹壁位移由邻近肠段的外扩和向前移动估算，随挤压和释放逐渐变化。')}</p>
      </details>
    </aside>
  </div>;
}
