# 默认持续推进控制：修正与验收

日期：2026-11-27。用户反馈：道具到了浅位就停止，未展示持续进入的过程。

本记录对应小肠/腹壁恢复前的默认推进修正。当前肠道图谱接续范围与腹壁恢复验收见 [小肠与腹壁验收](contact-small-bowel-abdomen.md)；下文受力边界和子宫终点验证继续保留为回归依据。

原因是原默认控制把假设的 10 N 驱动力和材料应变界限当成停止条件。它是模型设定，并不是实测的人体通行结论。界面默认现改为给定位移、计算所需反力，用户可选择保留的受力限位控制。两种控制都保留封闭宫底和回盲瓣路径终点。

retry_budget: 3 remaining: 3

VERDICT:
FILES_REVIEWED:

- `app/contact-types.ts`: lines 1–19（已修改）：`ContactLoading`、界面默认控制和帧超限状态。
- `app/contact-mechanics.ts`: lines 37–158（已修改）：位移控制继续通过力/应变参考限值，受力控制保留原约束，始终限制解剖终点；最大推进和跳转帧改用实际轴向推进量。
- `app/contact-simulation.worker.ts`: lines 1–14（已修改）；`app/use-contact-simulation.ts`: lines 1–35（已修改）：明确传递求解控制类型，并随最新任务提交。
- `app/contact-study.tsx`: lines 48–244（已修改）：默认持续推进、可选受力限位、复位、解释文字、外推状态、封闭终点与体外余长。
- `app/contact-i18n.ts`、`app/contact-study.css`（已修改）：两种控制的中英文说明，以及紧邻反力数值的外推标识。
- `tests/contact-mechanics.test.mjs`: lines 1–239（已修改）：保留原 14 项回归，增加控制比较和两模块各 24 个规格的连续进退验证。
- `README.md`、`CONTEXT.md`、`docs/requirements/bowel-uterine-contact.md`、`docs/adr/0005-shared-contact-mechanics.md`（已修改）：修订默认控制、适用范围及边界行为。

CHECKS:

- PASS — `npm run check`，退出码 0。
- PASS — `npm run lint`，退出码 0，0 错误；旧 `app/scene.tsx:99` 的未使用变量警告保留。
- PASS — `npm exec --no -- oxlint app/contact-types.ts app/contact-mechanics.ts app/contact-simulation.worker.ts app/use-contact-simulation.ts app/contact-study.tsx app/contact-i18n.ts tests/contact-mechanics.test.mjs`：0 警告、0 错误。
- PASS — `npm run test:contact`：17/17，无跳过。原力学约束测试不变；新增验证默认位移控制、参考力不改变位移目标、两个模块各 24 规格达到目标后退出、组织场/能量有限、原尺寸守恒、全入及硬解剖边界。
- PASS — `npm run build`，退出码 0；保留既有主包体积提示。
- PASS — `python C:\Users\Administrator\AppData\Local\Temp\opencode\nswt-contact-parity.py uterus` 和同脚本 `bowel`：默认连续推进下，每边 24 个规格实际渲染，共 48 组，图片/规格对应、单一画布、无页面或着色器错误。
- PASS — `python C:\Users\Administrator\AppData\Local\Temp\opencode\nswt-contact-advance.py`：两模块默认位移控制；手动受力模式停止更早；切回持续推进恢复原目标；停留、退出、回弹、复位、播放/暂停、中文/英文和手机布局。外推标识同时出现在场景反力旁和解释栏。
- 数值验证曾发现 `peakFrame` 用截断到道具全长的 `inside` 挑选帧，导致末段推进未计入“最大推进”；已改用 `advance`，保持严格的目标深度和整件越过入口断言后通过。
- UI 反力标签包含嵌套的数值节点，浏览器断言改为在对应 `small` 容器中匹配标签，保留标识必须可见的要求。
- CRG 对新接触文件仍未索引，零影响不作安全证明。实际验证依靠源代码阅读、类型检查和数值/浏览器测试。本工作区无 Git，不提交或部署。
- 结果与截图：[证据目录](../evidence/contact-advance/)。代表红黑 M 规格的当前模型输出：肠道由受力控制的 19.6 mm 改为位移演示的整件 290 mm 进入；子宫由受力控制的 58.4 mm 继续演示到 120.4 mm 路径终点，其余长度留在体外。这些数值只验证软件控制行为。

CODE:

> export const DEFAULT_CONTACT_LOADING: ContactLoading = 'prescribed';
>
> if (loading === 'prescribed' || (!trial.strainExceeded && trial.force <= settings.drive + 1e-7)) { advance = candidate; continue; }
>
> if (frame.advance > maxAdvance) { maxAdvance = frame.advance; peakFrame = index; }

VALIDATION:

APPROVED — score: 1.0, complete: true, missing: []

验收结论限于本地位移推进演示及可选受力限位。位移控制不保证相应状态在人体现实中可达；超过材料假设范围后的反力、压力与形变为外推，界面明确标识。子宫并非贯通通道，不能把全部长件进入子宫作为验收要求。当前求解器仍不是经过人体参数校准的三维有限元、组织破裂或损伤预测模型。
