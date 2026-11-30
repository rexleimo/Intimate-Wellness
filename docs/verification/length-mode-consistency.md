# 全长走行与接触模式一致性修正

日期：2026-11-27。用户指出“全长走行示意”的走向与鼓起效果不一致，短刚体不应呈现长柔性道具的弯曲。

复现发现：顶部模式切换卸载各自的选择状态，透明 M 135 mm 被换回默认柔性 original M 290 mm；两边还使用不同姿态和组织响应，全长视图固定按 5 倍显示腹壁。修正后，共享选择及控制状态，默认全长走行通过适配层复用持续位移接触求解。刚体保持整件直线与原长；长柔性款保留参考路径、小肠接续及完整进退。原有其他教学预设保留自身约束。

retry_budget: 3 remaining: 3

VERDICT:
FILES_REVIEWED:

- `app/contact-study.tsx`: lines 19–138（已修改）：父组件持有道具选择、接触参数、腹壁倍率、播放进度和播放状态；切换传入两视图。
- `app/pelvic-mold-catalog.ts`: lines 12–14（已修改）：共享道具选择类型及默认值。
- `app/pelvic-study.tsx`: lines 65–275（已修改）：受控状态、共享接触参数、默认立位、可选腹壁倍率、复位。
- `app/pelvic-length-animation.ts`: lines 1–67（已修改）：共享时间轴到原全长帧结构的坐标与组织响应适配。
- `app/contact-deformation.ts`: lines 31–74（已修改）：CPU 网格形变与原接触显示使用相同环形面积映射，读数复用同一顶点计算。
- `app/contact-anatomy.ts`: lines 70–109（已修改）：可复用已经构造的原始路径，避免全长模式重复构建。
- `app/contact-mechanics.ts`: lines 6–8、152–164（已修改）：导出保持及退出帧位置，原接触求解规则不变。
- `app/pelvic-simulation.worker.ts`: lines 1–41（已修改）：全长任务传递共享接触参数。
- `app/pelvic-viewport.ts`: lines 19–30、324–400（已修改）：传入显式腹壁倍率，缓存考虑倍率变化。
- `app/pelvic-mold.ts`: lines 67–90（已修改）：实体网格标记，供浏览器直接比较渲染后顶点。
- `app/pelvic-segment-overlay.tsx`: line 45（已修改）：腹壁读数与接触页同用两位小数。
- `app/contact-i18n.ts`: lines 1–50（已修改）：刚体一致性说明的英文翻译。
- `tests/contact-mechanics.test.mjs`: lines 270–321（已修改）：四个真实刚体规格与偏角/刚度变化的逐帧一致性、长柔性小肠及回弹。
- `tests/pelvic-study.test.mjs`: lines 408–472（已修改）：全长 24 规格按款式拆分回归，保留原尺寸、全入、退出及循环断言。
- `README.md`、`CONTEXT.md`（已修改）：同步模式切换、全长共用求解及原比例显示，纠正旧 5 倍默认描述。

CHECKS:

- PASS — 修正前浏览器复现：`python C:\Users\Administrator\AppData\Local\Temp\opencode\nswt-length-mode-repro.py`。切换前 `clear/M/135 mm`，切换后 `original/M/290 mm`，见 `selection-before.json`。
- PASS — `python C:\Users\Administrator\AppData\Local\Temp\opencode\nswt-length-mode-tests.py <group>`，分组为 `original-textured`、`beads-gradient`、`clear`、`silver-straight`、`red`、`catalogue-skin`、`pelvic-core`、`organs`、`contact-core`、`contact-catalogues`、`shared`。各组均成功，去重共 **73 项**：全长与原盆腔 43 项、接触 25 项、器官 5 项。分组完整覆盖 `npm test` 的三个测试文件，未将分批命令记为单次 `npm test`。
- PASS — 四个透明刚体及改变偏角/刚度的 M 款逐帧比较：推进、体内长度、全入状态、实体姿态、组织网格及腹壁数组相同；坐标轴转换后实体坐标完全一致，无降结肠远距形变。各规格保持原始轴长，目录 XL 仍为 186 mm。
- PASS — 一米 30 mm 柔性款和 1.5 米柔性款保留小肠参考走行、腹壁鼓起、完整退出及回弹；原 24 个规格的全长形状、入口余量及循环回归通过。
- PASS — `python C:\Users\Administrator\AppData\Local\Temp\opencode\nswt-length-mode-ui.py`。135 mm M 款跨模式保留，反向更改为 161 mm L 款也保留；8° 偏角、1/5 倍显示、进度和播放状态均保留。同帧实际实体网格最大坐标差 **0 m**；接触与全长腹壁读数均为 **8.49 mm**。
- PASS — 同一浏览器回归检查 1.5 米款到小肠并退出、390×844 手机无横向溢出、多次切换仅剩一个画布、旧渲染器几何计数全部归零、页面及控制台错误为零。
- PASS — `npm run check`，退出码 0。
- PASS — `npm run lint`，退出码 0；0 错误，保留既有 `app/scene.tsx:99` 未使用 `aspect` 的 1 个警告。
- PASS — `npm run build`，退出码 0；保留既有主包大小提示。
- CRG 的影响检查未索引本轮目标，后置差异检查报告 0 符号且 Git 历史不可用；此结果不作为低风险证明。以源代码、逐帧几何和浏览器结果验收。工作区无 Git 元数据，未提交、推送或部署。
- 原始日志、73 项去重清单、JSON、浏览器脚本和桌面/手机截图见 [证据目录](../evidence/length-mode-consistency/)。

CODE:

> const timeline = solveContactTimeline(anatomy, mold, settings, 'prescribed');
>
> const deformed = deformContactPart(part, binding, state, anatomy);
> if (deformed) { points.set(part.id, pelvicAxes(deformed.points)); expansion.set(part.id, deformed.expansion); }

VALIDATION:

APPROVED — score: 1.0, complete: true, missing: []

此验收证明默认持续位移与全长模式在原尺寸、刚体保形、实体走向及组织/腹壁响应上的一致性。可选受力限位及原有非全长预设有各自停止规则，不纳入跨模式逐帧等同断言。组织材料、截面及腹壁耦合仍含假设值；以上结果不构成人体力学预测精度的验证。
