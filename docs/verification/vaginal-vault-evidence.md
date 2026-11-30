# 女性盆腔路径、位移情景与医学依据修正

> 撤销：用户随后否定本版子宫效果。指定顶端位移与整组器官平移不能满足接触驱动要求；下文日志仅作历史记录，其中“通过”不再作为子宫效果交付依据。当前状态见 [未通过记录](pelvic-contact-prototype.md)。

日期：2026-11-27。验收范围为软件拓扑、显示/读数一致性、来源可核查及既有功能回归；**不包括尚未完成的人体大变形定量验证**。

用户质疑原子宫模式中粗道具全入、近 90° 弯折及全长走向的医学准确性。审查发现原柔性实体直接贴合阴道—宫颈—宫腔中心线，弯曲能量不决定自由形状；默认位移控制可绕过材料约束继续到宫底。现改为默认阴道—后穹窿路径，宫颈/宫腔独立定位，并以显式输入演示阴道顶端位移；不以自动穿过宫颈或放大子宫体积实现容纳。

retry_budget: 3 remaining: 3

VERDICT:
FILES_REVIEWED:

- `app/contact-anatomy.ts`: lines 1–70（已修改）：加载原始网格并接入盆腔路径适配。
- `app/uterine-contact-anatomy.ts`: lines 1–58（新增）：阴道表面分层中心、后穹窿估计、独立宫颈/宫腔与五个标记。
- `app/contact-stations.ts`: lines 1–18（新增）：共享弧长、切线和标架构建，肠道原计算保持一致。
- `app/contact-accommodation.ts`: lines 1–28（新增）：显式顶端位移、入口方向固定、当前路径及轴向假设能量。
- `app/contact-mechanics.ts`: lines 1–187（已修改）：当前路径的接触/姿态、变形后的弯曲积分长度与偏角、情景终点和反力/储能。
- `app/contact-types.ts`: lines 1–25（已修改）：盆腔参考、位移权重属性及帧内顶端位移/路径长度。
- `app/contact-deformation.ts`: lines 1–86（已修改）：CPU 与 GPU 共用纵向权重；随顶端移动的器官不径向放大，不伪造独立应力；占位使用当前伸展后的弧长。
- `app/contact-viewport.ts`: lines 1–238（已修改）：同帧 GPU 位移、当前路径、参考标记及情景取景；接触截面使用当前路径的标架。
- `app/contact-pelvic-path.ts`: lines 1–49（新增）：宫颈/宫腔参考线、双语标记/引线及标签资源释放。
- `app/contact-shape-metrics.ts`: lines 1–27（新增）：实际显示轴线的转向、曲率半径及局部截面折叠识别。
- `app/contact-medical-evidence.tsx`: lines 1–25（新增）：原始 MRI、阴道力学综述、肠镜磁定位及证据适用边界。
- `app/contact-study.tsx`: lines 1–293（已修改）：默认盆腔说明、位移输入、路径图例和弯曲读数；偏硬选项不再声称未实现的延迟弯曲。
- `app/contact-readouts.tsx`: lines 1–26（已修改）：径向应变明确命名，未求解的宫颈/子宫应力显示横线。
- `app/use-contact-simulation.ts`: lines 1–35（已修改）：Worker 传递盆腔元数据，解剖情景纳入异步结果匹配。
- `app/pelvic-study.tsx`: lines 321–500（已修改）：原全长视图增加医学资料、弯曲读数及几何提示，原进退/定位控制保留。该既有文件继续承担单个旧视图控制器职责，500 行未因本轮另建并行控制器；本轮新增职责已分入独立模块。
- `app/contact-i18n.ts`: lines 1–66、`app/contact-study.css`: lines 1–46（已修改）：双语说明及沿用现有设计的文献入口样式。
- `tests/contact-mechanics.test.mjs`: lines 1–507（已修改）：新增六项盆腔/曲率/能量回归；原宫腔用显式参考适配保留旧断言。该测试文件继续按同一接触求解领域覆盖实际目录组合，超过软行数预算的主要内容是既有与新增断言，没有新增测试框架或第二份求解规则。
- `README.md`、`CONTEXT.md`、`MOTION.md`、当前需求、ADR 0005/0006、医学资料记录（已修改/新增）：同步拓扑、指定轴向运动和医学定量工作的未完成边界。

CHECKS:

- PASS — 原实现数值审查：`node --experimental-transform-types C:\Users\Administrator\AppData\Local\Temp\opencode\nswt-uterine-audit.mjs`。原路径总长约 120.4 mm，135 mm 刚体与 290 mm 柔性款的默认位移均分配尖端到 `uterus`；这只能证明原路径规则，不证明医学通行能力。原始输出见 `anatomy-before.json`。
- PASS — `python C:\Users\Administrator\AppData\Local\Temp\opencode\nswt-uterine-tests.py <group>`，全部 11 组成功：`contact-core`、`contact-catalogues`、`shared`、`pelvic-core`、`original-textured`、`beads-gradient`、`clear`、`silver-straight`、`red`、`catalogue`、`organs`。去重 **79 项**：接触 31 项、原盆腔/全长 43 项、器官 5 项，完整覆盖当前 `npm test` 的三个文件；实际执行为分组，未冒充单次全量命令。
- PASS — 新默认阴道路径的 24 个原规格完整进退、有限场值、长度记账和刚体保形；尖端只会是体外、阴道或穹窿，不分配到宫颈/子宫。原独立宫腔参考的细轮廓、闭合宫底及材料约束断言继续通过。
- PASS — 子宫原始顶点只作同量纵向位移，横向与前后坐标不变，无径向体积放大；独立压力/应变不伪造，固定骶骨不动。顶端位移前后入口方向不变，退出后指定轴向位移归零。阴道伸展后的占位等于同帧体内长度，不再沿用静息弧长。
- PASS — 全入检查包含 135 mm 原始刚体全部顶点相对入口平面的距离；在显式 60 mm 位移假设情景中整件越过入口。该情景的“全入”不解释为 60 mm 具有临床依据或该道具可在人体如此容纳。1.5 米款不会被强制全入。
- PASS — 曲率回归区分整体 90° 转向与局部曲率半径，不把两者混为一谈；截面过厚导致 `R ≤ r` 时提示几何折叠。另验证有顶端位移时偏角仍影响当前参考路径的弯曲能，积分使用变形后的局部弧长。
- PASS — `node --experimental-transform-types C:\Users\Administrator\AppData\Local\Temp\opencode\nswt-uterine-vault-probe.mjs`。HRA 静息阴道路径约 80.62 mm；默认 24 mm 位移情景下当前路径约 101.83 mm，原柔性 M 款显示最大转向约 **40.37°**、最小曲率半径约 **23.61 mm**；透明刚体转向 **0°**。这些是模型画面测量，不是人体正常值。0/24/40/60 mm 的各情景见 `accommodation-scenarios.json`。
- PASS — `python C:\Users\Administrator\AppData\Local\Temp\opencode\nswt-uterine-vault-ui.py`。五个标记和两条不同用途的路径出现；GPU 实际提交的位移统一为当前 0.024 m；宫颈/子宫位移权重为 1、骶骨为 0。默认尖端位于穹窿、刚体保持直线，语言切换保留状态。
- PASS — 同一浏览器回归包含显式位移情景的原尺寸全入、退出回落、复位恢复 24 mm、暂停冻结进度、390×844 手机无横向溢出；多次情景切换及模块切换后，所有旧渲染器几何与贴图计数归零，零页面/着色器错误。标签初版发现 1 个共享 Sprite 几何残留，已改为自有几何并释放后复验通过。
- PASS — `python C:\Users\Administrator\AppData\Local\Temp\opencode\nswt-length-mode-ui.py`。保留道具/规格、8° 偏角、倍率、进度和播放状态；肠道两模式网格坐标差 0 m，腹壁读数均 8.49 mm；长柔性小肠走行、退出、手机和旧资源释放继续通过，见 `bowel-mode-browser.json`。
- PASS — `npm run check`、`npm run lint`、`npm run build` 均退出码 0。Lint 保留原 `app/scene.tsx:99` 的 1 个 `aspect` 未使用警告；构建保留既有主包大小提示。
- PASS — 按当前 `MOTION.md` 人工门检查减少动态效果、暂停、复位和模块状态释放；指定的轴向情景运动已在合同中明示，不声称是新求得的支持组织动态响应。
- CRG 更新及前后影响检查未索引目标源文件，Git 历史不可用；未把 0 影响结果当作风险证据。当前目录无 Git 元数据，未提交、推送或部署。
- 证据：[日志、JSON、脚本与截图](../evidence/vaginal-vault-evidence/)。医学来源与解释：[资料核对](../research/pelvic-contact-evidence.md)。

CODE:

> const accommodation = createContactAccommodation(anatomy);
>
> const activeCurvatures = accommodated?.lift ? bendingCurvatures(activeStations, settings.angle) : curvatures;
>
> const { pose, clearance } = contactPose(contact.stations, profile, advance, settings.angle);

VALIDATION:

REJECTED — score: 0.0, complete: false, missing: [用户要求的接触驱动变形未实现；人工拉长与整组平移已被否定]

next_actions: 移除指定运动，建立并验证实际接触、组织展开及道具自由形状；参见当前记录。

以上裁定仅针对本轮软件修正、资料可追溯及回归完整性。**人体大变形和自由弯曲定量验证仍未完成**：当前姿态仍为路径贴合，顶端位移为指定情景，支持刚度及径向本构含假设，未求解完整三维接触/自接触和器械—组织双向形状平衡。软件通过不证明个体容量、真实压力或医学通行能力。
