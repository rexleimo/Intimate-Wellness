import { useRef, useState } from 'react';
import { HIGH_EXPANSION_RATIO, type InsertionFrame } from './pelvic-insertion.ts';
import { segmentColor } from './pelvic-reference.ts';
import type { DistanceSegmentId } from './pelvic-distance-route.ts';
import { usePelvicLanguage } from './pelvic-language.tsx';

type Props = {
  frame: InsertionFrame;
  selected: DistanceSegmentId | null;
  onSelect: (id: DistanceSegmentId) => void;
};

export function PelvicSegmentOverlay({ frame, selected, onSelect }: Props) {
  const { t } = usePelvicLanguage();
  const [expanded, setExpanded] = useState(false);
  const toggleButton = useRef<HTMLButtonElement>(null);
  const tip = frame.tipSegment?.id;
  const largest = frame.segments.reduce((best, segment) => segment.wallShift > best.wallShift ? segment : best);
  const mostExpanded = frame.segments.reduce((best, segment) => segment.expansionRatio > best.expansionRatio ? segment : best);
  const hasHighExpansion = mostExpanded.expansionRatio >= HIGH_EXPANSION_RATIO;
  const focus = frame.segments.some(segment => segment.id === selected) ? selected :
    tip ?? (largest.wallShift >= 0.00005 ? largest.id : 'anal');
  let occupiedThrough = 0;
  const rows = frame.segments.map(segment => {
    const start = Math.round(segment.start * 1000), end = Math.round(segment.end * 1000);
    const previous = occupiedThrough;
    occupiedThrough += segment.occupied;
    const occupied = Math.round(occupiedThrough * 1000) - Math.round(previous * 1000);
    return { ...segment, length: end - start, occupied, expansion: (segment.wallShift * 1000).toFixed(1),
      highExpansion: segment.expansionRatio >= HIGH_EXPANSION_RATIO };
  });
  const compactFocus = hasHighExpansion ? mostExpanded.id : focus;
  const active = rows.find(segment => segment.id === compactFocus)!;

  return <section className="pelvic-data" aria-labelledby="pelvic-data-title" data-expanded={expanded}>
    <header className="pelvic-data-header">
      <h2 id="pelvic-data-title">{t('逐段变化')}</h2>
      {hasHighExpansion && <span className="pelvic-expansion-alert" title={t('局部径向外扩达到静息半径的 50%')}>{t('高外扩 · 示意')}</span>}
      {!hasHighExpansion && <small>{t('当前帧')}</small>}
      <button ref={toggleButton} type="button" className="pelvic-data-toggle" aria-expanded={expanded} aria-controls="pelvic-data-rows"
        onClick={() => setExpanded(value => !value)}>{t(expanded ? '收起肠段' : '全部肠段')}</button>
    </header>
    <dl className="pelvic-data-totals">
      <div><dt>{t('体内占位')}</dt><dd data-depth>{Math.round(frame.inside * 1000)}<small> mm</small></dd></div>
      <div><dt>{t('腹壁外移')}</dt><dd data-bulge>{(frame.bulge * 1000).toFixed(2)}<small> mm</small></dd></div>
    </dl>
    <div className="pelvic-data-compact">
      <strong title={t(active.organ)}><i className="pelvic-organ-swatch" aria-hidden="true" style={{backgroundColor:segmentColor(active.id)}}/>{t(active.organ)}</strong>
      <span>{t('占位')} <b>{active.occupied}</b>/{active.length} mm</span>
      <span>{t('外扩')} <b data-high-expansion={active.highExpansion}>{active.expansion}</b> mm</span>
    </div>
    <div className="pelvic-data-rows" id="pelvic-data-rows">
      <table className="pelvic-data-table">
        <thead><tr><th scope="col">{t('肠段')}</th><th scope="col">{t('占位 / 路径')}<small>mm</small></th>
          <th scope="col">{t('外扩')}<small>mm</small></th></tr></thead>
        <tbody>{rows.map(segment => <tr key={segment.id} data-segment={segment.id} data-tip-row={segment.id === tip}
          data-focused={segment.id === focus} data-moving={segment.wallShift >= 0.00005}>
          <th scope="row">
            <button type="button" title={t(segment.organ)} aria-pressed={selected === segment.id} onClick={() => {
              onSelect(segment.id);
              if (expanded) toggleButton.current?.focus();
              setExpanded(false);
            }}>
              <span><i className="pelvic-organ-swatch" aria-hidden="true" style={{backgroundColor:segmentColor(segment.id)}}/>{t(segment.organ)}</span>
              <span aria-hidden="true" className="pelvic-data-bar"><i style={{width: `${segment.length > 0 ? 100 * segment.occupied / segment.length : 0}%`}}/></span>
            </button>
          </th>
          <td><strong data-occupied>{segment.occupied}</strong><span className="pelvic-data-length"> / <span data-path>{segment.length}</span></span></td>
          <td data-shift data-high-expansion={segment.highExpansion}
            aria-label={segment.highExpansion ? t('{value} 毫米，高外扩示意', {value:segment.expansion}) : undefined}>{segment.expansion}</td>
        </tr>)}</tbody>
      </table>
      <p className="pelvic-data-note">{t('红色为模型高外扩（局部径向增幅 ≥50%）')}</p>
    </div>
  </section>;
}
