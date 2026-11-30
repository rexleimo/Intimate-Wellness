# 短刚体远距接触与显示比例修正

日期：2026-11-27。用户指出短透明道具导致远超其尺寸的形变。截图选择为透明 M，全长 135 mm；原始网格长度没有变化，错误来自接触判定及随后被放大的组织/腹壁响应。

retry_budget: 3 remaining: 3

VERDICT:
FILES_REVIEWED:

- `app/contact-profile.ts`: lines 49–61（已修改）：有限高度轮廓之外，增加横向空间分离检查。
- `app/pelvic-abdomen-view.ts`: lines 51–80（已修改）：显式显示倍率，缓存同时检查倍率，旧四参数调用继续默认 5 倍。
- `app/contact-viewport.ts`: lines 9–213（已修改）：传递显示倍率，倍率变化按当前几何重新取景。
- `app/contact-study.tsx`: lines 48–258（已修改）：默认腹壁 1 倍、可选 5 倍、复位和画面标识，倍率不进入求解任务或改变进度。
- `app/contact-i18n.ts`: lines 1–40（已修改）：原比例和可选放大说明。
- `tests/contact-mechanics.test.mjs`: lines 1–342（已修改）：远距假接触、四个真实刚体规格的有限体积/轴长、显示倍率切换及旧默认行为。
- `README.md`、`CONTEXT.md`、当前需求、ADR、历史验收指向（已修改）：同步错误根因、修正范围及默认显示比例。

CHECKS:

- RED 已复现 — `python C:\Users\Administrator\AppData\Local\Temp\opencode\nswt-rigid-contact-check.py`：轴向落在 135 mm 刚体高度内、横向相距 200 mm 的截面错误返回半径 `0.0265`，预期为零接触，断言失败。该失败发生于修正前。
- PASS — 补充横向空间分离条件后，同一回归通过；原有真实近距接触测试继续通过。
- PASS — 23 项接触测试全部覆盖：`nswt-rigid-contact-suite.py mechanics` 的 18 项主体回归、同脚本 `catalogues` 的 4 项目录组合，以及随后新增的 `nswt-rigid-contact-check.py scale` 1 项显示比例回归，无遗漏或跳过。上述脚本位于 `C:\Users\Administrator\AppData\Local\Temp\opencode\`；目录组合覆盖两种控制、两个模块各 24 个原规格。
- PASS — 全部四个透明刚体规格逐帧轴长不变；活动组织截面的球体必须与有限道具包围体相交。135 mm M 规格的降结肠、横结肠、升结肠、回盲部和小肠全程无直接接触/位移。
- PASS — 显示组件在同一偏移缓冲上按 1→5→1 切换，保持模型偏移原值；旧四参数调用仍为 5 倍默认值。
- PASS — `npm run check`，退出码 0。
- PASS — `npm run lint`，退出码 0，0 错误，保留旧 `app/scene.tsx:99` 的 1 个未使用变量警告。修改的 6 个源代码/测试目标专项 Oxlint 为 0 警告、0 错误。
- PASS — `npm run build`，退出码 0，保留既有主包体积提示。
- PASS — `python C:\Users\Administrator\AppData\Local\Temp\opencode\nswt-rigid-contact-ui.py`：四个刚体规格尺寸对应；M 款实体顶点抽样距离在移动前后最大差约 `9.6×10⁻⁹ m`；远处肠段读数归零。默认腹壁 1 倍时实际网格位移等于原读数，切换 5 倍仅改变显示，暂停进度不动，复位恢复 1 倍。
- PASS — 同一浏览器回归验证一米柔性款继续显示到小肠、腹壁鼓起及退出回落，手机无横向溢出，切换子宫清理旧渲染资源，零页面/着色器错误。
- 数值复现：同一 135 mm M 规格修正前错误涉及降结肠及回肠，活动截面最远弧长约 1126 mm；修正后峰值帧仅入口/直肠附近，最远活动截面弧长约 147 mm。该弧长是参考通道坐标，不是实体长度；实体始终为 135 mm。
- CRG 未索引接触目标，零影响结果不视为风险证明；以源代码、独立几何断言和浏览器结果验证。本工作区无 Git 元数据，未提交、推送或部署。
- 修正前后 JSON、失败/通过日志和截图：[证据目录](../evidence/rigid-contact-fix/)。

CODE:

> const offset = length(sub(station.point, axisPoint));
> // An axial projection is only a candidate: the finite prop must also reach this section radially.
> if (profile.rigid && offset > radius + station.radius + station.thickness) return { radius: 0, offset: 0 };
>
> const [abdomenScale, setAbdomenScale] = useState(1);
>
> const shift = displayScale * offsets[i];

VALIDATION:

APPROVED — score: 1.0, complete: true, missing: []

根因是把“投影重合但空间分离”误当接触，进而把远距偏移转为膨胀；这属于计算错误，不能靠“外推示意”解释。当前修复排除了该不可能接触，并纠正默认显示倍率。

此验收证明有限体积接触范围、原尺寸保形和显示比例的一致性；圆截面包络仍为降阶近似，材料及腹壁耦合未进行人体实测校准，不证明压力、损伤或通行能力达到真实人体预测精度。
