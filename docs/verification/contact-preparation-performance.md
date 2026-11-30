# 整段动画准备、缓存与取消

> 历史性能基线：下文 6.9 s 等计时属于旧的粗接触实现。最终壁面与采样重建已改变求解负载，当前结果见 [入口展开验收](pelvic-entry-contact.md)。真实进度、缓存和取消机制继续保留；下文早期物理失败状态已被该记录取代。

2026-11-27。范围仅为用户反馈的“正在计算模拟…”等待问题。**盆腔进入与兴奋时舒展仍未通过验收**；当前原型停在约 2–4 mm 不是人体通行结论，见 [物理失败记录](pelvic-contact-prototype.md)。

原实现会在 Worker 一次计算全部 301 帧再返回；柔性长度约束、接触查找大量创建临时数组，换参数后还会等待过时任务完成。这里改为复用数值工作缓冲和约束子集、取消旧 Worker、缓存最近两个完整配置（128 MiB 上限）并显示按已完成帧数计算的实际百分比。新参数延后 120 ms 启动，合并连续输入。播放、暂停、拖动和仅切换语言不改变物理任务。

| 测量 | 修改前 | 修改后 |
| --- | ---: | ---: |
| 默认柔性 M，Node 整段求解 | 15.420 s | 6.860 s |
| 透明 M，Node 整段求解 | 2.765 s | 1.706 s |
| 浏览器切回已缓存默认 M | 需重算 | 0.235 s，无新求解 |
| 优化后浏览器首次页面准备 | 未保留同条件基线 | 12.453 s |
| 优化后浏览器切到未缓存透明 M | 未保留同条件基线 | 1.953 s |

这是本机开发环境的单次测量，首次浏览器值包含页面资源/渲染准备，并与聚焦测试并行执行；Node 基线默认款开启 CPU 采样。不能将这些数字解释为所有设备的延迟保证，也不能声称首次即时完成。

两款全部 301 帧的姿态、接触场、中心线、壁面轮廓、显示表面缓冲 SHA-256 完全相同；推进量、体内长度、反力、能量、应变、残差、限制原因和峰值帧亦完全一致。没有减少求解迭代、放宽接触容差或修改尺寸来提速。因此之前失败的进入/展开状态也保留，不能将本轮性能通过视作物理效果通过。

retry_budget: 3 remaining: 3

VERDICT:
FILES_REVIEWED:

- `app/pelvic-elastic-system.ts`（修改）：距离/单边约束改为标量运算；按最小节点筛选的边集合复用，添加边时失效。
- `app/pelvic-contact-solver.ts`（修改）：截面中心标量累加；复用每次接触查找的道具节点/段数据，每次仅创建最终最近段结果；节点半径预计算。未改变接触时使用的道具快照语义。
- `app/pelvic-contact-surface.ts`（修改）：近邻保留前三项，避免整列排序；每帧预先计算节点位移，绑定标量累加保持原运算顺序。
- `app/contact-mechanics.ts`, `app/contact-simulation.worker.ts`（修改）：真实帧进度回调、任务编号、进度/结果/错误消息；结果仍在整段算完后转移。
- `app/use-contact-simulation.ts`（修改）：按几何、控制方式及全部五项力学参数缓存；仅限当前解剖对象；过期任务取消、任务编号与 Worker 实例过滤、内存预算和最近使用淘汰。
- `app/contact-study.tsx`, `app/contact-study.css`, `app/contact-i18n.ts`（修改）：实际百分比、原生进度条与中英文准备提示。
- README、CONTEXT、ADR 0007（修改）；精确行数与检查见本轮证据目录。

CHECKS:

- PASS — `npm run check`, `npm run lint`, `npm run build`；保留原 `scene.tsx:99` 未使用变量与主包大小提示。
- PASS — `node --experimental-transform-types .../nswt-contact-performance.mjs baseline|optimized original|clear` 以及 `python .../nswt-verify-contact-performance.py`：全部帧缓冲、指标和峰值帧完全一致。
- PASS — `python .../nswt-contact-performance-ui.py`：加载时能观察到 0–100% 之间的真实进度；缓存切回、播放及拖动不产生新请求；6° 计算被取消，最后只采纳 8° 的结果。4 个请求仅完成第 1、2、4 个，默认/透明两个缓存约 36 MiB，无页面错误。
- PASS — `python .../nswt-pelvic-contact-tests.py core`，6 项；`clear`，4 个原透明规格。保留质量中心、接触、时钟、局部显示、原长/刚体、容差与退出检查。
- PASS — `python .../nswt-length-mode-ui.py`：肠道两视图网格差 0 m、腹壁均 8.49 mm；控制、长件、小肠、退出、手机与资源释放继续通过。
- INCONCLUSIVE — CRG 未索引改动源文件；零影响不是风险证明。使用直接调用搜索和数值/浏览器证据补充。
- 未重新声称完整 `npm test` 或物理验收通过；原刚度深入对照失败仍然存在。
- [原始计时、对照、浏览器记录、脚本与截图](../evidence/contact-preparation-performance/)。

CODE:

> if (active) { worker?.terminate(); worker = undefined; active = undefined; }
>
> if (index % 5 === 0 || index === CONTACT_STEPS) onProgress?.(index + 1, CONTACT_STEPS + 1);

VALIDATION:

APPROVED — score: 1.0, complete: true, missing: []

此裁定仅覆盖本轮准备性能、缓存、取消和进度。**整体盆腔物理效果仍为 REJECTED / complete: false**；没有通过本轮验收来推断组织展开、兴奋状态或真实进入能力。

Version Impact: patch

Recommended Version: no change（保持 v0.1.0；盆腔整体未验收，不发布）

Why: 等待与任务生命周期修复兼容现有数值结果，尚不满足盆腔效果交付条件。

Release Notes:

- 缩短重复数值运算；新增实际进度、缓存与旧任务取消。
- 原尺寸、约束与全部对照帧保持一致；物理失败状态保留。
