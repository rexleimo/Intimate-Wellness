# Blender MCP 安装与验证

## 当前配置

- Blender：4.2.23 LTS，官方 Windows x64 MSI
- MCP：`mcp-for-blender`
- OpenCode 配置：`C:\Users\Administrator\.config\opencode\opencode.json`
- 配置备份：`C:\Users\Administrator\.config\opencode\opencode.json.bak-20261125-blender-mcp`
- Blender 插件：`C:\Users\Administrator\AppData\Roaming\Blender Foundation\Blender\4.2\scripts\addons\blender_mcp.py`
- 监听地址：`127.0.0.1:9876`

## OpenCode MCP 条目

```json
"blender-mcp": {
  "type": "local",
  "command": [
    "C:\\Users\\Administrator\\.local\\bin\\uvx.exe",
    "--python",
    "3.11",
    "mcp-for-blender"
  ],
  "enabled": true,
  "environment": {
    "BLENDER_HOST": "127.0.0.1",
    "BLENDER_PORT": "9876",
    "BLENDER_MCP_SAFE_MODE": "1",
    "DISABLE_TELEMETRY": "true",
    "UV_PYTHON_PREFERENCE": "only-managed"
  }
}
```

## 安全边界

- MCP 插件允许在 Blender 内执行 Python。
- 只绑定 `127.0.0.1`，不暴露局域网或公网。
- 服务端开启 `BLENDER_MCP_SAFE_MODE=1`。
- 关闭遥测：`DISABLE_TELEMETRY=true`。
- 重要场景先保存，再执行代理生成的脚本。

## 验证步骤

1. `opencode mcp list` 应显示 `blender-mcp connected`。
2. 启动 Blender GUI，确认插件自动启动本地服务。
3. 调用 `get_addon_status`，确认 Blender 与插件版本。
4. 调用 `get_scene_info`，确认能读取当前场景。
5. 在测试场景中创建一个立方体，调用 `look` 查看。
6. 保存 `.blend` 并导出测试 `.glb`，确认 Web 管线可用。

## 验证结果（2026-11-25）

- `opencode mcp list`：`blender-mcp connected`
- `get_addon_status`：Blender 4.2.23 LTS，协议版本 16，遥测关闭
- `get_scene_info`：可读取当前场景
- `execute_blender_code`：可创建并删除测试对象
- `look`：可返回视口图像
- glTF 导出：测试场景成功导出 `.glb`（3,596 bytes），验证 Blender → Web 管线
- 测试对象与测试 `.glb` 已清理，场景恢复初始立方体

## 回滚

恢复 OpenCode 配置备份：

```powershell
Copy-Item -LiteralPath 'C:\Users\Administrator\.config\opencode\opencode.json.bak-20261125-blender-mcp' -Destination 'C:\Users\Administrator\.config\opencode\opencode.json' -Force
```

在 Blender 的 Preferences → Add-ons 中禁用 `Interface: MCP for Blender`。
