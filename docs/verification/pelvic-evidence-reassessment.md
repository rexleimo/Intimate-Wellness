# 医学证据复核与完成裁定撤回

2026-11-27。用户再次否定盆腔画面。本轮完成原文核查、源码审计和状态纠正，**未完成新的物理效果**。当前总体要求仍未通过。

9 项医学来源、样本/加载条件、适用边界和源码对照见 [研究记录](../research/pelvic-anatomy-and-accommodation.md)；下一版范围见 [ADR 0009](../adr/0009-pelvic-evidence-reassessment.md)。历史数值日志保留，不改写成医学证据。

retry_budget: 3 remaining: 2

VERDICT:
FILES_REVIEWED:

- `app/pelvic-contact-solver.ts`: lines 14–48、217–282、305–324（审阅，未修改）——统一支持、首次顶盖接触锁定、体内长度定义与空腹壁缓冲。
- `app/uterine-contact-anatomy.ts`: lines 32–61；`app/pelvic-wall-geometry.ts`: lines 27–75；`app/pelvic-contact-surface.ts`: lines 8–67（审阅，未修改）——单路线、末端平盖和近邻传递。
- `tests/pelvic-contact.test.mjs`: lines 191–211（审阅，未修改）——旧回归断言验证了顶端停止规则，未验证规则的医学依据。
- `app/contact-study.tsx`: lines 149–194；`app/contact-medical-evidence.tsx`；`app/contact-i18n.ts`: lines 1–12（修改）——撤回状态、解释未经验证的停止、补来源及适用条件，英文/中文同步。
- README、CONTEXT、MOTION、需求、ADR 0008/0009 和历史验收索引（修改）——记录用户明确拒绝；当前状态为未通过。
- 精确行数及 SHA-256 见本轮 `reviewed-files.json`；目录无 Git 元数据。

CHECKS:

- PASS — `npm run check`、`npm run lint`、`npm run build`；仍有既有 `scene.tsx:99` 未使用变量警告及构建包大小提示。
- PASS（内容检查）— 独立无界面浏览器取得英文/中文新状态、首次接触停止说明和 9 个来源链接；`pageerror` 为 0，已查看中文截图。未等待或验收完整数值时间轴。
- PASS（来源分级记录）— 9 项来源逐条记录 URL、研究条件和访问范围；S7 仅公开摘要，S8 仅核查相应章节，没有宣称取得其余全文或原始加载数据。
- INCONCLUSIVE — CRG 未索引求解目标；变更扫描也未解析 3 个修改文件中的符号，Git 历史不可用。采用直接源码核查，没有从零风险分数推断正确性。
- NOT RUN — 63 项历史数值测试和完整 `npm test` 本轮均未重跑；本轮未修改数值实现及测试，不用重复通过旧规则证明医学效果。

CODE:

> boundaryDepth = command; blocked = intended > command + 1e-8; limit = blocked ? 'boundary' : null;
>
> '模型待重建 · 医学效果未验收': 'Model under revision · physiological behavior unvalidated',

VALIDATION:

REJECTED — score: 0.3, complete: false,
missing:

- 宫颈周围穹窿及阴道三分区的完整接触几何。
- 有依据的分区支持、生理状态和接触后继续加载/停止机制。
- 盆腔周围组织到腹壁的传力与相互接触响应。
- 与模型适用状态匹配的独立影像/加载验证及用户效果验收。

next_actions:

- 按 S1/S2/S3 的空间关系重建几何，分开宫颈、穹窿和壁外腹膜区域。
- 按 S2/S4/S8 定义分区支持与状态，把首次接触与停止分开；未知参数明确记缺，不能改成目标进入深度。
- 定义膀胱、直肠、盆底、顶端附着及腹壁的受力边界，禁止按进入量指定隆起。
- 采用 S7 所示加载与三维形状同步记录的验证思路，并区分人群/状态；在独立对照和实际画面通过前维持未完成状态。

Version Impact: patch

Recommended Version: no change（v0.1.0；本轮不提交或发布）

Why: 补证据并纠正未获支持的完成判断，没有完成新物理模型。

Release Notes:

- 补齐解剖、MRI、超声方法和力学综述的研究条件及不能外推的内容。
- 页面和文档明确整体效果未通过，保留原程序日志及肠道行为。

[本轮证据](../evidence/pelvic-evidence-reassessment/)
