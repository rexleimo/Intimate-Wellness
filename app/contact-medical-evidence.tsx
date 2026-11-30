import { usePelvicLanguage } from './pelvic-language.tsx';

export function ContactMedicalEvidence({ pelvic = false }: { pelvic?: boolean }) {
  const { t } = usePelvicLanguage();
  return <details className="contact-equations contact-medical-evidence">
    <summary>{t('医学依据与真实 MRI')}</summary>
    <p>{t(pelvic ? '壁面和道具通过接触约束相互作用，柔性姿态参与计算。材料、支撑与邻近组织传递仍为降阶近似，尚未经人体加载影像验证。' : '器官轴线的夹角不等于道具的局部折角。柔性款当前沿参考路径贴合，并未求解道具与组织的自由弯曲平衡。')}</p>
    {pelvic && <p>{t('前、后和侧穹窿围绕宫颈，阴道壁外的腹膜空间保持独立。分区几何与腹壁传力为机制原型，尚未通过人体加载影像验证；主动兴奋未建模。')}</p>}
    {pelvic ? <ul>
      <li><a href="https://training.seer.cancer.gov/cervical-uterine/anatomy/" target="_blank" rel="noreferrer">NCI / SEER · Female pelvic anatomy</a>
        <p>{t('宫颈周围有前、后和侧穹窿。Douglas 腔位于子宫与直肠之间，不是阴道腔直接延续的大通道。')}</p></li>
      <li><a href="https://my.clevelandclinic.org/health/body/22469-vagina" target="_blank" rel="noreferrer">Cleveland Clinic · Vagina · 2025</a>
        <p>{t('兴奋可改变阴道长度、宽度和宫颈位置；科普范围不能直接作为当前道具的容纳参数。')}</p></li>
      <li><a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC28302/figure/F3/" target="_blank" rel="noreferrer">Schultz et al. · BMJ 1999 · MRI</a>
        <p>{t('小样本影像显示深部进入可占据阴道穹窿，并伴随子宫位置上移；未观察到性唤起时子宫体积增大。文中约 120° 指阴茎体与其根部的关系，不能套用为道具折角。')}</p></li>
      <li><a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC6211784/" target="_blank" rel="noreferrer">Appelbaum et al. · 2018 · T2 MRI</a>
        <p>{t('凝胶扩张 MRI 支持较窄下段、楔形过渡区及较宽穹窿区。107 次扫描中 100 次纳入定性、89 次纳入定量分析；研究不建立通用容量或粗道具通行尺寸。')}</p></li>
      <li><a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC4916004/figure/F5/" target="_blank" rel="noreferrer">Luo et al. · 2016 · MRI</a>
        <p>{t('80 人研究显示阴道分段走向和尺寸存在明显个体差异。相对水平线的 90° 是轴线方向，并非局部直角弯折。')}</p></li>
      <li><a href="https://www.nature.com/articles/s44294-024-00047-7" target="_blank" rel="noreferrer">Dubik et al. · 2025 · Biomechanics review</a>
        <p>{t('组织具有非线性、黏弹性及方向差异；现有数据不足以用一个模量验证全部大变形。当前反力和压力仍是未校准的模型值。')}</p></li>
      <li><a href="https://doi.org/10.1002/mp.16810" target="_blank" rel="noreferrer">Zhang et al. · 2024 · 3D ultrasound</a>
        <p>{t('仅核查公开摘要：16 名脱垂患者的研究同时记录压力、体积和三维形状，提示需要加载验证；不能直接外推为健康人群的兴奋参数。')}</p></li>
      <li><a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC2471397/" target="_blank" rel="noreferrer">Harlaar et al. · 2008 · Pelvic anatomy</a>
        <p>{t('后穹窿与 Douglas 腔之间隔有阴道壁及腹膜。经阴道腹腔手术的通路不能画成正常开放通道。')}</p></li>
      <li><a href="https://my.clevelandclinic.org/health/symptoms/21819-abdominal-distension-distended-abdomen" target="_blank" rel="noreferrer">Cleveland Clinic · Abdominal distension · 2026</a>
        <p>{t('腹部膨隆有多种原因，不能凭外形认定存在相通空腔。当前没有与本模型匹配的插入深度—腹壁隆起加载验证。')}</p></li>
    </ul> : <ul>
      <li><a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC3655371/" target="_blank" rel="noreferrer">Magnetic endoscope imaging · 2013</a>
        <p>{t('临床磁定位可观察肠镜成袢，实际走向会随器械和肠道一起改变。磁定位不是 X 光，也不是本模型的患者数据。')}</p></li>
      <li><a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC3735733/" target="_blank" rel="noreferrer">Mechanical analysis of colonoscopy · 2013</a>
        <p>{t('插入力、器械刚度和组织约束共同决定弯曲；静态图谱中心线不能单独证明某一道具可以按该走向通过。肠镜证据也不能直接外推至粗道具。')}</p></li>
    </ul>}
  </details>;
}
