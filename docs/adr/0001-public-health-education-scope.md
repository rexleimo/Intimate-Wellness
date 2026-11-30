# ADR 0001：公众健康教育范围与 3D 风险示意边界

- 状态：已接受
- 日期：2026-11-25
- 适用阶段：内部原型

## 背景

项目希望用 3D 解剖动画展示较大异物进入肛肠或子宫后可能造成的组织影响。用户最初希望按深度和直径模拟具体后果。

医学证据支持展示风险机制，但不支持为所有人提供统一的“安全厘米数 / 安全直径”。个体解剖、组织状态、物体形状材质、润滑、受力和操作方式都会改变结果。把示意动画表述为精确预测会产生虚假医学精度。

## 决定

1. 产品定位为成年公众健康教育，不做诊断或个人风险计算。
2. 肛肠与子宫拆成独立模块，不共用深度逻辑或尺寸阈值。
3. 参数变化只输出相对风险与机制解释，不输出安全阈值或个体概率。
4. 使用医学示意风格：半透明、非写实、非色情。
5. Web 交付；Blender 制作场景与动画并导出 glTF，Three.js 负责加载和交互。
6. 当前仅开发内部原型；页面持续显示“未经临床审核”。
7. 公开上线前必须补充临床审核、医学编辑和发布合规评审。

## 后果

### 正面

- 避免把教学动画误当成医疗建议。
- 两个模块可以分别采用符合各自解剖特点的表达。
- 原型可先验证 3D 管线，再逐步增加经审核的情景。
- 不收集用户身体或性健康数据，降低隐私风险。

### 负面

- 不能满足“每厘米精确对应一种损伤”的产品设想。
- 需要为每个情景单独编写机制说明和来源。
- 高精度医学动画仍需要专家审核，不能只靠开发团队判断。

## 证据

- [Rectal Foreign Bodies: What Is the Current Standard?](https://pmc.ncbi.nlm.nih.gov/articles/PMC3577617/)
- [Cleveland Clinic: Is Anal Sex Safe?](https://health.clevelandclinic.org/anal-sex-safety)
- [MHRA: Intrauterine contraception and uterine perforation](https://www.gov.uk/drug-safety-update/intrauterine-contraception-uterine-perforation-updated-information-on-risk-factors)
- [Blender 4.2 glTF 2.0 导出文档](https://docs.blender.org/manual/en/4.2/addons/import_export/scene_gltf2.html)
- [Three.js GLTFLoader](https://threejs.org/docs/#examples/en/loaders/GLTFLoader)
