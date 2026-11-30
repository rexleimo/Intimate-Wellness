# 盆腔物理效果交接文档（当前状态）

日期：2026-11-29  
目标读者：接手求解器/几何/物理的更强模型  
总体裁定：**效果未通过 / complete: false**。数值读数、程序回归和机制示意不等于视觉或医学效果通过。

本文取代旧版 `pelvic-physics-handoff.md` 中“必须写统一 KKT/active-set/Newton”的要求：`ADR 0013` 已改变产品定位，同时当前源码也已加入 SQP 耦合求解模块。请以本文和当前源码哈希为准。

## 0. 信任顺序与注意事项

- 项目无 Git 元数据，不要假设历史 diff 可用。
- 工作区有并发修改。`CONTEXT.md`、ADR、验证文档和源码之间存在时间差；优先信任：
  1. 当前源码；
  2. `docs/handoff/current-source-manifest.json`；
  3. 实际复跑结果；
  4. 文档叙述。
- 旧证据仍有历史价值，但不能直接代表当前源码。
- 不能通过调大 `driveEnd`、改停止深度、软化材料、放大腹壁、改安全阈值来制造“通过”。

## 1. 产品边界与不变量

- 24 个原道具规格、原尺寸、原图片不变。
- 不输出“安全尺寸”、人体容量、个体损伤概率或临床建议。
- 肠道模块行为不变。
- 临床审核缺失，公开上线阻塞。
- 当前模块定位见 `docs/adr/0013-pelvic-mechanism-illustration.md`：盆腔接触是**机制示意**，不是精确生物力学仿真。
- ADR 0013 把接触残差、杆长、应变、骨间距改为帧读数；但当前 `pelvic-contact-solver.ts` 中仍有 `lastEquilibrium` / `limit:'solver'` 路径，需核验是否与 ADR 0013 的最终意图一致。

## 2. 当前源码状态

当前完整哈希清单：

`docs/handoff/current-source-manifest.json`

关键文件哈希：

| 文件 | 行数 | SHA-256 |
| --- | ---: | --- |
| `app/pelvic-contact-solver.ts` | 494 | `338395bfcb67a31e0f87edf5eee8bc861e1c2ed9beeaa9910091d70d6aaaacc1` |
| `app/pelvic-elastic-energy.ts` | 78 | `c72936e519b50a60004d89ac1f960889d47ba4d506fc76c3d01a44758a79038c` |
| `app/pelvic-constraint-system.ts` | 44 | `9df5ce7a5f82a9c53742309d3fe5806e3b0217c8a1d30ba7526575d85eb65270` |
| `app/pelvic-coupled-solve.ts` | 84 | `f68f4430d32838fbaed50b9c4c5e9e135e4a14ee8936adb40df7a40aa4dac174` |
| `app/pelvic-quadratic-solve.ts` | 160 | `856678f1efa3c7f13ba3eb389ca86c7067d02ddfd3c7c90048078077ea5bd872` |
| `app/pelvic-primal-factor.ts` | 171 | `6af4324205d3740f6f3531586e76975729b41cec90019a9c5fa50e62213750ea` |
| `app/pelvic-schur-factor.ts` | 69 | `71fc931ba9d6c7335a7acc420ef27892732f1e60e267612cb1c636dbfac9f4ce` |
| `app/pelvic-bone-query.ts` | 264 | `601eb5f98d5ee03048c534a5b6249355fa4a1fa740c68ad53233e6fdf458bf07` |
| `app/pelvic-bone-contact.ts` | 71 | `a93c041a1ed092fda6521e78afafeeb3dd2fe90a01c98fcb260ce7a118d7fc59` |
| `app/pelvic-display-surface.ts` | 148 | `322319ffde5878877bf2a85896c1a046299659e4e0116a2c3201e1446cd00858` |
| `app/pelvic-display-adjust.ts` | 35 | `4859c09c45fcf74366e59e365d67d086ec5ac0a398556a90b5c57f20da69ec78` |
| `app/pelvic-display-contact.ts` | 194 | `70e6d0a710e0c4f528fdda659c93305d8583ac663619fb1a98603913a2d8e451` |
| `app/pelvic-organ-body.ts` | 129 | `dc4ded2a94c9470d508032cd5773ca2641f0673c2da0a4ff33b9f2ba0e9aa231` |
| `app/pelvic-timeline-file.ts` | 169 | `eeb58a3c6c87b1a30de2a0ce2dc11b34585a3c2ff3b8b96fa78f7d08658573f0` |
| `tests/pelvic-contact.test.mjs` | 921 | `d683b28ee797fb896a1be33eeea1dfc0029040a844c530000c33401521a6b82d` |

## 3. 当前架构

### 3.1 机制示意方向（ADR 0013）

- 物理仍为 19 行 × 12 边壳。
- 显示用插值型细分：
  - 周向周期三次样条 12 → 48；
  - 轴向 Catmull-Rom 19 → 73。
- 求解节点仍落在显示面上，索引按 4 倍对齐。
- 显示顶点再用道具/骨查询推出表面，只修正显示，不改变求解。
- 穹窿静息形状用切线连续 Hermite，改善棱柱感。
- 宫颈使用独立基环，通过低刚度双向柔性过渡带连接阴道顶环。
- 膀胱、直肠建立粗笼，连接分区支持场，并对壁面做单侧接触。
- 骨查询改为三角形 BVH + 射线奇偶符号，同步可用；不再依赖 Rapier。
- 浏览器默认参数优先读取带版本哈希的预计算时间轴；Worker 对盆腔用 `stepMilliseconds: 60000`、`runMilliseconds: Infinity`。

### 3.2 当前耦合求解器

当前源码已经不是简单顺序投影。`app/pelvic-contact-solver.ts` 调用：

- `solvePelvicCoupled()`：SQP + augmented-Lagrangian merit + line search + trial rollback；
- `solvePelvicQuadratic()`：primal active-set Newton secondary solve；
- `factorPelvicPrimal()` / `factorPelvicSchur()`：带宽/稀疏分解；
- `pelvicElasticEnergy()`：质量、弹性、约束的统一能量模型；
- `pelvicConstraintSystem()`：统一约束行表示。

因此旧版交接文档里“需要写统一 KKT / active-set / Newton 求解器”的要求已经部分落地。当前问题转为：**这套统一求解与 ADR 0013 的机制示意定位、显示层修正、骨优先规则是否一致，以及残余穿透/异常帧如何消除。**

## 4. 当前证据

权威验证文档：

`docs/verification/pelvic-mechanism-illustration.md`

注意：该文档记录的是 ADR 0013 实施后的读数；后续源码又发生并发修改，请复跑确认。

文档记录的 clear M 最终周期：

- 301 帧
- `limit:'solver'` 帧 0
- 总耗时 345.4 s
- 最大推进 88.6153 mm
- 接触残差最大 **22.45 mm**（读数峰值，过渡帧，未定位/消除）
- 杆长相对残差最大 `1.32e-14`
- 材料应变最大 `1.510`（读数，界面标“外推”）
- 最小体积比 `0.934`
- 求解采样骨面最小间距 `-0.628 mm`
- 完整退出与回弹通过
- 峰值宫颈质心位移 21.79 mm
- 峰值子宫质心位移 13.73 mm
- 峰值膀胱/直肠位移 2.45 / 3.16 mm
- 显示网格与道具最小间隙 `-0.672 mm`
- 显示顶点/边/面骨穿透：27 014 个样本中 493 个在耻骨内，最大 **1.30 mm**

明确未达到：

1. 显示面边中点/面中心骨穿透未归零，最大 1.30 mm。
2. 单帧接触残差峰值 22.45 mm 未定位/消除。
3. 仅生成默认 `original-M` 预计算时间轴；其余 23 规格未生成。
4. 浏览器首帧时间未在真实浏览器复测。
5. 用户画面验收未做。
6. 医学校准和临床审核缺失。

## 5. 历史失败与为什么换方法

旧版 v23 证据目录：

`docs/evidence/pelvic-regional/contact-guard-v23/`

关键历史结果：

- 透明 M 数值周期 PASS，但保存峰值画面不可接受。
- 独立骨检查：耻骨内 43 个阴道样本，最大 0.636 mm。
- 形状指标：宫颈位移 23.55 mm、子宫 13.47 mm、膀胱 0.96 mm、直肠 0.68 mm。
- 顺序 wall-bone 投影候选在 frame 87 触发 `limit:'solver'`，已回退。
- 浏览器旧预算 `2s/frame + 15s total` 导致完整周期失败，后被 ADR 0013 改掉。

这些历史证据说明：

- 残差/杆长数值通过不等于画面通过；
- 顺序投影无法同时满足骨、道具、材料、杆长；
- 粗显示面直接当物理面会产生明显棱柱感。

## 6. 需要接手模型解决的问题

请直接给可实现方案，不要只给概念。

### 6.1 最高优先级

1. **消除显示三角形骨穿透**
   - 当前顶点已推出骨面，但边中点和面中心仍穿入耻骨，最大 1.30 mm。
   - 需要对显示三角形而非仅顶点做骨投影/约束，且不能把道具约束和材料约束破坏到不可接受。
   - 给出具体算法、数据结构和每帧成本估计。

2. **定位并消除 22.45 mm 单帧接触残差**
   - 出现在推进/退出过渡附近。
   - 这是明显包络穿透，不是普通读数噪声。
   - 需要逐帧记录、定位 frame，并解释是入口、穹窿、退出回弹还是预计算/缓存边界造成。

3. **统一求解与 ADR 0013 的一致性**
   - ADR 0013 说只有 NaN/非有限/体积反转拒绝帧；
   - 当前 `pelvic-contact-solver.ts` 仍有 `lastEquilibrium` 和 `limit:'solver'` 路径。
   - 请判断这是有意保留的求解失败保护，还是与机制示意定位冲突；给出明确代码修改。

### 6.2 次优先级

4. 完成剩余 23 个规格预计算时间轴。
5. 真实浏览器复测首帧时间与流式出帧。
6. 重新做峰值、cutaway、full-prop、abdomen 1×/5×、手机中英文画面验收。
7. 明确哪些数值是模型读数，不能外推为人体数据。

## 7. 复现命令

```text
cd E:\coding\nswt

npm run check

npx oxlint app tests/pelvic-contact.test.mjs tests/contact-computation.test.mjs tests/pelvic-timeline-file.test.mjs scripts/measure-pelvic-cycle.mjs scripts/precompute-pelvic-timelines.mjs

node --experimental-transform-types --test tests/pelvic-timeline-file.test.mjs

node --experimental-transform-types scripts/measure-pelvic-cycle.mjs clear M docs/evidence/pelvic-regional/contact-guard-v23/measure-clear-M-current.json

node --experimental-transform-types scripts/precompute-pelvic-timelines.mjs
```

历史峰值/画面诊断脚本仍在：

`docs/evidence/pelvic-regional/contact-guard-v23/`

包括：

- `nswt-contact-cycle.mjs`
- `nswt-clear-peak-viewport.py`
- `nswt-bone-check.mjs`
- `nswt-shape-metrics.mjs`
- `clear-peak-bone-overlap.json`
- `clear-peak-shape-metrics.json`
- `bone-contact-prefix-failure.log`
- `diagnostic-images/`

注意这些脚本可能针对旧源码；接手者应按当前架构更新。

## 8. 最终验收门槛

只有同时满足才算通过：

- 从 rest 开始完整 301 帧无异常失败；
- 显示顶点、边中点、面中心对骨穿透归零或达到明确可接受的诊断阈值；
- 22.45 mm 类单帧包络穿透被定位并消除；
- 接触/杆长/应变/骨间距读数如实显示，不伪造；
- 原尺寸道具与 24 规格不变；
- 预计算时间轴覆盖全部 24 规格；
- 浏览器真实复测通过；
- 实际画面被用户接受；
- 医学与临床审核仍作为公开上线独立门禁。

当前状态：**NOT ACCEPTED / complete: false**。
