# 未通过验收的盆腔接触原型

> 早期失败证据，保持原样供追溯。最终实现证据见 [pelvic-entry-contact](../pelvic-entry-contact/)，当前软件验收见 [新记录](../../verification/pelvic-entry-contact.md)。

2026-11-27。整体状态 **REJECTED / complete: false**。JSON 中局部 `PASS` 仅表示对应软件断言通过，不能解释为进入、展开或撑开效果已满足要求。

- `verification.json`：工程检查、已执行测试、失败项与未执行项。
- `test-stiffness.txt`：当前保留的刚度对照失败；原型无法达到深入比较条件。
- `test-core.txt`、`test-clear.txt`、`test-original-M.txt`：局部因果、原透明尺寸与默认柔性款的数值检查。
- `default.json`、`clear.json`：实际显示网格位移、静息恢复、语言、手机及资源释放。
- `default-contact.png`、`clear-M-contact-side.png`、`released-mobile.png`：当前失败原型的真实页面截图；浅位停止依然可见。
- `pelvic-elastic-original.json`、`pelvic-elastic-clear.json`：数值探测，源于当前物理解；后续只修改峰值跳转选择和状态展示，未改变底层求解。
- `bowel-mode-browser.json`：肠道两视图网格差 0 m，腹壁同为 8.49 mm，长件/退出与资源释放通过。
- `legacy-*.txt`：分别运行的既有聚焦测试；没有完整 `npm test` 通过声明。
- `reviewed-files.json`：源文件实际行数。脚本仍包含本地工程和 Chromium 路径，需按运行机器调整；没有上传外部服务。

决定与后续验收见 [ADR 0007](../../adr/0007-pelvic-contact-prototype.md) 与 [当前验收记录](../../verification/pelvic-contact-prototype.md)。
