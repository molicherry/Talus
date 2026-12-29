# Talus 的 Codex 插件

[English](README.md)

本地插件内置 [Talus 技能](skills/talus/SKILL.md)、文件传输助手和两个 MCP 工具。
需要 Node.js 24+ 和支持本地插件市场的 Codex（用 `codex plugin --help` 确认），
无需安装 npm 依赖。CI 使用官方 CLI 0.180.0 进行验证。

## 安装

在运行 Codex 的主机上打开可信终端。进入 Talus 仓库根目录或独立插件包解压后的根目录，
保留与 `plugins` 同级的隐藏目录 `.agents`，执行以下命令。

```bash
codex plugin marketplace add .
codex plugin add talus@talus-plugins
codex plugin list --marketplace talus-plugins
```

在 **Talus → API 密钥** 创建专用密钥，只勾选所需权限和服务器。首次只读验证可只勾选
`servers:read`，查看监控时再加 `metrics:read`。把示例地址换成实际的 Talus HTTPS 地址，
保留反向代理路径前缀，省略 `/api/v1`，然后运行以下命令。

```bash
node ./plugins/codex/server.mjs configure https://talus.example.com
```

在终端的隐藏提示中输入密钥。请勿把密钥放进聊天、命令参数、环境变量或插件目录。
重启 Codex 或开启新会话，可用下面的请求验证连接。

> 请用 talus:talus 技能和 talus_request 列出我的服务器及其状态。

如果看不到工具，检查插件是否启用、Codex 能否在 PATH 中找到 `node`，以及管理员是否允许
本地插件和 stdio MCP 服务。

## 请求和凭据

- `talus_request` 接受 `/api/v1/servers` 这类相对路径，返回 HTTP 状态、过滤后的响应头
  和文本正文。请求和响应正文各限 1 MiB。强制校验 TLS 证书，拒绝重定向。
- `talus_transfer_setup` 按需启动本地代理，只返回助手和私有描述文件的路径。
  二进制传输上限为 64 MiB，执行助手的 shell 须能访问同一台机器上的本地套接字。
  路径随 MCP 进程退出而失效，请保密描述文件。
- 每次请求都会读取 `~/.config/talus/codex.json`，更换密钥时重新运行 `configure` 即可。
  文件以明文存储，Unix 权限为 `0600`，路径中不能包含符号链接。Windows 请限制继承的 ACL。
  同用户进程可能读取该文件，需要更强隔离时应使用专用账户并限制目录访问。
  使用同一主目录的各个 Codex 配置共用此文件。

## 更新和卸载

保留本地插件市场目录。更新目录内容后，重新运行 `codex plugin add talus@talus-plugins`
并开启新会话。如需卸载插件和移除本地市场，运行以下命令。

```bash
codex plugin remove talus@talus-plugins
codex plugin marketplace remove talus-plugins
```

卸载后私有配置仍会保留。若不再使用，请在 Talus 中撤销密钥并删除对应配置文件。

## 开发

在完整 Talus 仓库中修改通用源文件 `skills/talus/` 和 Codex 专用说明
`plugins/codex/scripts/skill-configuration.md`。执行 `node plugins/codex/scripts/sync-skills.mjs`
同步技能、图标与许可证，加 `--check` 检查差异。在提供 OpenSSL 的环境中运行
`node --test tests/talus-codex.test.mjs`。将 `TALUS_CODEX_CLI` 设为可执行文件的绝对路径，
可额外验证隔离安装、技能发现及通过 MCP 调用本地 HTTPS 测试服务。
