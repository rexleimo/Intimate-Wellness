# 本地验收证据

> 历史证据：本目录属于已被用户否定的人工顶端位移版本。日志与截图保留供追溯，不能作为当前子宫物理效果通过验收的证据。当前状态见 [未通过记录](../../verification/pelvic-contact-prototype.md)。

2026-11-27。用途：验证路径拓扑、原尺寸几何、显示与读数一致性及功能回归。不是医学定量验证。

- `anatomy-before.json`：原串联阴道—宫颈—宫腔默认路径的审查结果。
- `accommodation-scenarios.json`：新默认阴道路径的 0/24/40/60 mm 位移假设组合。情景参数不是正常生理范围，模型反力不是人体测量。
- `browser.json`：盆腔五个标记、两条路径、GPU 权重/位移、语言、暂停、复位、手机和资源释放。
- `bowel-mode-browser.json`：既有肠道两模式的一致性、小肠及腹壁回归。
- `vaginal-default-desktop.png`：默认位移情景、原柔性 M 款。
- `clear-M-explicit-60mm-scenario.png`：明确选择 60 mm 假设位移后的 135 mm 刚体全入，仅证明该几何情景成立。
- `vaginal-mobile-zh.png`：手机中文页面与解剖标记。
- `tests.json` 和各分组 `.txt`：79 项唯一通过测试，覆盖三份测试文件。
- `checks.json`、`check.txt`、`lint.txt`、`build.txt`：类型、Lint 和构建输出。
- `reviewed-files.json`：最终审查源文件行数。测试脚本需在本项目根目录执行，Chromium 路径为本机已安装版本。

真实 MRI 原图见 [医学资料核对](../../research/pelvic-contact-evidence.md) 中的原始论文链接；本目录的 PNG 均为应用截图，不是 MRI 或 X 光。
