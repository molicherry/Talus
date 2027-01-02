# Talus 的 DeepSeek Harness 插件

[English](README.md) · [安装](#安装) · [配置](#在插件页配置) · [验证](#验证) · [名称加载](#自动加载名称) · [更新](#更新或卸载)

`dsh-plugin-talus` 0.3.1 自带 [Talus 技能](skills/talus/SKILL.md)、凭据代理、传输助手和接口参考。安装后可以独立使用，无需保留完整的 Talus 源码仓库。通过目录安装时，需要保留链接到的插件目录。

| 任务 | 使用方式 |
| --- | --- |
| 选择实例或更换密钥 | 当前 profile 的[插件页 → Talus](#在插件页配置) |
| 列出服务器、查看指标、执行命令或调用服务 | [`talus_request`](#请求和文件传输) |
| 传输二进制、恢复上传或保存大响应 | 在 DSH 宿主的 shell 运行[内置助手](skills/talus/references/files.md) |
| 控制模型能否自动看到名称 | 在对应 profile 设置[自动加载名称](#自动加载名称) |

## 环境要求

- Node.js `^24.22.3 || >=26.13.1`。当前使用 DSH 0.4.0-rc.2 验证。[插件清单](package.json)的 `engines.dsh` 范围为 `~0.4.0-rc.2`，DSH 插件 API 仍处于预览阶段。
- DSH 宿主可以通过 HTTPS 访问 Talus，且信任服务端证书。插件强制校验证书。
- 使用专用 API 密钥，按[权限说明](skills/talus/SKILL.md#authentication-and-permissions)勾选所需权限和服务器。首次只读验证建议只选 `servers:read` 和一台服务器。

## 安装

选择实际使用的 profile。以下命令从 Talus 仓库根目录运行，安装到 `web`。

```bash
npm ci --ignore-scripts --prefix ./plugins/dsh &&
  dsh plugin --profile web add ./plugins/dsh
```

| 使用环境 | 注意事项 |
| --- | --- |
| `web` | 适合首次交互配置。安装只对选中的 profile 生效。 |
| `desktop` | 首次启动 Desktop 初始化 profile，完全退出后用 `--profile desktop` 安装，再重新打开。 |
| `headless` | DSH 0.4 默认禁用凭据服务。先启用凭据提供器并配置实例地址和密钥。 |

目录安装只创建链接。单独复制了源码目录时，将命令中的两处 `./plugins/dsh` 换成插件绝对路径。第三方插件界面也接受本地绝对路径。解压后没有锁文件的目录要先在内部运行 `npm install --omit=dev --ignore-scripts`。也可以[直接安装压缩包](#维护和分发)。

安装后重新启动目标 profile，确认 Talus 组件正在运行。部分 DSH SDK 把其他宿主服务声明为 peer，pnpm 可能显示间接依赖警告。手动编辑 profile patch 时保留 `talus` 条目 ID，设置页依赖它。

## 在插件页配置

1. 通过 HTTPS 或回环地址（如 `localhost`）打开 DSH。远程 HTTP 页面不具备保存凭据所需的安全浏览器上下文。
2. 打开**插件页 → Talus**，先填 **Talus 地址**，例如 `https://talus.example.com`。保留反向代理路径前缀，省略 `/api/v1`、账号密码、查询参数和片段。
3. 把 **Talus → API 密钥** 中创建的密钥填入 **API key** 并保存。更改对后续请求立即生效。插件自动启动宿主代理，无需另开代理。密钥不要发到聊天、放入工作区或导出到模型的 shell。

已保存的密钥不会回填。保持地址不变时，留空会保留原密钥。勾选**清除已保存的 API key** 并保存可移除它。修改地址会清空尚未保存的输入，切换到新实例需使用该地址的密钥。另见[插件内帮助](docs/DETAIL.zh-CN.md)。

## 验证

确认当前智能体可以使用 `talus` 技能，然后发送这条只读请求。

> 请使用 talus 技能和 talus_request 实际列出我能访问的服务器及其状态。不执行 SSH 命令。

`GET /api/v1/servers` 成功返回即验证通过，空列表也有效。只有服务权限时，改用 `GET /api/v1/services` 并读取指定服务的使用指南。插件列表和缓存名称都无法单独证明当前密钥可用。

## 自动加载名称

**插件页 → Talus** 中的**在模型上下文中提供服务器和服务名称**（`resourceContext`）默认开启。取消勾选并保存即可关闭，未填密钥时也能保存。DSH 需允许可选运行时上下文，且当前智能体可使用 `talus_request`。这会影响该 profile 下**所有符合条件的会话**，包括与 Talus 无关的对话。

- 首次使用时并行请求 `GET /api/v1/servers/summary`（`servers:read`）和 `GET /api/v1/services`（`services:read`）。两份列表都遵守密钥的服务器范围。慢请求或权限不足可能导致只返回其中一份。
- 目录最多 4 KiB，包含名称、ID、服务显示名和可见的服务器关联。连接参数、描述和使用指南不进入目录。名称可能保留在会话历史中，避免写入秘密，切换账号请新开会话。
- 每个会话缓存 5 分钟，到期后下次使用时刷新。外部改名和权限变化可能延迟 5 分钟显示。保存新地址或密钥会清空缓存。名称缺失或重名时请让 `talus_request` 重新查询，执行操作前仍需核对目标、权限和确认要求。

## 请求和文件传输

`talus_request` 必填相对 `path`，可选 `method`、`json`、`headers`、`timeout_ms`。返回 `status`、过滤后的 `headers` 和字符串 `body`。宿主只向已配置的 HTTPS 目标添加 `X-API-Key`，拒绝重定向。

| 场景 | 操作 |
| --- | --- |
| 文本或 JSON | 请求和响应正文各限 1 MiB。更大的请求用助手的 `--json-file`，更大的响应用 `--output`。 |
| SSH 命令 | 即使 HTTP 200 也要检查 `exec.outcome`、`exec.exit_code` 和截断标记。工具会请求支持该参数的 Hub 每路保留最多 64 KiB。超时后先确认远端状态。助手不会自动重试命令。 |
| 等待时间 | 工具通常默认 30000 毫秒，最多 300000 毫秒。SSH 命令在上限允许时多预留 5 秒。显式设置的超时优先。 |
| 二进制文件 | 上传用 `--data-file`，下载用 `--output`。需要[断点续传](skills/talus/references/files.md#resume-an-upload)时，首次上传就指定 `--upload-state FILE` 并妥善保管状态文件。助手会先查询实际偏移量，校验 SHA-256 并发布后才报告完成。 |

传输助手在 **DSH 宿主**上运行。`talus_request` 不接收本地文件路径。每次调用 shell 都要在同一次调用里把宿主提供的两个路径映射到示例中的变量。

```bash
export TALUS_BROKER="$DSH_TALUS_BROKER"
export TALUS_REQUEST="$DSH_TALUS_HELPER"
node "$TALUS_REQUEST" --broker "$TALUS_BROKER" --path /api/v1/servers
```

路径变量中没有 API 密钥。助手通过本地 Unix 套接字或 Windows 命名管道连接代理。Windows 管道和描述文件依赖继承的 ACL，插件不会单独设置或检查管道 ACL。请限制账号和临时目录的访问权限。

## 凭据存储和迁移

DSH 凭据服务按实例地址保存密钥。升级后可沿用同一凭据库里按地址保存的密钥。旧版写入插件设置的密钥需重新输入一次，保存时会清空旧字段。旧 HTTP 地址仍可编辑或清除密钥，发起请求前请先改为 HTTPS。

默认 `credentials-local` 使用本地文件，Unix 权限为 `0600`，Windows 权限取决于文件 ACL。同一系统账号下的进程仍可能读取这些文件。需要更强隔离时请使用系统钥匙串凭据提供器或独立系统账号。

插件忽略旧字段和默认提供器的进程环境及 `.env` 回退值，清除密钥后也一样。`TALUS_URL`、`TALUS_API_KEY` 和携带认证头的 `curl` 属于旧版外部客户端用法。Talus 部署的 `.env` 不会配置插件。

## 更新或卸载

升级 Hub 不会更新 DSH profile 里的插件。仅界面变化无需重装。要使用[命令结果检查](skills/talus/SKILL.md#execute-a-command)或[断点续传](skills/talus/references/files.md#resume-an-upload)，请一并更新插件、助手和代理。仅更换密钥时在插件页保存新值即可。

完全停止目标 profile，在更新后的源码根目录执行以下命令。将两处 `web` 都换成实际 profile。

```bash
npm ci --ignore-scripts --prefix ./plugins/dsh &&
  dsh plugin --profile web remove dsh-plugin-talus &&
  dsh plugin --profile web add ./plugins/dsh
```

没有锁文件时，按[安装说明](#安装)准备依赖。更新压缩包时，先移除旧包，再按下文安装新压缩包。重启后检查[凭据迁移](#凭据存储和迁移)，再[验证连接](#验证)。

### 卸载

先停止目标 profile。按需替换以下两处 `web`。

```bash
dsh plugin --profile web remove dsh-plugin-talus &&
  dsh plugin --profile web list dsh-plugin-talus --depth 0
```

确认插件已从该 profile 的直接依赖列表中消失。目录安装可能在 `node_modules` 下留下符号链接。重启后再确认 `talus_request` 已移除。不再使用时，请在 Talus 中撤销对应密钥。

## 维护和分发

维护源位于仓库的 `skills/talus/`。同步脚本复制技能、图标和许可证，并给随包副本添加 DSH 专用说明。在完整源码仓库的 `plugins/dsh/` 里运行以下命令。

```bash
npm ci --ignore-scripts &&
  npm run sync-skills &&
  npm run check-skills &&
  npm test &&
  npm pack
```

`npm test` 使用测试环境。部署实例请另行[验证](#验证)。`npm pack` 生成 `dsh-plugin-talus-0.3.1.tgz`，此包尚未发布到 npm。用实际绝对路径安装压缩包，DSH 会处理运行时依赖。

```bash
dsh plugin --profile web add /absolute/path/dsh-plugin-talus-0.3.1.tgz
```

包内包含[文件参考](skills/talus/references/files.md)和[监控参考](skills/talus/references/metrics.md)。技能提供器只加载包内 `skills/`，不会监听文件变化。修改技能后请同步并重新安装完整插件，然后重启 profile。
