# 肠道与子宫接触计算：本地验收

日期：2026-11-27。范围：双模块接触原型，以及用户选择的“取景与物理响应两项一起调整”。工作区无 Git 元数据；未提交、推送或部署。

本记录对应默认持续推进控制加入前的验收；当前默认行为及后续验证见 [推进控制验收](contact-prescribed-advance.md)。其中受力限位的原数值仍作为该可选模式的回归依据。

retry_budget: 3 remaining: 3

VERDICT:
FILES_REVIEWED:

- `app/study-app.tsx`: lines 1–41（已修改）：双模块入口、旧 hash 回退、按需加载。
- `app/contact-types.ts`: lines 1–16（新增/修改）：米制数据、共用帧、阻力分量与取景类型。
- `app/contact-anatomy.ts`: lines 1–103（新增）：参考解剖通道、原始表面、带估计标识的肛管连接面。
- `app/contact-profile.ts`: lines 1–64（新增/修改）：原尺寸轮廓、柔性与刚体姿态、刚体轴线接触范围。
- `app/contact-mechanics.ts`: lines 1–155（新增/修改）：膜势能、方向导数、实际偏角路径的弯曲能、摩擦、扫掠约束、回弹、同帧储能与接触压力。
- `app/contact-deformation.ts`: lines 1–54（新增）：环形面积映射、邻近组织位移和逐器官读数。
- `app/contact-simulation.worker.ts`: lines 1–14（新增）；`app/use-contact-simulation.ts`: lines 1–35（新增/修改）：Worker 仅接收通道和道具轮廓、最新请求合并、失败重试及释放。
- `app/contact-viewport.ts`: lines 1–201（新增/修改）：GPU 组织形变、按实际几何点取景、参考通道/实际轴线/接触截面、固定缓冲及资源释放。
- `app/contact-study.tsx`: lines 48–221（新增/修改）：共用界面、力学输入、播放及后台保护、三种取景、模型假设与阻力来源。
- `app/contact-readouts.tsx`: lines 1–25（新增）；`app/contact-i18n.ts`: lines 1–28（新增/修改）；`app/contact-study.css`: lines 1–38（新增/修改）：逐器官表、双语、响应式控制。
- `tests/contact-mechanics.test.mjs`: lines 1–209（新增/修改）：14 项数值/几何测试。
- `README.md`、`CONTEXT.md`、`docs/requirements/bowel-uterine-contact.md`、`docs/adr/0005-shared-contact-mechanics.md`（已更新）：当前行为、公式、校准边界与历史全长示意的区别。

CHECKS:

- PASS — `npm run check`，退出码 0。
- PASS — `npm run lint`，退出码 0；78 个目标，0 错误。历史 `app/scene.tsx:99` 有 1 个未使用变量 `aspect` 警告，本次接触代码未产生警告。
- PASS — `npm exec --no -- oxlint app/contact-types.ts app/contact-math.ts app/contact-anatomy.ts app/contact-profile.ts app/contact-mechanics.ts app/contact-deformation.ts app/contact-simulation.worker.ts app/use-contact-simulation.ts app/contact-viewport.ts app/contact-study.tsx app/contact-readouts.tsx app/contact-i18n.ts app/study-app.tsx app/organ-study-anatomy.ts tests/contact-mechanics.test.mjs`：15 个目标，0 警告、0 错误。
- PASS — `npm run test:contact`：14/14，无跳过。两个模块各 24 个原始规格均进入数值验证；覆盖能量导数、面积守恒、回弹、非穿透包络、闭合宫底、刚体保形、力学输入影响、卸载储能/压力、端点差分与偏角弯曲能。
- PASS — `npm run test:organs`：5/5，无跳过，旧共用解剖/语言工具回归。
- PASS — 原肠道 35/35 分为三个不重叠组执行：模型/目录 16、组织/播放 18、原全长走行 1。原命令分别为 `python C:\Users\Administrator\AppData\Local\Temp\opencode\nswt-contact-legacy-tests.py models`、同脚本 `physics`、同脚本 `length`。脚本执行 `node --test`，按名称筛选覆盖所有原用例；原始输出见证据目录。
- 总计 54/54 数值及回归测试通过。此前单次 `npm test` 超过 59 秒工具时限，未把它记为通过；完整覆盖由上述无交集的分组及两个专项套件提供。
- PASS — `npm run build`，退出码 0。保留既有主包超过 500 kB 的体积提示；本次接触场景和 Worker 独立分包。
- PASS — `python C:\Users\Administrator\AppData\Local\Temp\opencode\nswt-contact-parity.py uterus` 和同脚本 `bowel`：每边 24 个规格实际渲染，共 48 组，图片/尺寸对应、单一画布、约束残差合格，无页面或着色器错误。
- PASS — `python C:\Users\Administrator\AppData\Local\Temp\opencode\nswt-contact-smoke.py`：双模块、四个代表道具、语言、暂停、手机、原 1.5 米全长示意及资源释放。切换后的旧渲染器几何体计数归零。
- PASS — `python C:\Users\Administrator\AppData\Local\Temp\opencode\nswt-contact-boundaries.py`：资源 503/重试、驱动力重算、后台冻结及恢复、暂停期间调整相机、WebGL 中断恢复、复位及旧心脏/腹部路由回退。复测曾发现可见性状态提交前多推进一帧；在动画帧入口检查 `document.hidden` 后通过。
- PASS — `python C:\Users\Administrator\AppData\Local\Temp\opencode\nswt-contact-normal-motion.py`：正常动态偏好下切换道具自动播放、暂停不推进、复位、手机参数表，以及 Worker 不接收全量组织网格。
- PASS — `python C:\Users\Administrator\AppData\Local\Temp\opencode\nswt-contact-framing.py`：默认视图的主要组织顶点均在画布内，近景/全道具切换互斥，全道具视图的道具顶点无裁切；手机无横向溢出，显示的反力分量符合总反力公式。
- PASS — `python C:\Users\Administrator\AppData\Local\Temp\opencode\nswt-contact-worker-retry.py`：注入一次 Worker 计算失败后可重试；连续切换四个道具系列，最后提交的规格、图片和求解结果一致。
- 结构检查限制：CRG 未索引新接触文件，返回的零影响不能证明无依赖；本次使用实际导入、调用方阅读、类型检查和专项测试判断影响。项目无 Git，不执行拉取、差分或提交。AIOS CLI 不在 PATH，此应用验收使用项目自身工具。
- 机器结果、原始测试日志和精选截图：[证据目录](../evidence/contact-mechanics/)。UI 脚本位于上述本地临时路径；项目内保留可直接运行的数值测试。

CODE:

> const force = Math.max(0, elasticForce + bendingForce) + frictionForce;
>
> storedEnergy += membraneEnergy(wall[index], station.radius, stiffness[index]);
>
> const touching = contact.envelopes[index] > station.radius && wall[index] - contact.overlaps[index] <= CONTACT_TOLERANCE;
>
> if (document.hidden) return;

VALIDATION:

APPROVED — score: 1.0, complete: true, missing: []

以上结论仅对当前带假设参数的本地原型、功能对应、计算一致性和界面验收成立。材料与内径未实测校准；柔性道具受参考中心线约束，邻近组织为单向衰减位移场，推进反力为准静态估计，回弹为线性化阻尼响应；没有求解完整三维有限元、自由路径优化、组织破裂或真实损伤。截面包络残差不等于任意网格之间的穿透误差。

当前默认模型、红黑 M 规格的代表结果：肠道主要阻力位于估计肛管，子宫模块主要位于阴道；弹性、弯曲与摩擦的数值见 `framing-and-response.json`。这些计算结果不作为人体通行判断或安全深度。
