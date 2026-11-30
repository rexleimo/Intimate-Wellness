# 盆腔机制示意改方法 · 本轮验收记录

- 日期：2026-11-28
- 范围：`ADR 0013` 实施后的程序读数与渲染一致性；**不是**医学、人体或用户画面验收。
- 复现：
  ```text
  npm run check
  npx oxlint app tests/pelvic-contact.test.mjs tests/contact-computation.test.mjs tests/pelvic-timeline-file.test.mjs scripts/measure-pelvic-cycle.mjs scripts/precompute-pelvic-timelines.mjs
  node --experimental-transform-types --test tests/pelvic-timeline-file.test.mjs
  node --experimental-transform-types scripts/measure-pelvic-cycle.mjs clear M docs/evidence/pelvic-regional/contact-guard-v23/measure-clear-M-final.json
  node --experimental-transform-types scripts/precompute-pelvic-timelines.mjs
  ```

## 本轮改动

| 文件 | 改动 |
| --- | --- |
| `app/pelvic-wall-geometry.ts` | 穹窿改为切线连续 Hermite；`pelvicWallStencil/Director/Points` 支持任意细分网格 |
| `app/pelvic-display-surface.ts`（新） | 显示细分：周向周期三次样条 12→48，轴向 Catmull-Rom 19→73；显示拓扑与厚度/封口 |
| `app/pelvic-display-adjust.ts`（新） | 显示顶点沿道具径向推出；显示层不改变求解 |
| `app/pelvic-contact-surface.ts` | 显示改走插值面；显示顶点推出骨面 |
| `app/pelvic-contact-solver.ts` | 残差/杆长/应变改为读数；固定迭代预算；骨分离最后投影 + 帧末穷举修正；接入宫颈过渡带与膀胱/直肠粗笼 |
| `app/pelvic-apical-body.ts` | 宫颈基环与阴道顶环分离，新增仅受拉柔性过渡带 |
| `app/pelvic-organ-body.ts`（新） | 膀胱/直肠粗距离笼、分区支持耦合、单侧壁面接触、显示绑定 |
| `app/pelvic-bone-query.ts` | 去掉 Rapier 依赖，改为三角形 BVH + 射线奇偶符号；同步可用 |
| `app/pelvic-bone-contact.ts` | 增加 clearance 读数与近场门控 |
| `app/contact-computation.ts`、`app/contact-simulation.worker.ts` | 去掉盆腔 15 秒总预算，保留 60 秒单帧保护 |
| `app/pelvic-timeline-file.ts`（新）、`scripts/precompute-pelvic-timelines.mjs`（新） | 版本化、量化、gzip 的预计算时间轴 |
| `app/use-contact-simulation.ts`、`app/contact-study.tsx`、`app/contact-readouts.tsx`、`app/contact-i18n.ts` | 默认参数读预计算；残差/骨间距/杆长/器官接触读数与新文案 |

## 基线（改方法前，同机同脚本）

`docs/evidence/pelvic-regional/contact-guard-v23/baseline-clear-M.json` / `.log`：

- clear M 完整 301 帧：**360.17 秒**，`peakFrame 106`，最大推进 **88.6153 mm**，无 `solver` 帧。
- 峰值接触残差 `5.03e-6 m`；显示壁面与道具最小间隙 `-5.02e-6 m`。
- 骨穿透（离线诊断，v23 峰值）：耻骨内 43 个壁面样本，最大深度 0.636 mm。
- 形态：宫颈质心位移 23.55 mm、子宫 13.47 mm、膀胱 0.96 mm、直肠 0.68 mm。

## 改方法后（clear M，读取值）

最终一次完整周期（`measure-clear-M-final6.json`，单任务）：

| 项目 | 读数 |
| --- | --- |
| 完整帧数 | 301 |
| `limit: 'solver'` 帧 | 0 |
| 总耗时 | 345.4 s（基线 360.2 s） |
| 每帧耗时 中位数 | 0.12 ms（静息与回弹帧不再求解） |
| 每帧耗时 P95 / 最大 | 5.17 s / 6.81 s |
| 最大推进 | 88.6153 mm（peakFrame 106，与基线相同） |
| 接触残差 最大 | 22.45 mm（单帧读数峰值，见下方“未达到”） |
| 杆长相对残差 最大 | 1.32e-14 |
| 材料应变 最大 | 1.510（读数，界面标“外推”） |
| 最小体积比 | 0.934 |
| 骨面最小间距（求解采样） | -0.628 mm（骨优先投影后的读数） |
| 退出 / 回弹 | 体内长度 0；最后一帧壁面位移 0，`wallRebound: true` |
| 峰值宫颈质心位移 | 21.79 mm（基线 23.55 mm） |
| 峰值子宫质心位移 | 13.73 mm（基线 13.47 mm） |
| 峰值膀胱 / 直肠位移 | 2.45 / 3.16 mm（基线 0.96 / 0.68 mm） |
| 膀胱 / 直肠接触乘子 | 峰值帧 6 / 7 个活动约束，合力 0.12 / 0.27 N |
| 显示网格与道具最小间隙 | -0.672 mm（峰值帧，骨优先投影造成，界面作为读数） |
| 显示顶点/边/面骨穿透（离线抽检 27 014 个样本） | 493 个样本在耻骨内，最大深度 1.30 mm（**未达 0**） |

### 未达到的验收项

- **显示面骨穿透不为 0。** 求解采样最小间距 -0.628 mm；显示顶点已逐个推出骨面，但细分三角形的边中点和面中心仍可落入耻骨，最大 1.30 mm。原因是显示三角形跨过骨缘、而骨约束与道具约束在耻骨处互相冲突。要归零需要按显示三角形（而不是顶点）做骨投影，会额外增加每帧成本；本轮未做。
- **单帧接触残差峰值 22.45 mm。** 出现在推进/退出过渡的某一帧（其余采样帧均 ≤1 mm），说明入口附近仍可能有一帧明显的包络穿透。它是读数、不再回滚，但没有定位到具体帧并消除。
- 24 个规格的预计算只生成了默认款 `original-M`（v5，3.34 MB gzip / 11.00 MB 原始，生成 302 s，解码 gunzip ~65 ms + decode ~26 ms）。其余 23 个规格脚本已就绪，未跑完。
- 浏览器首帧时间未在真实浏览器复测；Node 侧 3.34 MB 文件 gunzip 约 33 ms + 解码约 17 ms。
- 用户画面验收未进行。


## 明确未完成

- 显示面边中点/面中心的骨穿透未归零（最大 1.30 mm）；求解采样为 -0.628 mm。
- 单帧接触残差峰值 22.45 mm（过渡帧）未定位/消除。
- 其余 23 个规格的预计算时间轴未生成；生成脚本已就绪（`scripts/precompute-pelvic-timelines.mjs`，参数写 `family-size` 精确匹配）。
- 浏览器首帧 3 秒目标需在目标机器上用真实网络复测。
- 用户画面验收（峰值、剖面、全道具、腹壁 1×/5×、手机中英文）未进行。
- 医学校准、临床审核仍缺失；本模块整体仍是 NOT ACCEPTED。
