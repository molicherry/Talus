# 部署、升级与恢复 Talus

[中文首页](README.zh-CN.md) · [English](deployment.md) · [系统设置](system-settings.zh-CN.md) · [升级已有实例](#升级-hub)

| 目标 | 操作入口 | Hub 版本由什么决定 |
| --- | --- | --- |
| 不在本机编译，直接使用发布镜像 | [从 GHCR 部署](#使用发布镜像安装) | 镜像示例中的 `TALUS_VERSION` |
| 运行本地检出的源码 | [源码快速开始](README.zh-CN.md#快速开始) | 当前检出的代码，`VERSION` 只标记构建版本 |
| 保留已有服务器、凭据和历史记录 | [升级 Hub](#升级-hub) | 沿用原 Compose 项目、数据卷和密钥 |

## 使用发布镜像安装

在 Docker 主机上新建一个只有部署者可访问的目录。把 [docker-compose.prod.yml](examples/docker-compose.prod.yml) 和 [.env.example](../.env.example) 放在一起。可以从 GitHub 下载原始文件，也可以从本地仓库复制。下面的命令都在这个目录中执行。

```bash
cp -n .env.example .env && chmod 600 .env
```

1. 按[配置说明](README.zh-CN.md#2-配置)在 `.env` 中填写四个独立的随机值。示例会把 `DB_PASSWORD` 拼入 PostgreSQL URL，用十六进制随机值可以避免特殊字符转义问题。
2. 选择[已发布的镜像标签](https://github.com/molicherry/Talus/pkgs/container/talus)。需要固定版本时，把包含 `v` 前缀的完整标签写入 `TALUS_VERSION`。未设置时使用 `latest`，它跟随已完成镜像推广的稳定版。仅合并到 `main` 不会发布镜像。
3. 先静默校验配置，避免把解析后的凭据打印到终端。校验通过后拉取镜像并启动两个服务。

```bash
docker compose -f docker-compose.prod.yml config --quiet &&
  docker compose -f docker-compose.prod.yml pull &&
  docker compose -f docker-compose.prod.yml up -d --wait
```

在 Docker 主机上打开[首次设置页](http://127.0.0.1:8080/setup)。远程部署请使用[配置好的 HTTPS 入口](#https-与反向代理访问)。在表单中输入独立的 `BOOTSTRAP_TOKEN`。用户名长度为 3–64 字节，密码为 8–64 字节。

完成初始化后，清空 `.env` 中的 `BOOTSTRAP_TOKEN`，重新创建 Hub 容器。已有账号可继续登录。

```bash
docker compose -f docker-compose.prod.yml up -d --no-deps --wait hub
```

## 启动检查

两种部署方式都可以在 Docker 主机上运行以下检查。修改过 `PORT` 时，替换命令中的 `8080`。

```bash
curl -fsS http://127.0.0.1:8080/healthz
curl -fsS http://127.0.0.1:8080/api/v1/version
curl -fsS http://127.0.0.1:8080/api/v1/auth/setup
```

| 看到的结果 | 下一步 |
| --- | --- |
| `data.status` 为 `ok` | Hub 已能处理请求。对照 `data.version` 确认部署版本，再分别检查 SSH 和监控。 |
| `needed: true` 和 `bootstrap_enabled: true` | 在 `/setup` 创建管理员。不要把令牌放进 URL。 |
| `needed: true` 和 `bootstrap_enabled: false` | 在 `.env` 设置新的独立令牌，长度 32–256 字节，重新创建 Hub 容器。初始化接口单独限流，每个 IP 每分钟 30 次。 |
| `needed: false` | 从 `/login` 登录已有账号。 |
| 初始化、登录或修改密码时返回 `413` | 整个 JSON 正文连同空白最多 8 KiB。各字段还需满足各自的长度限制。 |
| 升级后意外进入初始化页面 | 暂停操作，先核对 Compose 项目和数据库卷，避免在空库里新建账号。 |
| 无响应或反复重启 | 查看 `docker compose -f docker-compose.prod.yml ps` 和 `docker compose -f docker-compose.prod.yml logs --tail 80 hub`。源码部署去掉 `-f docker-compose.prod.yml`。 |

自定义构建必须包含[三种 Agent 二进制及对应清单](releasing.zh-CN.md#必需的-agent-制品)，即使只监控 Linux 也需要。如果日志提示已保存的配置版本无效，参阅[无效配置恢复](system-settings.zh-CN.md#恢复无效的覆盖配置)。

## HTTPS 与反向代理访问

两个示例都把 Hub 端口绑定到 `127.0.0.1`。本机反向代理可访问该端口，同一 Docker 网络里的代理可直连 `hub:8080`。远程管理使用 HTTPS，代理到 Hub 之间如经过不可信网络，也要加密。保留 `frame-ancestors` 和 `X-Frame-Options`。只有在客户端无法绕过代理直连、代理会**覆盖** `X-Forwarded-For` 时，才开启 `TRUST_PROXY`。

| 路径 | 代理超时与转发要求 |
| --- | --- |
| `POST /api/v1/servers/*/exec` 和 `POST /api/v1/services/*/relay` | 至少 330 秒，给最长 300 秒的操作留出返回结果和清理的时间。流式代理请求关闭响应缓冲。 |
| `/api/v1/servers/*/sftp/*` | 元数据至少 30 秒，传输至少 630 秒。允许至少 64 MiB 的请求体。文件和 ZIP 下载关闭响应缓冲。 |
| `/api/v1/servers/*/terminal` 和 `/api/v1/agent/connect` | 允许 WebSocket 升级和长连接。参阅[终端协议](operations.zh-CN.md#终端协议)。 |
| `/api/v1/agent/artifacts/*` | 转发 HEAD、Range、If-Range 和 ETag，原样传递二进制内容。 |
| 其他普通 HTTP 路由 | 至少 15 秒。保留 `/api/v1/agent/report` 供 HTTPS 回退使用。 |

SFTP 传输总时限为 10 分钟，HTTP 读写空闲时限为 30 秒。延长代理超时不会改变 Hub 自身的时限。

在**系统设置 → 监控**中填写**被管理节点能访问**的 HTTPS 地址。公网环境保持 `AGENT_ALLOW_HTTP` 关闭。Hub 发起的 SSH 连接、Agent 回连和[插件访问](ai.zh-CN.md)相互独立。即使本机控制台能正常打开，节点也可能无法访问 Hub。

## 升级 Hub

安排维护窗口，先读完所跨版本的[发布说明](https://github.com/molicherry/Talus/releases)。保留原项目目录、Compose 项目名、数据库卷和原始 `.env`，尤其是 `VPSMANAGER_MASTER_KEY` 和 `JWT_SECRET`。已有数据库不能换用新生成的主密钥。

### 1. 停止写入并备份

停止**所有旧 Hub** 及其 WebSocket 会话，保持数据库运行。数据库迁移锁无法阻止旧程序继续写入。下面的命令使用 Bash 和示例中的数据库名。

```bash
# 源码部署请把下一行改成 export COMPOSE_FILE=docker-compose.yml。
export COMPOSE_FILE=docker-compose.prod.yml
umask 077
docker compose config --quiet &&
  docker compose stop hub &&
  backup_dir="$(mktemp -d "$HOME/talus-backup.XXXXXXXX")" &&
  docker compose exec -T db pg_dump -U vpsmanager -d vpsmanager -Fc > "$backup_dir/talus.dump" &&
  docker compose exec -T db pg_restore --list < "$backup_dir/talus.dump" > "$backup_dir/contents.txt" &&
  printf '备份目录 %s\n' "$backup_dir"
```

任一步失败就停止操作。列出归档目录只能验证备份可读。请在隔离数据库中用原主密钥验证恢复，并在其他位置安全保存副本。升级时不要删除正在使用的数据库卷。

### 在隔离环境验证备份

准备一套**独立测试环境**，使用相同版本的 PostgreSQL、TimescaleDB 和相同的数据库角色。在新的终端切换到测试项目。使用镜像示例时，在这个终端执行 `export COMPOSE_FILE=docker-compose.prod.yml`。用 `docker compose up -d --wait db` 仅启动测试项目的 `db` 服务。把 `backup_dir` 设为备份副本所在目录，用 `docker compose ps` 确认只有隔离数据库在运行。恢复前先检查备份文件非空并创建新库。任何一步失败都先排查，重试时换用空库。

```bash
test -s "${backup_dir:?}/talus.dump" &&
  docker compose exec -T db createdb -U vpsmanager talus_restore_check &&
  docker compose exec -T db psql -X -v ON_ERROR_STOP=1 -U vpsmanager -d talus_restore_check \
    -c 'CREATE EXTENSION IF NOT EXISTS timescaledb;' &&
  docker compose exec -T db psql -X -v ON_ERROR_STOP=1 -U vpsmanager -d talus_restore_check \
    -c 'SELECT timescaledb_pre_restore();' &&
  docker compose exec -T db pg_restore --exit-on-error -U vpsmanager \
    -d talus_restore_check < "$backup_dir/talus.dump" &&
  docker compose exec -T db psql -X -v ON_ERROR_STOP=1 -U vpsmanager -d talus_restore_check \
    -c 'SELECT timescaledb_post_restore();'
```

使用完整备份，单进程恢复。可在隔离环境启动一台 Hub，用原主密钥和指向 `talus_restore_check` 的 `DATABASE_URL` 验证登录与解密。验证期间阻止它访问生产节点和外部服务，完成后安全清理测试数据。回到**原项目和原终端**继续升级。

### 2. 替换 Hub

**镜像部署。** 在 `.env` 设置目标 `TALUS_VERSION`，在刚才执行备份的终端运行以下命令。

```bash
docker compose pull hub &&
  docker compose up -d --no-deps --wait hub
```

**源码部署。** 检出目标版本，保持 `COMPOSE_FILE=docker-compose.yml`，重新构建并启动 Hub。

```bash
docker compose up -d --no-deps --build --wait hub
```

### 3. 验证结果

执行[启动检查](#启动检查)，用已有账号登录，确认服务器列表、已信任的 SSH 连接和最近的监控数据正常。通过 `docker compose logs --tail 80 hub` 检查迁移与 Agent 警告。需要补历史记录时参阅[历史使用日志回填](system-settings.zh-CN.md#回填历史使用日志)。离开该项目之前执行 `unset COMPOSE_FILE`。

### 加密数据与回滚

启动时，Hub 会添加加密版本字段，逐条迁移 SSH 凭证、SOCKS5 密码、服务凭据和可恢复原文的 API 密钥，包含软删除记录。每条记录验证通过后，盐值、密文和版本一起提交。仅有哈希的旧 API 密钥继续使用原认证哈希。每次启动还会校验已有 v2 密文。数据较多时，HTTP、监控和 SSH 启动需要等待迁移完成。

如果启动失败，按日志中的表名、记录 ID 和失败阶段定位问题。保留原始主密钥，修复后重启。已完成的记录会校验并跳过。

> **回滚边界**
>
> 只要有一条记录完成迁移，仅支持旧版 Argon2id 的 Hub 就可能无法读取全部数据。回滚需要用原始主密钥、兼容的 Hub 和升级前的数据库备份恢复，备份之后的修改会丢失。避免回退到会忽略代理路径、重新授予权限或无法撤销 JWT 和终端会话的版本。

## 新版本提示

Hub 检测到更新的 GitHub 正式版时，侧栏和移动端抽屉会显示“发现新版”。稳定版镜像有独立的推广步骤。升级 Hub 不会替换[已安装的本地插件](ai.zh-CN.md#该更新哪个组件)。

- Hub 启动时访问 GitHub API，成功后每 6 小时检查一次。需要能出站访问，无需配置令牌。草稿、候选版和测试版不参与提示。
- 失败时保留上一次结果，按 5、15、30、60 分钟的间隔重试，并遵守更长的限流等待时间。首次失败、错误变化和恢复时会记录日志。
- 登录后，可见页面每 5 分钟读取一次 `GET /api/v1/updates` 缓存。私有 ETag 支持 304 响应。无更新时省略发布说明正文。
- 弹窗按界面语言渲染 [Markdown 发布说明](releasing.zh-CN.md#双语说明的加载规则)，禁用原始 HTML 和图片。跨版本升级前，从“所有版本与升级说明”查看中间版本的变更。
- 源码构建需把 `VERSION` 设为发布标签才能检查上游版本。使用变化的提交哈希时，只提示旧页面刷新。默认值 `dev` 会关闭这两种提示。
