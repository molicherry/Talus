# 测试与验收

[中文首页](../docs/README.zh-CN.md) · [English](README.md) · [开发环境](../docs/development.zh-CN.md) · [验收门禁](#运行测试) · [插件](#测试套件) · [覆盖报告](coverage.md)

本页命令从仓库根目录执行。先用 `bash tests/run.sh --list` 查看已登记的运行项。针对具体改动，可按[开发指南中的验证表](../docs/development.zh-CN.md#验证)选择检查。

| 验证目标 | 命令或入口 |
| --- | --- |
| 文档 | `git diff --check`、`node tests/render-coverage.mjs --check`、`bash tests/static/adapters-removed.sh --repo`。另外检查相对链接。 |
| 验收工具与发布规则 | `node --test tests/coverage-tools.test.mjs tests/release-policy.test.mjs` |
| 前端 Node 测试与模拟 API 的浏览器检查 | [前端测试手册](../frontend/tests/README.zh-CN.md) |
| 凭据代理、Codex 或 DSH | [插件测试](#测试套件)，使用本地 HTTPS 测试服务 |
| 完整验收阶段 | M1–M4 使用[隔离数据库](../docs/development.zh-CN.md#隔离数据库测试)，M5 使用[原生 Windows 主机](#windows-监控覆盖) |
| 查看某个提交实际通过的项目 | 查找 `tests/.artifacts/` 下对应提交的执行记录。生成的覆盖报告只描述哪些用例已经实现。 |

## 维护测试清单

[coverage.json](coverage.json) 是唯一的机器可读清单，当前 `schema_version` 为 1。

- `runs[]` 定义运行项的 `run_id`、套件、运行器、工作目录、命令参数、超时和环境要求。
- `cases[]` 按 `TC-XX-YY` 登记验收用例，包含需求 ID、`spec_ref`、英文场景和一个或多个实现。`spec_ref` 使用仓库路径和 RFC 6901 JSON Pointer 指向本清单中的场景。
- `gates{}` 定义 M1–M5 各阶段运行哪些项目。
- `scan_exemptions[]` 定义静态内容扫描的精确豁免路径。

更改清单后用第一条命令重新生成 [coverage.md](coverage.md)，第二条只校验。不要手工编辑生成文件。

```bash
node tests/render-coverage.mjs
node tests/render-coverage.mjs --check
```

## 运行测试

一般从下面选择一个门禁执行。按套件分类运行时，`--phase` 只限制本次必须满足的阶段要求。省略它时，选中运行项在所有阶段关联的必需用例都会参与判定。

```bash
bash tests/run.sh --gate M1
bash tests/run.sh --gate M2
bash tests/run.sh --gate M3
bash tests/run.sh --gate M4
bash tests/run.sh --suite fast --phase M1
bash tests/run.sh --suite integration --phase M2
bash tests/run.sh --suite ui --phase M3
bash tests/run.sh --suite e2e --phase M4
bash tests/run.sh --list
```

| 阶段 | 重点 | 额外条件 |
| --- | --- | --- |
| M1 | 清单、静态检查、迁移、初始化、会话撤销、服务目录与凭据注入 | 使用隔离的 TimescaleDB，测试进程会启动本地 Hub 和上游服务 |
| M2 | 竞态和真实 HTTP、WebSocket、SSH 协议 | 有权限创建临时数据库的测试账号、受控 SSH 对端 |
| M3 | 监控、Agent 部署、图表和最终镜像 | Docker、arm64 执行或模拟能力、Chromium |
| M4 | 前端、真实 Hub、数据库和 SSH 对端联调 | Chromium、Go、Node.js 和 curl，测试会自行启动本地服务 |
| M5 | Windows 服务与计划任务的实际生命周期 | [原生 Windows 管理员会话](#windows-监控覆盖) |

M1–M4 及完整 Go 测试需要将 `TEST_DATABASE_URL` 指向隔离的 PostgreSQL 16 + TimescaleDB。账号要有 `CREATEDB` 和安装扩展的权限。完整启动回归会创建唯一命名的临时库，运行当前 Hub 入口与迁移，在重启后验证密码撤销，最后只移除该临时库。其他数据库测试使用独立临时 schema。不要指向生产环境。M1 的迁移前置检查单独登记在 `TC-02-03`。

### 如何判定通过

1. 运行器检查清单结构、编号、需求、路径、命令、Go 测试符号、状态和豁免。门禁必须覆盖对应阶段的全部必需用例。仍为 `planned` 的必需实现会阻止验收。
2. 必需的手工项目需要 `tests/evidence/<run_id>.json`，其中 `run_id` 匹配、`status` 为 `passed`、证据非空、提交属于祖先且 `covers` 路径存在。覆盖范围中的代码变化会使旧证据失效。缺失或过期的证据保持 `pending`。
3. 未满足 `environment.requires` 时验收失败。Go 按 `go test -json -count=1` 的包名和测试符号核对事件，测试未出现、跳过用例或子场景都不能通过。
4. Node 和浏览器运行项须为本次执行生成报告，文件和用例名都要匹配。其他文件中同名的测试不能替代。验收时不能过滤必需的界面场景，也不能把零用例计为通过。

每次执行在 `tests/.artifacts/exec-<execution_id>.json` 中记录选择器、提交、时间、逐项结果和环境。`automation_status` 描述用例实现状态，某次未执行的用例仍可以是 `implemented`。CI 分阶段上传本次提交的运行记录。

## 测试套件

在仓库根目录使用 Node.js 24.22.3、OpenSSL 和 `tar`。先安装 DSH 插件依赖，再运行它的测试。

```bash
node plugins/codex/scripts/sync-skills.mjs --check
node plugins/dsh/scripts/sync-skills.mjs --check
node --test tests/talus-private-client.test.mjs
node --test tests/talus-codex.test.mjs
npm ci --ignore-scripts --prefix plugins/dsh
npm --prefix plugins/dsh test
```

- [独立助手](../skills/talus/SKILL.md)使用本地 HTTPS 服务检查 IPC、证书验证、响应上限、命令退出和截断、取消、密钥或实例变动、部分上传及完成响应丢失后的恢复。
- [Codex 插件](../plugins/codex/README.zh-CN.md)验证 MCP、传输工具、两个钩子、缓存刷新、并发会话、密钥更换与隐私。把 `TALUS_CODEX_CLI` 设为可执行文件的绝对路径，还可在临时配置中安装市场、发现技能与未授信钩子并调用工具。无需真实账号。
- [DSH 插件](../plugins/dsh/README.zh-CN.md)通过真实 Cordis 和技能服务加载包，验证配置、旧凭据清理和名称目录。将 [CI 固定的 DSH CLI 和 pnpm](../.github/workflows/ci.yml) 放入 `PATH`，执行 `node plugins/dsh/scripts/install-smoke.mjs`，可分别在干净的 profile 验证压缩包和目录安装、两次本地模拟模型请求中的目录、禁用工具后的隐藏行为及 HTTPS 调用。
- 插件套件独立于 M1–M5。[技能同步工作流](../.github/workflows/dsh-skill-sync.yml)也检查纯文档 PR，核对两个插件内的技能、许可证和图标。

`fast` 包含快速检查，`integration` 覆盖迁移和集成测试，`ui` 使用模拟 API 和生产构建，`e2e` 验证真实协议或应用联调。浏览器模拟场景与 M4 的真实全链路验收分别记录。可选的屏幕阅读器审查保留人工证据。

## 发布自动化

```bash
node --test tests/release-policy.test.mjs
```

测试用临时 Git 仓库和模拟的 GitHub、镜像仓库响应验证标签来源、不可变性、版本排序、失败重试、证据、草稿和发布顺序。不会实际创建远端标签、Release 或镜像。应用测试和 CodeQL 同样参与实际发布的准入，详见[发布手册](../docs/releasing.zh-CN.md)。

## 静态扫描豁免

[静态检查脚本](static/adapters-removed.sh)从 `coverage.json` 读取 `scan_exemptions`。只接受精确文件路径，仅 `negative_fixture` 可以指定目录前缀。当前只有检查器自身为豁免项，负面样例在临时目录生成。新增豁免须指向现有文件并说明原因。内容扫描豁免不会绕过目录或制品检查。

## 系统设置覆盖

M4 的 `REQ-10` 和 `TC-10-*` 覆盖实际设置 API、重启、配置与审计事务、不可变运行快照、保留期确认、登录限流和浏览器操作。参阅[系统设置](../docs/system-settings.zh-CN.md)。

## Windows 监控覆盖

M4 的 `REQ-11` 和 `TC-11-*` 验证 PE 制品、SSH 探测、部署和清理记录及 Windows 指标标签。M5 对应 `REQ-12` 和 `TC-12-*`，在仓库根目录的管理员 PowerShell 中执行。

```powershell
$env:TALUS_WINDOWS_INTEGRATION='1'
node tests/run-suites.mjs --gate M5
```

[原生工作流](../.github/workflows/windows-agent.yml)在 Windows Server 2022 和 2025 中启动真实服务和计划任务，采集指标，验证更新、回滚和分离卸载，分别上传执行记录。镜像发布需要此门禁。Linux 上的 M1–M4 或交叉编译无法替代它。Server 2019 需单独在部署环境验收。
