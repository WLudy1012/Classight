# Classight

[![AGPL-3.0-only](https://img.shields.io/badge/license-AGPL--3.0--only-176b57)](LICENSE)

Classight 是一个面向班级的自托管网站。公开页面、成员工作台和插件使用 TDesign React，首页粒子由 Three.js 渲染。管理后台是独立前端应用，挂载在 `/admin/`，与成员站共享 ASP.NET Core API 和登录会话。

班级中心的插件包括班会、课程表、班级博客、班级群聊、公告栏、国际象棋和猜谜实验室。群聊支持私聊与自建群聊，成员之间可以一对一发送消息，也可以邀请多位同学建立群聊；个人空间可以生成以账户名为后缀的公开链接（`/spaces/{username}`），并在「同学空间」目录中被其他成员发现，外部主页模式会直接重定向。国际象棋提供 Glicko-2 棋力、带时间控制的棋钟大厅、反作弊评估，并可从 chess.com、Lichess 或 PGN 导入对局。博客支持个人草稿和班内发布，群聊提供消息记录与撤回。管理员在「人员与账号」创建或编辑账户时，可同时填写真实姓名、班级职务、加入日期和名册简介，并决定是否展示在班级名册中；不填写初始密码时系统生成 2 小时内单次有效的临时副密码，主密码仍可使用，SuperAdmin 账户不可被删除、禁用或降权。「待开通账号」保留历史名册的开通与认领入口。登录与注册可配置 Cloudflare Turnstile、阿里云验证码或腾讯云验证码。仓库中的示例班级资料和模拟账号仅用于演示，部署前应替换。

部署时分别交付主程序和选用的插件。安装和手工升级步骤见[部署说明](docs/releases.md)。

## 关于页与赞助者

访问 `/about` 可查看开发者、当前版本、源码仓库、许可证与赞助名单。在后台的「站点 → 赞助者管理」(`/admin/sponsors`) 可以增删记录、调整顺序、修改公开署名与金额，或选择关联的站内账号。

查看需要 `site.settings.read`，修改还需要 `site.settings.write`，搜索并关联账号需要 `users.read`。关联账号后，能查看班级资料的访问者可以看到已列入名册的有效账号及其真实姓名。其他情况下显示公开署名。

已有部署的 `config/contributors.json` 作为初始名单。首次在后台保存后，以数据库中的名单为准。清空名单也会保存，不会恢复旧文件中的内容。新部署可以直接从后台添加，无需创建文件。

## 开始开发

需要 Node.js 24、pnpm 10 和 [global.json](global.json) 指定的 .NET 11 SDK。后端正式部署使用 PostgreSQL 或 MySQL；MongoDB 和 Redis 为可选依赖。

### 仅运行前端

```sh
cd web
pnpm install --frozen-lockfile
pnpm dev
```

开发服务器同时提供成员站和管理后台。运行 `pnpm build` 生成包含两站的 `web/dist/`，也可用 `pnpm build:site` 和 `pnpm build:admin` 分别构建。独立部署的路径和代理配置见[前端说明](web/README.md)。

默认使用浏览器本地模拟 API，无需启动后端。演示账号为 `admin / Admin123!`、`teacher / Teacher123!`、`student / Student123!`，邀请码为 `CLASS2026`。这些凭据仅适用于模拟数据。

### 连接后端

在项目根目录启动后端：

```sh
dotnet run --project backend/src/Classight.Api
```

在 `web` 中将 `.env.example` 复制为 `.env.local`，设置 `VITE_API_MODE=http`，然后启动前端。开发服务器默认将 `/api/v1` 转发至 `localhost:5080`；请让后端监听该地址，或根据实际环境调整配置。首次运行时打开页面，按照 Setup 向导配置数据库并创建管理员。

部署配置、数据库和密钥管理见[后端说明](backend/README.md)，前端配置见[前端说明](web/README.md)。

## 原生客户端

下载页：**https://hzqj2701.top/download**（v3.0.7 起公开托管安装包，匿名、支持断点续传）。

- **Android（WebView 套壳）**：`apps/android/`，产物 `dist/apps/android/Classight-1.0.0.apk`（Android 10+，包名 `top.hzqj2701.classight`）。支持持久登录、文件上传、普通/ blob 下载、错误页；PDF 预览提供「在浏览器中打开 / 保存到下载」降级按钮。说明见 [apps/android/README.md](apps/android/README.md)。
- **Windows 桌面（Electron）**：`apps/desktop/`，产物 `dist/apps/desktop/Classight-1.0.0-x64.msi`（Windows 10/11 x64，per-user MSI 安装包）。原生窗口/菜单/右键、持久登录、下载通知、外链走浏览器、离线错误页。说明见 [apps/desktop/README.md](apps/desktop/README.md)。

客户端默认连接现有站点。自行部署时请按[原生客户端文档](docs/mobile-desktop-apps.md)修改目标域名并重新构建。

## 验证

```sh
cd web
pnpm test
pnpm build
cd ..
dotnet test Classight.slnx
```

## 自托管

在仓库根目录用 PowerShell 7 分别构建主程序和独立插件。脚本会使用 pnpm 安装前端依赖。

```powershell
./scripts/Build-Release.ps1 -Version 3.2.0
./scripts/Build-Plugins.ps1 -Version 3.2.0
```

主程序输出至 `dist/releases/v3.2.0/`，插件输出至 `dist/plugins/v3.2.0/`。参照[部署与升级](docs/releases.md)完成安装。需要 1–9 级人机对战、Stockfish 19 棋局分析与赛后复盘时，请单独[配置棋类引擎](docs/chess-plugin.md)。

## 文档

- [API 契约](docs/api-contract.md)和[班会及安装接口](docs/api-contract-speech-setup.md)
- [班级中心插件](docs/class-center-plugins.md)与[成员权限验证插件](docs/member-permission-plugin.md)
- [DLL 插件开发与热重载](docs/dll-plugins.md)，含独立网页示例
- [课程表插件](docs/timetable-plugin.md)
- [国际象棋插件](docs/chess-plugin.md)（1–9 级 AI、Stockfish 19 分析、棋力、大厅、反作弊与对局导入）
- [CDN 与缓存（阿里云 ESA）](docs/cdn-cache.md)
- [原生客户端（Android WebView 套壳 + Electron 桌面端）](docs/mobile-desktop-apps.md)
- [YARP 前端反向代理](docs/reverse-proxy.md)
- [安全问题报告](SECURITY.md)

## 许可证

Classight 使用 [GNU Affero General Public License v3.0](LICENSE)（`AGPL-3.0-only`）。[源代码](https://github.com/WLudy1012/Classight)包含服务端、前端、插件与客户端。第三方组件保留各自的许可证和版权声明。
