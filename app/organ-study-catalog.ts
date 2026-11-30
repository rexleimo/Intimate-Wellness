export type OrganModule = 'uterus' | 'abdomen' | 'heart';
export type OrganGroup = { id: string; label: string; concepts: string[]; exclude?: string[]; color: string; context?: boolean; note: string };
export type OrganStudyConfig = { id: OrganModule; title: string; subtitle: string; rate: number; rateRange: [number, number];
  stages: [string, number][]; groups: OrganGroup[] };

export const ORGAN_STUDIES: Record<OrganModule, OrganStudyConfig> = {
  uterus: {
    id: 'uterus', title: '子宫与邻近结构', subtitle: '观察宫颈受压、宫腔形变及释放后的组织回弹。', rate: 8, rateRange: [4, 16],
    stages: [['静息', 0], ['逐渐加载', 0.2], ['受压停留', 0.5], ['释放回弹', 0.8]],
    groups: [
      { id: 'uterus', label: '子宫', concepts: ['uterus'], exclude: ['cervix'], color: '#d99b9f', note: '子宫位于膀胱后方、直肠前方。宫腔与宫颈相连，周围韧带和盆底提供支持。' },
      { id: 'cervix', label: '宫颈', concepts: ['cervix'], color: '#f2bd90', note: '宫颈是子宫下部的狭窄连接区。模型用局部形变表示受压与回弹，不给出通行能力或安全阈值。' },
      { id: 'vagina', label: '阴道', concepts: ['vagina'], color: '#ba8baa', note: '阴道上端连接宫颈，前方邻近膀胱、后方邻近直肠。' },
      { id: 'ovaries', label: '卵巢', concepts: ['ovary'], color: '#e9c998', note: '两侧卵巢位于子宫两旁，与输卵管末端邻近。' },
      { id: 'tubes', label: '输卵管', concepts: ['fallopian tube'], color: '#d7aecc', note: '输卵管连接子宫上部与卵巢附近区域，图中保留参考图谱的相对位置。' },
      { id: 'bladder', label: '膀胱', concepts: ['urinary bladder'], color: '#a5c4d6', context: true, note: '膀胱位于子宫前方，与阴道前壁邻近。' },
      { id: 'rectum', label: '直肠', concepts: ['rectum'], color: '#96c7b5', context: true, note: '直肠位于子宫及阴道后方。' },
      { id: 'sacrum', label: '骶骨', concepts: ['sacrum'], color: '#d5cbb9', context: true, note: '骶骨构成盆腔后方的骨性参照。' },
    ],
  },
  abdomen: {
    id: 'abdomen', title: '腹部内部与呼吸', subtitle: '查看腹部内脏的空间关系，以及呼吸时的示意位移。', rate: 12, rateRange: [6, 24],
    stages: [['呼气末', 0], ['吸气', 0.25], ['吸气末', 0.5], ['呼气', 0.75]],
    groups: [
      { id: 'liver', label: '肝脏', concepts: ['liver'], color: '#bd8277', note: '肝脏主要位于右上腹，紧邻膈肌下方。吸气时随膈肌下降产生位移。' },
      { id: 'gallbladder', label: '胆囊', concepts: ['gallbladder'], color: '#a8bc88', note: '胆囊位于肝脏下方，储存和浓缩胆汁。' },
      { id: 'pancreas', label: '胰腺', concepts: ['pancreas'], color: '#e0b292', note: '胰腺横跨后腹部，具有消化和内分泌功能。' },
      { id: 'spleen', label: '脾脏', concepts: ['spleen'], color: '#b39ac9', note: '脾脏位于左上腹、膈肌下方，参与血液过滤和免疫反应。' },
      { id: 'kidneys', label: '肾脏', concepts: ['kidney'], color: '#d29891', note: '两侧肾脏位于腹膜后，运动幅度与前方较活动的肠段不同。' },
      { id: 'small-bowel', label: '小肠', concepts: ['small intestine'], color: '#d2b394', note: '小肠盘曲于腹腔内，图中保留原始肠段形状，轻微波动仅表示教学示意的蠕动。' },
      { id: 'colon', label: '结肠', concepts: ['cecum', 'ascending colon', 'transverse colon', 'descending colon', 'sigmoid colon', 'rectum'], color: '#8fc5b2', note: '结肠围绕部分小肠分布，包含升结肠、横结肠、降结肠和乙状结肠。' },
    ],
  },
  heart: {
    id: 'heart', title: '心脏搏动与血流', subtitle: '观察四个心腔的收缩节律，以及肺循环和体循环的血流方向。', rate: 72, rateRange: [40, 120],
    stages: [['舒张充盈', 0], ['心房收缩', 0.15], ['心室收缩', 0.4], ['心室舒张', 0.8]],
    groups: [
      { id: 'ra', label: '右心房', concepts: ['right cardiac atrium'], color: '#87b9dc', note: '右心房接收来自体循环的静脉血，经三尖瓣流入右心室。' },
      { id: 'rv', label: '右心室', concepts: ['right ventricle'], color: '#75a9d0', note: '右心室收缩时，血液经肺动脉瓣和肺动脉干流向肺。' },
      { id: 'la', label: '左心房', concepts: ['left cardiac atrium'], color: '#dfa5ab', note: '左心房接收肺静脉返回的含氧血，经二尖瓣流入左心室。' },
      { id: 'lv', label: '左心室', concepts: ['left ventricle'], color: '#d17e87', note: '左心室收缩时，血液经主动脉瓣进入主动脉并流向体循环。' },
      { id: 'valves', label: '心脏瓣膜与室间隔', concepts: ['aortic valve', 'pulmonary valve', 'mitral valve', 'tricuspid valve', 'interventricular septum'], color: '#e6c7a4', note: '瓣膜保持血流单向，室间隔分开左右心室。瓣膜网格用于结构定位，未模拟瓣叶开闭。' },
      { id: 'aorta', label: '主动脉', concepts: ['aorta'], color: '#c47b83', context: true, note: '主动脉把左心室泵出的血液送向体循环。' },
      { id: 'pulmonary', label: '肺动脉干', concepts: ['pulmonary trunk'], color: '#7bb9d6', context: true, note: '肺动脉干把右心室泵出的血液送向肺循环。' },
      { id: 'veins', label: '腔静脉与肺静脉', concepts: ['superior vena cava', 'inferior vena cava', 'pulmonary vein'], color: '#a7aacd', context: true, note: '腔静脉回流至右心房，肺静脉回流至左心房。血管在当前视野边界处截断显示。' },
    ],
  },
};
