import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { EDITABLE_SEGMENTS, MOTION_LIMIT_MM, sampleOrganMotion, type EditableSegment, type MotionKey } from './pelvic-organ-motion.ts';
import { STEPS, type Vec } from './pelvic-solver.ts';
import { usePelvicLanguage } from './pelvic-language.tsx';

type Props = {
  segment: EditableSegment;
  onSegment: (id: EditableSegment) => void;
  frame: number;
  loopStart: number;
  keys: MotionKey[];
  applied: Vec;
  motionFraction: number;
  onSeek: (frame: number) => void;
  onSave: (offset: Vec) => void;
  onRemove: () => void;
};

export function PelvicMotionEditor({ segment, onSegment, frame, loopStart, keys, applied, motionFraction, onSeek, onSave, onRemove }: Props) {
  const { t } = usePelvicLanguage();
  const exact = keys.find(key => key.frame === frame);
  const offset = exact?.offset ?? sampleOrganMotion(keys, frame, loopStart);
  return <div className="pelvic-motion-editor">
    <p className="pelvic-hint">{t('选一个肠段，拖到目标时刻，再保存位移。负数朝相反方向。帧间自动补间，末帧衔接循环起点。')}</p>
    <label className="pelvic-target-label" htmlFor="motion-segment">{t('肠段')}</label>
    <select id="motion-segment" value={segment} onChange={event => onSegment(event.target.value as EditableSegment)}>
      {EDITABLE_SEGMENTS.map(({ id, organ }) => <option key={id} value={id}>{t(organ)}</option>)}
    </select>
    <KeyForm key={`${segment}-${frame}-${offset.join(',')}`} frame={frame} offset={offset} exists={Boolean(exact)} onSave={onSave} onRemove={onRemove}/>
    {keys.length > 0 && <div className="pelvic-chapters" aria-label={t('已保存关键帧')}>
      {keys.map(key => <button type="button" key={key.frame} aria-pressed={key.frame === frame}
        onClick={() => onSeek(key.frame)}>{Math.round(key.frame / STEPS * 100)}% · {t('帧')} {key.frame}</button>)}
    </div>}
    {keys.length > 0 && <p className="pelvic-hint">{t('实际位移（前／左／上）')}<output data-motion-applied>
      {applied.map(value => (Math.round(value * 10) / 10).toFixed(1)).join(' / ')} mm
    </output></p>}
    {motionFraction < 0.999 && <p className="pelvic-hint" data-motion-limited>{t('受弯曲约束，当前帧应用 {percent}% 的设定位移。',{percent:Math.round(motionFraction*100)})}</p>}
  </div>;
}

function KeyForm({ frame, offset, exists, onSave, onRemove }: {
  frame: number; offset: Vec; exists: boolean; onSave: Props['onSave']; onRemove: Props['onRemove'];
}) {
  const { t } = usePelvicLanguage();
  const [draft, setDraft] = useState(() => offset.map(value => String(Number(value.toFixed(1)))));
  const labels = ['向前', '向左', '向上'];
  const locked = frame === 0 || frame === STEPS;
  function submit(event: FormEvent) {
    event.preventDefault();
    const values = draft.map(Number);
    if (!locked && values.every(value => Number.isFinite(value) && Math.abs(value) <= MOTION_LIMIT_MM)) onSave(values as Vec);
  }
  return <form className="pelvic-keyform" onSubmit={submit}>
    <div className="pelvic-keyfields">
      {labels.map((label, i) => <label key={label}>{t(label)} mm
        <input type="number" min={-MOTION_LIMIT_MM} max={MOTION_LIMIT_MM} step={0.1} value={draft[i]}
          onChange={event => setDraft(values => values.map((value, j) => j === i ? event.target.value : value))}/>
      </label>)}
    </div>
    <div className="pelvic-key-actions">
      <Button type="submit" size="sm" className="pelvic-save-key" disabled={locked}>{t(exists ? '更新本帧' : '保存本帧')}</Button>
      {exists && <Button type="button" size="sm" variant="ghost" onClick={onRemove}>{t('删除本帧')}</Button>}
    </div>
  </form>;
}
