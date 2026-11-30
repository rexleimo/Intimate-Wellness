import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Focus, Pause, Play, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { StudyLanguageControl, usePelvicLanguage } from './pelvic-language.tsx';
import { ORGAN_STUDIES, type OrganModule } from './organ-study-catalog.ts';
import { loadStudyAnatomy } from './organ-study-anatomy.ts';
import { defaultOrganParameters, organMotion, type OrganParameters } from './organ-study-motion.ts';
import { openOrganViewport, type OrganViewState } from './organ-study-viewport.ts';

export default function OrganStudy({ module }: { module: OrganModule }) {
  const { language, t } = usePelvicLanguage();
  const config = ORGAN_STUDIES[module];
  const host = useRef<HTMLDivElement>(null), viewport = useRef<ReturnType<typeof openOrganViewport>>(null);
  const [parameters, setParameters] = useState(() => defaultOrganParameters(module));
  const [playing, setPlaying] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [frame, setFrame] = useState(() => organMotion(module, 0, parameters));
  const [selected, setSelected] = useState(config.groups[0].id);
  const [hidden, setHidden] = useState<string[]>([]);
  const [context, setContext] = useState(true), [outline, setOutline] = useState(module === 'abdomen');
  const [xray, setXray] = useState(true), [cutaway, setCutaway] = useState(false), [flow, setFlow] = useState(true);
  const [isolated, setIsolated] = useState(false), [view, setView] = useState<'front' | 'side' | 'oblique'>('oblique');
  const [ready, setReady] = useState(false), [error, setError] = useState(''), [attempt, setAttempt] = useState(0);
  const state: OrganViewState = useMemo(() => ({ parameters, playing, selected, hidden, context, outline, xray, cutaway, flow, isolated }),
    [parameters, playing, selected, hidden, context, outline, xray, cutaway, flow, isolated]);
  const latest = useRef(state); latest.current = state;
  const choose = useCallback((id: string) => {
    setSelected(id); setHidden(previous => previous.filter(value => value !== id));
    if (config.groups.find(group => group.id === id)?.context) setContext(true);
  }, [config]);

  useEffect(() => {
    const abort = new AbortController();
    setReady(false); setError('');
    loadStudyAnatomy(config, abort.signal).then(anatomy => {
      if (abort.signal.aborted) {
        anatomy.meshes.forEach(item => item.geometry.dispose()); anatomy.skin?.dispose(); return;
      }
      try {
        viewport.current = openOrganViewport(host.current!, module, anatomy, setFrame, choose, () => {
          setPlaying(false); setError('3D 视图已中断，动画已暂停。');
        });
        viewport.current.update(latest.current); setReady(true);
      } catch (cause) {
        anatomy.meshes.forEach(item => item.geometry.dispose()); anatomy.skin?.dispose();
        throw cause;
      }
    }).catch(cause => {
      if (abort.signal.aborted) return;
      console.warn('Organ study unavailable', cause); setPlaying(false); setError('器官模型加载失败，请重试。');
    });
    return () => { abort.abort(); viewport.current?.dispose(); viewport.current = null; };
  }, [config, module, choose, attempt]);
  useEffect(() => { viewport.current?.update(state); }, [state]);
  const seek = (phase: number) => { setPlaying(false); viewport.current?.seek(phase); };
  const reset = () => {
    const next: OrganViewState = { parameters: defaultOrganParameters(module), playing: false, selected: config.groups[0].id,
      hidden: [], context: true, outline: module === 'abdomen', xray: true, cutaway: false, flow: true, isolated: false };
    setPlaying(next.playing); setParameters(next.parameters); setSelected(next.selected); setHidden(next.hidden);
    setContext(next.context); setOutline(next.outline); setXray(next.xray); setCutaway(next.cutaway); setFlow(next.flow); setIsolated(next.isolated);
    viewport.current?.update(next);
    setView('oblique'); viewport.current?.seek(0); viewport.current?.view('oblique');
  };
  const update = (key: keyof OrganParameters, value: number) => setParameters(previous => ({ ...previous, [key]: value }));
  const active = config.groups.find(group => group.id === selected)!;
  const progress = Math.round(frame.phase * 100);
  const rateLabel = module === 'heart' ? '心率' : module === 'abdomen' ? '呼吸频率' : '演示频率';

  return <section className="pelvic-study organ-study" lang={language} data-module={module} aria-labelledby="organ-heading">
    <div className="pelvic-shell">
      <header className="pelvic-header">
        <div className="pelvic-heading-row"><h1 id="organ-heading">{t(config.title)}</h1><StudyLanguageControl/></div>
        <span className="pelvic-tag">{t('内部原型 · 未经临床审核')}</span>
        <p>{t(config.subtitle)}</p>
      </header>
      <div className="organ-grid">
        <div className="organ-main">
          <div className="organ-toolbar" role="group" aria-label={t('观察方式')}>
            {([['oblique', '斜视'], ['front', '正面'], ['side', '侧面']] as const).map(([id, label]) =>
              <button type="button" key={id} aria-pressed={view === id} disabled={!ready || !!error}
                onClick={() => { setView(id); viewport.current?.view(id); }}>{t(label)}</button>)}
            <span/>
            <button type="button" aria-pressed={xray} onClick={() => setXray(value => !value)}>{t('透视组织')}</button>
            <button type="button" aria-pressed={cutaway} onClick={() => setCutaway(value => !value)}>{t('剖面')}</button>
            <button type="button" aria-pressed={outline} onClick={() => setOutline(value => !value)}>{t('体表轮廓')}</button>
          </div>
          <div className="organ-stage" role="img" aria-label={t(config.title)}>
            <div className="organ-canvas" ref={host}/>
            {(!ready || error) && <div className="organ-status" role={error ? 'alert' : 'status'}>
              <p>{t(error || '正在加载器官模型…')}</p>
              {error && <Button variant="outline" onClick={() => { setFrame(organMotion(module, 0, parameters)); setAttempt(value => value + 1); }}>{t('重试')}</Button>}
            </div>}
            {ready && !error && <>
              <div className="organ-live" data-snap><span>{t('当前阶段')}</span><strong data-organ-phase>{t(frame.stage)}</strong></div>
              <div className="organ-stage-caption"><i style={{ background: active.color }}/>{t(active.label)}
                <span>{t('拖动旋转 · 滚轮或双指缩放')}</span></div>
            </>}
          </div>
          <div className="pelvic-timeline organ-timeline" data-snap>
            <div className="pelvic-transport">
              <Button className="pelvic-play" disabled={!ready || !!error} onClick={() => {
                viewport.current?.update({ ...state, playing: !playing }); setPlaying(!playing);
              }}>
                {playing ? <Pause/> : <Play/>}{t(playing ? '暂停' : '播放')}</Button>
              <Button variant="ghost" aria-label={t('复位')} disabled={!ready} onClick={reset}><RotateCcw/></Button>
              <div className="pelvic-progress"><label htmlFor="organ-progress">{t('周期进度')}</label><output data-organ-progress>{progress}%</output></div>
            </div>
            <input id="organ-progress" type="range" min={0} max={100} value={progress} disabled={!ready || !!error}
              aria-valuetext={`${progress}% · ${t(frame.stage)}`} onChange={event => seek(event.target.valueAsNumber / 100)}/>
            <div className="pelvic-chapters">{config.stages.map(([label, phase]) => <button type="button" key={label} disabled={!ready || !!error}
              onClick={() => seek(phase)}>{t(label)}</button>)}</div>
          </div>
          <div className="organ-explainer">
            <div className="organ-detail-heading"><h2><i style={{ background: active.color }}/>{t(active.label)}</h2>
              <button type="button" disabled={!ready || !!error} onClick={() => viewport.current?.locate(selected)}><Focus size={14}/>{t('定位')}</button>
              <button type="button" aria-pressed={isolated} onClick={() => setIsolated(value => !value)}>{t(isolated ? '显示全部' : '单独查看')}</button></div>
            <p>{t(active.note)}</p>
            {module === 'heart' && <div className="organ-flow-guide">
              <p className="organ-flow-blue">{t('体循环静脉 → 右心房 → 右心室 → 肺动脉 → 肺')}</p>
              <p className="organ-flow-red">{t('肺 → 肺静脉 → 左心房 → 左心室 → 主动脉 → 体循环')}</p>
              <small>{t('蓝色表示相对缺氧血，红色表示含氧血；路径为方向示意。')}</small>
            </div>}
          </div>
        </div>
        <aside className="organ-inspector" aria-label={t('参数与读数')}>
          <section>
            <h2>{t('动态参数')}</h2>
            <Range label={t(rateLabel)} id="organ-rate" min={config.rateRange[0]} max={config.rateRange[1]} value={parameters.rate}
              suffix={module === 'heart' ? 'bpm' : t('次/分钟')} onChange={value => update('rate', value)}/>
            <Range label={t(module === 'uterus' ? '加载强度' : '运动幅度')} id="organ-amplitude" min={0} max={100}
              value={Math.round(parameters.amplitude * 100)} suffix="%" onChange={value => update('amplitude', value / 100)}/>
            {module === 'uterus' && <>
              <Range label={t('接触区域直径')} id="organ-diameter" min={4} max={30} value={parameters.diameter} suffix="mm" onChange={value => update('diameter', value)}/>
              <Range label={t('加载偏角')} id="organ-angle" min={0} max={35} value={parameters.angle} suffix="°" onChange={value => update('angle', value)}/>
            </>}
            <label className="organ-check"><input type="checkbox" checked={context} onChange={event => setContext(event.target.checked)}/>{t(module === 'abdomen' ? '显示示意膈肌' : '显示邻近结构')}</label>
            {module === 'heart' && <label className="organ-check"><input type="checkbox" checked={flow} onChange={event => setFlow(event.target.checked)}/>{t('显示血流方向')}</label>}
          </section>
          <section className="organ-readouts" data-snap>
            <h2>{t('当前帧读数')}</h2>
            <dl>
              <div><dt>{t('当前阶段')}</dt><dd>{t(frame.stage)}</dd></div>
              {module === 'uterus' ? <>
                <div><dt>{t('宫颈径向变化 · 示意')}</dt><dd data-cervical-change>{(frame.cervix * 28).toFixed(1)}%</dd></div>
                <div><dt>{t('宫腔径向变化 · 示意')}</dt><dd data-cavity-change>{(frame.cavity * 13).toFixed(1)}%</dd></div>
              </> : module === 'abdomen' ? <>
                <div><dt>{t('膈肌下降 · 示意')}</dt><dd data-diaphragm-change>{(frame.breath * 16).toFixed(1)} mm</dd></div>
                <div><dt>{t('呼吸频率')}</dt><dd>{parameters.rate} {t('次/分钟')}</dd></div>
              </> : <>
                <div><dt>{t('心室径向收缩 · 示意')}</dt><dd data-contraction-change>{(frame.contraction * 11).toFixed(1)}%</dd></div>
                <div><dt>{t('心率')}</dt><dd>{parameters.rate} bpm</dd></div>
              </>}
            </dl>
            <p className="pelvic-hint">{t('机制示意，不是精确仿真。读数描述动画形变，不代表个人生理测量。')}</p>
          </section>
          <section>
            <h2>{t('器官与图层')}</h2>
            <div className="organ-list">{config.groups.map(group => <div className="organ-row" key={group.id}>
              <button type="button" aria-pressed={selected === group.id} onClick={() => choose(group.id)}>
                <i style={{ background: group.color }}/><span>{t(group.label)}</span></button>
              <input type="checkbox" aria-label={t('显示 {organ}', { organ: t(group.label) })} checked={!hidden.includes(group.id)}
                onChange={event => setHidden(previous => event.target.checked ? previous.filter(id => id !== group.id) : [...previous, group.id])}/>
            </div>)}</div>
          </section>
        </aside>
      </div>
      <footer className="pelvic-footer organ-footer">
        <span>{t(module === 'abdomen' ? '器官来自女性参考图谱；膈肌形状、呼吸位移和蠕动为教学示意。' :
          module === 'heart' ? '心腔与瓣膜来自女性参考图谱；搏动及血流路径为教学示意。' : '器官来自女性参考图谱；组织响应未经实测校准，不判断器械能否通过宫颈。')}</span>
        <a href="https://humanatlas.io/3d-reference-library" target="_blank" rel="noreferrer">Female HRA · CC BY 4.0 ↗</a>
        {module !== 'uterus' && <a href={`https://openstax.org/books/anatomy-and-physiology-2e/pages/${module === 'heart' ? '19-1-heart-anatomy' : '22-3-the-process-of-breathing'}`}
          target="_blank" rel="noreferrer">OpenStax · {t(module === 'heart' ? '心脏解剖' : '呼吸机制')} ↗</a>}
      </footer>
    </div>
  </section>;
}

function Range({ label, id, value, min, max, suffix, onChange }: {
  label: string; id: string; value: number; min: number; max: number; suffix: string; onChange: (value: number) => void;
}) {
  return <label className="organ-range" htmlFor={id}><span>{label}<output>{value} {suffix}</output></span>
    <input id={id} type="range" min={min} max={max} value={value} onChange={event => onChange(event.target.valueAsNumber)}/></label>;
}
