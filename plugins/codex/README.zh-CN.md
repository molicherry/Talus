# Talus 的 Codex 插件

[English](README.md) · [安装](#安装) · [名称加载](#可选的自动名称加载) · [请求工具](#请求和凭据) · [更新](#更新和卸载)

**Talus 的 Codex 插件 0.2.1** 内置 [Talus 技能](skills/talus/SKILL.md)、文件传输助手和两个 MCP 工具。需要 Node.js 24+，无需安装 npm 依赖。用 `codex plugin --help` 确认支持本地插件市场。CI 使用 Codex CLI 0.180.0 验证。

| 任务 | 使用方式 |
| --- | --- |
| 列出服务器、查看指标或发送小型 JSON 请求 | `talus_request` |
| 传输二进制、恢复上传或保存大响应 | `talus_transfer_setup` 和同一宿主上的内置 Node.js 助手 |
| 开始会话时带入获准查看的名称 | [可选钩子](#可选的自动名称加载) |

## 安装

在运行 Codex 的主机上打开可信终端。进入 Talus 仓库根目录或独立插件包解压后的根目录，
保留隐藏目录 `.agents` 和 `plugins/codex/.codex-plugin`，执行以下命令。

```bash
codex plugin marketplace add .
codex plugin add talus@talus-plugins
codex plugin list --marketplace talus-plugins
```

检查列表中是否有 `talus@talus-plugins`，状态是否为 `installed, enabled`，以及**插件**版本是否符合预期。这一步验证本地安装，下一步再验证能否访问 Hub。

在 **Talus → API 密钥** 创建专用密钥，只勾选所需权限和服务器。首次只读验证可只勾选
`servers:read`，查看监控时再加 `metrics:read`。把示例地址换成实际的 Talus HTTPS 地址，
保留反向代理路径前缀，省略 `/api/v1`，然后运行以下命令。

```bash
node ./plugins/codex/server.mjs configure https://talus.example.com
```

在终端的隐藏提示中输入密钥。请勿把密钥放进聊天、命令参数、环境变量或插件目录。
重启 Codex 或开启新会话，可用下面的请求验证连接。

> 请用 talus:talus 技能和 talus_request 实际列出我的服务器及其状态，不执行 SSH 命令。

`GET /api/v1/servers` 成功返回即验证通过，空列表也有效。只有服务权限时改查 `GET /api/v1/services`。公开版本接口和缓存中的名称无法验证密钥。

如果看不到工具，检查插件是否启用、Codex 能否在 PATH 中找到 `node`，以及管理员是否允许
本地插件和 stdio MCP 服务。

## 可选的自动名称加载

在本地 Codex CLI 输入 `/hooks`，或在桌面端打开 **设置 → Hooks**，检查并信任 Talus 的
两个[钩子](https://developers.openai.com/codex/hooks/)，然后新开会话。
启用后，**所有符合条件的会话**都会向模型提供名称目录，包括与 Talus 无关的项目。
关闭两个钩子即可停止自动加载。宿主不支持钩子或尚未授信时，仍可按需使用 MCP 工具。

- `SessionStart` 在启动或恢复会话时加载目录。`UserPromptSubmit` 在发送消息时检查缓存，
  满 5 分钟或发现地址、密钥改变时重新拉取，结果未变就跳过重复注入。
  在 Talus 后台修改权限后，目录可能延迟 5 分钟更新。
- 钩子只请求 `GET /api/v1/servers/summary`（`servers:read`）和
  `GET /api/v1/services`（`services:read`），遵守密钥的服务器范围。
  单个接口无权访问或超时，仍可使用另一份列表。缺失或重名时，请用 `talus_request` 复查。
- 目录最多 4 KiB，只含名称、ID、服务显示名和可见的服务器关联。连接字段、描述和使用指南
  不进入目录。请勿在名称里填写敏感信息。钩子不会把提示词传给 Talus，
  `PLUGIN_DATA` 中只缓存摘要和过期时间。名称可能保留在历史中，切换账号或缩小权限时请新开会话。

## 请求和凭据

- `talus_request` 接受 `/api/v1/servers` 这类相对路径，返回 HTTP 状态、过滤后的响应头
  和文本正文。请求和响应正文各限 1 MiB。强制校验 TLS 证书，拒绝重定向。
- 执行 SSH 命令时，即便 HTTP 200 也要检查 `exec.outcome`、`exec.exit_code` 和截断标记。
  工具会请求支持该参数的 Hub 每路最多保留 64 KiB。传输超时最多 300000 毫秒，默认
  在上限允许时为 SSH 预算额外预留 5 秒，显式指定的超时优先。超时后先核对远端状态。
- `talus_transfer_setup` 按需启动本地代理，只返回助手和私有描述文件的路径。
  二进制传输上限为 64 MiB，执行助手的 shell 须能访问同一台机器上的本地套接字。
  路径随 MCP 进程退出而失效，请保密描述文件。
  长输出可用助手的 `--output` 保存。SFTP 上传可用
  [`--upload-state FILE`](skills/talus/references/files.md#resume-an-upload) 断点续传。
  妥善保管该文件，中断后复用它即可先核对已确认的偏移量，再发送后续数据。
- 每次请求都会读取 `~/.config/talus/codex.json`，更换密钥时重新运行 `configure` 即可。
  文件以明文存储，Unix 权限为 `0600`，路径中不能包含符号链接。Windows 请限制继承的 ACL。
  同用户进程可能读取该文件，需要更强隔离时应使用专用账户并限制目录访问。
  使用同一主目录的各个 Codex 配置共用此文件。

## 更新和卸载

升级 Hub 和更新本地插件是两步独立操作。仅界面变化无需重装。要使用[助手断点续传](skills/talus/references/files.md#resume-an-upload)或[命令结果检查](skills/talus/SKILL.md#execute-a-command)，请先更新已登记的本地市场目录，保持原路径和两个隐藏目录。从 0.1.0 升级时完整替换插件目录，避免残留的 `plugins/codex/plugin.json` 覆盖新清单。

```bash
codex plugin add talus@talus-plugins
codex plugin list --marketplace talus-plugins
```

确认安装版本，复核有变更的钩子，开启新会话并再次执行只读请求。仅更换密钥时，在可信终端重新运行 `configure` 即可。

### 卸载

执行以下命令可移除插件和本地市场。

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
可额外验证隔离安装、技能和钩子发现及通过 MCP 调用本地 HTTPS 测试服务。
