# 最终盆腔入口与展开证据

> 历史程序证据；用户随后再次否定整体效果，完成裁定已撤回。当前状态及原因见 [ADR 0009](../../adr/0009-pelvic-evidence-reassessment.md)。原日志、JSON 和画面不改写成新的医学通过证据。

2026-11-27。本目录记录最终实现的软件验证；旧失败证据保留在相邻目录，不覆盖。

- `verification.json`：检查范围、测试数量、浏览器数值与验证边界。
- `test-<family>-<size>.txt`：最终全部 24 规格；`test-core|primitive|stiffness|surface-original|surface-clear.txt`：16 项聚焦测试。
- `legacy-contact-core.txt`、`legacy-shared.txt`：既有接触和肠道共享模式 23 项。
- `checks.json`、`check.txt`、`lint.txt`、`build.txt`：最终工程检查及既有警告。
- `browser.json`、`clear-browser.json`、`bowel-mode-browser.json`：完整进退、135 mm 刚体、手机、资源及肠道浏览器结果。
- `original-M-entry-close-up.png`、`original-M-full-prop.png`、`withdrawn.png`、`mobile-zh.png`、`clear-M-contact-side.png`、`clear-released-mobile.png`：实际最终页面画面。
- `opened-browser.png`：用户可见浏览器已打开且位于进入阶段的画面。
- `parallel-clear-timeout.json`：同时多个页面求解时 45 s 超时、进度 68%、无页面错误；`clear-browser.json` 为单独复核通过结果。
- `intermediate-clear-160-browser.json`、`intermediate-clear-160-side.png`：旧刚体迭代预算导致约 33.8 mm 数值停止，供诊断追溯；最终结果为 78.5 mm、实际顶端接触。
- `clear-ui-runner.json`：最终透明款浏览器独立进程执行完成、退出码 0；用于排除直接工具请求超时造成的结果丢失。
- `reviewed-files.json`：当前源文件行数及 SHA-256；无 Git 历史基线。
- `nswt-*.py`：复现包装器；固定本地路径需按运行环境调整。

[验收范围与局限](../../verification/pelvic-entry-contact.md) · [实现决策](../../adr/0008-pelvic-entry-contact.md)。进入量、反力与应变属于假设模型，未作人体预测验证。
