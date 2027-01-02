# Talus

[English](../README.md) · 简体中文 · [快速开始](#快速开始) · [镜像部署](deployment.zh-CN.md) · [接入 AI](ai.zh-CN.md) · [升级指南](deployment.zh-CN.md#升级-hub)

Talus 是一款自托管的单用户服务器管理面板。你可以在浏览器里通过 SSH 管理 Linux 服务器，用 SFTP 传输文件，并在同一个仪表盘查看 Linux 和 Windows Server 的监控数据。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/dashboard-zh-CN-dark.png">
  <img src="images/dashboard-zh-CN-light.png" alt="Talus 仪表盘展示三台示例服务器的 CPU、内存、磁盘使用率、监控状态和终端入口">
</picture>

## 功能

| 想做什么 | 从这里开始 |
| --- | --- |
| 快速定位主机、用键盘切换页面 | <a name="控制台导航"></a>[仪表盘筛选与快捷键](operations.zh-CN.md#控制台导航) |
| 直连服务器，或通过 SSH 跳板、SOCKS5 连接 | [选择连接方式与核对指纹](operations.zh-CN.md#ssh-连接方式) |
| 打开网页终端，在旁边续传文件或编辑文本 | <a name="7-通过-sftp-管理文件"></a>[终端与文件](operations.zh-CN.md#终端与文件) |
| 看实时指标和历史趋势，排查监控数据中断 | [监控](operations.zh-CN.md#监控) · [Windows 环境要求](windows-monitoring.zh-CN.md) |
| 调用已注册的服务，由 Talus 代填凭据 | <a name="5-代理外部服务"></a>[服务代理](operations.zh-CN.md#服务代理) |
| 限制 AI 能访问的服务器和可执行的操作 | <a name="2-创建-api-密钥"></a>[API 密钥与插件](ai.zh-CN.md) |
| 查看谁访问了资源或修改了配置 | <a name="6-查看使用日志"></a><a name="安全性"></a>[安全与使用日志](operations.zh-CN.md#安全与使用日志) |

## 快速开始

<a name="前置条件"></a>以下步骤适用于**首次在本机从源码部署**。准备好 Git、Docker、Compose v2、OpenSSL 和 curl。部署会一并启动 PostgreSQL 16 和 TimescaleDB。暂时没有服务器也可以先打开控制台。

> 已经在使用 Talus？请按[备份与升级流程](deployment.zh-CN.md#升级-hub)操作，沿用原数据库和主密钥。

### 1. 克隆仓库

```bash
git clone https://github.com/molicherry/Talus.git &&
  cd Talus &&
  cp -n .env.example .env &&
  chmod 600 .env
```

### 2. 配置

用可信的本地编辑器打开 `.env`。为下表的**每一项单独运行一次** `openssl rand -hex 32`，把结果填入对应的空字段。不要把这些值发到聊天、写进日志或提交到 Git。

| 字段 | 用途 |
| --- | --- |
| `DB_PASSWORD` | 内置数据库的密码 |
| `VPSMANAGER_MASTER_KEY` | 解密已保存的凭据，务必与数据库分开安全备份 |
| `JWT_SECRET` | 签发登录会话，重启时保留原值 |
| `BOOTSTRAP_TOKEN` | 首次创建管理员时验证部署者身份 |

<a name="3-启动源码构建"></a>

### 3. 启动并登录

```bash
docker compose config --quiet &&
  docker compose up -d --build --wait &&
  curl -fsS http://127.0.0.1:8080/healthz
```

看到 `"status":"ok"` 后，在 **Docker 所在主机**打开[首次设置页](http://127.0.0.1:8080/setup)，输入 `BOOTSTRAP_TOKEN` 并创建管理员账号。创建成功后，清空 `.env` 中的令牌，执行 `docker compose up -d --no-deps --wait hub` 让改动生效。

默认端口只监听本机回环地址。在远程主机上部署时，先<a name="https-与反向代理访问"></a><a name="反向代理超时"></a>[配置 HTTPS 反向代理](deployment.zh-CN.md#https-与反向代理访问)再登录。遇到启动失败或无法初始化时，按[启动检查](deployment.zh-CN.md#启动检查)定位问题。

### 4. 添加服务器

1. 打开**凭证管理**，保存 SSH 用户名和密码或私钥。
2. 在**服务器**里添加主机地址和 SSH 端口，选择凭证并保存。点击**测试连接**检查已保存的连接方式。
3. 通过独立可信渠道核对 SHA-256 主机指纹后再确认。使用跳板时，跳板和目标主机需要分别核对。
4. 打开**终端**，执行 `whoami` 确认登录身份。需要监控时，在**系统设置 → 监控**填写**被监控节点能访问**的 Hub HTTPS 地址。

SSH 和 SFTP 可以独立使用。监控 Agent 会主动通过 WSS 或 HTTPS 上报数据，节点无需额外开放入站端口。[查看控制台操作指南](operations.zh-CN.md)

## AI 集成

<a name="1-准备-talus-实例"></a>[配置 HTTPS 并创建专用密钥](ai.zh-CN.md#创建-api-密钥)。首次验证建议只勾选 `servers:read`，并限制到一台服务器。默认勾选的权限还允许执行命令和连接终端。密钥只交给可信宿主的凭据服务或终端隐藏输入框。

| 使用环境 | 安装与配置 | 服务器和服务名称如何加载 |
| --- | --- | --- |
| Codex | <a name="codex"></a>[本地插件市场](../plugins/codex/README.zh-CN.md) | 可选，检查并信任钩子后启用 |
| DeepSeek Harness | <a name="deepseek-harnessdsh"></a>[DSH 插件](../plugins/dsh/README.zh-CN.md) | 符合条件的会话默认启用 |
| 其他工具 | <a name="3-安装完整-skill"></a><a name="4-为其他-ai-工具配置宿主代理"></a>[独立技能和本地代理](ai.zh-CN.md#独立配置) | 用助手按权限查询目录 |

Hub 和插件需要分别更新。命令结果、输出限制和断点续传各需要哪个组件，见[升级对照表](ai.zh-CN.md#该更新哪个组件)。随包工具会忽略旧版客户端使用的 `TALUS_URL` 和 `TALUS_API_KEY` 环境变量。

<a name="5-验证连接和-skill-加载"></a><a name="示例提示词"></a>[验证连接](ai.zh-CN.md#验证连接) · [命令结果](ai.zh-CN.md#检查命令结果) · <a name="文件-api"></a><a name="文件-api-示例"></a>[文件 API 与示例](ai.zh-CN.md#文件-api) · <a name="服务已注册服务优先走-talus-relay"></a>[服务调用](ai.zh-CN.md#调用已注册服务) · <a name="6-常见问题"></a>[常见问题](ai.zh-CN.md#常见问题)

## 配置项

后台保存值优先于部署环境变量，环境变量优先于程序默认值。[系统设置](system-settings.zh-CN.md)列出了 19 项可编辑参数、部署时才能配置的密钥和重启要求。

- <a name="生产部署ghcr-镜像"></a>[部署 GHCR 镜像](deployment.zh-CN.md#使用发布镜像安装) · <a name="docker-升级与加密数据"></a>[备份与升级](deployment.zh-CN.md#升级-hub) · <a name="新版本提示"></a>[新版本提示](deployment.zh-CN.md#新版本提示)
- <a name="监控-agent-升级"></a>[Agent 升级与重试](operations.zh-CN.md#监控-agent-升级) · [恢复部署配置](system-settings.zh-CN.md#保存回退与生效) · [历史日志回填](system-settings.zh-CN.md#回填历史使用日志)

## 开发

[开发环境](development.zh-CN.md) · <a name="架构"></a><a name="技术栈"></a>[架构](architecture.zh-CN.md) · <a name="测试"></a>[测试](../tests/README.zh-CN.md) · <a name="版本发布"></a>[发布流程](releasing.zh-CN.md) · <a name="许可证"></a>[MIT 许可证](../LICENSE)
