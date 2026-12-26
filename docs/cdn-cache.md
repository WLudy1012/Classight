# CDN 与缓存（阿里云 ESA）

源站与边缘的缓存职责分开：源站用 `Cache-Control` + `ETag` 表达「能不能缓存、缓存多久、如何校验」，ESA 再按路径决定是否透传、是否忽略查询串。Classight 默认对所有 `/api`、`/health` 响应写 `no-store`，只有白名单接口会覆盖。

## 源站响应头

| 路径 | Cache-Control | 校验 | 说明 |
| --- | --- | --- | --- |
| `/assets/*`、`/admin/assets/*` | `public, max-age=31536000, immutable` | `ETag` | Vite 内容哈希文件名，替换构建即换 URL |
| `/`、`/admin/`、SPA 回退 HTML | `no-cache` | `ETag` | 每次都回源校验，未变更返回 304 |
| `/api/v1/plugins/*/ui/client.js?generation=…` | `public, max-age=31536000, immutable` | — | URL 带 DLL 代次，插件替换后自动换 URL |
| `/api/v1/plugins/*/ui/` 其他文件（页面、notices） | `no-cache` | — | 文件名不随插件版本变化 |
| `/api/v1/site/public`、`/api/v1/class/*`（匿名） | `public, max-age=60, stale-while-revalidate=300` | `ETag` + `Vary: Authorization` | 公开数据可缓存 60 秒，后台更新期间可短暂复用旧响应 |
| 同上（已登录） | `private, no-cache` | `ETag` | 不进入共享缓存 |
| `/api/v1/media/*`（公开） | `public, max-age=86400, immutable` | `ETag` + `Last-Modified` | 支持 Range |
| `/api/v1/media/*`（私有） | `private, no-store` | — | |
| 其余 `/api/**`、`/health/**` | `no-store` | — | 账号、聊天、后台、错误响应等 |

## ESA 控制台建议

1. **缓存规则**：`/assets/*`、`/admin/assets/*` 缓存 365 天，忽略查询串，不缓存 Cookie/Cookie 不参与回源。
2. `/api/v1/plugins/*/ui/client.js` 缓存 365 天，**保留查询串**（`generation` 是版本键）。
3. `/api/v1/media/*` 缓存 30 天，开启 Range 回源。
4. `/api/v1/site/public`、`/api/v1/class/*` 遵循源站 `Cache-Control`。登录、注册和班级信息页会重新校验站点设置。保留请求的 `Cache-Control: no-cache` 与 `If-None-Match`，确保切换注册和公开访问设置后能重新校验。若边缘节点强制缓存，请让 `/api/v1/site/public` 直接回源。
5. `/api/*`（上述白名单除外）与 `/health/*` 设置为**不缓存**，并让带 `Authorization` 的请求直接回源。
6. HTML 与 SPA 路由遵循源站 `no-cache`；如果 ESA 侧配置了 HTML 缓存 TTL，部署后按 URL 刷新 `/`、`/admin/`、`/login`、`/spaces/*`。
7. 开启 Brotli/Gzip、HTTP/2 或 HTTP/3；静态资源开启 Range。
8. 发布流程只需替换程序：哈希资源 URL 会变，HTML 会回源校验，插件客户端由 `generation` 换 URL；无需手动刷新静态缓存。

## 排查

- 边缘是否命中：查看响应头 `Age`、`X-Cache`/`Ali-Swift-*`。
- 源站是否 304：带 `If-None-Match` 请求 HTML 或 `/api/v1/site/public`，应返回 304。
- 登录后仍看到他人数据：检查 ESA 是否对 `/api/*` 配了缓存；源站已发送 `no-store`/`private`。
