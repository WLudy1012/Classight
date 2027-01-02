# Classight 接口契约 v1（草案）

本文档是前后端共同遵守的契约。后端实现时 OpenAPI 必须与之一致；如需变更，先改本文档再改代码。M0 评审通过后冻结 v1。

## A. HTTP API 通用约定
- 基础路径 `/api/v1`；JSON，字段 camelCase；时间 ISO-8601 UTC；ID 为 GUID（v7，可排序）；枚举序列化为字符串。
- 认证：`Authorization: Bearer <accessToken>`；刷新令牌仅在 HttpOnly + Secure + SameSite=Strict Cookie（路径 `/api/v1/auth`）。前端访问令牌只存内存。
- 分页：请求 `page`（从 1）、`pageSize`（默认 20，最大 100）、`sort`（如 `-createdAt,name`）；响应 `{ items[], total, page, pageSize }`。
- 乐观并发：可编辑资源返回 `version`（或 ETag）；更新必须带 `If-Match`/`version`，不匹配返回 409。
- 错误：统一 RFC 7807 ProblemDetails，扩展字段 `code`（机器可读）、`traceId`、`errors`（字段级校验 `{field:[msg]}`）。
- 限流：超限返回 429 + `Retry-After`；登录/注册/重置密码使用更严格策略。
- 缓存：公开 GET 返回 `ETag`/`Cache-Control`，前端用 TanStack Query 管理。
- 里程碑列标记该接口在哪个阶段交付（M1…M6，"后续"= 预留不在首批）。

### 脚本使用个人访问令牌

登录后在「工作台 → 账户设置 → 安全」创建令牌。选择脚本实际需要的权限，到期时间可选。创建或轮换时仅返回一次明文，数据库保存 SHA-256 摘要。使用 HTTPS，通过请求头传入密钥。例如读取自己的账户资料需要 `profile.read`。

```sh
curl -H "Authorization: Bearer $CLASSIGHT_TOKEN" "$CLASSIGHT_ORIGIN/api/v1/me/profile"
```

| 访问范围 | 支持的资源 |
| --- | --- |
| `profile.read` | GET `/api/v1/me/profile` |
| `blog.read` | 博客文章、附件和评论的读取接口 |
| `blog.write`、`blog.comment` | 分别管理自己的文章与附件，或发布、撤回自己的评论。均需同时选中 `blog.read` |
| `chat.read`、`chat.send` | 读取班级会话、私聊和自建群聊，或发送、撤回自己的消息。发送时还需选中 `chat.read` |
| `announcements.read` | 阅读已发布的公告 |

业务插件需安装支持令牌的版本并启用。服务端在每次请求时取令牌范围与账户实时权限的交集。撤销、轮换和过期都会使旧密钥失效，已禁用或已删除的账户无法使用令牌。

管理接口需要浏览器登录会话的访问令牌。GET `/api/v1/me/tokens` 返回自己的令牌列表、可选范围和各范围的依赖。GET `/api/v1/me/tokens/{id}` 可读取单个令牌的元数据。POST 同一路径接受 `{name, scopes, expiresAt?}` 并返回 `{token, secret}`。POST `/api/v1/me/tokens/{id}/rotate` 返回替换密钥，DELETE `/api/v1/me/tokens/{id}` 撤销令牌。个人令牌本身不能签发新令牌。

## B. 错误码（`code`）
| HTTP | code | 含义 |
|---|---|---|
| 400 | `validation.failed` | 参数校验失败（带 `errors`） |
| 401 | `auth.invalid_credentials` / `auth.token_expired` / `auth.token_invalid` | 凭据错误 / 令牌过期 / 令牌无效 |
| 403 | `permission.denied` / `auth.account_disabled` | 无权限 / 账号被禁用 |
| 404 | `resource.not_found` | 资源不存在 |
| 409 | `resource.conflict` / `resource.version_mismatch` / `user.already_exists` | 冲突 / 版本不匹配 / 用户已存在 |
| 410 | `invite.expired` | 邀请码过期 |
| 422 | `invite.invalid` / `password.too_weak` / `media.unsupported_type` | 业务规则不满足 |
| 423 | `auth.account_locked` | 多次失败被锁定 |
| 429 | `rate.limited` | 触发限流 |
| 500/503 | `server.error` / `dependency.unavailable` | 服务器错误 / 依赖不可用 |

## C. 权限码（permission）与默认角色矩阵
权限码：`site.settings.read` `site.settings.write` `class.profile.write` `class.members.manage` `class.timeline.manage` `content.manage` `media.upload` `users.read` `users.manage` `roles.manage` `invites.manage` `audit.read` `system.read` `system.manage`。
默认权限组（按班级职务）：`同学` = `media.upload` + 班级插件读取/发言（博客、群聊、象棋、公告、班会报名）；`班委` = 同学 + 内容管理（`blog.moderate`、`chat.moderate`、`announcements.manage`、`feedback.manage`、`chess.review`、`speech.manage`、`timetable.manage`、`class.profile.write`、`class.timeline.manage`）；`老师` = 班委 + `class.members.manage`、`content.manage`、`users.read`、`users.manage`、`invites.manage`、`site.settings.read`、`audit.read`；`SuperAdmin` = 全部（含 `roles.manage`、`site.settings.write`、`system.*`，不可删除）。旧版本的 `Member`、`Admin` 输入会分别映射到 `同学`、`老师`，升级时旧角色按职务合并。角色可在后台自定义。每个模块通过 `DeclarePermissions` 注册自己的权限，启动时汇总到 `GET /admin/permissions`。

## D. 公共与站点（匿名可访问）
| 方法 路径 | 说明 | 请求 | 响应 | 里程碑 |
|---|---|---|---|---|
| GET `/site/public` | 站点公开信息，主页启动第一个请求 | — | `className`、`classNameEn?`、`slogan`、`icpFilingNumber?`、`policeFilingNumber?`、`appearance{newYearTheme, particleQualityDefault, palette, fontSubsetUrl}`、`registrationMode(invite\|closed)`、`classInfoPublic`（关闭时访客需登录后再读取班级资料）、`apiVersion`、`features{mongo,redis}`(仅布尔，不暴露细节) | M1/M2 |
| GET `/health/live` `/health/ready` | 存活/就绪（不带 `/api/v1`） | — | 状态与依赖项 | M1 |
| GET `/download` | 原生客户端下载页（SPA 页面：Android APK / Windows 桌面端安装说明与校验值） | — | HTML | 3.0.7 |
| GET `/downloads/{name}`、`/api/v1/downloads/{name}` | 匿名下载原生客户端安装包。仅接受 `data/downloads/`（或配置 `Downloads:Directory`）下、扩展名为 `.apk` / `.msi`（并兼容旧 `.zip`）的普通文件名（拒绝路径分隔符/隐藏文件）；支持 `HEAD` 与 Range（206）；响应 `Content-Disposition: attachment`、`Cache-Control: public, max-age=604800, immutable`、`X-Content-Type-Options: nosniff`；未知文件/不支持类型 → 404 `resource.not_found` | — | 文件流 | 3.0.7 / 3.0.8 |

## E. 认证与账号（`/auth`）
| 方法 路径 | 说明 | 请求 | 响应 | 权限 | 里程碑 |
|---|---|---|---|---|---|
| POST `/auth/login` | 登录 | `{account(用户名或邮箱), password}` | `{accessToken, expiresIn, user: UserSelf}` + Set-Cookie 刷新令牌 | 匿名 | M4 |
| POST `/auth/register` | 邀请码注册 | `{inviteCode, username, displayName, realName?, password, email?}` | 同登录 | 匿名（受 `registrationMode` 限制） | M4 |
| POST `/auth/registration-applications` | 提交注册申请（`registrationMode=apply` 时开放；仅保存申请与密码哈希，不创建账号） | `{username, displayName, realName?, email?, password, captcha?}` | 201 `{id, status:"pending", message}` | 匿名（受 `registrationMode` 限制） | 3.1.0 |
| GET `/auth/registration-applications/{id}` | 查询本人注册申请状态（凭提交时返回的随机 id） | — | `{id, status, username, displayName, reviewNote?, createdAt, reviewedAt?}` | 匿名（凭申请 id） | 3.1.0 |
| POST `/auth/refresh` | 刷新访问令牌（令牌轮换） | Cookie | `{accessToken, expiresIn}` | 匿名（需有效刷新 Cookie） | M4 |
| POST `/auth/logout` | 注销当前会话，吊销刷新令牌 | — | 204 | 登录 | M4 |
| POST `/auth/logout-all` | 注销所有设备 | — | 204 | 登录 | M4 |
| GET `/auth/me` | 当前用户 + 权限 | — | `UserSelf`（含 `roles[]`、`permissions[]`） | 登录 | M4 |
| POST `/auth/password/change` | 修改密码 | `{currentPassword, newPassword}` | 204，其他会话失效 | 登录 | M4 |
| POST `/auth/password/forgot` / `reset` | 找回密码（仅在配置了邮件发送时启用） | `{email}` / `{token, newPassword}` | 202 / 204 | 匿名 | 后续 |
| GET `/auth/sessions` | 我的登录会话 | — | `[{id, device, ip, createdAt, lastSeenAt, current}]` | 登录 | M4 |
| DELETE `/auth/sessions/{id}` | 吊销指定会话 | — | 204 | 登录 | M4 |
| GET `/auth/external/{provider}` | 第三方登录（预留） | — | 重定向 | 匿名 | 后续 |

## F. 当前用户与用户控制台（`/me`，对应主页 "start"）
| 方法 路径 | 说明 | 请求 | 响应 | 里程碑 |
|---|---|---|---|---|
| GET `/me/profile` | 个人资料 | — | `UserSelf`：`{id, username, displayName, realName, avatarUrl, email?, bio, roles[], permissions[], createdAt, version, roster, passwordChangeRequired}` | M4 |
| PATCH `/me/profile` | 修改个人资料与名册简介；**可修改用户名**（唯一登录标识） | `{username?, displayName?, realName?, bio?, email?, version, roster?: {version, intro?}}`；`username` 3–64 位字母/数字/下划线/点/连字符，大小写不敏感唯一 → 冲突 409 `user.already_exists`（`errors.username`），格式错误 400 `validation.failed`；修改后旧用户名立即失效，个人空间地址 `/spaces/{username}` 随新名变化，需用新用户名登录（大小写不敏感） | `UserSelf` | M4 / 3.0.6 |
| GET `/me/space` | 读取自己的个人空间 | — | `PersonalSpace`，首次版本为 `0`，默认仅自己可见 | |
| PUT `/me/space` | 保存自己的个人空间 | `{mode, template, title, intro, html?, destination?, isPublic, version}` | `PersonalSpace` | |
| GET `/spaces/{username}` | 按账户名读取个人空间（个人主页后缀为账户名） | — | `PersonalSpace`，仅空间所有者或已开启公开访问时可读 | |
| GET `/spaces/{id}` | 兼容旧链接：按账号 ID 读取个人空间 | — | 同上 | |
| GET `/spaces?q=&limit=` | 已公开个人空间目录 | 需登录 | `SpaceSummary[]`：`userId`、`username`、`displayName`、`title`、`intro`、`mode`、`template`、`version`。仅返回 `isPublic` 的空间，不含页面内容 | |
| PUT `/me/avatar` | 上传头像（multipart，限类型/大小） | file | `{avatarUrl}` | M4 |
| DELETE `/me/avatar` | 删除头像 | — | 204 | M4 |
| GET `/me/console` | 控制台首页聚合 | — | `{user, linkedMember?(班级成员档案), shortcuts[{key,label,route,permission?}], unreadNotifications}`（`shortcuts` 由后端按权限下发，前端无需硬编码） | M4 |
| GET `/me/notifications` | 通知列表（分页） | `unreadOnly?` | 分页 `Notification{id,type,title,body,createdAt,readAt?}` | 后续 |
| POST `/me/notifications/{id}/read` `/read-all` | 标记已读 | — | 204 | 后续 |
| GET `/me/feedback` | 列出自己的反馈，可按类别、状态分页筛选 | — | `Page<FeedbackSummary>` | v1.4 |
| POST `/me/feedback` | 提交反馈 | `{category, title, body}` | 201 `FeedbackDetail` | v1.4 |
| GET `/me/feedback/{id}` | 查看自己的反馈和回复 | — | `FeedbackDetail` | v1.4 |

账户的 `roster` 包含 `id`、`version`、`listed`、`title`、`joinedOn` 和 `intro`。修改账户时提交账户版本；同时编辑名册资料时，另传读取到的名册版本。清空加入日期时传空字符串。班级名册使用 `roster.intro` 展示公开简介。

当 `UserSelf.passwordChangeRequired` 为 `true`（免密新建账号/临时初始密码尚未改密）时，除 `/auth/*`、`/plugins`、`/plugins/catalog`、插件 UI 静态资源（`/plugins/{id}/ui/*`）、`/site/public`、`/setup/status` 与媒体 GET 外，其余 API 返回 `403 auth.password_change_required`；设置主密码（`POST /auth/password/change`，无需 `currentPassword`）后解除。

`PersonalSpace` 在保存字段之外包含 `userId`、`username` 和 `displayName`。`mode` 支持 `template`（`notebook` 或 `poster`）、`html`（不超过 1 MB 的 UTF-8 静态 HTML）和 `link`（HTTP 或 HTTPS 网址）。公开页面地址为 `/spaces/{username}`，访问外部主页模式时会直接重定向。`/spaces/{key}` 优先按账户名解析，未命中时若 `key` 是 GUID 则按旧账号 ID 链接回退；因此 GUID 形式的用户名也能用规范链接访问。

**用户名规则（3.0.6）**：用户名是账号的唯一登录标识，可在「个人资料」中自行修改（`PATCH /me/profile` 携带 `username` + 当前 `version`，或管理员 `PATCH /admin/users/{id}`）。规则与注册一致：3–64 位，首字符为字母/数字/下划线，其余可为字母/数字/下划线/点/连字符；按 `NormalizedUsername`（大写）全局唯一，大小写不敏感；与本账号旧名仅大小写不同允许。被删除账号的登录名在删除时释放（`NormalizedUsername` 置为内部释放值，`NormalizedEmail` 清空），可被其他账号再次使用。改名成功后：旧用户名不能再登录、不能访问 `/spaces/{旧名}`；新用户名立即生效（登录大小写不敏感），个人空间地址随新用户名变化；已登录会话仍有效（JWT 以账号 ID + 会话 ID 为准）。

反馈类别为 `bug`、`feature`、`other`，状态为 `new`、`in_progress`、`resolved`、`closed`。`FeedbackSummary` 包含 `id`、`authorId`、`authorName`、`category`、`title`、`status`、`createdAt`、`updatedAt`、`version`。`FeedbackDetail` 另含 `body` 和 `replies[{id, authorName, body, createdAt}]`。

后台 `GET /admin/feedback` 可按 `status` 和 `category` 分页筛选，`GET /admin/feedback/{id}` 返回详情。`PATCH /admin/feedback/{id}` 接收 `{status, reply?, version}`，可在一次保存中更新状态并添加回复。三个后台接口都要求 `feedback.manage`。

## G. 班级信息（`/class`，信息页数据源）
| 方法 路径 | 说明 | 响应 | 权限 | 里程碑 |
|---|---|---|---|---|
| GET `/class/overview` | **信息页一次性聚合**（滚轮推进动画期间预取，减少往返） | `{profile, stats{memberCount, timelineCount, foundedYears}, membersPreview[≤12], latestTimeline[≤5]}` | 匿名（可由设置改为需登录） | M3 |
| GET `/class/profile` | 班级资料 | `ClassProfile{id, name, nameEn?, motto, intro(markdown), foundedOn, coverUrl, version}` | 同上 | M3 |
| GET `/class/members` | 成员（分页，`q`、`role`筛选） | `MemberPublic{id, displayName, avatarUrl, title?, joinedOn?, intro?}` | 同上 | M3 |
| GET `/class/members/{id}` | 成员详情 | `MemberPublic` + 扩展字段 | 同上 | M3 |
| GET `/class/timeline` | 时间线（`year`、分页，按时间倒序） | `TimelineEvent{id, title, summary, occurredOn, coverUrl?, tags[]}` | 同上 | M3 |
| GET `/class/timeline/{id}` | 事件详情 | `TimelineEvent` + `body(markdown)`、`media[]` | 同上 | M3 |

## H. 内容与媒体（预留，`Content` 模块）
| 方法 路径 | 说明 | 权限 | 里程碑 |
|---|---|---|---|
| POST `/media` | 上传媒体（multipart）→ `{id, url, contentType, size}` | `media.upload` | M4 |
| GET `/media/{id}` | 读取媒体（私有时需鉴权，公开资源走静态/CDN） | 视资源 | M4 |
| GET `/plugins/announcements/api/notices?q&scope&page&pageSize` | 按标题、正文或发布者搜索，`q` 最多 100 字。默认 `scope=published` 置顶优先，`scope=withdrawn` 按更新时间倒序 | `announcements.read`，查看已撤下的公告另需 `announcements.manage` | 公告插件 |
| GET `/plugins/announcements/api/notices/{id}` | 公告正文 | `announcements.read`，查看已撤下的公告另需 `announcements.manage` | 公告插件 |
| GET `/content/albums`、`/content/albums/{id}` | 相册 | 匿名/登录 | 后续 |

## I. 管理后台（`/admin/**`，全部需登录 + 对应权限）
### 班级内容管理
| 方法 路径 | 说明 | 权限 | 里程碑 |
|---|---|---|---|
| PUT `/admin/class/profile` | 修改班级资料（带 `version`） | `class.profile.write` | M5 |
| GET `/admin/class/members` | 成员档案列表，可按 id、account（linked 或 unlinked）、listed 筛选 | `class.members.manage` | M5 |
| POST `/admin/class/members` | 新增无账号成员档案，listed 控制公开名册可见性 | 同上 | M5 |
| PUT/DELETE `/admin/class/members/{id}` | 编辑名册资料或归档无账号成员，已开通账号的姓名由账号管理 | 同上 | M5 |
| POST `/admin/class/members/{id}/link-user` | 将现有账号的初始私有档案与无账号名册合并。提交 userId、userVersion、sourceVersion 和目标 version | `class.members.manage` 及 `users.manage` | M5 |
| GET/POST `/admin/class/timeline`、PUT/DELETE `/admin/class/timeline/{id}` | 时间线列表和增删改。后台列表同时返回正文、媒体 ID 和版本 | `class.timeline.manage` | M5 |

### 用户、角色、邀请
| 方法 路径 | 说明 | 权限 | 里程碑 |
|---|---|---|---|
| GET `/admin/users` | 用户列表（`q` 搜索用户名、昵称、真实姓名或邮箱；`role`、`status`、分页） | `users.read` | M5 |
| GET `/admin/users/{id}` | 用户详情（含 `realName`） | `users.read` | M5 |
| POST `/admin/users` | 创建账户及其资料，可提供 `realName`。不填 `password` 时生成随机主密码（不返回）与 2 小时内单次有效的临时副密码，并置 `passwordChangeRequired`。可提供 bio。提供 roster 或为已有名册开通账号（memberId、memberVersion）另需 class.members.manage | `users.manage` | M5 |
| PATCH `/admin/users/{id}` | 同时保存账户资料（含 `realName`、可选 `username`）及可选的 roster（version、title、joinedOn、intro、listed）；管理班级资料另需 class.members.manage；`username` 与 `/me/profile` 同规则（大小写不敏感唯一） | `users.manage` | M5 / 3.0.6 |
| POST `/admin/users/{id}/disable` `/enable` | 禁用/启用（禁用即吊销全部会话；启用清除失败次数与锁定）；SuperAdmin 账户不可禁用 | `users.manage` | M5 |
| POST `/admin/users/{id}/reset-password` | 生成临时副密码：2 小时内单次有效，**不修改主密码也不吊销会话**，并清除失败次数与锁定；返回 `temporaryPassword` 与 `temporaryPasswordExpiresAt` | `users.manage` | M5 |
| PUT `/admin/users/{id}/roles` | 整体设置角色 `{roleIds[]}`；不可移除 SuperAdmin 的超级管理员角色 | `users.manage` | M5 |
| DELETE `/admin/users/{id}` | 归档账号及其档案、释放登录名、撤销会话；SuperAdmin 账户不可删除 | `users.manage` | M5 |
| GET/POST `/admin/roles`、GET/PUT/DELETE `/admin/roles/{id}` | 角色管理 `{name, description, permissions[]}`（系统内置角色不可删） | `roles.manage` | M5 |
| GET `/admin/assignable-roles` | 返回当前操作者可授予的权限组 `[{id,name}]`，供账号和邀请码使用 | `users.manage`、`invites.manage` 或 `roles.manage` | M5 |
| GET `/admin/permissions` | 权限目录（按模块分组） | `roles.manage` | M5 |
| GET/POST `/admin/invites`、DELETE `/admin/invites/{id}` | 邀请码 `{code, role, maxUses, expiresAt, usedCount}`（`expiresAt` 可省略，省略即永不过期；响应中永不过期的邀请码 `expiresAt` 为 `null`）。列表与删除均只覆盖操作者可授予的角色（`CanGrant`，与 `assignable-roles` 一致）；不可授予角色的邀请码不会出现在响应中 | `invites.manage` | M5 |
| GET `/admin/registration-applications` | 注册申请列表；支持 `status=pending|approved|rejected`、`q`、分页；返回 `{id, username, displayName, realName, email, status, reviewNote, reviewedBy, reviewerName, reviewedAt, userId, createdAt, version}`（不含密码哈希） | `users.read` | 3.1.0 |
| POST `/admin/registration-applications/{id}/approve` | 通过申请：校验 `version`，以「同学」角色创建账号并使用申请人提交的密码哈希；用户名/邮箱已被占用时返回 409 `user.already_exists`，申请保持待审核。响应 `{application, user}` | `users.manage` | 3.1.0 |
| POST `/admin/registration-applications/{id}/reject` | 驳回申请：校验 `version`，可写 `note` 审核说明；申请人可查看后重新申请。响应 `{application}` | `users.manage` | 3.1.0 |

### 站点设置、审计、系统
| 方法 路径 | 说明 | 权限 | 里程碑 |
|---|---|---|---|
| GET `/admin/settings` | 全部设置分组 | `site.settings.read` | M5 |
| GET/PUT `/admin/settings/{group}` | 分组读写，`group` ∈ `site`（名称、口号）/`appearance`（粒子档位、配色、元旦主题）/`security`（注册模式 `invite`/`apply`/`closed`、密码策略、会话时长）/`storage`（媒体存储）。写入需带 `version`。外观字段 `newYearTheme` 默认 `auto`（北京时间每年 12 月 26 日至次年 1 月 5 日），可设为 `always` 或 `off` | read / `site.settings.write` | M5 |
| GET `/admin/audit-logs` | 审计日志（`actor`、`action`、`resourceType`、`from`、`to`、分页） | `audit.read` | M5 |
| GET `/admin/audit-logs/{id}` | 详情（含变更前后差异） | `audit.read` | M5 |
| GET `/admin/system/status` | `{version, runtime, uptime, database{provider, healthy, migrationVersion}, mongo{enabled, healthy}, redis{enabled, healthy}}` | `system.read` | M5（Mongo/Redis 状态 M6）|
| POST `/admin/system/cache/clear` | 清缓存 | `system.manage` | M6 |
| GET `/admin/system/config` | 底层配置视图：数据库（提供商/连接串/自动迁移/连接状态）、JWT 签发者/受众/是否默认密钥、MongoDB、Redis、运行环境与配置文件路径；仅超级管理员 | `system.manage` | 3.0.2 |
| POST `/admin/system/config/database/test` | 测试数据库连接；body `{provider, connectionString}`；成功返回 `{ok, message, serverVersion}` | `system.manage` | 3.0.2 |
| POST `/admin/system/config/database` | 立即切换数据库：`{provider, connectionString, autoMigrate?}`；目标库必须已有同一 ID 的启用 SuperAdmin **及当前登录会话（同一会话 ID）**，否则 422 `system.database_not_ready`；初始化/迁移失败自动回滚并返回 422 `system.database_apply_failed`；成功后写入 `appsettings.Local.json` 并清缓存，切换审计写入新库 | `system.manage` | 3.0.2 |
| POST `/admin/system/config/jwt/rotate` | 生成并立即启用新的随机 JWT 签名密钥（写入本地配置）；旧访问令牌失效；返回 `{rotated:true}` | `system.manage` | 3.0.2 |
| PUT `/admin/system/config/options` | 保存 JWT 签发者/受众、MongoDB/Redis 开关与连接串到本地配置；响应 `restartRequired:true`（重启后生效）；启用 Mongo/Redis 时缺少连接串返回 400 | `system.manage` | 3.0.2 |
| GET `/plugins/chess/api/games/bot/options` | 查询引擎名称 `engine`（未安装时为 null）以及九档 `levels[{level,skill,depth,moveTimeMs,available,engine}]`；1–8 级使用 Fairy-Stockfish，9 级使用 Stockfish 19（Skill 20、深度 28、2000 ms） | `chess.play` | 3.2.0 |
| POST `/plugins/chess/api/games/bot` | 创建人机对局 `{level:1..9, side:"white"\|"black"}`（`side` 为 AI 方），不计棋力、不限时。响应为完整对局视图。引擎缺失或不支持所选档位时返回 503 | `chess.play` | 3.2.0 |
| POST `/plugins/chess/api/analysis` | 棋局分析 `{fen, depth?:8..18, multiPv?:1..5}`；返回 `{engine,fen,depth,multiPv,terminal,cpWhite,mateWhite,bestMove,lines[{rank,uci,pv,cpWhite,mateWhite,depth}],nodes,nps,timeMs}`，评估为白方视角；每用户每分钟限 240 次，引擎串行；终局返回 `terminal`；缺引擎/超时返回 503 | `chess.play` | 3.2.0 |

## J. 实时通道（可选，后续）
SignalR Hub `/hubs/app`（JWT 鉴权；多实例且启用 Redis 时用 Redis 背板）。服务端→客户端事件：`notification.created`、`session.revoked`（被踢下线）、`settings.changed`（站点设置变更，前端失效相关缓存）。首批不实现，仅预留 Hub 与事件名。

## K. 后端内部接口（端口，业务只依赖这些）
| 端口 | 位置 | 默认实现 | 可选/替换实现 |
|---|---|---|---|
| `IClock` / `ICurrentUser` | SharedKernel | 系统时钟 / 从 HttpContext 取 | 测试替身 |
| `ICacheService`（基于 HybridCache）| Platform | 进程内 | Redis L2 |
| `IDistributedLock` | Platform | 进程内锁 | Redis 锁 |
| `IRateLimitStore` | Platform | 进程内 | Redis |
| `IEventBus`（领域/集成事件）| Platform | 进程内 | 以后可换 Redis Stream/消息队列 |
| `IAuditStore` | Platform | 关系库表 | Mongo 集合 |
| `IActivityStore`（活动流）| Platform | 关系库表 | Mongo 集合 |
| `IMediaStorage` | Platform | 本地磁盘 | S3/OSS 兼容 |
| `ISettingsStore` | SiteAdmin | 关系库（版本化）| — |
| `IEmailSender` | Platform | Noop（未配置则相关功能自动禁用）| SMTP |
| `INotificationDispatcher` | Platform | 写库 | + SignalR 推送 |
| `IPermissionCatalog` | Identity | 汇总各模块声明 | — |
| `IModule` | SharedKernel | `Name`、`AddServices`、`MapEndpoints`、`DeclarePermissions` | 每个模块实现一个 |

模块间契约（`*.Contracts` 项目）：`IIdentityQueries`（按 ID 取用户摘要）、`IClassProfileQueries`（供 `/me/console` 取绑定成员档案）、`ISiteSettingsReader`（只读设置）。领域事件：`UserRegistered`、`UserDisabled`、`UserRolesChanged`、`ClassProfileUpdated`、`MemberLinked`、`SettingChanged`（审计与缓存失效都订阅事件，业务代码不直接调用）。

## L. 前端内部接口
| 接口 | 位置 | 约定 |
|---|---|---|
| API 客户端 | `shared/api` | 由 OpenAPI 生成，手写代码只做拦截器：注入 Bearer、401 时静默刷新一次并重放、统一把 ProblemDetails 转成 `ApiError{code, status, errors, traceId}` |
| Auth Store | `features/auth` | 状态 `{status: anonymous\|authenticated\|refreshing, user, accessToken(内存)}`；提供 `can(permission)`、`useRequirePermission()`；页面刷新时先调 `/auth/refresh` 恢复会话 |
| 主页阶段状态机 | `features/home/stage` | 状态：`intro → idle → locked → transitioning → info`；事件：`POINTER_LOCK`、`POINTER_UNLOCK`、`WHEEL(delta)`、`KEY_DOWN/UP`、`ESC`、`QUALITY_DOWNGRADE`；上下文：`progress(0..1)`、`quality`；3D、光标、DOM 只订阅，不各自维护阶段 |
| 吸附注册表 `MagnetRegistry` | `features/home/cursor` | `register({id, kind: dom\|scene, getScreenRect(), radius, priority, onSnap, onRelease})` → 返回注销函数；DOM 元素可用属性 `data-magnet`、`data-magnet-radius`、`data-magnet-priority` 自动注册；3D 班级名称每帧把包围盒投影成屏幕矩形后更新 |
| 光标状态 `CursorState` | 同上 | `mode: idle\|hover\|snapped\|expanding`、`rect`、`velocity`；弹簧参数（质量/刚度/阻尼）来自 motion tokens |
| 粒子场景配置 `ParticleSceneConfig` | `features/home/scene` | `{text, fontUrl, quality(ultra\|high\|medium\|low\|static), particleCount, spring, noise, repelRadius, repelStrength, palette}`，其中 `text/palette/quality 默认值` 来自 `/site/public` |
| 质量探测 `QualityDetector` | `shared/perf` | 输入：GPU/WebGL 能力、设备像素比、`prefers-reduced-motion`、帧时间滑窗；输出档位，掉帧自动降级并通知状态机 |
| 动画令牌 `motion tokens` | `shared/motion` | 命名的缓动与弹簧预设（如 `snap`、`expand`、`panelIn`），所有动画只引用名称，不写散落的曲线数值 |
| 毛玻璃卡片 `GlassCard` | `shared/ui` | 属性：`blur`、`tint`、`elevation`；`backdrop-filter` 不支持时降级为半透明纯色 |
| 后台注册表 `registerAdminModule` | `features/admin/registry` | `{id, routes[], menu{label, icon, order, requiredPermission}, permissions[]}`；后台壳按当前用户权限渲染菜单与路由 |
| 环境配置 | `web/.env*` | `VITE_API_BASE`（默认同源 `/api/v1`）、`VITE_ENABLE_DEVTOOLS`；不放任何密钥 |

## M. 接口与页面/功能对应（便于核对无遗漏）
| 前端功能 | 使用的接口 |
|---|---|
| 主页启动（粒子文字、配色、档位默认值）| `GET /site/public` |
| 右上角登录/头像 | `POST /auth/login`、`POST /auth/refresh`、`GET /auth/me`、`POST /auth/logout` |
| 滚轮推进→班级信息页 | `GET /class/overview`（预取）、必要时 `GET /class/members`、`GET /class/timeline` |
| 右下角 "start" 用户控制台 | `GET /me/console`、`/me/profile`、`PUT /me/avatar`、`/auth/sessions`、`/auth/password/change` |
| 注册 | `POST /auth/register` |
| 管理后台各页 | 第 I 节全部 |


> 增补：班会演讲排队与 Setup 向导见 [api-contract-speech-setup.md](api-contract-speech-setup.md)。
