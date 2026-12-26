# 班级中心插件

`/center` 与 `/admin` 共用工作台框架，导航、账号入口和页面外边距由宿主提供。服务端通过 `plugin/` 中的 DLL 发现插件，前端读取 `/api/v1/plugins/catalog` 更新入口；加载、替换和删除插件都不需要重启 daemon。DLL 编写及部署见 [DLL 插件开发](dll-plugins.md)。

班会、人机验证、课程表、成员权限、博客、群聊、公告和国际象棋分别交付。主程序创建插件目录，管理员决定安装哪些插件。替换主程序与更换插件是两次独立操作。

## 群聊、私聊与自建群聊

成员可在 `/center/chat` 与全班交流，也可以与一位同学建立私聊，或邀请多位同学创建群聊。会话列表按最近消息排序并显示未读数；打开会话会把已读位置推进到最新消息，发送自己的消息同样标记为已读。

私聊对不在会话中的账号不可见：读取、发送、撤回都会返回 404。群聊创建者可改名、添加或移出成员并退出群聊；在自己所在的群聊里，拥有 `chat.moderate` 的账号也可以改名和管理成员。私聊只允许双方访问，管理员不会因为拥有 `chat.moderate` 而读到私聊内容；该权限只用于删除自己可见会话中的他人消息。

会话和成员关系存放在 `classight_chat_conversations`、`classight_chat_members`，消息仍在 `classight_chat_messages`，`ConversationId` 为空表示原有班级群聊。升级时插件会自动补建新表并为旧消息表添加该列，需要数据库账号具备建表和修改表结构权限。原有 `/api/v1/plugins/chat/api/messages` 接口继续指向班级群聊，脚本可继续使用。

## 国际象棋与赛后复核

`Classight.Chess.dll` 提供 Glicko-2 棋力、带时间控制的对弈大厅、棋盘外观、反作弊评估与外部对局导入。人机对战需要独立安装引擎，完整八档请按 [国际象棋插件说明](chess-plugin.md) 配置支持负数 Skill Level 的 Fairy-Stockfish。双人对弈不依赖引擎。

`Classight.Chess.dll` 内含 OpenChessAnticheat 双状态检测器的 C# 移植；棋盘界面由前端插件包使用 gigaboard（MIT）渲染，规则层与导入回放使用与 lichess `chessops` 兼容的 gigachess 规则库（MIT），棋子拖动、键盘走子与升变对话框都在组件内完成。实时对局、升变及合法着法校验均由插件服务器处理，本地规则库用于 SAN 记谱、回放与预检，服务端返回的 `legal` 列表仍是唯一依据。组件版本及许可见 [第三方声明](../backend/src/Classight.Chess/notices.txt)。

需要赛后复核时，在服务器安装 [Stockfish](https://stockfishchess.org/download/)，将可执行文件放入 PATH，或在二进制旁的 `config/appsettings.Local.json` 合并以下配置并重启 daemon。相对路径以 daemon 目录为起点，Linux 也会检查 `/usr/games/stockfish`。部署账号须有执行权限。

```json
{
  "Chess": {
    "StockfishPath": "/usr/games/stockfish"
  }
}
```

具有 `chess.play` 和 `chess.review` 的账号可以在国际象棋大厅复核最近 30 盘已结束的棋局。报告按双方列出实战着法、引擎首选、厘兵损失和有效样本。深度为 10，从第 7 回合开始取最多 80 个半回合，排除强制着法和将杀评分。一方积累 8 个有效样本后才显示模型的连续低损失片段。该模型尚未针对本班级样本校准，统计结果供人工复核。系统不会据此处罚账号。每个插件实例同时仅运行一次分析，最多缓存 32 盘结果，重载插件后清空。

## 页面接入

新 DLL 可以把 HTML、JS、CSS 嵌入程序集，通过 `Manifest.UiEntry` 提供页面，工作台会在隔离 iframe 中打开。插件页面通过宿主消息桥调用自己的 API，无需获得用户令牌。新增这类插件无需重新构建前端。

宿主保留官方插件的轻量路由适配器。业务界面和样式由每个 DLL 的 client.js 提供。已有部署从 v1.4 升级时，需单独替换所用插件 DLL。适配器放在 `web/src/features/class-center/plugins/`。适配器只在对应 DLL 出现在服务端目录且插件启用时显示。后续为同一 ID 的 DLL 提供 `UiEntry` 后，工作台优先使用 DLL 页面。

React 适配器通过 `registerClassCenterPlugin` 声明 ID、相对 `/center` 的入口路径、图标、文案和路由，可用 `lazy` 加载页面。需要限制整个入口时声明 `permission`，服务端接口仍须独立授权。`legacyPath` 可声明旧路由；重复 ID、入口或路由会在启动时报错。

默认插件属于班级应用，显示在工作台工具列表与侧栏中。账户相关能力声明 `category: 'account'`，入口会归入账户设置页签，不与课程表、班会等日常应用混排。个人资料位于 `/center/account`，账号安全位于 `/center/account/security`；账户插件仍使用自己声明的相对路由，例如成员权限插件的 `/center/identity`。

插件页面应输出 `.page` 等内容容器，使用统一标题和操作区域，不再包裹 `PageShell`、全局导航或 `main`。内容宽度和外边距由 `WorkspaceShell` 控制；移动端抽屉导航也由外层负责。插件自己的表格、工具栏和编辑表单仍需适配窄屏。

旧 `/console` 进入 `/center`；`/console/profile`、`/console/security` 分别转到新的资料和安全页面，并保留查询参数与片段。

班会插件位于 `meetings.plugin.ts`，包括班会场次、报名和课件。所有登录用户可浏览场次；报名和课件操作继续由 `speech.participate`、`speech.manage` 及服务端业务规则控制。班会管理员可以查看草稿、新建与编辑场次、开放报名，并在现场开始、完成、跳过或调整发言顺序。课件转换依赖服务器上的 LibreOffice Impress（`soffice`）：服务器可用时，上传 `.ppt` / `.pptx` 后由后台转换 Worker 转成 PDF（状态 `ready` 后班会预览/展示直接使用 PDF）；未安装时 `.pptx` 退回浏览器端渲染、`.ppt` 仅可下载。Debian 13 上的安装与配置见 [releases.md](releases.md#班会-ppt-转-pdflibreoffice)。

## 插件管理

管理中心在 `/admin/plugins`，支持搜索、筛选和配置插件，并显示 DLL 文件、加载状态、版本、重载次数和失败提示。修改启用状态需要 `site.settings.write`。加载错误的完整原因在 daemon 日志中查看。

“加载”表示 DLL 已成为可用模块；“启用”是数据库中的业务开关。默认启用班会和课程表，默认停用人机验证和成员身份扩展。停用班会后入口和接口不可用，数据保留。停用成员身份扩展后，插件权限验证接口不可用，系统已有权限规则不受影响。

后端插件通过依赖注入注册 `IManagedPlugin`，声明唯一 ID、默认启用状态、依赖及启用前的配置检查；业务接口必须自行检查该插件状态。依赖未启用时不能启用插件，也不能停用仍被已启用插件依赖的插件。内置配置页面仍可在 `web/src/features/admin/plugin-config/` 下注册，其他 DLL 由管理中心读取清单展示。

人机验证先保存服务商配置再启用。密钥由服务端加密保存，读取配置时不会返回明文；启用后若 DLL 缺失，登录验证会拒绝请求，避免绕过验证。模拟 API 不连接真实验证服务，因此不允许启用人机验证。
