# Talus 的 DeepSeek Harness 插件

[English](README.md) | 简体中文

`dsh-plugin-talus` 0.3.1 为 DeepSeek Harness（dsh）打包了完整的
[Talus skill](skills/talus/SKILL.md)，并提供宿主请求工具和凭据代理，支持服务器管理、
SSH 命令、监控、SFTP 和服务代理调用。完整 skill、助手脚本及参考文档均随包提供，
安装后不依赖 Talus 源码仓库的其余文件。

## 环境要求

- Node.js `^24.22.3 || >=26.13.1`，以及 DSH 0.4.0-rc.2。包内 `engines.dsh` 范围为
  `~0.4.0-rc.2`；dsh 插件 API 仍处于预览阶段。
- 从 dsh 宿主可通过 HTTPS 访问的 Talus 实例，证书需被宿主信任；不支持 HTTP 地址
  或跳过证书校验。
- 具备任务所需作用域的 Talus API 密钥，详见随包提供的
  [权限指南](skills/talus/SKILL.md#authentication-and-permissions)。

## 安装

在 Talus 仓库根目录执行，安装到 Web profile：

```bash
npm ci --ignore-scripts --prefix ./plugins/dsh
dsh plugin --profile web add ./plugins/dsh
```

若使用独立复制的插件目录，将 `./plugins/dsh` 替换为该目录的绝对路径。
目录安装只链接目录，不会安装它的依赖：源码目录须先执行 `npm ci --ignore-scripts`；
没有 lockfile 的解压包目录须先执行 `npm install --omit=dev --ignore-scripts`。
第三方插件界面也支持选择本地绝对目录。安装完成后重启目标 profile。

部分 DSH SDK 包还会将其他宿主服务声明为 peer，因此 pnpm 可能仍显示间接 peer
警告。请确认目标 profile 中的 Talus 组件处于运行状态；警告本身不能证明加载成功。
如手动编辑 profile patch，请保留插件自带的 `talus` 条目 id，设置页面依赖此 id。

DSH 0.4 默认在 `headless` profile 中禁用凭据服务。要在该模式使用 Talus，必须先启用凭据
提供器并配置实例地址。建议使用 Web profile 进行交互式配置。
Desktop 需要先启动一次以初始化 profile，
完全退出后用 `--profile desktop` 安装，再重新启动。安装到 `web` 不会同时安装到
其他 profile。

## 在插件页配置

通过 HTTPS 或 `localhost` / 回环地址打开 dsh 页面。非回环主机上的 HTTP 页面不是
安全浏览器上下文，无法保存凭据；远程访问请使用 HTTPS。然后打开 **插件页 → Talus**，填写 HTTPS 实例基础地址，例如
`https://talus.example.com`，不包含 `/api/v1`，再填写从
**Talus Web UI → API Keys** 获取的 API 密钥并保存。修改对后续请求立即生效，
无需重新安装或重启。插件自动启动宿主代理，无需手动运行独立代理。

密码输入框不会显示已保存的密钥。同一地址下留空表示保留原凭据；选择
**清除已保存的 API key** 并保存可将其移除。凭据绑定所配置的地址：修改目标地址时
需要重新填写该目标的密钥，原密钥不会发送给另一实例。没有密钥环境变量回退。
不要将密钥粘贴到聊天、放入工作区或导出到模型的 shell 环境。

模型通过 `talus_request` 提交必填的 `path`，以及可选的 `method`、`json`、`headers`、
`timeout_ms`。工具返回 `status`、`headers` 和字符串 `body`；文本/JSON 请求与响应体
限制为 1 MiB。传输超时通常默认为 30000 毫秒，最多 300000 毫秒。对于 Exec，
在上限允许时会为 SSH 命令预算额外预留 5 秒。显式指定的超时优先。即便 HTTP 200，
也要检查 `exec.outcome`、`exec.exit_code` 和截断标记。工具会请求支持该参数的
Hub 每路最多保留 64 KiB。需要更长的输出时，请用助手的 `--output` 保存到文件。
宿主取得已保存密钥，只向已配置的 HTTPS 目标添加原有 `X-API-Key` 头。
TLS 保护传输中的认证头；代理不跟随重定向。不引入签名协议，也不修改 Talus 后端认证。

传输时请选择 dsh 宿主上的 shell，其他执行主机无法使用本地代理和助手。
所有二进制上传、下载分别使用随包 Node 助手的 `--data-file`、`--output`；宿主工具
不接收本地文件路径。助手通过本地 Unix-domain socket 或 Windows named pipe 连接
代理，也用于较大的 JSON/文本请求或响应。Windows 命名管道和描述文件依赖继承的
Windows ACL；插件不会单独设置或验证管道 ACL，应限制账户和临时目录的访问权限。
shell 工具只获得
`DSH_TALUS_BROKER`、`DSH_TALUS_HELPER` 路径，插件不会
注入 API 密钥。skill 在每次 shell 调用中将它们映射为 `TALUS_BROKER`、`TALUS_REQUEST`。

耗时上传建议使用 `--upload-state FILE` [断点续传](skills/talus/references/files.md#resume-an-upload)。
请妥善保管本地状态文件。助手续传前会核对 Hub 的实际偏移量，在 SHA-256 校验和文件发布
都完成后才报告成功。助手不会自动重试 SSH 命令。

## 自动加载名称

**插件页 → Talus** 中的 **在模型上下文中提供服务器和服务名称**（`resourceContext`）默认开启。
取消勾选并保存即可关闭，未填密钥时也能保存。需允许 DSH 的可选运行时上下文，
且当前智能体能使用 `talus_request`。此设置对该 profile 下所有符合条件的会话生效，
包括与 Talus 无关的对话。

首次使用时，插件并行读取 `GET /api/v1/servers/summary`（`servers:read`）和
`GET /api/v1/services`（`services:read`）。两份列表分别遵守密钥的服务器范围。
模型收到最多 4 KiB 的 JSON 目录，只含允许查看的名称、ID、服务显示名及可见的服务器关联。
目录排除连接信息、描述和使用指南。请勿在名称里填写敏感信息。名称可能保留在会话历史中，
切换账号后建议新开会话。

每个会话缓存 5 分钟，到期后下次使用时刷新。其他渠道的改动和权限变化可能延迟 5 分钟显示。
保存新地址或密钥会清空缓存。某个列表超时或无权读取时，仍可使用另一份列表。
若名称缺失或重名，可让模型用 `talus_request` 实时查询。操作前仍需核实目标、权限和确认要求。

## 凭据存储和迁移

密钥由 dsh credentials 服务按实例地址保存。升级后，同一凭据库里已按地址保存的密钥可以继续使用。
若旧安装曾将密钥写入插件设置，请在表单重新输入一次。插件忽略旧字段及默认凭据提供器的进程环境和
`.env` 回退值，清除已保存密钥后也不会启用这些回退。保存时将输入的密钥写入 credentials 服务，
并清除旧配置字段。默认 `credentials-local` 使用本地文件（Unix 权限 `0600`；Windows
访问权限取决于文件 ACL），不是操作系统加密钥匙串，也不能强隔离同一用户下的进程。本插件避免将密钥
主动下发给模型、shell 环境或命令行参数。如果模型能任意读取该用户的凭据目录，
更强隔离仍需 OS keychain 凭据提供器，或分账号和操作系统权限边界。

已有 HTTP 实例需要先配置 HTTPS，再在插件中保存地址。旧 HTTP 设置可能仍显示以便修改，
但所有请求都会拒绝使用它。`TALUS_URL`、`TALUS_API_KEY`
及直接携带认证头的 `curl` 属于旧外部客户端用法，此插件及 skill 不再使用。
使用 headless profile 时也需配置插件的宿主凭据。Talus 部署 `.env` 不会自动配置插件。

## 验证

确认可用技能中包含 `talus`，然后输入：

> 使用 talus skill 和 talus_request 实际请求并列出我的服务器，报告名称和状态。

此任务需要 `servers:read`。仅用于服务访问的密钥，可以改为要求列出已注册服务并读取
所选服务的使用指南。安装成功、技能加载成功本身不代表已验证真实 Talus 连接。

## 更新或卸载

更新前完全停止目标 profile。先移除已有插件，再添加更新后的目录，最后重启 profile：

```bash
dsh plugin --profile web remove dsh-plugin-talus
npm ci --ignore-scripts --prefix ./plugins/dsh
dsh plugin --profile web add ./plugins/dsh
```

以上路径以 Talus 仓库根目录为工作目录；独立副本请使用绝对路径。将命令中的 `web`
统一替换为实际 profile。卸载时只执行 `remove` 命令。重新安装后检查插件设置，按上面的迁移说明确认密钥。

## 维护和分发

仓库的 `skills/talus/` 是维护源。共用脚本同步技能、许可证和图标，并为包内 skill 添加 dsh 配置
说明，通用 skill 源文件保持不变。在 Talus 源码仓库内进入本插件目录，更新随包副本并
执行检查：

```bash
npm ci --ignore-scripts
npm run sync-skills
npm run check-skills
npm test
npm pack
```

`npm test` 检查插件，不代表已经验证你的 Talus 部署。`npm pack` 生成 `dsh-plugin-talus-0.3.1.tgz`；此包尚未发布到 npm。
可以直接安装压缩包（将示例路径替换为实际绝对路径）：

```bash
dsh plugin --profile web add /absolute/path/dsh-plugin-talus-0.3.1.tgz
```

直接安装压缩包会安装运行时依赖。也可以解压后，先在 `package/` 目录执行
`npm install --omit=dev --ignore-scripts`，再用该目录的绝对路径安装。
包内包含 skill、[文件操作参考](skills/talus/references/files.md)和
[监控参考](skills/talus/references/metrics.md)。

技能提供器只加载包内的 `skills/` 目录，不监听文件变化。更新 skill 后需同步并重新安装
完整插件，再重启 profile 加载新文件。
