import { moldFamilies, type MoldFamily } from './pelvic-mold-catalog.ts';
import type { Mold, MoldSize } from './pelvic-mold.ts';
import { usePelvicLanguage } from './pelvic-language.tsx';
import { publicUrl } from './public-url.ts';
import { memo } from 'react';

const shaftSections = ['下段','中段','上段'];
const sizeLabels: Partial<Record<MoldSize, string>> = { standard: '单规格', sand: '肤色', black: '黑色' };

type Props = {
  family: MoldFamily;
  size: MoldSize;
  mold: Mold;
  sizes: Map<MoldSize, Mold>;
  onFamily: (family: MoldFamily) => void;
  onSize: (size: MoldSize) => void;
};

export const PelvicMoldControls = memo(function PelvicMoldControls({ family, size, mold, sizes, onFamily, onSize }: Props) {
  const { t } = usePelvicLanguage();
  const textured = family === 'textured';
  return <>
    <figure className="pelvic-prop-preview">
      <img src={publicUrl(`/images/props/${family}-${size}.webp`)} width="640" height="400" decoding="async"
        alt={`${t(moldFamilies[family])} · ${sizeLabels[size]?t(sizeLabels[size]!):size} · ${Math.round(mold.length*1000)} mm`}/>
      <figcaption>{t('模型预览')}<span>{Math.round(mold.length*1000)} mm</span></figcaption>
    </figure>
    <label className="pelvic-target-label" htmlFor="mold-family">{t('道具款式')}</label>
    <select id="mold-family" value={family} onChange={event=>onFamily(event.target.value as MoldFamily)}>
      {Object.entries(moldFamilies).map(([id,label])=><option key={id} value={id}>{t(label)}</option>)}
    </select>
    <label className="pelvic-target-label" htmlFor="mold-size">{t('规格 · 总长')}</label>
    <select id="mold-size" value={size} onChange={event=>onSize(event.target.value as MoldSize)}>
      {[...sizes].map(([size, value])=><option key={size} value={size}>{sizeLabels[size]?t(sizeLabels[size]!):size} · {Math.round(value.length * 1000)} mm</option>)}
    </select>
    {mold.diametersMM && <dl className="pelvic-mold-dimensions" aria-label={t('道具尺寸')}>
      {mold.diametersMM.map((diameter,index)=><div key={shaftSections[index]}>
        <dt>{t(mold.diametersMM?.length===1?'主体直径':shaftSections[index])}{mold.baseWidthMM?` · ${t('直径')}`:''}
          {textured && index===1 && <small> · {t('估算')}</small>}</dt>
        <dd data-gauge={index}>{diameter} mm</dd>
      </div>)}
      {mold.baseWidthMM && <div><dt>{t('底座宽度')}</dt><dd data-base-width>{mold.baseWidthMM} mm</dd></div>}
      {mold.baseDiameterMM && <div><dt>{t('底座直径')}</dt><dd data-base-diameter>{mold.baseDiameterMM} mm</dd></div>}
      {mold.estimatedBaseDiameterMM && <div><dt>{t('底座直径 · 估算')}</dt><dd data-estimated-base-diameter>{mold.estimatedBaseDiameterMM} mm</dd></div>}
      {!textured && mold.massG !== undefined && <div><dt>{t('标称重量')}</dt><dd data-mold-mass>{mold.massG} g</dd></div>}
    </dl>}
    {mold.beads && <dl className="pelvic-mold-dimensions" aria-label={t('拉珠规格')}>
      <div><dt>{t('珠数')}</dt><dd data-bead-count>{mold.beads.count} {t('颗')}</dd></div>
      <div><dt>{t('标注珠径')}</dt><dd data-bead-diameter>{mold.beads.diameterMM} mm</dd></div>
      <div><dt>{t('标称重量')}</dt><dd data-bead-mass>{mold.massG} g</dd></div>
    </dl>}
    {textured && <p className="pelvic-hint" data-mold-reference>{t('图示杆身 {length} mm · 标称重量 {mass} g', {length:mold.bodyLengthMM!,mass:mold.massG!})}</p>}
    {textured && <p className="pelvic-hint">{t('照片显示可弯曲。材质与弯曲力待实测，默认采用偏硬示意。')}</p>}
    {mold.rigid && <p className="pelvic-hint">{t('刚体保形示意 · 整件平移和转动')}</p>}
    {mold.referenceMaterial && <p className="pelvic-hint" data-reference-material>{t('图示材质')} · {t(mold.referenceMaterial)}</p>}
  </>;
});
