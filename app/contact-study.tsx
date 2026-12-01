import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, Repeat, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { loadContactAnatomy } from './contact-anatomy.ts';
import { ContactReadouts } from './contact-readouts.tsx';
import { CONTACT_STEPS } from './contact-mechanics.ts';
import { DEFAULT_CONTACT_LOADING, DEFAULT_CONTACT_SETTINGS, type ContactAnatomy, type ContactFraming, type ContactLoading, type ContactModule, type ContactSettings } from './contact-types.ts';
import { openContactViewport } from './contact-viewport.ts';
import { useContactSimulation } from './use-contact-simulation.ts';
import { StudyLanguageControl, usePelvicLanguage } from './pelvic-language.tsx';
import { createMoldCatalog, DEFAULT_MOLD_SELECTION, type MoldCatalog, type MoldFamily, type MoldSelection } from './pelvic-mold-catalog.ts';
import { parseMolds, type MoldSize } from './pelvic-mold.ts';
import { PelvicMoldControls } from './pelvic-mold-controls.tsx';
import { playbackRenderScale, playbackStep } from './pelvic-playback.ts';
import { contactShapeMetrics } from './contact-shape-metrics.ts';
import { ContactMedicalEvidence } from './contact-medical-evidence.tsx';
import { publicUrl } from './public-url.ts';
import './contact-study.css';

const LengthStudy = lazy(() => import('./pelvic-study.tsx').then(module => ({ default: module.PelvicStudy })));
type Assets = { anatomy: ContactAnatomy; molds: MoldCatalog };
type SharedControls = { selection: MoldSelection; onSelectionChange: (value: MoldSelection) => void;
  settings: ContactSettings; onSettingsChange: (value: ContactSettings) => void; abdomenScale: number; onAbdomenScaleChange: (value: number) => void;
  step: number; onStepChange: (value: number) => void; playing: boolean; onPlayingChange: (value: boolean) => void };
export default function ContactStudy({ module }: { module: ContactModule }) {
  const { t } = usePelvicLanguage();
  const [mode, setMode] = useState<'contact' | 'length'>('contact');
  const [selection, setSelection] = useState(DEFAULT_MOLD_SELECTION), [settings, setSettings] = useState(DEFAULT_CONTACT_SETTINGS);
  const [abdomenScale, setAbdomenScale] = useState(1);
  const [step, setStep] = useState(0), [playing, setPlaying] = useState(false);
  const selectMold = useCallback((next: MoldSelection) => {
    if (next.family !== selection.family) setSettings(previous => ({ ...previous, rodYoung: next.family === 'textured' ? 1000000 : 300000 }));
    setSelection(next);
  }, [selection.family]);
  const [assets, setAssets] = useState<Assets>(), [error, setError] = useState(false), [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const abort = new AbortController(); setError(false);
    Promise.all([loadContactAnatomy(module, abort.signal), fetch(publicUrl('/models/pelvic-molds.glb'), { signal: abort.signal }).then(async response => {
      if (!response.ok) throw new Error(`Prop HTTP ${response.status}`);
      return createMoldCatalog(await parseMolds(await response.arrayBuffer()));
    })]).then(([anatomy, molds]) => { if (!abort.signal.aborted) setAssets({ anatomy, molds }); }).catch(cause => {
      if (!abort.signal.aborted) { console.warn('Contact study unavailable', cause); setError(true); }
    });
    return () => abort.abort();
  }, [module, attempt]);
  return <div className="contact-study-shell">
    {module === 'bowel' && <div className="contact-modebar" role="group" aria-label={t('计算模式')}>
      <button type="button" aria-pressed={mode === 'contact'} onClick={() => setMode('contact')}>{t('接触力学')}</button>
      <button type="button" aria-pressed={mode === 'length'} onClick={() => setMode('length')}>{t('全长走行示意')}</button>
    </div>}
    <div className="contact-study-body">
      {mode === 'length' ? <Suspense fallback={<div className="pelvic-placeholder">{t('正在加载学习模块…')}</div>}><LengthStudy selection={selection} onSelectionChange={selectMold} initialPosture="upright"
        contactSettings={settings} onContactSettingsChange={setSettings} abdomenScale={abdomenScale} onAbdomenScaleChange={setAbdomenScale}
        step={step} onStepChange={setStep} playing={playing} onPlayingChange={setPlaying}/></Suspense> :
        assets ? <ContactSimulation {...assets} selection={selection} onSelectionChange={selectMold} settings={settings} onSettingsChange={setSettings}
          abdomenScale={abdomenScale} onAbdomenScaleChange={setAbdomenScale} step={step} onStepChange={setStep}
          playing={playing} onPlayingChange={setPlaying}/> : <section className="pelvic-study pelvic-placeholder" role={error ? 'alert' : 'status'}>
          <p>{t(error ? '器官模型加载失败，请重试。' : '正在加载解剖图谱和道具模型…')}</p>
          {error && <Button variant="outline" onClick={() => setAttempt(value => value + 1)}>{t('重试')}</Button>}
        </section>}
    </div>
  </div>;
}

function ContactSimulation({ anatomy, molds, selection, onSelectionChange, settings, onSettingsChange: setSettings,
  abdomenScale, onAbdomenScaleChange: setAbdomenScale, step, onStepChange: setStep, playing, onPlayingChange: setPlaying }: Assets & SharedControls) {
  const { language, t } = usePelvicLanguage();
  const host = useRef<HTMLDivElement>(null), viewport = useRef<ReturnType<typeof openContactViewport>>(null);
  const { family, size } = selection;
  const [loading, setLoading] = useState<ContactLoading>(DEFAULT_CONTACT_LOADING);
  const stepRef = useRef(step);
  const [speed, setSpeed] = useState(1), [loop, setLoop] = useState(true);
  const [visible, setVisible] = useState(() => !document.hidden);
  const [xray, setXray] = useState(true), [context, setContext] = useState(true), [cutaway, setCutaway] = useState(false);
  const [framing, setFraming] = useState<ContactFraming>('anatomy'), [path, setPath] = useState(true);
  const [showAbdomen, setShowAbdomen] = useState(true), [scaleGuide, setScaleGuide] = useState(false);
  const [selected, setSelected] = useState<string | null>(null), [viewError, setViewError] = useState(false), [viewAttempt, setViewAttempt] = useState(0);
  const drawFrame = useRef<(index: number, playback?: boolean) => void>(null), scale = useRef(1);
  const sizes = molds[family](), selectedMold = sizes.get(size)!;
  const job = useMemo(() => ({ mold: selectedMold, settings, loading }), [selectedMold, settings, loading]);
  const defaultSettings = useMemo(() => Object.entries(DEFAULT_CONTACT_SETTINGS)
    .every(([key, value]) => settings[key as keyof ContactSettings] === (key === 'rodYoung' && family === 'textured' ? 1000000 : value)), [settings, family]);
  const precomputed = anatomy.pelvic && !anatomy.pelvic.illustration && defaultSettings && loading === 'prescribed' ? `${family}-${size}` : undefined;
  const { result, pending, preparing, progress: calculationProgress, error, failureReason, retry } = useContactSimulation(anatomy, job, precomputed);
  const timeline = result?.timeline, availableStep = Math.max(0, (timeline?.frames.length ?? 1) - 1);
  const frame = timeline?.frames[Math.min(step, availableStep)], mold = result?.job.mold ?? selectedMold;
  const stop = useCallback(() => { setPlaying(false); setStep(stepRef.current); }, [setPlaying, setStep]);
  useEffect(() => { if (error) stop(); }, [error, stop]);
  useEffect(() => {
    const change = () => { setStep(stepRef.current); setVisible(!document.hidden); };
    document.addEventListener('visibilitychange', change); return () => document.removeEventListener('visibilitychange', change);
  }, []);
  useEffect(() => {
    try {
      viewport.current = openContactViewport(host.current!, anatomy, () => { stop(); setViewError(true); });
    } catch (cause) { console.warn('Contact view unavailable', cause); setViewError(true); }
    return () => { viewport.current?.dispose(); viewport.current = null; };
  }, [anatomy, viewAttempt, stop]);
  useEffect(() => {
    if (!timeline || !result) return;
    const keyStride = 4;
    drawFrame.current = (index, playback = false) => {
      const clamped = Math.min(index, availableStep);
      let prevKeyFrame, nextKeyFrame, keyBlend;
      if (playback && anatomy.pelvic?.illustration && clamped !== timeline.peakFrame && availableStep >= keyStride) {
        const k0 = Math.floor(clamped / keyStride) * keyStride;
        const k1 = Math.min(availableStep, k0 + keyStride);
        if (clamped > k0 && k1 > k0) {
          prevKeyFrame = timeline.frames[k0];
          nextKeyFrame = timeline.frames[k1];
          keyBlend = (clamped - k0) / (k1 - k0);
        }
      }
      viewport.current?.update({ frame: timeline.frames[clamped], prevKeyFrame, nextKeyFrame, keyBlend, mold: result.job.mold, entryAngle: result.job.settings.angle, xray, context, cutaway, framing, path, showAbdomen, abdomenScale, scaleGuide, maxAdvance: timeline.maxAdvance, selected, language });
    };
    drawFrame.current(stepRef.current, false);
    return () => { drawFrame.current = null; };
  }, [anatomy, availableStep, timeline, result, xray, context, cutaway, framing, path, showAbdomen, abdomenScale, scaleGuide, selected, language, viewAttempt]);
  useEffect(() => {
    if (!playing || pending || error || !visible || viewError) return;
    const offset = stepRef.current, started = performance.now(), chooseScale = playbackRenderScale(scale.current);
    let token = 0, lastReadout = started;
    const tick = (now: number) => {
      if (document.hidden) return;
      const next = Math.min(availableStep, playbackStep(offset, started, now, speed, loop));
      const changed = next !== stepRef.current;
      scale.current = chooseScale(now); viewport.current?.setRenderScale(scale.current, !changed);
      if (changed) { stepRef.current = next; drawFrame.current?.(next, true); }
      if (preparing && next === availableStep) { setStep(next); return; }
      if (!loop && next === CONTACT_STEPS) { stop(); return; }
      if (now - lastReadout >= 125) { setStep(next); lastReadout = now; }
      token = requestAnimationFrame(tick);
    };
    token = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(token); viewport.current?.setRenderScale(1); };
  }, [playing, pending, preparing, availableStep, visible, speed, loop, error, viewError, stop]);
  const seek = useCallback((next: number) => {
    stepRef.current = Math.min(next, availableStep); stop(); drawFrame.current?.(stepRef.current);
  }, [availableStep, stop]);
  const chooseFamily = useCallback((next: MoldFamily) => {
    seek(0); const nextSizes = molds[next]();
    onSelectionChange({ family: next, size: nextSizes.has(size) ? size : nextSizes.has('M') ? 'M' : nextSizes.keys().next().value! });
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) setPlaying(true);
  }, [molds, size, seek, onSelectionChange]);
  const chooseSize = useCallback((next: MoldSize) => { seek(0); onSelectionChange({ family, size: next });
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) setPlaying(true);
  }, [seek, family, onSelectionChange]);
  const updateSetting = (key: keyof typeof settings, value: number) => { seek(0); setSettings({ ...settings, [key]: value }); };
  const rows = useMemo(() => frame ? viewport.current?.measure(frame) ?? [] : [], [frame, viewAttempt]);
  const maximumPressure = frame?.field.reduce((maximum, value, index) => index % 4 === 3 ? Math.max(maximum, value) : maximum, 0) ?? 0;
  const abdominalDisplacementPeak = frame?.abdomen.reduce((maximum, value) => Math.max(maximum, Math.abs(value)), 0) ?? 0;
  const tipLabel = anatomy.parts.find(part => part.id === frame?.tipOrgan)?.label ?? (frame?.tipOrgan === 'fornix' ? '阴道穹窿' : frame?.tipOrgan === 'anal' ? '肛管（估计）' : '体外');
  const shape = frame && contactShapeMetrics(mold, frame.pose, frame.advance);
  const dominantLabel = anatomy.parts.find(part => part.id === frame?.dominantOrgan)?.label ?? (frame?.dominantOrgan === 'anal' ? '肛管（估计）' : '体外');
  const organContactSummary = frame?.organContacts?.length ?
    frame.organContacts.map(contact => `${t(anatomy.parts.find(part => part.id === contact.id)?.label ?? contact.id)} ${contact.active} · ${contact.force.toFixed(2)} N`).join(' · ') : undefined;
  const prescribed = (result?.job.loading ?? loading) === 'prescribed';
  const materialExtrapolated = prescribed && (frame?.exceeded === 'strain' || frame?.exceeded === 'both');
  const smallBowelIllustration = prescribed && anatomy.illustrationFrom !== undefined && (frame?.advance ?? 0) > anatomy.illustrationFrom;
  const extrapolated = materialExtrapolated || smallBowelIllustration;
  const tipInSmallBowel = ['0514', '0513', '0512'].includes(frame?.tipOrgan ?? '');
  const contactState = frame?.blocked ? frame.limit === 'solver' ? '接触约束尚未收敛，暂停推进' : frame.limit === 'strain' ? '达到模型形变上限' : frame.limit === 'boundary' ?
    anatomy.pelvic?.illustration ? '抵达封闭穹窿 · 余段体外受阻' : anatomy.pelvic ? '达到模型骨性间隙限制' : anatomy.module === 'uterus' ? '抵达封闭宫底边界' : prescribed ? '抵达小肠参考路径末端' : '抵达回盲瓣路径边界' : '驱动力与阻力平衡' :
    smallBowelIllustration ? '小肠走行 · 路径示意' : prescribed ? materialExtrapolated ? '超过材料假设范围 · 继续演示' : frame?.exceeded === 'force' ? '超过参考力 · 按位移推进' : '按位移推进' : '未触发模型约束';
  const reset = () => { seek(0); setSettings(DEFAULT_CONTACT_SETTINGS); onSelectionChange(DEFAULT_MOLD_SELECTION); setSpeed(1); setLoop(true);
    setLoading(DEFAULT_CONTACT_LOADING); setXray(true); setContext(true); setCutaway(false); setFraming('anatomy'); setPath(true); setShowAbdomen(true); setScaleGuide(false); setAbdomenScale(1); setSelected(null); viewport.current?.resetView(); };
  const progress = Math.round(step / CONTACT_STEPS * 100);
  const materials = useMemo(() => [...new Set(anatomy.stations.map(station => station.organ))].map(id => {
    const stations = anatomy.stations.filter(station => station.organ === id);
    return { id, label: anatomy.parts.find(part => part.id === id)?.label ?? '肛管（估计）',
      minimum: Math.min(...stations.map(station => station.radius)), maximum: Math.max(...stations.map(station => station.radius)), station: stations[0] };
  }), [anatomy]);

  return <section className="pelvic-study organ-study contact-study" lang={language} data-contact-module={anatomy.module} data-contact-loading={result?.job.loading} data-solved-drive={result?.job.settings.drive} data-solved-angle={result?.job.settings.angle} data-contact-ready-frames={pending ? 0 : timeline?.frames.length ?? 0}>
    <div className="pelvic-shell">
      <header className="pelvic-header">
        <div className="pelvic-heading-row"><h1>{t(anatomy.module === 'uterus' ? '阴道、宫颈与子宫接触示意' : '肠道道具接触模拟')}</h1><StudyLanguageControl/></div>
        <span className="pelvic-tag">{t(anatomy.pelvic?.illustration ? '机制示意 · 未经临床审核' : anatomy.pelvic ? '分区接触原型 · 效果待验收' : '内部原型 · 未经临床审核')}</span>
        <p>{t(anatomy.pelvic?.illustration ? '高精解剖示意模型 + 降阶连续形变，支持全规格实时展示腔壁扩张、穹窿延展、宫颈与子宫上抬后仰及超限风险热区。' : anatomy.pelvic ? '原尺寸道具与可变形阴道壁共同求解接触；宫颈和宫腔用于解剖定位。' : '默认按位移持续推进，计算所需反力、组织形变与回弹；可切换受力限位。')}</p>
      </header>
      <div className="organ-grid">
        <div className="organ-main">
          <div className="organ-toolbar" role="group" aria-label={t('观察方式')}>
            {([['oblique', '斜视'], ['front', '正面'], ['side', '侧面']] as const).map(([view, label]) =>
              <button type="button" key={view} onClick={() => viewport.current?.view(view)}>{t(label)}</button>)}
            <span/>
            <button type="button" aria-pressed={xray} onClick={() => setXray(value => !value)}>{t('透视组织')}</button>
            <button type="button" aria-pressed={cutaway} onClick={() => setCutaway(value => !value)}>{t('剖面')}</button>
            <button type="button" aria-pressed={path} onClick={() => setPath(value => !value)}>{t('路径')}</button>
            {anatomy.pelvic?.illustration && <button type="button" aria-pressed={scaleGuide} onClick={() => setScaleGuide(value => !value)}>{t('尺度对照')}</button>}
            {anatomy.abdomen && <button type="button" aria-pressed={showAbdomen} onClick={() => setShowAbdomen(value => !value)}>{t('腹壁表面')}</button>}
            <button type="button" aria-pressed={framing === 'contact'} onClick={() => setFraming(value => value === 'contact' ? 'anatomy' : 'contact')}>{t('接触近景')}</button>
            <button type="button" aria-pressed={framing === 'prop'} onClick={() => setFraming(value => value === 'prop' ? 'anatomy' : 'prop')}>{t('道具全景')}</button>
          </div>
          <div className="organ-stage contact-stage">
            <div className="organ-canvas" ref={host}/>
            {(pending || error || viewError) && <div className="contact-status" role={error || viewError ? 'alert' : 'status'}>
               <p>{t(viewError ? '3D 视图已中断，动画已暂停。' : error ? '模拟计算失败。' : '正在准备动画…')}{!error && !viewError && ` ${Math.round(calculationProgress * 100)}%`}</p>
               {error && failureReason && <small>{t(failureReason === 'nonconvergence' ? '接触求解未收敛，已停止本次模拟。' : '接触计算超过时间预算，已停止本次模拟。')}</small>}
               {!error && !viewError && <><progress aria-label={t('计算进度')} value={calculationProgress} max={1}/>
                  <small>{t('已完成部分可播放，后续内容准备中。')}</small></>}
              {(error || viewError) && <Button variant="outline" onClick={() => { if (viewError) { setViewError(false); setViewAttempt(value => value + 1); } else retry(); }}>{t('重试')}</Button>}
            </div>}
             <div className="organ-live" data-snap><span>{t('当前阶段')}</span><strong data-contact-phase>{t(anatomy.pelvic && frame?.blocked ? contactState : frame?.phase ?? '静息')}</strong>
              <small>{t(extrapolated ? '反力 · 外推' : '模型反力')} <b data-contact-force>{(frame?.force ?? 0).toFixed(2)} N</b></small>
               <small>{t('已进入')} <span><b data-contact-depth>{((frame?.inside ?? 0) * 1000).toFixed(1)} mm</b>{anatomy.pelvic?.illustration ? ` / ${(mold.length * 1000).toFixed(0)} mm (${Math.round(((frame?.inside ?? 0) / Math.max(1e-6, mold.length)) * 100)}%)` : ''}</span></small>
               {anatomy.pelvic?.illustration && <small>{t('体外余段')} <b data-contact-outside>{((frame?.outside ?? mold.length) * 1000).toFixed(1)} mm</b></small>}
               <small>{t('主要阻力位置')} <b>{t(dominantLabel)}</b></small></div>
              <div className="organ-stage-caption"><span>{t(path ? '虚线：参考通道 · 蓝线：道具轴线 · 橙圈：接触截面' : anatomy.pelvic ? '壁面与道具按原比例显示；组织位移来自接触求解。' : '颜色表示位移，数值来自当前接触场。')}</span>
               {anatomy.pelvic && path && <span>{t('青线：阴道—穹窿 · 金色虚线：宫颈—宫腔，仅作解剖参考')}</span>}
               {!anatomy.pelvic && !mold.rigid && <span>{t('柔性弯曲为路径贴合示意，角度不是人体实测。')}</span>}
              {anatomy.abdomen && showAbdomen && <span>{t('腹壁隆起')} ×{abdomenScale} · {t(abdomenScale === 1 ? '原比例' : '示意放大')}{anatomy.pelvic ? ` · ${t('颜色：腹壁模型位移 · 自动色标')}` : ''}</span>}</div>
          </div>
          <p className="contact-loading-note" data-extrapolated={extrapolated}>
             {t(anatomy.pelvic ? prescribed ? '位移控制：逐步请求推进；接触和组织共同响应，未收敛的试算回滚，材料界限单独标示。' : '受力控制：除接触和应变限制外，还限制估计推进反力。' : prescribed ? '推进演示：反力不锁住进度；超出材料假设范围的形变为外推示意，解剖终点仍保留。' : '受力限位：反力或应变达到模型上限时停止推进。')}
            {materialExtrapolated && <strong>{t('当前已超出材料假设范围。')}</strong>}
            {smallBowelIllustration && <strong>{t('小肠段沿参考网格接续演示，不代表已验证跨回盲瓣通行。')}</strong>}
           </p>
           {anatomy.pelvic && <p className="contact-loading-note" data-pelvic-topology>
              {t(anatomy.pelvic.illustration
                ? '后穹窿延展示意（绕过宫颈 · 子宫保持完整原形）：道具顺着宫颈后方进入阴道后穹窿盲袋（最大接触时体外余段 0.0 mm），完整闭合的 ~7.5 cm 子宫与宫颈被整体推向前上方而不被撑开；超过常规 ~14–15 cm 的深度属高风险极限延展（易致后穹窿裂伤），1000–1500 mm 超长款在现实中仅肠道路径存在连续管腔。'
                : '穹窿接触后继续求解壁面、分区支持和周围组织变形；腹壁与周围组织共享受力响应。当前为被动加载，未模拟主动兴奋。')}
              <strong>{t('壁面与支撑参数尚未用人体实测校准。')}</strong>
           </p>}
           {anatomy.pelvic?.illustration && <PelvicScaleComparison restLengthMm={anatomy.length * 1000} ceilingMm={143} propLengthMm={mold.length * 1000} insideMm={(frame?.inside ?? 0) * 1000} outsideMm={(frame?.outside ?? mold.length) * 1000}/>}
           {shape?.sectionFold && <p className="contact-loading-note" data-geometric-fold>{t('当前局部弯曲半径小于道具截面半径，形状仅可用于路径定位，不能解释为可实现的材料形变。')}</p>}
           <section className="pelvic-timeline" aria-label={t('推进时间轴')} data-snap>
             {preparing && !pending && !error && !viewError && <div className="contact-preparation" role="status">
               <span>{t(playing && step >= availableStep ? '正在等待后续动画…' : '正在准备后续动画…')} {Math.round(calculationProgress * 100)}%</span>
               <progress aria-label={t('计算进度')} value={calculationProgress} max={1}/>
               <small>{t('已完成部分可播放，后续内容准备中。')}</small>
             </div>}
            <div className="pelvic-transport">
              <Button className="pelvic-play" disabled={!timeline || availableStep === 0 || pending || error || viewError} onClick={() => {
                if (playing) stop(); else { if (stepRef.current === CONTACT_STEPS) seek(0); setPlaying(true); }
              }}>{playing ? <Pause/> : <Play/>}{t(playing ? '暂停' : '播放')}</Button>
              <Button variant="ghost" aria-label={t('复位')} onClick={reset}><RotateCcw/></Button>
              <Button variant="ghost" aria-label={t('循环播放')} aria-pressed={loop} onClick={() => setLoop(value => !value)}><Repeat/></Button>
              <div className="pelvic-progress"><label htmlFor="contact-progress">{t('动画进度')}</label><output>{progress}%</output></div>
            </div>
            <input id="contact-progress" type="range" min={0} max={CONTACT_STEPS} value={step} disabled={!timeline || pending} onChange={event => seek(event.target.valueAsNumber)}/>
            <div className="pelvic-chapters">{[['起点', 0], ['最大接触', timeline?.peakFrame ?? 160], ['停留', 180], ['退出中', 215], ['回弹', 280]] .map(([label, index]) =>
              <button type="button" key={label} disabled={!timeline || pending || (label === '最大接触' ? preparing : Number(index) > availableStep)} onClick={() => seek(Number(index))}>{t(String(label))}</button>)}</div>
          </section>
           <ContactReadouts rows={rows} frame={frame} selected={selected} onSelect={id => setSelected(value => value === id ? null : id)}/>
           <ContactMedicalEvidence pelvic={Boolean(anatomy.pelvic)}/>
          <details className="contact-equations"><summary>{t('计算依据与模型假设')}</summary>
             {anatomy.pelvic?.illustration ? <>
               <p>{t('高精医学示意网格按 HRA 女性盆腔坐标配准，包含带皱襞阴道壁、前/后穹窿、宫颈管与内外口、前屈梨形子宫与三角宫腔，以及膀胱、直肠、附件、韧带和骨盆边界。')}</p>
               <p>{t('降阶力学场实时计算腔壁保体积扩张、穹窿纵向延展、宫颈与子宫的平移/仰转联动、柔性杆弯曲能与刚体直线顶推；颜色由浅粉过渡至琥珀与红色，表示局部应变及牵拉/损伤风险升高。')}</p>
               <p><code>k = 2πE h Δs / r₀ · U = U_mem + U_vault + U_lig + U_bend</code></p>
               <p><code>F = max(0, ∂U/∂s) + μΣN · r_out² − r_in² = const</code></p>
               <p>{t('默认模式按双轴膜拉伸、刚直骨盆通道与底座外限位计算各规格的封闭穹窿最大容纳深度；受阻后继续推挤时，体外柔性杆发生欧拉受压屈曲，穹窿顶与紧邻肠袢高亮穿孔损伤风险。切换“受力限位”则在驱动力或应变阈值处提前平衡停止。')}</p>
             </> : anatomy.pelvic ? <>
               <p>{t('接触网格为 19×12；可见壁面由同一组求解节点插值细分（周向周期样条、轴向 Catmull-Rom），求解节点仍落在显示面上，入口保持开放。壁面先展开，再由材料纤维承载；体外杆段按手持支撑约束，体内部分自由求解。')}</p>
                <p>{t('展开材料周长以整段阴道壁表面积等效周长为下界，再结合下段、过渡区和上段局部截面；这是静态图谱几何假设，不是兴奋状态的实测容量。')}</p>
                <p>{t('宫颈连接子宫的粗实体模型共同承载，封口采用可移动的平面膜近似。宫颈与穹窿之间为低刚度双向柔性耦合过渡带，膀胱、直肠各有一个粗距离笼并通过单侧接触参与载荷链；这些连接、模量与笼分辨率都是未校准假设，宫颈和子宫模量分别假设为 80、30 kPa。')}</p>
                <p><code>minₓ ½‖x − xpred‖²M + Δt²U(x) · gcontact ≥ 0 · glength = 0</code></p>
                <p><code>g ≥ 0 · λ ≥ 0 · λg = 0 · F ≈ λ/Δt²</code></p>
               <p>{t('摩擦读数为 μΣN 的估计阻力，当前未求解壁面切向黏着或滑动。')}</p>
             </> : <>
               <p>{t('按原始解剖网格建立通道中心线与截面；逐段检查完整道具半径，步进不超过 0.5 mm。')}</p>
               <p><code>k = 2πE h Δs / r₀ · ε = u/r₀ · U = ku²/2 + 3ku⁴/(4r₀²)</code></p>
               <p><code>F = max(0, ∂(U + Uᵦ)/∂s) + μΣN · Uᵦ = ∫EIκ²/2 ds</code></p>
               <p><code>mü + cū + ku = 0 · r′² − r² = (r₀ + u)² − r₀²</code></p>
               <p>{t('接触投影保持腔壁在道具包络之外；释放按质量、弹性和黏性阻尼回弹，渲染与读数使用同一位移场。')}</p>
             </>}
            <p>{t('通道内径、材料模量、壁厚、摩擦和应变上限含假设值。该降阶接触模型尚未用人体实测数据校准，不提供损伤概率或器械通行保证。')}</p>
             <p>{t(anatomy.pelvic ? '周围组织用可压缩体积与剪切支撑传力，前方边界连接同一图谱的腹壁；下段附着与顶端韧带分开表示。参数尚未实测校准，未求解各器官独立本构或组织破裂。' : '邻近组织采用距离衰减的弹性位移传递，骨性结构保持固定；未求解完整三维有限元或组织破裂。')}</p>
            <h3>{t('截面材料参数 · 假设')}</h3>
            <div className="contact-table-scroll"><table className="contact-materials"><thead><tr>
              <th>{t('器官')}</th><th>r₀ (mm)</th><th>E (kPa)</th><th>h (mm)</th><th>{t('应变上限')} (%)</th>
            </tr></thead><tbody>{materials.map(material => <tr key={material.id}><th>{t(material.label)}</th>
              <td>{(material.minimum * 1000).toFixed(1)}–{(material.maximum * 1000).toFixed(1)}</td>
              <td>{(material.station.young * settings.stiffness / 1000).toFixed(1)}</td>
              <td>{(material.station.thickness * 1000).toFixed(1)}</td><td>{Math.round(material.station.strainLimit * 100)}</td>
            </tr>)}</tbody></table></div>
             <p>{t('道具弹性模量 · 假设')} {selectedMold.rigid ? t('刚体保形示意 · 整件平移和转动') : `${(settings.rodYoung / 1000000).toFixed(2)} MPa`} · ρ = 1000 kg/m³ · τ = {anatomy.pelvic ? '0.045' : '0.18'} s</p>
          </details>
        </div>
        <aside className="organ-inspector">
          <section><h2>{t('道具参数')}</h2><PelvicMoldControls family={family} size={size} mold={selectedMold} sizes={sizes} onFamily={chooseFamily} onSize={chooseSize}/>
            <label className="pelvic-target-label" htmlFor="contact-speed">{t('播放速度')}</label><select id="contact-speed" value={speed} onChange={event => setSpeed(Number(event.target.value))}>
              {[0.5, 1, 1.5, 2].map(value => <option key={value} value={value}>{value}×</option>)}</select>
          </section>
          <section><h2>{t('力学模型输入')}</h2>
            {anatomy.pelvic && <p className="pelvic-hint">{t('壁面采用离散弹性壳；柔性道具采用伸长与弯曲约束。参考线不指定道具形状。')}</p>}
            {anatomy.pelvic && <p className="pelvic-hint">{t('支撑刚度基准 · 假设')} {anatomy.pelvic.supportStiffness} N/m</p>}
            {anatomy.pelvic && <p className="pelvic-hint">{t('壁面展开材料周长 · 几何假设')} {(anatomy.pelvic.materialPerimeter * 1000).toFixed(1)} mm</p>}
            <label className="pelvic-target-label" htmlFor="contact-loading">{t('推进控制')}</label>
            <select id="contact-loading" value={loading} onChange={event => { seek(0); setLoading(event.target.value as ContactLoading); }}>
              <option value="prescribed">{t(anatomy.pelvic ? '位移控制 · 读数' : '持续推进演示 · 默认')}</option><option value="force">{t('受力限位')}</option>
            </select>
            <Parameter id="contact-drive" label={t(loading === 'prescribed' ? '参考驱动力 · 模型' : '驱动力上限 · 模型')} value={settings.drive} min={1} max={30} unit="N" onChange={value => updateSetting('drive', value)}/>
            <Parameter id="contact-friction" label={t('摩擦系数 · 假设')} value={settings.friction} min={0} max={0.6} step={0.02} unit="" onChange={value => updateSetting('friction', value)}/>
            <Parameter id="contact-stiffness" label={t('组织刚度倍率')} value={settings.stiffness} min={0.5} max={3} step={0.1} unit="×" onChange={value => updateSetting('stiffness', value)}/>
            <Parameter id="contact-angle" label={t('入射偏角')} value={settings.angle} min={-15} max={15} step={1} unit="°" onChange={value => updateSetting('angle', value)}/>
            {!selectedMold.rigid && <><label className="pelvic-target-label" htmlFor="contact-response">{t('弯曲响应')}</label>
              <select id="contact-response" value={settings.rodYoung} onChange={event => updateSetting('rodYoung', Number(event.target.value))}>
                <option value={300000}>{t('较柔顺')}</option><option value={1000000}>{t('偏硬 · 较高弯曲反力')}</option></select></>}
            <label className="organ-check"><input type="checkbox" checked={context} onChange={event => setContext(event.target.checked)}/>{t('显示邻近结构')}</label>
            {anatomy.abdomen && <><label className="pelvic-target-label" htmlFor="contact-abdomen-scale">{t('腹壁显示比例')}</label>
              <select id="contact-abdomen-scale" value={abdomenScale} onChange={event => setAbdomenScale(Number(event.target.value))}>
                <option value={1}>{t('原比例 · 1×')}</option><option value={5}>{t('放大观察 · 5×')}</option>
              </select></>}
          </section>
          <section className="organ-readouts" data-snap><h2>{t('当前帧读数')}</h2><dl>
            <div><dt>{t('已进入 / 全长')}</dt><dd><span data-inside>{((frame?.inside ?? 0) * 1000).toFixed(1)}</span> / <span data-total>{Math.round(mold.length * 1000)} mm</span></dd></div>
            <div><dt>{t('体外轴向长度')}</dt><dd data-outside>{((frame?.outside ?? mold.length) * 1000).toFixed(1)} mm</dd></div>
            {anatomy.pelvic && <div><dt>{t('请求推进 / 实际推进')}</dt><dd><span data-requested>{((frame?.requested ?? -0.018) * 1000).toFixed(1)}</span> / <span data-advance>{((frame?.advance ?? -0.018) * 1000).toFixed(1)} mm</span></dd></div>}
             <div><dt>{t('模拟尖端位置')}</dt><dd data-tip>{t(tipLabel)}</dd></div>
             {anatomy.module === 'bowel' && <div><dt>{t('小肠状态')}</dt><dd data-small-bowel>{t(tipInSmallBowel ? '示意尖端位于小肠' : '当前未进入小肠')}</dd></div>}
             {anatomy.abdomen && <div><dt>{t('腹壁外移')}</dt><dd data-bulge>{((frame?.bulge ?? 0) * 1000).toFixed(2)} mm</dd></div>}
              {anatomy.pelvic && anatomy.abdomen && <div><dt>{t('腹壁位移色标峰值')}</dt><dd data-abdomen-color-peak>{(abdominalDisplacementPeak * 1000).toFixed(3)} mm</dd></div>}
             <div><dt>{t('接触状态')}</dt><dd data-contact-state>{t(contactState)}</dd></div>
             <div><dt>{t('主要阻力位置')}</dt><dd data-contact-dominant>{t(dominantLabel)}</dd></div>
              <div><dt>{t(anatomy.pelvic ? '根部约束反力 · 模型' : '组织弹性分量')}</dt><dd data-elastic-force>{(frame?.elasticForce ?? 0).toFixed(2)} N</dd></div>
              {!anatomy.pelvic && <div><dt>{t('道具弯曲分量')}</dt><dd data-bending-force>{(frame?.bendingForce ?? 0).toFixed(2)} N</dd></div>}
             <div><dt>{t('摩擦分量')}</dt><dd data-friction-force>{(frame?.frictionForce ?? 0).toFixed(2)} N</dd></div>
            <div><dt>{t('最大接触压力 · 模型')}</dt><dd data-contact-pressure>{(maximumPressure / 1000).toFixed(2)} kPa</dd></div>
             <div><dt>{t(anatomy.pelvic ? '系统弹性能 · 模型' : '组织弹性能')}</dt><dd data-contact-energy>{((frame?.elasticEnergy ?? 0) * 1000).toFixed(3)} mJ</dd></div>
             {!anatomy.pelvic && <div><dt>{t('道具弯曲能')}</dt><dd>{((frame?.bendingEnergy ?? 0) * 1000).toFixed(3)} mJ</dd></div>}
              <div><dt>{t('全入判定')}</dt><dd data-full-entry>{t(frame?.fullyInside ? '当前已全入' : '底座尚未完全越过入口')}</dd></div>
               {anatomy.pelvic && <><div><dt>{t('顶端实际位移 · 模型')}</dt><dd data-vault-shift>{(frame?.channelCenters ? Math.hypot(...[0, 1, 2].map(axis => frame.channelCenters![frame.channelCenters!.length - 3 + axis] - (anatomy.pelvic!.wallRestCenters?.at(-1) ?? anatomy.stations.at(-1)!.point)[axis])) * 1000 : 0).toFixed(1)} mm</dd></div>
                <div><dt>{t('当前阴道路径长度 · 示意')}</dt><dd data-vaginal-path-length>{((frame?.pathLength ?? anatomy.length) * 1000).toFixed(1)} mm</dd></div>
                <div><dt>{t('骨面最小间距 · 读数')}</dt><dd data-bone-clearance>{Number.isFinite(frame?.boneClearance) ? `${((frame?.boneClearance ?? 0) * 1000).toFixed(3)} mm` : '—'}</dd></div>
                <div><dt>{t('杆长相对残差 · 读数')}</dt><dd data-rod-residual>{(frame?.rodResidual ?? 0).toExponential(2)}</dd></div>
                {organContactSummary !== undefined && <div><dt>{t('邻近器官接触 · 读数')}</dt><dd data-organ-contact>{organContactSummary}</dd></div>}</>}
              <div><dt>{t('体内轴线最大转向 · 显示值')}</dt><dd data-bend-angle>{(shape?.turnDegrees ?? 0).toFixed(1)}°</dd></div>
              <div><dt>{t('局部最小弯曲半径 · 显示值')}</dt><dd data-bend-radius>{shape && Number.isFinite(shape.minimumRadius) ? `${(shape.minimumRadius * 1000).toFixed(1)} mm` : '—'}</dd></div>
           </dl><p className="pelvic-hint">{t('弹性与弯曲合力取阻碍运动的部分，再加摩擦；负分量表示释放储能。')}</p>
             <p className="pelvic-hint">{t('力、压力和应变为当前假设模型的计算结果，不是人体实测或临床阈值。')}</p></section>
        </aside>
      </div>
      <footer className="pelvic-footer"><span>{t('机制示意，不是精确仿真。读数描述动画形变，不代表个人生理测量。')}</span>
        <a href="https://humanatlas.io/3d-reference-library" target="_blank" rel="noreferrer">Female HRA · CC BY 4.0 ↗</a></footer>
    </div>
  </section>;
}

function PelvicScaleComparison({ restLengthMm, ceilingMm, propLengthMm, insideMm, outsideMm }: {
  restLengthMm: number; ceilingMm: number; propLengthMm: number; insideMm: number; outsideMm: number;
}) {
  const { t } = usePelvicLanguage();
  const fullTermMm = 392;
  const maxScaleMm = Math.max(460, Math.ceil(propLengthMm / 50) * 50);
  const pct = (mm: number) => `${Math.min(100, Math.max(0, (mm / maxScaleMm) * 100)).toFixed(2)}%`;
  const note = outsideMm <= 0.15
    ? propLengthMm <= ceilingMm + 2
      ? '当前规格已完整进入（体外余段 0.0 mm），位于阴道与后穹窿常规尺度范围内，宫颈与子宫保持完整闭合。'
      : propLengthMm <= 460
        ? '当前演示道具绕过闭合宫颈滑入后穹窿盲袋（体外余段 0.0 mm），完整 ~7.5 cm 子宫被推向前上方而非拉长撑开，290 mm 顶端位于肚脐下方；超过常规 ~14–15 cm 属高风险极限延展，易致后穹窿裂伤。'
        : '当前已将超长柔性杆折叠收纳于假设性后穹窿延展包络内（体外余段 0.0 mm、子宫保持原形且不进胸腔）；现实中 1000–1500 mm 仅肛肠连续管腔（肠道模块）具备容纳路径，阴道盲袋不可承受。'
    : '当前处于推进/受力限位过程中；切换默认“位移控制”并跳转“最大接触”可查看后穹窿延展全入（体外余段 0.0 mm）与完整子宫前上推移。';

  return <section className="pelvic-scale-card" data-pelvic-scale-card aria-label={t('全长进入 · 同比例解剖尺度对照')}>
    <div className="pelvic-scale-head">
      <h3>{t('全长进入 · 同比例解剖尺度对照')}</h3>
      <span>0 – {maxScaleMm} mm</span>
    </div>
    <div className="pelvic-scale-rows">
      <div className="pelvic-scale-row">
        <div className="pelvic-scale-label"><span>{t('非孕封闭穹窿上限')}</span><b>{t('静息 81 mm → 生理参考')} {ceilingMm.toFixed(0)} mm</b></div>
        <div className="pelvic-scale-track">
          <div className="pelvic-scale-bar pelvic-scale-rest" style={{ width: pct(restLengthMm) }}/>
          <div className="pelvic-scale-bar pelvic-scale-vault" style={{ left: pct(restLengthMm), width: pct(Math.max(0, ceilingMm - restLengthMm)) }}/>
          <div className="pelvic-scale-marker" style={{ left: pct(insideMm) }}/>
        </div>
      </div>
      <div className="pelvic-scale-row">
        <div className="pelvic-scale-label"><span>{t('非孕子宫（宫颈闭合仅 2–3 mm）')}</span><b>{t('全长 ~75 mm · 容积 ~5 mL')}</b></div>
        <div className="pelvic-scale-track">
          <div className="pelvic-scale-bar pelvic-scale-uterus" style={{ left: pct(ceilingMm), width: pct(75) }}/>
        </div>
      </div>
      <div className="pelvic-scale-row">
        <div className="pelvic-scale-label"><span>{t('足月妊娠子宫参考（9 个月激素增生）')}</span><b>{t('宫高 ~390 mm · 容积 ~5,000 mL')}</b></div>
        <div className="pelvic-scale-track">
          <div className="pelvic-scale-bar pelvic-scale-gravid" style={{ width: pct(fullTermMm) }}/>
        </div>
      </div>
      <div className="pelvic-scale-row">
        <div className="pelvic-scale-label"><span>{t('当前道具全长（已进入 / 体外余段）')}</span><b>{insideMm.toFixed(1)} / {propLengthMm.toFixed(0)} mm · {t('体外余段')} {outsideMm.toFixed(1)} mm</b></div>
        <div className="pelvic-scale-track">
          <div className="pelvic-scale-bar pelvic-scale-inside" style={{ width: pct(insideMm) }}/>
          {outsideMm > 0.5 && <div className="pelvic-scale-bar pelvic-scale-outside" style={{ left: pct(insideMm), width: pct(outsideMm) }}/>}
        </div>
      </div>
    </div>
    <p className="pelvic-scale-note">{t(note)}</p>
  </section>;
}

function Parameter({ label, id, value, min, max, step = 1, unit, onChange }: {
  label: string; id: string; value: number; min: number; max: number; step?: number; unit: string; onChange: (value: number) => void;
}) {
  return <label className="organ-range" htmlFor={id}><span>{label}<output>{value} {unit}</output></span>
    <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={event => onChange(event.target.valueAsNumber)}/></label>;
}
