# 前端测试

[中文首页](../../docs/README.zh-CN.md) · [English](README.md) · [开发指南](../../docs/development.zh-CN.md) · [验收门禁](../../tests/README.zh-CN.md) · [浏览器检查](#界面回归)

在 `frontend/` 中使用 Node.js 24，首次运行前执行 `npm ci`。以下命令由 [package.json](../package.json) 定义。

| 验证目标 | 命令 |
| --- | --- |
| TypeScript 辅助模块与语言文件 | `npm test` |
| 生产构建上的浏览器行为 | `npm run test:ui` |
| 复用刚生成的 `dist/` 构建 | `npm run test:ui:built` |
| 单独验证使用日志或系统设置 | `npm run test:usage-ui` 或 `npm run test:settings-ui` |
| 浏览器、Hub、数据库与 SSH 对端联调 | 回到仓库根目录，准备隔离数据库后运行 [M4 门禁](../../tests/README.zh-CN.md#运行测试) |

## Node 测试

[tests/run.sh](run.sh) 使用项目内的 `tsc` 编译待测模块，改写本地测试导入，然后用 Node 逐个运行本目录的 `*.test.mjs`。为新的 TypeScript 模块添加测试时，也要登记对应编译步骤。`.compiled-*.mjs` 是临时文件，避免在同一份源码中并发执行两次。

| 模块 | 检查重点 |
| --- | --- |
| 查询与认证 | 请求去重、按键数组失效、过期标记、取消、渲染状态、未授权响应和账号切换 |
| API 约定 | 错误原因、字段提示、凭据行、密钥错误、路线设置、使用日志解码和会话缓存 |
| 界面 | 中英文键名与插值、站点图标、监控数据序列和图表坐标轴 |
| 终端 | 连接状态、控件、偏好、输入和消息分块 |
| 更新 | 发布说明语言选择、回退规则、时间戳、规范链接与缓存重新验证 |

`query-flags.test.mjs` 直接验证 `computeQueryFlags`。目前仍缺少挂载 React 组件后验证 `useMutation.reset` 的回归用例。

## 界面回归

[ui-regressions.browser.mjs](ui-regressions.browser.mjs) 在 Chromium 中加载生产构建，使用模拟 API 和测试凭据，无需真实服务器。使用项目锁定版本的 Playwright，首次运行前安装 Chromium。

```bash
npx playwright install chromium
npm run test:ui
```

`npm run test:ui` 构建一次，随后依次运行通用界面、使用日志、终端、文件、设置和初始化六组浏览器测试。CI 已有生产构建和 Chromium 时使用 `npm run test:ui:built`。模拟 API 测试构建时请勿设置生产环境的 `VITE_API_BASE_URL`。

重点场景包括表单冲突与草稿保留、敏感信息加载失败和取消、缓存刷新、删除与改密弹窗、移动端抽屉、触摸与键盘图表、主题对比度、侧栏折叠与跨断点恢复、快捷跳转权限、减少动画、仪表盘筛选及 320 像素窄屏。终端还检查侧栏切换时 PTY 调整大小、连接复用、快捷键及自定义默认字号。

| 主界面测试可选变量 | 用途 |
| --- | --- |
| `PLAYWRIGHT_MODULE` | 使用指定的 Playwright 模块路径 |
| `CHROMIUM_EXECUTABLE` | 使用指定的 Chromium 可执行文件 |
| `CHROMIUM_ARGS` | 以 JSON 数组传入本地启动参数 |
| `UI_TEST_FILTER` | 按场景名正则筛选，完整门禁不允许过滤必需场景 |
| `UI_TEST_PORT` | 覆盖本地预览端口，主界面默认 4177 |
| `UI_TEST_SCREENSHOTS` | 可选的截图目录 |

## 使用日志

`npm test` 验证过滤器、精确字符串 ID、游标、冻结分页、20 页 LRU、100 页游标历史、页面变化比较和最多 50 项的 10 分钟详情缓存。

```bash
npm run test:usage-ui
```

浏览器测试默认用 4178 端口，可用 `UI_TEST_PORT` 调整。检查固定时间范围、历史翻页、URL 详情、运行中轮询、权限变化、非管理员访问以及 320、375、390 像素移动端布局。身份筛选还覆盖删除标记、超出 JavaScript 安全整数范围的 ID、PostgreSQL bigint 边界、纯数字名称、键盘重试、搜索取消和账号切换。

## 文件传输

[files.browser.mjs](files.browser.mjs) 验证 SFTP 路径、创建与删除确认、二进制传输、取消、移动布局、刷新后续传、放弃上传、文本冲突、递归目录上传、ZIP 下载及 Range 恢复。后端另外用[受控的本地 SSH/SFTP 对端](../../backend/internal/testutil)验证路线、主机指纹、字节一致性、超时、部分写入、权限、恢复票据和归档限制。

## 系统设置

`npm run test:settings-ui` 构建并运行 [settings.browser.mjs](settings.browser.mjs)。检查显式空值与 false、恢复部署值、待重启提示、保留期确认、保存中的字段锁定、版本冲突、非管理员访问和中文移动端布局。真实 Hub 的认证、审计、持久化、重启与重置另由 [settings_startup_test.go](../../backend/cmd/server/settings_startup_test.go) 在隔离数据库上验证，对应 M4 的 `TC-10-*`。
