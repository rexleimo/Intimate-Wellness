# 小肠走行与腹壁鼓起恢复：验收

日期：2026-11-27。用户截图为一米直杆、主体直径 30 mm；反馈当前页面未显示到小肠的位置，且原腹壁鼓起效果消失。

本记录对应腹壁恢复时的历史验收。随后短刚体的远距接触错误已修复，当前接触页默认腹壁为 1∶1、5 倍可选；后续结果见 [刚体接触修正验收](rigid-contact-locality.md)。

原因：新接触适配器截断在回盲部，未复用已有小肠接续路径；新视口也未加载既有腹壁表面及其响应。当前恢复的是肠道模块内的走行示意和腹壁响应，不增加独立腹部模块。

retry_budget: 3 remaining: 3

VERDICT:
FILES_REVIEWED:

- `app/contact-types.ts`: lines 1–21（已修改）：小肠示意起点、腹壁表面和同帧位移数据。
- `app/contact-anatomy.ts`: lines 67–109（已修改）：复用 `buildDistanceRoute`，原始切口接续回肠末端、回肠、空肠；截面与器官归属一致，保留回盲部参考位置，并转换参考皮肤表面。
- `app/contact-abdomen.ts`: lines 1–15（新增）：坐标适配，复用已有腹壁影响场及阻尼响应。
- `app/pelvic-abdomen.ts`: lines 1–75（已修改）：收窄到实际使用的通道输入，纯数值平滑依赖，相同肠壁输入复用影响目标，继续推进阻尼响应。
- `app/contact-mechanics.ts`: lines 37–170（已修改）：受力模式以回盲部截断，位移演示可进入小肠；同帧腹壁更新及缓冲复用，缓存准静态稳定停止位置，反向运动清除停止缓存。
- `app/contact-simulation.worker.ts`、`app/use-contact-simulation.ts`（已修改）：传递回盲边界、皮肤表面和腹壁帧缓冲；不传递全量组织网格。
- `app/contact-viewport.ts`: lines 1–213（已修改）：复用原腹壁视图、原 5 倍画面放大，腹壁可见性及取景，前方/侧方方向和资源清理。
- `app/contact-study.tsx`: lines 48–254（已修改）；`app/contact-i18n.ts`（已修改）：默认腹壁开关、原位移读数、小肠状态、路径示意说明与双语。
- `tests/contact-mechanics.test.mjs`: lines 1–287（已修改）：20 项数值/几何回归，包含原规格、小肠实际占位及组织形变、腹壁响应、稳定停止和反向释放。
- `README.md`、`CONTEXT.md`、当前需求与 ADR（已修改）：同步两种控制的不同边界、图谱接续适用范围及腹壁显示约定。

CHECKS:

- PASS — `npm run check`，退出码 0。
- PASS — `npm run lint`，退出码 0。79 个目标，0 错误；旧 `app/scene.tsx:99` 的 1 个未使用变量警告保留。
- PASS — `npm exec --no -- oxlint app/contact-types.ts app/contact-abdomen.ts app/contact-anatomy.ts app/contact-mechanics.ts app/contact-simulation.worker.ts app/use-contact-simulation.ts app/contact-viewport.ts app/contact-study.tsx app/contact-i18n.ts app/pelvic-abdomen.ts tests/contact-mechanics.test.mjs`：11 个目标，0 警告、0 错误。
- PASS — 全部 20 项接触测试分组完成：`python C:\Users\Administrator\AppData\Local\Temp\opencode\nswt-contact-small-bowel-tests.py mechanics` 为 16 项；同脚本 `force` 按 `all 24` 名称模式选中 4 项目录组合测试，包含两种控制、两个模块各 24 个规格。两组不重叠，无跳过；单独运行 `prescribed` 的 2 项属于重复复测，不计入总数。
- PASS — 同脚本 `legacy` 执行原肠道的 `skin surface|full-length playback` 两项：原全长进退、皮肤局部鼓起/迟滞/回落均通过。接触 20 项与这两项合计 22 项唯一用例。
- 原先 4 项目录组一次超过 55 秒工具时限；发现准静态受阻位置被每帧重新二分搜索。按位置/运动方向缓存后，相同停止目标无爬行且反向可退出，原腹壁动态回归仍通过；随后目录组 4/4 完成，未将超时记作通过。
- PASS — `python C:\Users\Administrator\AppData\Local\Temp\opencode\nswt-contact-small-bowel.py`：1000 mm/30 mm 直杆的尖端为 Terminal ileum，整件全入；1500 mm 款尖端为 Ileum。小肠部分有真实所属截面的占位和形变，不只更换文本。腹壁默认显示、可开关，退出后回落；手机无横向溢出，无页面/着色器错误，模块切换后旧渲染器几何体归零。
- 同一浏览器验收中，腹壁读数为约 3.24 mm，实际显示网格最大位移约 16.22 mm，与 ×5 约定及读数四舍五入一致；回弹阶段读数为 0。此处数值仅验证软件映射，不是人体测量。
- PASS — `python C:\Users\Administrator\AppData\Local\Temp\opencode\nswt-contact-parity.py bowel` 和同脚本 `uterus`：各 24 个原规格，共 48 组渲染通过，图片与尺寸对应，单一画布，零页面错误。
- PASS — `npm run build`，退出码 0；接触 Worker 约 8.55 kB，未引入 Three.js 到接触求解 Worker。保留既有主包体积提示。
- CRG 仍未索引当前接触目标，零影响结果不用于证明安全；本次以实际源代码、类型检查、数值及浏览器回归为证据。无 Git 元数据，未提交、推送或部署。
- 数值日志、浏览器 JSON 与截图：[证据目录](../evidence/contact-small-bowel/)。

CODE:

> const original = buildRoute(reference), route = buildDistanceRoute(reference, original), limit = route.length;
>
> const end = loading === 'force' ? anatomy.illustrationFrom ?? anatomy.length : anatomy.length;
>
> ...(moveAbdomen?.(wall) ?? { abdomen: noAbdomen, bulge: 0 }) };
>
> abdomen?.update(next.frame.abdomen, next.frame.bulge, next.xray, next.showAbdomen);

VALIDATION:

APPROVED — score: 1.0, complete: true, missing: []

验收限于原尺寸图谱走行、组织/腹壁响应的可复核软件行为。进入小肠的段落明确是接续参考网格的路径示意；没有据此验证器械跨回盲瓣的现实通行能力。腹壁耦合与组织材料仍含假设值，画面放大 5 倍；当前不是临床验证的完整三维生物力学解。
