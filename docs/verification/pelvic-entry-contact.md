# 盆腔入口与展开：本地软件验收

> **完成裁定已撤回（2026-11-27 后续反馈）。** 用户明确再次否定效果；首次穹窿接触即锁定深度、穹窿拓扑及分区支持未得到充分验证，盆腔尚无腹壁传力。下文 `APPROVED` 及测试数仅保留为当时程序规则的历史记录，不能代表当前需求验收。当前状态为 **REJECTED / complete: false**，依据见 [医学证据复核](../research/pelvic-anatomy-and-accommodation.md) 和 [ADR 0009](../adr/0009-pelvic-evidence-reassessment.md)。

2026-11-27。替代 [早期原型失败状态](pelvic-contact-prototype.md)。本轮修正入口浅位停住、显示壁面穿透、柔性杆长度/尖端质量与顶端保持控制。软件机制检查通过；用户对最终画面的确认尚未记录，人体量化精度未经验证。

## 实际结果

- 默认原红黑 M 保留 290 mm 全长，浏览器当前模型峰值体内长度 82.5 mm，顶端状态为 `At the modeled vaginal vault`；能够连续进入、保持、退出，末帧体内长度为零、壁面回到静息。该数值是当前假设及停止策略的结果，不是人体容量结论。
- 透明 M 保留 135 mm，弯曲角 0.0°，最终浏览器模型峰值体内长度 78.5 mm，显示 `At the modeled vaginal vault`；退出恢复静息。原 160 次迭代预算会在约 33.8 mm 数值停止；刚体上限改为 320 后通过深入、实际顶端接触和完整退出检查。柔性上限仍为 160，接触/材料接受界限不变。
- 默认款浏览器最大阴道壁位移约 22.96 mm，子宫局部最大位移约 3.32 mm；附件、输卵管和骶骨保持静止。没有按播放深度指定顶端或整组上移。
- 显示内壁直接使用求解节点，入口为开放环。独立显示检查覆盖代表柔性/刚体款的推进、保持及退出帧，穷举内壁顶点、边中点和面中心，间隙容差为 0.15 mm。
- 接触接受容差仍为 0.1 mm，材料应变界限未提高，杆段相对长度残差必须不超过 0.001。同位置、同进给速度且进入超过 10 mm 后，改变道具刚度会改变求解姿态。
- 桌面、390×844 中文手机、播放不重算及旧场景几何/纹理归零通过。肠道两视图网格差 0 m，腹壁均 8.49 mm，长柔性小肠走行与退出保留。
- 最终默认浏览器首次准备单次测得 29.266 s（含页面资源及渲染准备）；旧 6.9 s 数字属于此前更粗接触实现。多个页面同时求解的一次透明款检查在 45 s 时仍为 68%，无页面错误；单独重跑通过。首次准备不能宣称即时或保证所有设备延迟。
- 刚体预算调整后，透明 M 完整数值目录测试约 63.9 s，含深入表面穷举的测试约 87.9 s。55 s 执行时限曾导致测试超时，不能将其记作失败或通过；足够时限下两项均通过。浏览器直接工具请求也曾超时；保留独立进程执行结果 `clear-ui-runner.json`（exitCode 0）及最终 `clear-browser.json`，重新核对了实际截图。

## 复现

证据目录包含测试包装器及浏览器脚本。脚本内本地工程、Chromium 路径需按机器调整。项目根目录运行：

```text
python docs/evidence/pelvic-entry-contact/nswt-pelvic-contact-tests.py core
python docs/evidence/pelvic-entry-contact/nswt-pelvic-contact-tests.py primitive
python docs/evidence/pelvic-entry-contact/nswt-pelvic-contact-tests.py original/M
python docs/evidence/pelvic-entry-contact/nswt-pelvic-contact-tests.py surface-original
python docs/evidence/pelvic-entry-contact/nswt-pelvic-contact-tests.py surface-clear
python docs/evidence/pelvic-entry-contact/nswt-pelvic-contact-tests.py stiffness
python docs/evidence/pelvic-entry-contact/nswt-pelvic-entry-ui.py
python docs/evidence/pelvic-entry-contact/nswt-pelvic-elastic-ui.py clear
python docs/evidence/pelvic-entry-contact/nswt-length-mode-ui.py
```

24 规格逐项组名及结果见 `test-<family>-<size>.txt`；全部使用最终求解器。未声称完整 `npm test` 一次性运行通过。

retry_budget: 3 remaining: 3

VERDICT:
FILES_REVIEWED:

- `app/pelvic-contact-solver.ts`: lines 1–329（修改）——支撑、接触、长度/应变接受、回滚、顶端停止、保持与退出。
- `app/pelvic-elastic-system.ts`: lines 1–161（修改）——张力纤维与全局杆长约束。
- `app/pelvic-wall-geometry.ts`: lines 1–75（新增）——开放入口、共享内壁及完整接触采样。
- `app/uterine-contact-anatomy.ts`: lines 1–70（修改）；`app/pelvic-contact-surface.ts`: lines 1–67（修改）——材料参考假设、原图谱局部传递。
- `tests/pelvic-contact.test.mjs`: lines 1–230（修改）——完整目录、原理、显示、顶端反转与同位置刚度回归。
- 其他接触查询、体积、取景及界面文件的当前行数和 SHA-256 见 [reviewed-files.json](../evidence/pelvic-entry-contact/reviewed-files.json)。目录无 Git 元数据，无法提供历史 Git 差异。

CHECKS:

- PASS — `npm run check`, `npm run lint`, `npm run build`。Lint 仅保留既有 `scene.tsx:99` 未使用变量警告；构建保留既有主包大小提示。
- PASS — `nswt-pelvic-contact-tests.py` 的 24 个独立规格、`core` 6 项、`primitive` 4 项、`surface-original` 4 项、`surface-clear` 1 项、`stiffness` 1 项；共 40 项。
- PASS — 最后一次刚体迭代修正后重跑四个透明目录规格、`core` 和加强了顶端接触断言的 `surface-clear`；其他 20 个柔性规格的迭代预算和执行路径保持不变，未无理由重复长套件。
- PASS — `nswt-uterine-tests.py contact-core` 21 项及 `shared` 2 项；共 23 项。
- PASS — `nswt-pelvic-entry-ui.py`、`nswt-pelvic-elastic-ui.py clear`、`nswt-length-mode-ui.py`；完整播放、原长刚体、双语手机、肠道和资源释放。独立重跑结果与超时诊断均保存。
- INCONCLUSIVE — CRG 分析 13 个文件但未识别目标符号；Git 历史不可用。零图谱风险分数不作为风险证明，使用直接源文件审查和数值/浏览器验证。
- NOT RUN — 完整 `npm test`；本轮使用上述聚焦组，未扩大为未运行套件的通过声明。

CODE:

> const materialPerimeter = Math.max(...sections.map(([a, b]) => Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)))));
>
> if (blocked && boundaryDepth !== undefined) hold(dt);
>
> assert.ok(comparable > 0, 'compare the same imposed root position');

VALIDATION:

APPROVED — score: 1.0, complete: true, missing: []

此裁定限于明确假设下的软件机制、所列回归和浏览器行为。目录测试检查已接受帧的容差、原尺寸和完整退出，不要求所有规格都能完全进入，也不证明每种尺寸均达到物理最深可行位置；透明 M 另外通过实际顶端接触回归。人体材料/支撑校准、主动兴奋生理、切向接触、自接触和连续表面无穿透证明不在通过范围；未获得用户最终画面认可，不替用户签署效果验收。有限采样和原图谱导出内壁不得被描述成人体加载影像验证。

Version Impact: patch

Recommended Version: no change（本地保留 v0.1.0；若发布本修复，建议 v0.1.1）

Why: 兼容原目录与双模块操作的行为修复，本轮未提交或发布。

Release Notes:

- 修正入口展开、共享壁面接触、柔性杆长度和实际顶端停止。
- 保留全部原尺寸、透明刚体、肠道全长/小肠/腹壁、双语与手机支持。

[测试日志、浏览器 JSON 与截图](../evidence/pelvic-entry-contact/) · [ADR 0008](../adr/0008-pelvic-entry-contact.md)
