# 盆腔接触原型：未通过验收

> 历史失败记录，已由 [最终入口与展开软件验收](pelvic-entry-contact.md) 取代。原失败日志与截图保留；下文浅位停止和刚度失败属于早期实现。

日期：2026-11-27。用户要求的真实、可信进入与撑开效果**尚未实现**。肠道保留已认可的行为。本记录撤销旧人工顶端位移版本的完成结论，不以工程检查或局部回归通过代替物理效果验收。

## 当前结果

- 已撤掉人工顶端位移滑块、按深度拉长、整组器官平移及旧 `contact-accommodation.ts`。
- 新增离散壁面和道具的双向 XPBD 接触原型，柔性长度/弯曲约束参与求解；局部位移缓冲驱动原始显示网格。入口标记改用实际离散轮廓，避免由平均应变放大成粗圆环。接触线每三行取样，仍能查看实际壁面轮廓。
- 修正输入时钟、可变步长惯性、失败试探的完整状态恢复、剩余时间松弛与从实际深度退出；移除直接接受失败退出目标的兜底。补齐环向、纵向、斜边应变检查。
- 这些检查暴露原型缺陷：默认红黑 M 仅约 4.0 mm、透明 M 仅约 2.2 mm 即停。前一版较深结果含漏检的数倍环向拉伸，不能继续作为有效结果。当前浅位停止同样不能解释为人体通行极限。
- 刚度对照仍失败：在相同根部位置且进入超过 10 mm 的比较条件无法满足。保留失败用例，不降低深度门槛或放宽应变/接触容差制造通过。
- 缺少可信的壁面展开、支撑模型和原始三角网格穿透验证。静态外表面推导的扁平截面、线性弹性与邻近位移传递不足以支持当前所要求的效果；校准与模型修正均未完成。
- 页面标记形变验收未完成。全部改动仅本地；未提交、推送、部署或发布版本。

retry_budget: 3 remaining: 2

VERDICT:
FILES_REVIEWED:

- `app/pelvic-contact-solver.ts`: lines 1–289（修改）——壁面/道具、单边接触、反力、子步、回滚、场值与网格输出。
- `app/pelvic-elastic-system.ts`: lines 1–112（新增）——弹性约束、阻尼、变步长惯性与单边投影。
- `app/pelvic-contact-surface.ts`: lines 1–53（新增）——扁平截面周向绑定与邻近组织的局部位移传递。
- `app/uterine-contact-anatomy.ts`, `app/contact-mechanics.ts`, `app/contact-types.ts`（修改）——独立盆腔分流、截面估计、退出与失败阶段；原肠道求解保留。
- `app/contact-viewport.ts`, `app/contact-pelvic-path.ts`, `app/contact-deformation.ts`（修改）——CPU 显示、局部标记、实际入口轮廓与同帧读数。
- `app/contact-study.tsx`, `app/contact-readouts.tsx`, `app/contact-medical-evidence.tsx`, `app/contact-i18n.ts`（修改）——删除人工输入，更新停止原因、公式、模型状态及双语。
- `app/contact-simulation.worker.ts`, `app/use-contact-simulation.ts`（修改）——传递原始盆腔表面、中心线与位移缓冲。
- `tests/contact-mechanics.test.mjs`, `tests/pelvic-contact.test.mjs`, `package.json`（修改）——撤掉已被否定的位移情景断言，增加真实接触因果与失败回归，保留独立宫腔/肠道测试。
- `app/contact-accommodation.ts`（删除）；README、CONTEXT、MOTION、需求与 ADR（修改）——撤销旧完成结论并记录当前失败。
- 全部源文件的实际行数与状态：[reviewed-files.json](../evidence/pelvic-contact-prototype/reviewed-files.json)。无 Git 元数据，无法提供 Git 差异基线。

CHECKS:

- PASS — `npm run check`、`npm run lint`、`npm run build`。Lint 保留既有 `app/scene.tsx:99` 未使用变量警告；构建保留既有主包大小提示。
- PASS — `python .../nswt-pelvic-contact-tests.py core`，6 项：质量中心、单边接触、变步长惯性、无接触静息、受阻帧时钟及局部显示/读数。
- PASS — `python .../nswt-pelvic-contact-tests.py clear`，4 个透明规格逐帧有限值、长度/刚体姿态、应变/接触容差、退出及静息恢复；该次执行在拆成独立规格用例前，日志为 1 个目录测试。`original/M` 独立用例也通过。没有声称全部 24 个新盆腔时间轴通过。
- FAIL — `python .../nswt-pelvic-contact-tests.py stiffness`，1 项；首个错误为 `AssertionError: compare the same imposed root position`。默认及偏硬款均未达到测试要求的相同深入位置。该失败与当前浅位停止一致。
- PASS — 既有接触核心 21 项、两模式共享 2 项、原目录 1 项（24 个规格）、器官 5 项，分别以 `nswt-uterine-tests.py contact-core|shared|catalogue|organs` 执行。旧器官测试中的其他周期不属于当前新开放模块。
- PASS（仅软件 UI）— `python .../nswt-pelvic-elastic-ui.py default` 与 `clear`：人工滑块删除、局部表面实际提交、附件/骶骨静止、135 mm 刚体零弯折、退出静息、双语、390×844 无横向溢出及旧渲染器资源归零；无页面错误。实际截图仍为浅位停止，物理效果未通过。
- PASS — `python .../nswt-length-mode-ui.py`：肠道两视图同帧道具网格差 0 m，腹壁均 8.49 mm；选择、参数、倍率、进度和播放保持；长柔性小肠走行、退出、手机及释放通过。
- INCOMPLETE — `npm run test:contact` 和旧全目录组在工具 55 秒限制内未完成，不能当成通过；已运行上述聚焦分组。完整 `npm test` 未运行，新盆腔测试已有确定失败。
- INCONCLUSIVE — CRG `detect_changes` 未索引目标源符号，且无 Git 历史；0 影响/风险不是风险证明。
- 原始日志、两种失败/通过状态、截图、浏览器 JSON、探测脚本：[本轮证据](../evidence/pelvic-contact-prototype/)。

CODE:

> const strainLimited = strainRatio() > 1;
>
> const comparable = soft.flatMap((frame, index) => frame.inside > 0.01 && Math.abs(frame.advance - firm[index].advance) < 1e-10 ? [index] : []);
>
> assert.ok(comparable.length > 0, 'compare the same imposed root position');

VALIDATION:

REJECTED — score: 0.4, complete: false,
missing:

- 用户要求的可信进入、展开与撑开效果。
- 合理支持条件下、同位移深入后的柔性刚度响应。
- 原始显示三角网格的独立穿透检查、接触前静止和全过程实际画面验收。
- 全部 24 个原规格在最终求解器上的完整数值和退出验收。

next_actions:

- 先修正壁面展开和支持边界的物理表示，明确静态外表面与实际内腔的差异；需要依据或实验，不继续指定顶端位移。
- 在可控加载条件下验证收敛、长度保持及同位置刚度响应，再回到实际规格；保留当前失败回归。
- 独立测量道具与原始显示三角网格的穿透，并审查完整进退画面；离散壳残差不能替代。
- 代表规格通过后再运行完整 24 规格验收；肠道继续单独回归。

## 版本记录

Version Impact: patch

Recommended Version: no change（保持 v0.1.0，未通过验收、不发布）

Why: 当前工作为纠正被否定的行为与显示，核心盆腔效果仍未完成，不生成成功发布记录。

Release Notes:

- 撤销人工拉长与整组平移，修正入口标记、停止说明及时间积分。
- 保留原规格、失败回归与肠道已认可效果；盆腔仍未通过验收。
