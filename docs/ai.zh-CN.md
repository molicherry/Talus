# 让 AI 工具接入 Talus

[中文首页](README.zh-CN.md) · [English](ai.md) · [权限](#创建-api-密钥) · [命令](#检查命令结果) · [SFTP](#恢复中断的上传) · [排错](#常见问题)

每个宿主选一种接入方式即可。两个插件都内置了[完整的 Talus 技能](../skills/talus/SKILL.md)、宿主工具和文件传输助手。其他客户端可以使用独立技能和本地凭据代理。

| 使用环境 | 安装方法 | 是否会自动把名称放进模型上下文 |
| --- | --- | --- |
| Codex | [从本地插件市场安装](../plugins/codex/README.zh-CN.md#安装) | 需要先[检查并信任钩子](../plugins/codex/README.zh-CN.md#可选的自动名称加载)。不开启也可以按需调用工具。 |
| DeepSeek Harness | [安装到指定 DSH profile](../plugins/dsh/README.zh-CN.md#安装) | [默认开启](../plugins/dsh/README.zh-CN.md#自动加载名称)。需允许可选运行时上下文，且当前智能体可以使用 `talus_request`。 |
| 其他支持 Node.js 24+ 的工具 | [独立配置](#独立配置) | 需要显式查询目录。 |

## 模型能看到哪些信息

自动加载会分别请求 `GET /api/v1/servers/summary` 和 `GET /api/v1/services`，只返回密钥获准查看的资源。目录最多 4 KiB，只含名称、ID、服务显示名和可见的服务器关联，不包含连接参数、描述或使用指南。名称可能出现在**所有符合条件的会话**中并保留在历史记录里。名称敏感时，请关闭自动加载。

变更最多可能延迟 5 分钟显示。如果名称缺失、重名或刚修改过权限，请实时查询，核对返回的 ID 再操作。切换账号后请开启新会话。

## 该更新哪个组件

| 变更或需求 | 要做的事 |
| --- | --- |
| 只改了仪表盘、导航或说明文档 | 这些改动无需升级插件。界面变化要部署新版 Hub 才能看到。 |
| 需要 `exec.outcome`、`--check-exit` 或 `--upload-state` | 更新 [Codex 插件](../plugins/codex/README.zh-CN.md#更新和卸载)、[DSH 插件](../plugins/dsh/README.zh-CN.md#更新或卸载)或含凭据代理的完整独立技能，再重启对应宿主进程。 |
| 要为单次命令调低输出上限 | 客户端发送 `output_stream_limit`，需要 Hub 支持。旧 Hub 可能忽略该字段。 |
| 需要断点续传 | 使用配套的新助手和代理，Hub 需提供 `/sftp/uploads/*` 接口，密钥需有 `files:write`。已中断的普通上传无法中途改成续传。 |
| 只更换了密钥 | 更新宿主凭据并验证连接。重新安装插件不会替你轮换密钥。 |

本次源码中的 Talus 插件分别为 [Codex 0.2.1](../plugins/codex/.codex-plugin/plugin.json) 和 [DSH 0.3.1](../plugins/dsh/package.json)。这两个版本号属于插件。升级 Hub 不会自动替换本地安装。请分别检查部署实例的 `/api/v1/version`、[发布记录](https://github.com/molicherry/Talus/releases)和 `main` 分支的代码。

## 创建 API 密钥

1. 为**运行插件或凭据代理的主机**准备可达且证书受信任的 [HTTPS 地址](deployment.zh-CN.md#https-与反向代理访问)。保留反向代理路径前缀，省略 `/api/v1`，避免重定向。宿主校验证书，只向指定目标发送 `X-API-Key`。
2. 需要 SSH 操作时，由管理员添加服务器并[核对主机指纹](operations.zh-CN.md#ssh-连接方式)。需要服务调用时，先[登记服务](operations.zh-CN.md#服务代理)。
3. 打开 **API 密钥**，创建专用密钥，只勾选所需权限，并限制到目标服务器。首次验证建议只选 `servers:read` 和一台服务器。密钥只填入宿主的凭据表单或可信终端的隐藏提示。

> **同时检查操作权限和服务器范围。** 默认勾选 `servers:exec`、`servers:terminal`、`servers:read`、`metrics:read`、`credentials:read` 和 `services:read`，其中包含执行命令和终端访问。不限制服务器表示允许访问**全部服务器**。即使没有 SFTP 权限，有命令或终端权限的密钥仍可使用 SSH 账号本身的文件权限。

| 任务 | 对应权限 |
| --- | --- |
| 查找服务器并查看监控 | `servers:read` 和 `metrics:read` |
| 查看服务目录或使用指南 | `services:read` |
| 查找并调用已注册服务 | `services:read` 和 `services:relay` |
| 查找服务器并执行命令 | `servers:read` 和 `servers:exec` |
| 浏览、查询属性、下载文件或读取文本 | `files:read` |
| 上传、续传、查询进度、放弃自己的上传、新建目录、改名或保存文本 | `files:write` |
| 删除文件、链接或空目录 | `files:delete` |
| 添加或更新服务器 | `servers:write`。查询凭证元数据另需 `credentials:read`，查找服务器另需 `servers:read`。 |

文件操作前如需按名称查找服务器，也要有 `servers:read`。助手处理 HTTP 请求，交互终端使用 [WebSocket](operations.zh-CN.md#终端协议)。修改连接方式、信任主机、管理凭据和服务、读写设置、查询使用日志及管理密钥等都需要管理员登录。详见[完整权限说明](../skills/talus/SKILL.md#authentication-and-permissions)。

### 修改权限与更换密钥

- **编辑权限**保留原密钥值。新请求使用新权限，已经获准的请求可以执行完毕。Talus 会关闭该密钥已连接和正在准备的终端。
- **更换密钥**后旧值立即失效，相关终端断开。ID、所有者、名称、权限和服务器范围保持不变。请及时更新宿主凭据。若未收到响应，先刷新列表并在可信环境确认当前值，避免重复轮换。
- 两项操作都需要管理员 JWT，与审计记录原子提交。把密钥列表中的 `permissions_revision` 十进制字符串作为 `expected_revision` 提交。返回 409 冲突时先重新加载。

| 接口 | 约定 |
| --- | --- |
| `PATCH /api/v1/api-keys/{id}` | `scopes` 和 `server_ids` 至少提交一项，省略的字段保持原值。`server_ids: []` 明确授权全部服务器。拒绝 null、空权限列表和未知权限。 |
| `POST /api/v1/api-keys/{id}/rotate` | 提交 `expected_revision`。响应设置 `no-store`，包含 `data.key` 和 `data.api_key`。轮换递增版本，但不修改 `permissions_updated_at`。 |

升级保留原有权限和仅存哈希的旧密钥。旧密钥更换后可以复制新值。完全缺少权限列的旧数据库采用历史六项权限基线。已有 NULL 或空权限保持受限，已删除的服务器 ID 不会扩大授权。启动日志提示缺少 `services:read` 的密钥时请逐一核对，程序不再自动补权。参阅[升级注意事项](deployment.zh-CN.md#升级-hub)。

## 独立配置

Codex 和 DSH 用户跳过本节。其他客户端安装整个 [skills/talus](../skills/talus/) 目录，保留 `scripts/` 和 `references/`。凭据放在技能目录和 AI 工作区之外。接下来的两条命令由**用户本人在可信的宿主终端**执行。把示例路径和 HTTPS 地址替换为实际值。

```bash
node /absolute/path/to/talus/scripts/broker.mjs configure \
  --url https://talus.example.com --config "$HOME/.config/talus/standalone.json"
```

在隐藏提示中输入 API 密钥。标准输入和标准错误都需要连接交互终端。随后启动以下进程并保持运行。

```bash
node /absolute/path/to/talus/scripts/broker.mjs \
  --config "$HOME/.config/talus/standalone.json"
```

只把进程打印的**描述文件路径**和**请求脚本路径**提供给 AI 执行环境。不要公开描述文件和私有配置的内容。请替换下面两处路径。

```bash
export TALUS_BROKER='/path/printed/by/the/broker'
export TALUS_REQUEST='/absolute/path/to/talus/scripts/request.mjs'
```

- 请求通过本地 Unix 套接字或 Windows 命名管道传递。云端执行器需要能在其执行环境内访问的代理，单独给出个人电脑上的文件路径无法连通。
- 私有 JSON 配置只含 `url` 和 `apiKey`。文件必须是普通文件，最大 64 KiB，路径各级不能是符号链接。Unix 使用 `0600` 权限，密钥必须是非空、无空格的可见 ASCII 字符串。Windows 依赖继承的 ACL。文件权限不会加密凭据，也不能隔离同一用户下的进程。需要更强保护时请分账号或加强宿主隔离。
- 更换凭据时，在可信终端重新执行 `configure`。代理每次请求重新读取配置。代理重启后请改用新打印的描述文件路径。描述文件内含本地访问令牌，和上传状态文件一样需要妥善保管。
- 随包工具忽略旧的 `TALUS_URL`、`TALUS_API_KEY`。Hub 的 `.env` 和 `AGENT_HUB_URL` 不负责配置客户端。

## 验证连接

两个插件都可以用这条只读提示验证。

> 使用 Talus 技能和 talus_request 实际列出获准访问的服务器及其状态。报告返回的 ID，不执行 SSH 命令。

独立安装时，在已设置上面两个路径的环境中运行以下命令。

```bash
node "$TALUS_REQUEST" --broker "$TALUS_BROKER" \
  --method GET --path /api/v1/version
node "$TALUS_REQUEST" --broker "$TALUS_BROKER" \
  --method GET --path /api/v1/servers
```

版本接口是公开的。只有成功请求受保护的接口才能验证密钥权限。`{"data":[]}` 是有效的空列表。仅有服务权限时，改用 `/api/v1/services`。看到缓存名称或模型讲解请求方法，都不能证明当前已连通。

## 检查命令结果

以下所有示例中的 **7** 都要换成已获授权的服务器 ID。使用插件时，设置路径和执行助手命令要放在**同一次 shell 调用**里。两个变量都只填路径。

- 在 [Codex](../plugins/codex/README.zh-CN.md#请求和凭据) 调用 `talus_transfer_setup`，将返回的两个路径分别用引号括起来，赋给 `TALUS_REQUEST` 和 `TALUS_BROKER`。MCP 进程重启后重新获取。
- 在 [DSH 宿主 shell](../plugins/dsh/README.zh-CN.md#在插件页配置) 执行每个示例前，先运行 `export TALUS_REQUEST="$DSH_TALUS_HELPER" TALUS_BROKER="$DSH_TALUS_BROKER"`。

```bash
node "$TALUS_REQUEST" --broker "$TALUS_BROKER" \
  --method POST --path /api/v1/servers/7/exec \
  --json '{"command":"whoami","timeout":60,"output_stream_limit":8192}' \
  --check-exit
```

| 看到的信号 | 如何判断 |
| --- | --- |
| HTTP 200 | 检查 `data.exit_code`、`stdout_truncated` 和 `stderr_truncated`。插件还能提供 `exec.outcome` 和可用的 `exec.exit_code`。退出码非零代表命令失败。 |
| 带 `--check-exit` 时助手退出码为 3 | 远端命令失败，JSON 响应仍会保留。不带该参数时，HTTP 成功可能让助手以 0 退出。 |
| 助手退出码为 1、2、124 或 130 | 依次表示客户端错误或无效响应、HTTP 错误、客户端超时、请求被中断。注意与远端 `data.exit_code` 区分。 |
| 超时、取消、响应丢失、499、502 或 504 | **执行结果未知。** 重试前检查原任务、日志和目标状态。后台进程可能仍在运行。后续探测成功只能说明此刻已连通。 |

- Hub 超时包含 SSH 建连，默认 30 秒，上限 300 秒。客户端至少预留 30 秒，通常会在请求指定的时间上加 5 秒，最多 300 秒。240 秒的请求对应 245000 毫秒。显式的 `timeout_ms` 或 `--timeout-ms` 优先。宿主和反向代理可能更早停止等待。
- 文本工具和助手标准输出会请求每路最多保留 64 KiB，文本响应上限为 1 MiB。预期结果更大时，**执行前**选用 `--output FILE --check-exit` 将 JSON 响应保存到文件，仍受 Hub 上限约束。直接调用 API 可用 `output_stream_limit` 调低单次上限，省略或传零沿用服务端默认值，不能传负数。
- 搜索同时限制字节数和行数。压缩后的单行文件也可能超过响应限制。大文件不要通过命令行传 Base64。已获授权的长任务可以使用已有任务系统，或参考[私有日志和轮询示例](../skills/talus/references/exec.md)。不要为了取回输出重复执行写操作。

## 恢复中断的上传

文件内容通过 SFTP 传输。以下示例需要 `files:write`、本地 `data.bin` 和可写的远程目录。每次新上传只在仓库外创建**一次**私有目录，创建失败时停止操作。保存好目录路径供续传使用。

```bash
umask 077
state_dir="$(mktemp -d "$HOME/talus-upload.XXXXXXXX")" &&
  printf '%s\n' "$state_dir"
```

从**第一次上传**就传入 `--upload-state`。需要恢复时继续使用同一状态文件。

```bash
node "$TALUS_REQUEST" --broker "$TALUS_BROKER" \
  --method POST --path /api/v1/servers/7/sftp/upload \
  --query 'path=/home/deploy/data.bin' --query 'overwrite=false' \
  --data-file ./data.bin --upload-state "${state_dir:?}/upload.json"
```

如果中断后状态文件仍在，先查询已确认的偏移量。换了终端时，把 `state_dir` 设回上次创建的目录。

```bash
node "$TALUS_REQUEST" --broker "$TALUS_BROKER" \
  --method POST --path /api/v1/servers/7/sftp/uploads/status \
  --upload-state "${state_dir:?}/upload.json"
```

- 如果还未完成，**只重复上传命令**。保持 Hub、密钥、服务器、SSH 路线、目标路径、覆盖选项和文件内容一致。助手会向服务器确认实际偏移，按 512 KiB 顺序分块发送。省略状态文件走普通单次上传。
- 续传默认每个请求 120 秒，包含最后的校验请求。`--timeout-ms 300000` 可以放宽单次请求的客户端时限。整个文件上限为 64 MiB，SHA-256 一致后才发布。助手确认完成后删除本地状态文件。若查到 `completed:true`，文件已经发布。
- 避免在同一服务器并发传输。遇到 `429 sftp_busy`，等待上次操作结束。没有保存状态时先检查目标再决定是否重新上传。票据过期和清理详见[上传恢复说明](../skills/talus/references/files.md#resume-an-upload)。

### 文件 API

所有路径以 `/api/v1/servers/{id}/sftp` 开头。JWT 用户和 API 密钥都需使用已信任的 SSH 路线。二进制上传直接发送原始字节。下载请使用新的本地目标文件，保留 ETag 供 `If-Range` 续传使用。

```bash
node "$TALUS_REQUEST" --broker "$TALUS_BROKER" \
  --method GET --path /api/v1/servers/7/sftp/entries --query 'path=/home/deploy'
node "$TALUS_REQUEST" --broker "$TALUS_BROKER" \
  --method GET --path /api/v1/servers/7/sftp/download \
  --query 'path=/home/deploy/data.bin' --output downloaded.bin --headers-output downloaded.headers
```

目录列表要检查 `truncated`。远端读取可能在响应头发出后失败，下载后请核对长度、校验和或 ZIP 完整性。编辑文本使用内容版本。使用日志不记录文件内容、上传令牌和远程路径。另见[完整接口说明](../skills/talus/references/files.md#endpoints)、[浏览器操作限制](operations.zh-CN.md#编辑与发布文件)和[监控 API](../skills/talus/references/metrics.md)。

<details>
<summary>查看 15 个 SFTP 接口的中文速查表</summary>

| 方法和路径 | 请求 | 响应 |
| --- | --- | --- |
| `GET /entries?path=…` | 默认路径 `.` | `path`、`parent`、`entries`、`truncated` |
| `GET /stat?path=…` | 远程路径 | `name`、`path`、`kind`、`size`、`mode`、`modified_at` |
| `GET /download?path=…` | 可选 `Range`、`If-Range` | 二进制、`ETag`、`Accept-Ranges`、`Content-Length`，分段响应为 `206` 并带 `Content-Range` |
| `POST /upload?path=…&overwrite=false` | 原始字节，`Content-Length` 或 `size` 参数 | 上传大小，单次上传，取消时尽可能清理临时文件 |
| `POST /mkdir` | `{"path":"…","parents":false}` | 成功，`parents:true` 创建缺失的父目录 |
| `POST /rename` | `{"from":"…","to":"…"}` | 成功，目标路径必须不存在 |
| `DELETE /entry?path=…` | 远程路径 | 删除文件、链接或空目录，不递归删除 |
| `GET /archive?path=…` | 远程目录 | 流式 ZIP 附件 |
| `GET /text?path=…` | 远程文本文件 | `path`、`content`、`version` |
| `PUT /text` | `{"path":"…","content":"…","version":"sha256:…"}` | 新内容和版本，版本过期返回 `409` |
| `POST /uploads/start` | `{"path":"…","size":123,"sha256":"64 个十六进制字符","overwrite":false}` | 加密 `token`、`path`、`size`、`offset`、`sha256`、`expires_at` |
| `POST /uploads/status` | `{"token":"…"}` | 实际偏移及元数据，`completed:true` 可恢复丢失的完成确认 |
| `PUT /uploads/chunk?offset=…&size=…` | 最多 1 MiB 原始字节，`X-Upload-Token` 请求头 | 已确认的远端偏移，偏移过期返回 `409` |
| `POST /uploads/complete` | `{"token":"…"}` | 校验总大小和校验和后发布，完成确认丢失时可重试 |
| `DELETE /uploads` | `X-Upload-Token` 请求头 | 清理该上传者的临时文件 |

每次分块、状态查询和完成请求都会重新认证。必须是同一 JWT 用户或同一 API 密钥身份。分块请求失败后，远端可能已经收到了部分字节，先查 `/uploads/status` 再重试。目录条目的 `kind` 可以是 `file`、`directory`、`symlink` 或 `other`。

</details>

## 调用已注册服务

通过 SSH 操作某个服务前，先检查它是否已经在 Talus 注册。服务地址只需要从 Hub 可达。

1. `GET /api/v1/services` 列出获准访问的服务。加上 `?server_id=7` 可按服务器筛选。
2. `GET /api/v1/services/{id}` 返回完整 `usage_guide`。在控制台的使用指南里写明允许的端点、占位符名、所需请求头和示例。不要把真实凭据写入指南。
3. `POST /api/v1/services/{id}/relay` 按授权转发请求。遵循[占位符和流式请求规则](operations.zh-CN.md#服务代理)。响应直接返回上游的状态和正文。

## 常见问题

| 现象 | 优先检查 |
| --- | --- |
| 找不到工具 | 确认插件启用在正确的宿主或 profile，PATH 中有 Node.js，然后开启新会话。独立安装需保留整个技能目录。 |
| 缺少名称 | 核对两项读取权限、服务器范围和宿主的自动加载设置。缓存可能过期时，发起实时查询。 |
| 代理不可用 | 在执行环境所在主机启动代理，提供当前描述文件路径。不要暴露私有凭据。 |
| DSH 无法保存密钥 | 通过 HTTPS 或 localhost 在安全浏览器上下文中打开 DSH。 |
| TLS 或连接错误 | 从代理宿主检查地址、证书链、DNS 和网络。保持证书校验开启。 |
| 401 或 403 | 先核对密钥有效性和目标实例，再看权限、服务器范围及管理员专用操作。能读服务目录不代表有权调用服务。 |
| SSH 指纹未确认或已改变 | 通过独立渠道核对后，在[控制台](operations.zh-CN.md#ssh-连接方式)确认。 |
| 多次 SSH 失败 | 停止对同一服务器的密集请求，稍后只做一次只读探测。保留响应中的 `error.reason` 和 `request_id` 以便排查。 |
| 指标过期 | 分别检查[部署、连接、采集和数据新鲜度](operations.zh-CN.md#监控)。 |
