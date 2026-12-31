# Talus

> 你的服务器舰队的青铜守卫。在一个地方完成监控、命令执行和远程连接。

**Talus** 是一个自托管的单用户服务器管理平台，支持 Linux 管理与 Windows Server 监控。通过 SSH/SFTP 自动安装常驻监控 Agent，节点主动通过 WSS/HTTPS 上报，无需新增节点入站端口。

## 功能

- **服务器清单** — 按名称、IP 和 SSH 端口注册你的 VPS 和裸金属主机。
- **SSH 连接方式** — 每台服务器可选直连、单个 SSH 跳板或 SOCKS5，命令执行、浏览器终端、文件和 Agent 引导统一使用所选 SSH 路线；制品拉取和常驻监控使用节点独立的出站连接。
- **凭证保险库** — 使用 AES-256-GCM 加密存储 SSH 密码和私钥。
- **远程 Shell** — 在任意服务器上执行命令，查看 stdout、stderr 和退出码。
- **交互式终端** — 在浏览器中打开完整的 PTY 会话（xterm.js，支持窗口缩放、二进制输出和活跃会话保活），中文及 Emoji 跨帧输出可连续解码。
- **实时监控** — CPU、内存、磁盘、负载、Swap、网络和磁盘 I/O 图表，支持多时间范围、平均值与峰值视图及数据表格。常驻 Agent 默认每 5 秒采样，通过 WSS 上报，支持 HTTPS 回退、断线持久缓冲和历史补报；页面分别显示连接、采集及数据状态。
- **API 密钥** — 创建带作用域和服务器级别访问控制的 API 密钥。二维权限模型（操作 × 服务器）。密钥加密存储，支持按需复制，带有审计日志和速率限制。
- **SFTP 文件管理** — 在 SSH 工作区浏览文件、上传下载与续传、传输目录，以及编辑 UTF-8 文本并检查版本冲突。文件 API 复用 SSH 凭据、已确认的主机指纹和代理路线。
- **服务代理** — 注册外部服务（Grafana、Portainer 等），加密存储凭据。通过 Talus 代理 API 请求，支持凭据注入和占位符替换。编辑时可加载已有凭据，支持显示/隐藏切换和复制。

## 架构

终端使用 `talus.terminal.v2` WebSocket 子协议，输出为 SSH 原始字节的二进制帧；认证、输入、窗口调整、状态及错误仍使用 JSON。调用方需按 UTF-8 字节流连续解码，不能逐帧单独转换。未指定子协议的旧客户端继续接收 JSON 输出，服务端会保留读取边界上不完整的 UTF-8 字符。

登录、首次初始化和修改密码的 JSON 请求体上限为 8 KiB，包含空白和尾随字节；超限返回 HTTP 413。浏览器终端须在 10 秒内发送不超过 8 KiB 的认证消息。认证后，每条客户端 JSON 消息（包括 JSON 转义及 UTF-8 编码）上限为 64 KiB，浏览器和 API-key 客户端均受此限制。浏览器会将大段粘贴按顺序分成多条消息；其他客户端也须分块发送。将同一条 WebSocket 消息拆成多个帧不能绕过限制。这些限额不替代文件 API 的传输预算。

会话就绪后，每 25 秒发送 WebSocket Ping 和 SSH keepalive。浏览器自动回复 Pong；SSH 探测超过 10 秒未收到响应，或 WebSocket 超过 35 秒未收到 Pong，会结束会话并丢弃连接。SSH 明确拒绝探测请求也视为连接存活。断开、取消或撤销会话时，会停止探测并等待相关工作退出。

```
  浏览器                   Talus Hub                    目标服务器
┌──────────┐   HTTP/WS    ┌──────────────┐    SSH      ┌──────────┐
│  React   │ ◄──────────► │  Go 后端     │ ◄─────────► │ Linux/Win│
│  SPA     │              │  (chi, GORM) │             │  服务器  │
└──────────┘              │              │             └──────────┘
                          │  PostgreSQL  │
                          │  + Timescale │
                          └──────────────┘
```

- **管理与监控分离**：Hub 通过 SSH 执行管理和 Agent 安装；常驻 Agent 主动连接 `AGENT_HUB_URL` 上报监控。
- **常驻 Agent**：校验后的程序在 Linux 上作为 systemd 系统服务或用户服务运行，在 Windows 上作为原生 Windows 服务运行。本地私有目录保存最多 24 小时 / 64 MiB 的待发送样本，只有收到事务落库确认后才删除。请先设置节点可访问的 Hub HTTPS 地址。Linux 安装要求运行中的 systemd 和 `flock`，非 root SSH 账号须启用用户 lingering；Windows 要求管理员 SSH 账号、PowerShell 5.1+ 和任务计划程序。Talus 不会自动为普通账号提权。
- **凭证加密**：使用你掌控的主密钥进行静态加密存储。列表响应不返回秘密值，已认证的管理员可通过专用接口查看，并记录审计日志。

## 快速开始

### 前置条件

- Docker 和 Docker Compose
- 可通过 SSH 访问的 Linux 服务器或 Windows Server x64；文件传输及监控 Agent 首次部署或更新需要启用 SSH 的 `sftp` 子系统。

### 1. 克隆仓库

```bash
git clone https://github.com/molicherry/Talus.git
cd Talus
```

### 2. 配置

复制 `.env.example` 为 `.env` 并设置真实值——未设置时服务无法启动：

```bash
cp .env.example .env
```

```env
DB_PASSWORD=<你的数据库密码>
VPSMANAGER_MASTER_KEY=<使用 openssl rand -hex 32 生成>
JWT_SECRET=<使用 openssl rand -hex 32 生成>
BOOTSTRAP_TOKEN=<另用 openssl rand -hex 32 独立生成>
```

首次登录后，进入 **系统设置 → 监控**，填写受管节点能够访问的 Hub HTTPS 地址。
也可以提前在部署环境中设置 `AGENT_HUB_URL`。留空时跳过自动安装 Agent。
Linux Agent 安装需要正在运行的 systemd、`flock` 和 SFTP；非 root SSH 账号还需要启用 user lingering。
Windows 需要管理员权限的 SSH 账号、Windows PowerShell 5.1+、SFTP 和运行中的任务计划程序，见 [Windows 监控配置指南](windows-monitoring.zh-CN.md)。

### 3. 启动（源码构建）

自定义或离线构建必须包含全部三个平台的 Agent，Windows amd64 制品也是 Hub 启动的硬要求。参见[发布制品要求](releasing.zh-CN.md#必需的-agent-制品)。

仓库内的 `docker-compose.yml` 从源码构建 Talus：

```bash
docker compose up -d --build
```

访问控制台：**http://localhost:8080**

新数据库请在 `/setup` 输入独立的 `BOOTSTRAP_TOKEN`、用户名和至少 8 位的密码创建管理员。普通登录不会创建账户；初始化令牌为空时关闭初始化，已有账户仍可正常登录。空库未配置令牌时，启动日志会明确告警，`/setup` 显示配置提示而不展示无法提交的表单。`GET /api/v1/auth/setup` 同时返回 `needed` 和 `bootstrap_enabled`。初始化发现与提交独立限流为每 IP 每分钟30次，不占用登录配额。初始化完成后从部署配置移除 `BOOTSTRAP_TOKEN` 并重启 Hub。不要复用 JWT 或凭据加密主密钥，也不要在 URL 中传递初始化令牌。

### 控制台导航

点击顶栏的侧栏按钮可折叠或展开桌面导航，浏览器会记住选择。切换时保留未提交的表单，
已连接的终端会自动调整大小，保持当前会话。窗口较窄时可用菜单按钮打开导航抽屉。
浏览器默认字号越大，导航就越早切换为抽屉。

点击**快速跳转**或按 **Ctrl+K**（Mac 使用 **⌘K**）搜索当前账号可访问的页面，
用方向键选择并按回车进入。编辑器和远程终端保留各自的快捷键。
页面和抽屉动画遵循系统的“减少动态效果”设置。

在**仪表盘**中点击状态数量即可筛选服务器。“其他状态”包含检测中和状态未知的节点。
再次点击已选状态或点击服务器总数可恢复全部状态。仪表盘和服务器列表都支持按名称或主机地址搜索，
筛选在浏览器本地执行，自动刷新后继续生效。卡片上的“终端”按钮可直接进入对应服务器的终端。

### 4. 添加服务器

1. 进入 **Credentials**（凭证）→ **Add Credential**（添加凭证），保存 SSH 用户名及密码或私钥。
2. 进入 **Servers**（服务器）→ **Add Server**（添加服务器），填写名称、主机、SSH 端口和描述，并选择该凭证。
3. 测试已保存的连接，将显示的主机指纹与可信来源核对，然后在 Web UI 确认。跳板和目标主机须分别确认。
4. 执行命令或打开终端验证 SSH 访问。需要监控时，等待 Agent 自动部署，并分别检查连接、采集及数据新鲜度。

需要通过白名单出口访问时，在服务器表单选择“连接方式”：

- **SSH 跳板**：选择已登记、有 SSH 凭据的直连服务器；跳板的 sshd 需要允许到目标地址的 TCP 转发。
- **SOCKS5**：填写代理地址和端口，可选账号密码认证。

服务器的主机、SSH 端口和凭据仍填写真实目标的信息。目标防火墙应放行跳板或代理的实际出口 IP。目标域名由跳板或代理解析，代理失败不会自动回退直连。

保存后，在编辑页点击“测试连接”验证新的完整 SSH 握手。测试总预算取 `SSH_TIMEOUT` 与 10 秒的较小值，包含配置读取及并发槽等待。代理密码加密保存，普通读取不会返回；编辑相同代理时密码留空保留，修改代理地址或用户名则需重新输入。连接配置变更用于后续操作，已打开的终端重新连接后生效。

修改连接方式和测试连接需要管理员登录。API 密钥仍可通过管理员预配置的路线操作其有权限的目标。启用代理路线前应停止旧版本 Hub；旧二进制不理解新配置，仍会直连。

### 5. 代理外部服务

1. 进入 **Services**（服务）→ **Add Service**（添加服务）
2. 填写名称、显示名称和凭据键值对。每条凭据都需要填写值。基础 URL 须为带主机的绝对 HTTP 或 HTTPS URL，例如 `http://localhost:3000`。编辑旧服务时，如果保存后基础 URL 旁出现错误提示，请修正地址并重新保存。
3. 可选：将服务关联到某台服务器，用于管理和授权范围；Hub 直接请求服务的基础 URL，不使用 SSH 隧道
4. 使用 relay API 通过 Talus 代理请求——凭据自动注入，`{{key}}` 占位符自动替换。不传 `mode` 时总预算为 30 秒；显式传入 `"mode": "bounded_stream"` 可启用最长 300 秒的流式请求，响应头等待和无进展空闲上限均为 30 秒，`mode` 不转发给上游

路径占位符的值使用未转义的路径片段。Relay 将斜杠视为路径分隔符，处理 `.` 和 `..` 路径段并合并连续斜杠，再对展开后的路径做 URL 编码。
例如，将 `BACKEND_PATH` 设为 `v1/my orders`，请求路径 `/{{BACKEND_PATH}}?limit=10` 会在服务的基础路径后追加 `/v1/my%20orders?limit=10`。

查询占位符会原样插入存储的值。将查询串所需的编码存入凭据，例如用 `%23` 表示字面量 `#`。未转义的 `#` 会开始一个片段，HTTP 客户端会省略该片段。同一值在路径和查询串中需要不同形式时，使用独立的凭据条目。例如，给 `/x/{{PATH_VALUE}}?v={{QUERY_VALUE}}` 配置 `PATH_VALUE=a+b` 和 `QUERY_VALUE=a%2Bb`。

### 6. 查看使用日志

管理员可进入 **使用日志**，筛选操作历史并查看详情。日志覆盖资源变更、敏感信息查看、SSH 命令执行、服务转发和终端会话，不记录密钥等秘密信息、命令内容或流式传输内容。API 密钥无法查询这些日志。

### 7. 通过 SFTP 管理文件

打开 SSH 终端工具栏中的“文件”。桌面使用分栏，手机在终端和文件面板间切换，保留原 SSH 会话。终端、文件面板和文本编辑器统一跟随浅色、深色或系统主题，切换时保留终端内容和编辑草稿。

文件管理复用 SSH 账号、端口、加密凭据、主机指纹确认、直连 / SOCKS5 / 跳板路线和连接池配额。目标须启用 SSH 的 `sftp` 子系统，文件管理无需额外安装 FTP 服务或 Agent。文件权限取决于 SSH 账号，Talus 不提供目录沙箱或 `sudo` 提权。

内部文件上传使用受监督的 SFTP 传输层，不会自动回退到 shell 上传。Agent 安装通过锁定的 SSH 路线完成引导、配置、校验和激活；二进制优先复用节点上已校验的缓存，或通过 HTTPS 从 Hub 拉取，拉取不可用时回退 SFTP。Linux 暂存文件保持 `0600`，激活时再设置可执行权限。Windows 在上传秘密值前将暂存和缓存目录 ACL 限制为 SYSTEM 和本地 Administrators，校验 SHA256 后由独立计划任务完成激活和回滚。Windows 监控支持不代表文件浏览器或终端已完整兼容 Windows，参见 [Windows 监控配置指南](windows-monitoring.zh-CN.md)。

支持路径导航、上传下载、新建目录、改名或移动、删除文件或空目录。覆盖上传需要确认。新文件权限为 `0600`；替换文件保留原权限位，所有者为创建临时文件的 SSH 账号。覆盖要求服务器支持 `posix-rename@openssh.com`，不会通过先删除原文件来降级覆盖。新文件优先通过原子硬链接发布，否则使用 SFTP v3 的禁止覆盖重命名约定。

上传按 1 MiB 分块，并校验整个文件的 SHA256。“取消”暂停上传，重新选择同一文件即可从服务器确认的实际偏移继续；“放弃未完成上传”删除临时文件，保留目标文件。当前标签页刷新后仍保留上传恢复信息；退出登录、会话过期或切换账号会清除这些信息。认证加密令牌有效期 24 小时，绑定用户或 API 密钥身份、服务器、SSH 路线、目标路径、大小和校验和。新 v2 票据隐藏旧文件摘要与元信息。既有 v1 签名票据仅兼容至其原到期时间，不重新签发或延期；已经暴露的信息无法撤回。`JWT_SECRET`、凭据和连接配置不变时，Hub 重启后仍可恢复；令牌过期后，同一调用者仍可通过原路线清理临时文件。路线变化后遗留的临时文件可由具备删除权限的账号通过普通文件管理清理。

下载以 16 MiB 为块，通过 `Range`、`If-Range` 和 SHA256 ETag 校验版本与内容。文件面板保持打开时，可从上一个完整块继续；关闭面板或刷新页面会释放浏览器中暂存的数据，重新下载须从头开始。

“上传目录”保留相对子目录，不会自动覆盖已有文件；失败或取消前已成功上传的文件保留。浏览器仅提供选中的文件，空本地目录不会上传。“下载目录 ZIP”包含嵌套目录和空远程目录，跳过符号链接及特殊文件，并在开始响应前检查大小限制。符号链接可展示、改名和删除，但不主动跟随它们进行文件下载、编辑或覆盖；需要文件系统隔离时，应在目标 SSH 账号或 chroot 上配置。

“编辑文本”支持最大 1 MiB 的 UTF-8 文本，保留换行和权限位，保存时携带内容哈希版本。版本过期返回 `409 sftp_conflict`，界面保留草稿；关闭或重新加载未保存的内容须确认丢弃。保存通过同目录临时文件发布。SFTP 不支持条件重命名，因此版本检查属于乐观并发控制，外部写入仍可能发生在最终检查与重命名之间。

传输和清理限制：

- 单文件、目录 ZIP 内容总量及一次目录上传总量均不超过 64 MiB；ZIP 元数据额外不超过 2 MiB。文本编辑上限 1 MiB。
- 目录列表最多返回 2,000 项或 2 MiB 元数据，目录协议输入限制为 8 MiB；ZIP 最多 2,000 项、32 层子目录。超过限制时返回错误或明确标记列表已截断。
- 每台服务器最多一个活跃 SFTP 文件 API 操作，与现有 SSH 配额共享限制；终端和监控使用各自的传输连接。SSH 通道及工作协程退出后才释放文件操作槽。
- 元数据操作预算为 25 秒，传输总预算为 10 分钟，HTTP 读写空闲超时为 30 秒。反向代理须允许相应大小和时长。
- 普通上传在可连接远端的失败或取消时清理临时文件；网络中断可能留下临时文件。可续传上传主动保留临时文件供恢复或放弃，发布前保留原目标文件；令牌过期不代表远端临时文件被自动删除。

## 技术栈

| 层级 | 技术 |
|------|------|
| 后端 | Go、[chi](https://github.com/go-chi/chi)、[GORM](https://gorm.io)、[gorilla/websocket](https://github.com/gorilla/websocket)、[golang-jwt](https://github.com/golang-jwt/jwt) |
| 前端 | React 19、TypeScript、[Vite](https://vite.dev)、[Tailwind CSS](https://tailwindcss.com)、[xterm.js](https://xtermjs.org) |
| 数据库 | PostgreSQL 16 + [TimescaleDB](https://www.timescale.com) |
| 监控 Agent | Go + [gopsutil](https://github.com/shirou/gopsutil) |
| 部署 | Docker Compose |

SSH 工作区的文件面板、二进制传输、进度与取消、临时文件发布等交互思路参考了 [EdgeSSH](https://github.com/aozorae/EdgeSSH)，协议由 Talus Go 后端通过 `github.com/pkg/sftp` 实现。

## AI 集成

Talus 附带一个可移植的 [agent skill](../skills/talus/SKILL.md)，通过 REST API 完成
服务器管理、SSH 命令、监控查询、SFTP 和已注册服务调用。skill 通过 Node.js 24
请求助手连接宿主凭据代理；宿主在 HTTPS 内发送原有 `X-API-Key` 头，模型只接收
业务结果，不接收密钥。MCP 为可选接入方式。

### 1. 准备 Talus 实例

按照[快速开始](#快速开始)或[生产部署](#生产部署ghcr-镜像)部署 Talus，并完成首次
管理员登录；已有实例可直接使用。添加需要交给 AI 操作的服务器及凭据，并在 Web UI
确认 SSH 主机指纹。需要调用外部服务时，在 **服务** 中登记服务、凭据和使用指南。

为 Talus 提供**宿主代理可以访问的 HTTPS 地址**，并使用该宿主信任的证书。已有 HTTP
部署需先配置 TLS，例如通过反向代理，再使用此 skill、Codex 或 dsh 插件。代理不跟随重定向，
也不会跳过证书校验。AI 执行环境还须能够连接本地代理的 socket；远程或云端 worker
需要其执行环境内的代理，不能直接使用你电脑上的本地 socket。

### 2. 创建 API 密钥

进入 **Talus Web UI → API Keys**，为 AI 创建密钥。按实际任务选择作用域，
并根据需要限制可访问的服务器：

| 任务 | 应选择的作用域 |
| --- | --- |
| 查看服务器与监控 | `servers:read`、`metrics:read` |
| 查询服务目录及使用指南 | `services:read` |
| 调用已注册服务 | `services:read`、`services:relay` |
| 执行命令 | `servers:read`、`servers:exec` |
| 管理文件 | `servers:read`，以及所需的 `files:read`、`files:write`、`files:delete` |
| 添加/更新服务器 | `servers:read`、`servers:write`；查询已有凭据还需 `credentials:read` |

默认选择包含 `servers:read`、`servers:exec`、`servers:terminal`、`metrics:read`、
`credentials:read` 和 `services:read`，并非只读权限。`servers:write`、
`services:relay` 及文件作用域需主动勾选。不限制服务器意味着可访问全部服务器。
创建凭据或服务、确认主机指纹等操作仍需 Web UI，详见
[skill 权限说明](../skills/talus/SKILL.md#authentication-and-permissions)。

只将此页面提供的 API 密钥填写到宿主代理配置、Codex 插件的隐藏提示或 dsh 凭据表单中。它与管理员密码、
SSH 凭据及 Hub 的 `JWT_SECRET` 是不同的配置。不要将密钥粘贴到 AI 对话中。

管理员可以在 **API Keys → 编辑权限** 中修改现有密钥的操作权限和服务器范围，调用方继续使用原密钥。密钥管理（含列表、创建、删除和查看原文）统一要求管理员 JWT；API Key 不能自行修改权限。

复制按钮旁的 **更换密钥** 可在确认后生成新的安全随机值。旧值立即失效，使用它的终端连接会断开；ID、名称、所有者、权限和服务器范围保持不变。请将新值更新到使用该 Key 的应用。旧版仅有哈希的 Key 也能更换，更换后支持正常复制。`POST /api/v1/api-keys/{id}/rotate` 要求管理员 JWT 和 `{ "expected_revision": "…" }`，在标准 `data` 包装内返回 `{ "key": "…", "api_key": { … } }`，并设置 `Cache-Control: no-store`。更换和审计原子提交，递增 `permissions_revision`，但不修改 `permissions_updated_at`。遇到冲突或结果不确定时，应先刷新列表、复制当前密钥确认，不能自动重试更换。

`PATCH /api/v1/api-keys/{id}` 接受 `expected_revision`（列表返回的 `permissions_revision` 十进制字符串）以及 `scopes`、`server_ids` 中至少一项。省略字段表示保持原值，`server_ids: []` 明确表示全部服务器；null、空 scopes 和未知权限会被拒绝。版本冲突返回 409，需要重新加载后编辑。权限变更与审计原子提交，并关闭该密钥已连接及正在准备的终端。新请求使用新权限，已获准执行的请求允许结束。

升级保留已有权限和只有哈希的旧密钥，无需重新签发。完全缺少 scopes 列的旧数据库使用固定兼容基线：服务器读取、执行、终端、指标读取、凭据读取和服务读取。已有 NULL/空 scopes 不会被填入默认权限；已删除服务器的 ID 不会变成全部服务器授权。旧的 `services:read` 自动补权已退役，即使缺少旧迁移标记，也保留现存权限；启动日志会提示需要检查的密钥 ID，按需手动勾选服务读取权限。升级前停止旧 Hub 并保留数据库与原 master key；不要直接回退到会自动补权或不支持终端撤权的旧程序。

### 3. 安装完整 skill

使用 Codex 或 DeepSeek Harness 时，直接按下方对应的插件说明安装即可。
两个插件都包含完整技能和宿主工具。其他客户端可使用下面的独立安装方式，避免重复加载。

从本仓库或下载的源码压缩包中取得 `skills/talus/`，按 AI 工具的技能加载机制安装
整个目录：

```text
talus/
├── SKILL.md
├── references/
│   ├── files.md
│   └── metrics.md
└── scripts/
    ├── broker.mjs
    ├── request.mjs
    └── …
```

保留全部配套脚本和参考文档。安装后的 skill 需要 Node.js 24 或更高版本，不依赖
应用仓库的其余文件。安装后重新加载技能或开启新会话；更新整个目录时，将宿主凭据
保存在该目录之外。

#### Codex

[本地 Codex 插件](../plugins/codex/README.zh-CN.md)内置完整技能和 stdio MCP 服务。
准备好 Node.js 24+ 和支持本地市场的 Codex CLI，在可信终端进入仓库根目录，
将示例地址替换为实际的 Talus HTTPS 地址后运行以下命令。

```bash
codex plugin marketplace add .
codex plugin add talus@talus-plugins
node ./plugins/codex/server.mjs configure https://talus.example.com
```

在隐藏提示中输入密钥，再开启 Codex 新会话。使用 `talus:talus` 技能和
`talus_request` 调用 API，用 `talus_transfer_setup` 传输二进制文件。
可跳过第 4 步的独立代理配置。
如需在本地会话[自动加载名称](../plugins/codex/README.zh-CN.md#可选的自动名称加载)，
请在 `/hooks` 或 **设置 → Hooks** 中查看两个 Talus 钩子。
信任后，所有符合条件的会话都会向模型提供权限内的服务器和服务名称。

#### DeepSeek Harness（dsh）

[Talus 的 DeepSeek Harness 插件](../plugins/dsh/README.zh-CN.md)内置宿主代理。
使用 Node.js `^24.22.3 || >=26.13.1` 和 DSH 0.4.0-rc.2，在仓库根目录运行：

```bash
npm ci --ignore-scripts --prefix ./plugins/dsh
dsh plugin --profile web add ./plugins/dsh
```

目录安装只链接目录，不会安装依赖；解压目录与 `.tgz` 的安装方法见
[插件安装说明](../plugins/dsh/README.zh-CN.md#安装)。安装后重启目标 profile，
通过 HTTPS 或 localhost 打开 dsh 页面，在 **插件页 → Talus** 填写 HTTPS 地址和 API 密钥并保存。
密钥由 dsh credentials 服务持有；模型使用 `talus_request`，二进制传输使用随包助手。
保存后即对后续请求生效，无需重新安装或重启。dsh 用户无需手动启动代理。
DSH 插件 API 仍为预览版本；本插件声明的兼容范围为 `~0.4.0-rc.2`。
插件默认向模型[提供权限内的服务器和服务名称](../plugins/dsh/README.zh-CN.md#自动加载名称)，
可在 **插件页 → Talus** 关闭。

### 4. 为其他 AI 工具配置宿主代理

由**用户或宿主管理员在 AI 会话之外的可信宿主终端**中使用 Node.js 24 配置。
选择 AI 无法访问的工作区外私有路径，执行：

```bash
node /absolute/path/to/talus/scripts/broker.mjs configure \
  --url https://talus.example.com --config /private/talus.json
```

在隐藏输入提示中填写 API 密钥。命令写入仅所属用户可读写的 JSON 文件（Unix 权限
`0600`），密钥不经过命令行参数或环境变量。也可由用户私下创建同样权限的 JSON
文件，且仅包含字符串字段 `url`、`apiKey`。配置必须是大小不超过 64 KiB 的普通文件，
文件及其所有上级路径均不能是符号链接。密钥须非空，仅支持不含空格的可见 ASCII
字符（`!` 至 `~`）；隐藏输入会忽略其他字符。交互配置要求输入和标准错误均为 TTY。
在 Unix 上文件必须属于当前用户且仅该用户可访问。不要让模型执行凭据配置命令，或创建、读取、
填写此文件。然后在宿主启动代理：

```bash
node /absolute/path/to/talus/scripts/broker.mjs --config /private/talus.json
```

保持该宿主进程运行。它会输出一个可提供给 AI 的**描述文件路径**。该文件仅限所属用户
访问，包含本地连接信息和代理访问令牌，不包含 Talus API 密钥；不要公开其内容。
只将该路径和请求助手的位置提供给 AI 执行环境：

```bash
export TALUS_BROKER='/path/printed/by/the/broker'
export TALUS_REQUEST='/absolute/path/to/talus/scripts/request.mjs'
```

请求经本地 Unix-domain socket 或 Windows named pipe 交给代理；代理只向已配置的
Talus HTTPS 目标添加认证头。Windows 管道及文件权限取决于继承的 ACL；此代理不单独
设置或验证管道 ACL，应将 Windows 账户和私有目录限制给可信用户。本地 IPC 和权限测试
运行在 Linux，未验证 Windows 管道的 ACL 边界。AI 进程可以继承上述路径变量，私有配置文件及其内容
保留在宿主。修改独立代理凭据时，由用户在可信终端重新执行 `configure` 命令；
后续请求会读取更新后的文件。如果重启代理，使用新输出的描述文件路径。

`TALUS_URL`、`TALUS_API_KEY` 仍是旧外部客户端可能使用的约定；此 skill 和两个插件
均不读取或导出它们。Talus 后端保持原有 API key 认证，不引入签名协议。
Hub 部署 `.env` 与供节点访问的 `AGENT_HUB_URL` 不负责代理配置。仅限所属用户的文件
权限不等于加密，也不构成同用户进程间的强隔离：如果模型能以宿主同一用户任意执行代码、
读取凭据目录，要实现更强边界仍需 OS keychain 存储或分账号、权限隔离。

### 5. 验证连接和 skill 加载

在 AI 执行环境中，只使用代理和助手路径：

```bash
node "$TALUS_REQUEST" --broker "$TALUS_BROKER" \
  --method GET --path /api/v1/version
node "$TALUS_REQUEST" --broker "$TALUS_BROKER" \
  --method GET --path /api/v1/servers
```

服务器列表需要 `servers:read`，返回 `{"data":[...]}`；`{"data":[]}` 也是有效结果。
仅服务权限的密钥可用 `/api/v1/services` 验证 `services:read`。在 Codex 或 dsh 中，让模型通过
`talus_request` 发出相同请求即可，提示中无需提供密钥或手动配置代理路径。

确认 AI 会话已加载 `talus`，再输入：

> 使用 talus skill 和宿主请求工具，实际请求并列出我的服务器，报告名称和状态。

服务专用密钥可改为要求列出服务并读取某个服务的使用指南。确认 AI 实际发出了请求；
只描述 API 调用方法不代表连接可用。

### 6. 常见问题

| 现象 | 检查方法 |
| --- | --- |
| 找不到 skill、助手或参考文档 | 安装完整 `talus/` 目录，并在当前会话中加载。 |
| 代理不可用 | 请宿主用户启动代理并提供当前描述文件路径；不要检查私有凭据。 |
| Codex 缺少工具或凭据 | 按[插件安装和私有配置说明](../plugins/codex/README.zh-CN.md#安装)检查，再开启新会话。 |
| dsh 缺少凭据 | 在 **插件页 → Talus** 填写，不要粘贴到聊天中。 |
| dsh 页面无法保存凭据 | 通过 HTTPS 或 localhost 打开 dsh；非回环主机上的 HTTP 页面不是安全浏览器上下文。 |
| HTTP 地址或 TLS 证书被拒绝 | 部署 HTTPS 并修正证书或宿主信任配置；不要关闭校验。 |
| 连接被拒绝、域名解析失败或超时 | 从代理宿主检查到所配置 HTTPS 地址的网络。 |
| 401 | 请宿主用户检查实例配置，以及密钥是否已撤销。 |
| 403 | 检查作用域、服务器限制及 Web UI 专用操作；能列出服务不代表拥有 `services:relay`。 |
| SSH 主机指纹未确认或发生变化 | 在 Web UI 核对并确认主机指纹。 |
| 监控无数据或数据过期 | 检查节点可访问的 `AGENT_HUB_URL`、Agent 部署条件，以及连接、采集、数据状态。 |

### 服务：已注册服务优先走 Talus relay

已注册服务（Dokploy、Portainer 或任意内部应用）由 Talus 代理。它们的 `base_url`
须能被 Hub 访问，可以保留为内网地址；AI 只需能够访问 Talus。凭据按服务使用指南
指定的方式替换到请求中。在服务器上操作某个服务时，
AI 应首先检查它是否已在 Talus 注册（`GET /api/v1/services?server_id=<id>`）；若已注册，
通过 relay 使用它；若未注册，AI 可以直接在服务器上操作（并可考虑补注册）。已注册服务的
工作流：

```
GET /api/v1/services             → 服务目录（name、description、指南摘要）
GET /api/v1/services/{id}        → 完整 usage_guide（每个服务自己的 "skill"）
POST /api/v1/services/{id}/relay → 按指南构造请求
```

每个已注册服务都可以携带自己的**使用指南**（`usage_guide`，markdown）——在
**Talus Web UI → 服务 → 添加/编辑服务 → 使用指南** 字段中编写。它告诉 AI 如何使用该服务
（端点、认证头、请求示例），而无需把任何服务细节硬编码进通用 skill。

### 文件 API

使用用户 JWT（`Authorization: Bearer …`）或 API 密钥（`X-API-Key: …`）认证。所有接口校验 API 密钥的 `server_ids`。文件作用域需单独授予，已有密钥不会自动获得文件权限。具备 Exec 或终端权限的调用方仍拥有底层 SSH 账号的命令能力。

| 作用域 | 操作 |
| --- | --- |
| `files:read` | 列表、属性、下载、读取文本、目录 ZIP |
| `files:write` | 上传、续传及状态、清理自身上传的临时文件、新建目录、改名、保存文本 |
| `files:delete` | 删除文件、符号链接或空目录 |

API 密钥无法确认首次或变更后的主机指纹，须先由管理员在 Web UI 核对并信任。目标不支持 SFTP 时会明确报错，不会回退为执行 shell 命令。

以下接口统一位于 `/api/v1/servers/{id}/sftp` 下。查询参数中的远程路径须 URL 编码，也可通过对应 JSON 请求体传递。普通响应为 `{"data": …}`，错误为 `{"error":{"code":…,"reason":…,"message":…}}`；文件和 ZIP 下载返回二进制。上传体直接发送原始字节，无需 base64 或 JSON 包装。

| 方法和路径 | 请求 | 响应 |
| --- | --- | --- |
| `GET /entries?path=…` | 默认路径 `.` | `path`、`parent`、`entries`、`truncated` |
| `GET /stat?path=…` | 远程路径 | `name`、`path`、`kind`、`size`、`mode`、`modified_at` |
| `GET /download?path=…` | 可选 `Range`、`If-Range` | 二进制、`ETag`、`Accept-Ranges`、`Content-Length`；分段响应为 `206` 并带 `Content-Range` |
| `POST /upload?path=…&overwrite=false` | 原始字节；`Content-Length` 或 `size` 参数 | 上传大小；单次上传，取消时尽可能清理临时文件 |
| `POST /mkdir` | `{"path":"…","parents":false}` | 成功；`parents:true` 创建缺失的父目录 |
| `POST /rename` | `{"from":"…","to":"…"}` | 成功；目标路径必须不存在 |
| `DELETE /entry?path=…` | 远程路径 | 删除文件、链接或空目录，不递归删除 |
| `GET /archive?path=…` | 远程目录 | 流式 ZIP 附件 |
| `GET /text?path=…` | 远程文本文件 | `path`、`content`、`version` |
| `PUT /text` | `{"path":"…","content":"…","version":"sha256:…"}` | 新内容和版本；版本过期返回 `409` |
| `POST /uploads/start` | `{"path":"…","size":123,"sha256":"64 个十六进制字符","overwrite":false}` | 加密 `token`、`path`、`size`、`offset`、`sha256`、`expires_at` |
| `POST /uploads/status` | `{"token":"…"}` | 实际偏移及元数据；`completed:true` 可恢复丢失的完成确认 |
| `PUT /uploads/chunk?offset=…&size=…` | 最多 1 MiB 原始字节，`X-Upload-Token` 请求头 | 已确认的远端偏移；偏移过期返回 `409` |
| `POST /uploads/complete` | `{"token":"…"}` | 校验总大小和校验和后发布；完成确认丢失时可重试 |
| `DELETE /uploads` | `X-Upload-Token` 请求头 | 清理该上传者的临时文件 |

每次分块、状态查询和完成请求都重新认证。恢复要求同一 JWT 用户或同一 API 密钥身份，角色相同不代表可以互用令牌；更改路线或凭据会使原上传令牌无法用于新路线。分块失败后先查询 `/uploads/status`，因为部分字节可能已到达远端。

目录条目的 `kind` 为 `file`、`directory`、`symlink` 或 `other`。大小和修改时间不保证不存在并发外部写入；编辑使用内容版本，续传下载使用 `If-Range`。远程读取失败可能在响应头发送后中止连接，调用方应校验 `Content-Length`、校验和或 ZIP 完整性。

使用日志记录操作、调用者、服务器、结果、路线及受限字节计数，不记录文件内容、恢复令牌或远程路径字符串。

#### 文件 API 示例

按上文配置代理后：

```bash
# 使用 files:read 列出目录。
node "$TALUS_REQUEST" --broker "$TALUS_BROKER" \
  --method GET --path /api/v1/servers/1/sftp/entries --query 'path=/home/deploy'

# 使用 files:write 上传原始二进制；默认保留已存在的目标文件。
node "$TALUS_REQUEST" --broker "$TALUS_BROKER" \
  --method POST --path /api/v1/servers/1/sftp/upload \
  --query 'path=/home/deploy/data.bin' \
  --header 'Content-Type=application/octet-stream' --data-file data.bin

# 使用 files:read 下载；保存 ETag 以供后续 If-Range 续传。
node "$TALUS_REQUEST" --broker "$TALUS_BROKER" \
  --method GET --path /api/v1/servers/1/sftp/download \
  --query 'path=/home/deploy/data.bin' --output data.bin --headers-output data.headers
```

### 示例提示词

```bash
"通过 Talus 列出所有服务器"
"查看 web-01 的 CPU 指标"
"在 prod-db 上执行 docker ps"
"向 Grafana 服务转发请求"
```

## 配置项

管理员可在 **系统设置**（`/settings`）修改 19 项参数，部署环境变量仍然支持。
优先级为 **后台保存值 > 部署环境变量 > 程序默认值**；页面显示配置来源、部署回退值和待重启状态。
“恢复部署配置”会删除后台覆盖值，保存空地址或 `false` 则会保留明确的覆盖。

完整的参数清单、页面分组、取值范围、生效方式和部署专用项见
[系统参数与配置位置](system-settings.zh-CN.md)。缩短日志保留期或启用指标实际删除需要二次确认。
数据库连接数、日志写入并发和活动跟踪上限保存后需要重启 Hub；其余参数在新操作、清理周期或 Agent 同步时生效。
系统设置仅允许管理员登录会话访问，API Key（包括通配权限）不能修改。

修改 `.env` 后执行 `docker compose up -d hub` 重建容器；仅 `restart` 不会载入修改后的环境变量。
重启不会清除已保存的后台覆盖值。自定义 Compose 中未映射的变量需补到 Hub 的 `environment`；
仓库 Compose 和下方生产示例已映射全部 19 项系统设置。

| 变量 | 默认值 | 描述 |
|------|--------|------|
| `DB_PASSWORD` | *(必填)* | Compose PostgreSQL 密码，仅部署配置 |
| `DATABASE_URL` | *(必填)* | Hub 数据库连接串，仓库 Compose 自动生成，仅部署配置 |
| `VPSMANAGER_MASTER_KEY` | *(必填)* | 由密码学安全随机源生成的十六进制主密钥（至少 32 字节）；升级时须保持不变 |
| `JWT_SECRET` | *(必填)* | JWT 签名密钥 |
| `BOOTSTRAP_TOKEN` | *(空，关闭初始化)* | 独立随机的32–256字节初始化令牌，初始化后移除；已有账户无需令牌 |
| `PORT` | `8080` | HTTP 服务端口 |
| `LOG_LEVEL` | `info` | 日志级别：`debug`、`info`、`warn`、`error` |
| `LOG_FORMAT` | `json` | 应用日志格式：`json` 或 `text` |
| `LOGIN_RATE_LIMIT` | `10` | 每个客户端 IP 每分钟允许的登录请求数 |
| `TRUST_PROXY` | `false` | 信任紧邻反向代理写入的 X-Forwarded-For，仅部署配置 |
| `STATIC_DIR` | 未设置（镜像为 `/app/static`） | 前端静态文件目录，仅部署配置 |
| `DB_MAX_OPEN_CONNECTIONS` | `32` | 数据库最大连接数，最小为 `12` |
| `USAGE_LOG_WRITE_CONCURRENCY` | `4` | 使用日志写入并发上限 |
| `USAGE_LOG_ACTIVE_LIMIT` | `4096` | 内存中同时跟踪的活动操作数量上限 |
| `USAGE_LOG_RETENTION_DAYS` | `30` | 普通使用日志保留天数 |
| `USAGE_LOG_SENSITIVE_RETENTION_DAYS` | `90` | 敏感操作和删除操作日志保留天数 |
| `USAGE_LOG_LEGACY_WRITERS_DRAINED` | `false` | 仅在所有旧实例及其事务停止后设为 `true`，启用历史审计日志回填；确认回填完成后可移除 |
| `MONITOR_INTERVAL` | `5` | 常驻指标采样间隔，支持 1–60 秒 |
| `AGENT_HUB_URL` | 未设置 | 节点能够访问的 Hub HTTPS 地址，自动部署常驻监控前必须配置 |
| `AGENT_ALLOW_HTTP` | `false` | 显式允许可信测试或内网使用 HTTP |
| `MONITOR_TOLERATED_ROUNDS` | `1` | 已弃用的兼容设置；常驻模式使用 45 秒联系超时 |
| `MONITOR_ALLOWED_LATENCY_SECONDS` | `0` | 已弃用的兼容设置；常驻数据新鲜度为三个采样周期，最少 15 秒 |
| `AGENT_ARTIFACTS_DIR` | `/usr/local/bin` | 包含 `agents-manifest.json` 及 Linux amd64/arm64、Windows amd64 Agent 的目录，启动时校验 |
| `METRICS_RETENTION_ENABLED` | `false` | 启用超过 35 天的合格原始指标及聚合指标清理，实际删除还须关闭演练模式 |
| `METRICS_RETENTION_DRY_RUN` | `true` | 仅报告清理计划；只有 `METRICS_RETENTION_ENABLED=true` 且本值为 `false` 才会删除 |
| `SSH_TIMEOUT` | `10` | SSH 连接超时（秒） |
| `SSH_MAX_IDLE` | `300` | SSH 空闲连接回收时间（秒） |
| `EXEC_TIMEOUT` | `30` | 默认命令总预算（秒），包含 SSH 建连和执行；请求可覆盖，但不超过配置上限（默认 300 秒） |
| `EXEC_TIMEOUT_MAX` | `300` | 命令总预算上限（秒），须不小于 `EXEC_TIMEOUT` 且不超过 `300` |
| `EXEC_OUTPUT_LIMIT` | `8388608` | 保留的 stdout 与 stderr 合计字节上限，须为正数且不超过 8 MiB |
| `EXEC_OUTPUT_STREAM_LIMIT` | `4194304` | 单个输出流保留的字节上限，须为正数、不超过 4 MiB，且不大于 `EXEC_OUTPUT_LIMIT` |

最近联系超过 45 秒视为不可达；数据超过三个采样周期（最少 15 秒）视为过期。采集异常及写库失败分别展示。

### 监控 Agent 升级

常驻监控不再按次调度 SSH 采集。安装和修复在获得传输名额后拥有 12 分钟的总时限，包含配置和激活等待；等待首次传输名额不消耗该时限。二进制传输阶段拥有独立于 SSH 命令执行上限的 5 分钟时限，由 HTTP 拉取和必要时的 SFTP 回退共同使用。

节点先复用已通过 SHA256 校验的缓存或已安装程序，再从 `AGENT_HUB_URL/api/v1/agent/artifacts/{sha256}` 下载 Hub 随附的指定制品。该接口只接受节点凭据，支持 HEAD/Range/ETag/If-Range，不接受任意路径或上游 URL。文件标识、大小和修改时间未变时，Hub 缓存清单解析及制品校验结果，避免每次续传都整包计算散列。节点私有缓存为当前摘要保留一份完整制品和一份未完成下载；重试可续传，激活前仍校验完整 SHA256。只更新配置时复用已有二进制。Linux 拉取需要 curl；缺少 curl 或 HTTP 路径不可用时，回退到有并发数量上限的 SFTP 上传。Linux 必须有 sha256sum 或 shasum，缺少时在传输二进制前明确报错。Windows 使用内置 HTTP 客户端。HTTPS 证书校验始终启用，HTTP 仍须显式设置 `AGENT_ALLOW_HTTP`。反向代理须放行制品路径及 Range/If-Range 头，并保持响应字节不变。

传输和激活阶段分别最多并发 4 个任务，最多接纳 16 个任务，每个节点只能有一个安装任务。激活等待会释放传输名额，让其他节点继续准备文件；排队任务和 SSH 清理仍由原任务持有，直到工作线程结束。

已保存新增字节的中断会在 30 秒后重试，并重置连续 busy 计数。HTTP 429/503 的前 5 次连续 busy 结果仍在 30 秒后重试，第 6 次起采用带随机抖动的指数退避，从 1 分钟开始，最多 15 分钟。这两种结果不增加节点失败次数，也不切换到 SFTP。制品接口名额占满时返回 `503` 和 `Retry-After: 30`。其他失败使用独立的 1～15 分钟随机指数退避，并结束 busy 连续计数；成功或目标版本、配置、连接版本变化会重置两类计数。计数保存在内存中；Hub 重启后，持久化的最近尝试时间仍保证至少一分钟的重试间隔。

等待重试的传输结果保存为 `deployment: pending`，并通过 `deployment_error: agent_artifact_resuming` 或 `agent_artifact_busy` 区分原因。界面显示“等待续传”或“等待下载名额”，不标为部署失败或正在安装；通信、采集及数据过期的告警仍独立展示。未设置 `AGENT_HUB_URL` 时显示需要配置并提供系统设置入口，已有指标历史保留。保存地址或间隔后，Hub 会安排 Agent 配置同步；保存成功不代表全部节点已经采用新配置，需查看节点状态。

程序、配置和服务文件上传后先进行 SHA256 校验，再激活。兼容旧 Agent 在新版本准备期间继续上报。新服务重启后必须通过与 Hub 的认证联系检查；激活失败时恢复已有的程序、配置和服务文件。

删除服务器时先提交记录删除并撤销节点凭据，再使用当前 SSH 凭据尝试卸载记录位置中的常驻 Agent；即使 `AGENT_HUB_URL` 已清空或 SSH 账号已更换，也会尝试清理。SSH 不可达或远端清理失败不影响删除成功；请检查 Hub 告警，必要时手动清理残留文件和服务。Hub 不会持续重试已删除节点；已成功启动的 Windows 卸载任务有独立的有限本地重试，见 [Windows 卸载回执与重试说明](windows-monitoring.zh-CN.md)。并发删除未取得清理权时，只有服务器已经删除才返回成功，否则返回冲突供重试。

对于仍在管理中的节点，安装或迁移位置会在远端文件变更前保存，直到新服务健康且旧安装清理成功后才完成迁移；清理或记录保存失败时，部署保持失败状态并允许重试。Linux 上的 root 能停止旧账号的用户服务，降级后的普通账号无法停止旧服务时，迁移不会被标记成功。没有账号记录的历史 Linux 安装会先在节点上发现实际位置；root 会检查各账号的主目录，不再假定服务属于当前登录账号。

Linux 上跨账号的用户安装清理会通过 `runuser` 全程以安装账号运行；无法解析或切换到该账号时，会保留其文件并报告清理失败。锁文件不会被截断，符号链接或非普通锁文件会被拒绝。指向同一目录的 HOME 别名会保留正在运行的安装和 outbox；同一账号改用不同的实际 HOME 时，会在远端文件变更前拒绝迁移，须先手动迁移该账号的安装。Windows 为整机安装，更换 SSH 管理员账号不会迁移其位置。

### Docker 升级与加密数据

保留现有数据库卷和原始 `.env`，尤其是 `VPSMANAGER_MASTER_KEY`。替换前先停止旧 Hub；升级按单 Hub 部署设计，需要短暂维护窗口。数据库咨询锁会让新版本 Hub 串行执行迁移，但无法阻止旧二进制继续写入。

使用预构建镜像的 Compose 部署，先在 Compose 配置中选定新镜像标签，再执行：

```bash
docker compose stop hub
docker compose exec -T db pg_dump -U vpsmanager -d vpsmanager -Fc > talus-before-upgrade.dump
docker compose pull hub
docker compose up -d --no-deps hub
docker compose logs -f hub
```

确认备份能够配合原始主密钥恢复，不要删除数据库卷。源码构建部署无需拉取镜像，改用 `docker compose up -d --no-deps --build hub` 启动新版本。

Hub 启动时会添加内部加密版本字段，自动升级 SSH 凭证、服务凭据、SOCKS5 密码及可恢复原文的 API 密钥。迁移逐条处理记录，验证新密文后，原子提交盐值、密文和版本；软删除记录也包含在内。没有可恢复原文的历史 API 密钥保留已有认证哈希，无需重新签发。迁移完成后才启动 HTTP 服务、监控和 SSH 连接池。迁移期间 Docker 健康检查可能保持 `starting`，数据量较大时应留足启动时间。

迁移失败时 Hub 停止启动，日志只记录表名、记录 ID 和失败阶段，不记录秘密值。保留原始主密钥及数据，修复原因后重启：已提交的记录会校验并跳过，其余记录继续迁移。后续启动也会校验已有 v2 密文，包括从备份恢复后的首次启动。

只要已有一条记录升级，原来仅支持 Argon2id 的镜像就无法读取全部凭据，即使迁移随后失败也一样。回滚须使用原始主密钥恢复升级前的数据库备份，备份之后的修改会丢失。仅切换镜像标签或更换主密钥无法完成回滚。反向迁移需要另行提供兼容工具。

## 安全性

- SSH 私钥和密码、SOCKS5 密码、服务凭据及可恢复的 API 密钥原文使用 **AES-256-GCM** 静态加密。新记录通过 **HKDF-SHA256** 从 `VPSMANAGER_MASTER_KEY` 派生密钥，并按用途隔离。主密钥必须由密码学安全随机源生成（`openssl rand -hex 32`）。登录密码继续使用 bcrypt。旧版 Argon2id 加密记录会在 Hub 对外提供服务前自动升级。
- 列表响应不返回凭证或 API 密钥原文。专用查看接口仅允许 JWT 认证，按用户限流（每分钟 5 次）并记录审计日志。
- 目标服务器**无需开放额外监控入站端口**；节点须能通过出站 WSS/HTTPS 访问 Hub，监控上报独立于管理用 SSH 连接。
- 监控 Agent 在 Linux 上作为 systemd 服务、在 Windows 上作为原生 Windows 服务运行。Hub 通过 SSH/SFTP 安装或更新程序，并在激活前校验文件。
- 修改密码会使已有 JWT 失效，并主动关闭该用户的终端会话。API 密钥使用独立的生命周期。
- **SSH 主机指纹显式确认**：首次连接仅读取并展示 SHA256 指纹，在发送 SSH 认证信息前中止。管理员通过可信渠道核对并确认后才能连接；跳板机和目标主机分别确认。已有可信密钥继续有效，密钥变化时会阻止认证并要求重新确认。确认请求校验展示的指纹和连接版本，拒绝过期操作。

## 生产部署（GHCR 镜像）

预构建镜像由 CI 在每个版本 tag（`v*`）发布到 [GHCR](https://github.com/molicherry/Talus/pkgs/container/talus)。
不想编译的话，把下面的 compose 保存为 `docker-compose.prod.yml`：

```yaml
# docker-compose.prod.yml — 使用预构建 GHCR 镜像部署 Talus
services:
  db:
    image: timescale/timescaledb:latest-pg16
    environment:
      POSTGRES_USER: vpsmanager
      POSTGRES_PASSWORD: ${DB_PASSWORD:?请在 .env 中设置 DB_PASSWORD}
      POSTGRES_DB: vpsmanager
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U vpsmanager"]
      interval: 5s
      timeout: 5s
      retries: 5
    restart: unless-stopped

  hub:
    image: ghcr.io/molicherry/talus:${TALUS_VERSION:-latest}
    ports:
      - "127.0.0.1:${PORT:-8080}:8080"
    environment:
      DATABASE_URL: postgres://vpsmanager:${DB_PASSWORD:?请在 .env 中设置 DB_PASSWORD}@db:5432/vpsmanager?sslmode=disable
      VPSMANAGER_MASTER_KEY: ${VPSMANAGER_MASTER_KEY:?请在 .env 中设置 VPSMANAGER_MASTER_KEY}
      JWT_SECRET: ${JWT_SECRET:?请在 .env 中设置 JWT_SECRET}
      BOOTSTRAP_TOKEN: ${BOOTSTRAP_TOKEN:-}
      PORT: 8080
      LOG_LEVEL: ${LOG_LEVEL:-info}
      LOG_FORMAT: ${LOG_FORMAT:-json}
      TRUST_PROXY: ${TRUST_PROXY:-false}
      DB_MAX_OPEN_CONNECTIONS: ${DB_MAX_OPEN_CONNECTIONS:-32}
      USAGE_LOG_WRITE_CONCURRENCY: ${USAGE_LOG_WRITE_CONCURRENCY:-4}
      USAGE_LOG_ACTIVE_LIMIT: ${USAGE_LOG_ACTIVE_LIMIT:-4096}
      USAGE_LOG_RETENTION_DAYS: ${USAGE_LOG_RETENTION_DAYS:-30}
      USAGE_LOG_SENSITIVE_RETENTION_DAYS: ${USAGE_LOG_SENSITIVE_RETENTION_DAYS:-90}
      USAGE_LOG_LEGACY_WRITERS_DRAINED: ${USAGE_LOG_LEGACY_WRITERS_DRAINED:-false}
      SYSTEM_SETTINGS_IGNORE_INVALID_OVERRIDES: ${SYSTEM_SETTINGS_IGNORE_INVALID_OVERRIDES:-false}
      AGENT_HUB_URL: ${AGENT_HUB_URL:-}
      AGENT_ALLOW_HTTP: ${AGENT_ALLOW_HTTP:-false}
      MONITOR_INTERVAL: ${MONITOR_INTERVAL:-5}
      SSH_TIMEOUT: ${SSH_TIMEOUT:-10}
      SSH_MAX_IDLE: ${SSH_MAX_IDLE:-300}
      EXEC_TIMEOUT: ${EXEC_TIMEOUT:-30}
      EXEC_TIMEOUT_MAX: ${EXEC_TIMEOUT_MAX:-300}
      EXEC_OUTPUT_LIMIT: ${EXEC_OUTPUT_LIMIT:-8388608}
      EXEC_OUTPUT_STREAM_LIMIT: ${EXEC_OUTPUT_STREAM_LIMIT:-4194304}
      LOGIN_RATE_LIMIT: ${LOGIN_RATE_LIMIT:-10}
      METRICS_RETENTION_ENABLED: ${METRICS_RETENTION_ENABLED:-false}
      METRICS_RETENTION_DRY_RUN: ${METRICS_RETENTION_DRY_RUN:-true}
    depends_on:
      db:
        condition: service_healthy
    restart: unless-stopped

volumes:
  pgdata:
```

部署前，复制 `.env.example` 为 `.env` 并填写下列密钥。监控地址可以首次登录后在
**系统设置 → 监控** 填写，也可提前配置 `AGENT_HUB_URL`。不需要监控时留空。

```bash
cp .env.example .env
# 编辑 .env：填写 DB_PASSWORD / VPSMANAGER_MASTER_KEY / JWT_SECRET；
# 新数据库另用 openssl rand -hex 32 生成独立 BOOTSTRAP_TOKEN，在 /setup 输入。
# AGENT_HUB_URL 可提前填写，也可登录后在系统设置配置。
docker compose -f docker-compose.prod.yml up -d
```

**升级到新版本：**

已有账户的实例无需 `BOOTSTRAP_TOKEN`，升级时保留数据库、主密钥和 JWT 密钥。新数据库需在 `/setup` 使用独立初始化令牌，普通登录不再创建账户。Compose 端口现仅绑定回环地址；此前直接远程访问 HTTP 端口的部署，应在升级前配置 HTTPS 反向代理。

```bash
docker compose -f docker-compose.prod.yml stop hub
docker compose -f docker-compose.prod.yml exec -T db pg_dump -U vpsmanager -d vpsmanager -Fc > talus-before-upgrade.dump
docker compose -f docker-compose.prod.yml pull hub
docker compose -f docker-compose.prod.yml up -d --no-deps hub
```

从尚未支持 JWT 撤销的版本首次升级时，须先停止全部旧 Hub 实例并结束旧 WebSocket 会话，再启动新版本，不能让两类版本并行服务。后续升级和回滚均须保留令牌版本校验与主动会话撤销。

### HTTPS 与反向代理访问

Compose 示例仅将 Hub 端口绑定到回环地址。远程管理和节点访问统一经过 HTTPS，限制绕过代理的 HTTP 直连。同一 Docker 网络中的代理可访问 `hub:8080`，无需发布 Hub 主机端口；代理到 Hub 若跨越不可信网络，也要加密。`AGENT_HUB_URL` 使用节点可达的 HTTPS 地址，公网部署不要开启 `AGENT_ALLOW_HTTP`。仅在直连已受限且可信代理覆盖转发头时开启 `TRUST_PROXY`。Hub 通过 HTTP `frame-ancestors` 和 `X-Frame-Options` 响应头禁止 iframe 嵌入，代理应保留这些策略。

### 反向代理超时

Talus 使用路由级写入预算：普通 HTTP API 为 15 秒，Exec 最长执行 300 秒，显式开启的 Relay 流式请求最长 300 秒。前置代理须额外预留结果返回及清理时间：

| 路由 | 代理超时下限 |
| --- | --- |
| `POST /api/v1/servers/*/exec`、`POST /api/v1/services/*/relay` | ≥ 330 秒 |
| SFTP 元数据 / 传输 | ≥ 30 秒 / ≥ 630 秒 |
| 其他普通 HTTP API | ≥ 15 秒 |

SFTP 传输总预算为 10 分钟，HTTP 读写空闲超时为 30 秒。代理须允许至少 64 MiB 的文件请求体，并对 SFTP 文件和 ZIP 下载关闭响应缓冲。

`POST /api/v1/servers/{id}/exec` 的 JSON 请求可通过 `output_stream_limit` 调低本次命令
的 stdout 和 stderr 各自保留的字节数。省略或设为零时使用服务端默认值，负数无效。
管理员设定的单流上限和总上限始终生效。Hub 继续读取两个输出流，并返回丢弃字节数、
截断标记和 `data.exit_code`。HTTP 200 也可能包含非零退出码。命令超时或连接中断后，
请先核对远端状态，再决定是否重试。

`/api/v1/services/*/relay` 应关闭响应缓冲，以便增量转发流式内容。终端路由须启用 WebSocket 升级，并按预期交互会话时长配置空闲超时；上表中的普通 HTTP 超时不代表终端会话时限。

## 开发

本地环境、前后端联调及验证流程见[开发指南](development.zh-CN.md)（[English](development.md)）。[架构说明](architecture.zh-CN.md)介绍模块职责和运行链路；[AGENTS.md](../AGENTS.md)为编码 Agent 提供仓库指引。

## 测试

通过[统一测试入口](../tests/README.md)运行 `fast`、`integration`、`ui`、`e2e` 套件及 M1–M4 门禁。M5 在 Windows 管理员会话中验证原生监控；CI 分别在 Windows Server 2022 和 2025 上运行，两者通过后才允许发布镜像。命令与前提见 [Windows 监控测试说明](../tests/README.md#windows-monitoring-coverage)。[测试索引](../tests/coverage.md)由机器清单生成，列出场景、实现和执行命令。

M1 的部署检查会使用临时数据库和本机回环 HTTP 服务启动当前 Hub，自动验证初始化、重启、JWT 撤销、服务目录、使用指南和 Relay 行为，无需个人服务器、公网域名或历史部署记录。运行前将 `TEST_DATABASE_URL` 指向隔离的 TimescaleDB 测试实例，并确保测试账号有创建临时数据库及安装 TimescaleDB 扩展的权限。缺少数据库或跳过必需测试都会阻断门禁。

```bash
bash tests/run.sh --gate M1
```

## 新版本提示

GitHub 有更高版本的正式 Release 时，侧栏底部的当前版本号旁会显示“发现新版”。
点击后可查看最新版本、发布时间、发布说明，并前往 GitHub Release。
手机端在侧栏抽屉的同一位置显示。
新 Release 说明同时提供英文和简体中文，弹窗按界面语言加载，缺失时回退另一语言，
并附上共享变更列表；历史单语说明继续显示原文。格式和回退规则见
[双语说明的加载规则](releasing.zh-CN.md#双语说明的加载规则)。

Hub 启动时检查一次，成功后每 6 小时检查；失败保留上次结果，按 5、15、30、60 分钟重试，
遇到 GitHub 限流时遵从更长的等待时间。首次失败或错误变化记录 Warn，恢复时记录一次日志。
登录后的页面通过 `GET /api/v1/updates` 读取缓存，可见时每 5 分钟刷新一次；
私有 ETag 缓存让未变化的结果返回 HTTP 304，没有更新时省略发布说明正文。
Hub 需要能访问 GitHub API，无需配置 Token。
草稿、RC、test 发布不参与提示。源码构建需将 `VERSION` 设为发布 Tag；
`dev` 或提交哈希不会检查上游版本。原有“新版本已部署”提示仍用于部署后提醒旧页面刷新。
弹窗渲染 Markdown，禁用原始 HTML 和图片。跨版本升级前，可通过“所有版本与升级说明”
查看中间版本的升级要求。

## 版本发布

维护者请按 [Release 与 Tag 规范](releasing.zh-CN.md)执行版本选择、草稿审核、
不可变镜像发布及 `latest` 故障恢复。

## 许可证

[MIT](../LICENSE)
