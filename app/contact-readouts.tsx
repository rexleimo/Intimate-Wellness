import type { ContactReadout } from './contact-deformation.ts';
import { usePelvicLanguage } from './pelvic-language.tsx';
import type { ContactFrame } from './contact-types.ts';

export function ContactReadouts({ rows, frame, selected, onSelect }: {
  rows: ContactReadout[]; frame?: ContactFrame; selected: string | null; onSelect: (id: string) => void;
}) {
  const { t } = usePelvicLanguage();
  return <section className="contact-response" aria-labelledby="contact-response-title" data-snap>
    <div className="contact-response-heading"><h2 id="contact-response-title">{t('逐器官物理响应')}</h2>
      <span>{t('模型计算值')}</span></div>
    <div className="contact-table-scroll"><table>
      <thead><tr><th>{t('器官')}</th><th>{t('占位')}<small>mm</small></th><th>{t('最大位移')}<small>mm</small></th>
        <th>{t(frame?.surfacePoints ? '局部最大纤维应变' : '径向应变')}<small>%</small></th><th>{t('接触压力')}<small>kPa</small></th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.id} data-selected={selected === row.id}>
        <th><button type="button" aria-pressed={selected === row.id} onClick={() => onSelect(row.id)}>
          <i style={{ background: row.color }}/>{t(row.label)}</button></th>
        <td>{row.context ? '—' : Math.round(row.occupied * 1000)}</td><td data-organ-shift={row.id}>{(row.displacement * 1000).toFixed(2)}</td>
        <td>{row.context ? '—' : (row.strain * 100).toFixed(1)}</td><td>{row.context ? '—' : (row.pressure / 1000).toFixed(2)}</td>
      </tr>)}</tbody>
    </table></div>
     <p className="pelvic-hint">{t('邻近器官显示位移传递，未接触时不会凭播放进度预设膨胀。')}</p>
     {frame?.surfacePoints && <p className="pelvic-hint">{t('邻近组织仅计算局部位移传递，未求解独立应力，表中以横线表示。')}</p>}
    {frame && <p className="pelvic-hint">{t('接触约束残差')} <output data-contact-residual>{(frame.residual * 1000).toFixed(4)} mm</output>
      {frame.boneClearance !== undefined && <> · {t('骨面最小间距（读数）')} <output data-bone-clearance>
        {Number.isFinite(frame.boneClearance) ? `${(frame.boneClearance * 1000).toFixed(4)} mm` : '—'}</output></>}
      {frame.rodResidual !== undefined && <> · {t('杆长相对残差（读数）')} <output data-rod-residual>
        {frame.rodResidual.toExponential(2)}</output></>}
    </p>}
  </section>;
}
