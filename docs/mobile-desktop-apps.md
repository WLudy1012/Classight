# 原生客户端：Android 套壳 + Electron 桌面端（v1.0.0）

> 2026-12-19 新增。目标：给 **https://hzqj2701.top/** 提供两个可安装的原生入口——Android 直接用 WebView 套壳，Windows 桌面用 Electron。网页仍是唯一内容源，不复制业务逻辑；网站更新后客户端自动跟进（「用户名可修改」等 3.0.6 更新在两端都已验证可正常使用）。

## 下载页（https://hzqj2701.top/download）

站点现已提供公开下载入口 **https://hzqj2701.top/download**（v3.0.7 起；v3.0.8 起 Windows 改为 MSI 安装包）：
- 页面无需登录，包含 Android APK 与 Windows 桌面端两张卡片、版本/系统要求/大小/安装说明、SHA-256 校验值与 `certutil` 校验命令；中英文界面（`download` 文案）。
- 文件直链（版本化，`Cache-Control: immutable`，支持 `HEAD` 与 Range 206 断点续传）：
  - `https://hzqj2701.top/downloads/Classight-1.0.0.apk`（`application/vnd.android.package-archive`）
  - `https://hzqj2701.top/downloads/Classight-1.0.0-x64.msi`（`application/x-msi`）；旧 `Classight-1.0.0-win32-x64.zip` 仍在服务器保留但不对外展示（旧链接兼容）
  - 别名：`/api/v1/downloads/{name}`。
- 文件存放：生产 `/opt/classight/data/downloads/`（默认即 `Storage:LocalPath` 的 `media` 同级 `downloads/`；可用配置 `Downloads:Directory` 覆盖）。上传后 `sha256sum` 与上表一致。
- 端点：`backend/src/Classight.Api/DownloadEndpoints.cs`（`Program.cs` 注册）——只接受普通文件名、扩展名 `.apk` / `.msi`（并保留旧 `.zip` 兼容）且必须位于下载目录内，拒绝目录穿越/隐藏文件/其它类型；未知文件返回 JSON 404 `resource.not_found`；匿名访问；不列目录。无需改 nginx（`location ^~ /` 已整体反代到 5080，`proxy_read_timeout 600s`）。
- 顶栏入口：`PageShell`（登录/注册/班级信息等页）增加「客户端下载」链接，≤600px 小屏自动隐藏；`/download` 自身不重复显示。
- 页面源码：`web/src/features/download/DownloadPage.tsx` + `download.css`、`App.tsx` `/download` 懒加载路由、`zh.ts` / `en.ts` 的 `download` 命名空间；测试：`DownloadTests`（匿名下载源、Content-Type/Disposition、字节一致、缓存头、别名、Range 206、HEAD、404）。
- API 契约：`docs/api-contract.md` D 节。

## 交付物

| 平台 | 产物 | 大小 | SHA-256 |
| --- | --- | --- | --- |
| Android 10+ | [`dist/apps/android/Classight-1.0.0.apk`](https://hzqj2701.top/downloads/Classight-1.0.0.apk) | 0.10 MB | `AB1197E5CFFD5F46E46AEA6700F7475BA98C5917FB9426E1AB7CF5DF5B557973` |
| Windows x64 | [`dist/apps/desktop/Classight-1.0.0-x64.msi`](https://hzqj2701.top/downloads/Classight-1.0.0-x64.msi) | 118,579,200 B（113.09 MB） | `F28E64D608C1E445B4776056EF3742803E16C09651D7EDD9C776AF7597263CF8` |
| MSI 安装后可执行文件 | `%LOCALAPPDATA%\Programs\Classight\Classight.exe`（per-user） | 239.30 MB | — |

> 旧的便携版 `dist/apps/desktop/Classight-1.0.0-win32-x64.zip` 保留为备选（`npm run build:portable`），**不再是对外下载方式**；桌面端主分发为 MSI 安装包。

源码分别在 [`apps/android/`](../apps/android/)（含 README）与 [`apps/desktop/`](../apps/desktop/)（含 README）；图标生成脚本 [`apps/shared/generate-icons.py`](../apps/shared/generate-icons.py)。`dist/` 已 gitignore；APK 签名密钥/口令在 `apps/android/keystore/`、`keystore.properties`（已 gitignore，请自行备份）。

## 安装与使用

### Android

1. 打开 **https://hzqj2701.top/download** 点「下载 Android APK」，或把 `dist/apps/android/Classight-1.0.0.apk` 发到手机（Android 10 及以上），允许「安装未知来源应用」后安装；也可 `adb install -r dist\apps\android\Classight-1.0.0.apk`。
2. 打开 **Classight**：默认进首页；登录一次后重开仍保持登录（Cookie 持久化）。
3. 同站链接在 App 内打开；站外链接交给系统浏览器；返回键先回退网页，再退出。
4. 上传文件（头像/班会课件）走系统文件选择器；普通下载进 `下载/`；课件/课程表这类带登录的 blob 下载进 `下载/Classight/`。
5. PDF 预览/展示：WebView 本身不支持内嵌 PDF，页面右下会出现「在浏览器中打开 PDF」或「保存 PDF 到下载」的悬浮按钮；PPTX 客户端预览和其它页面不受影响。

### Windows 桌面

1. 打开 **https://hzqj2701.top/download** 点「下载 Windows 安装包（MSI）」，或直接双击本地 `dist/apps/desktop/Classight-1.0.0-x64.msi`。
2. 按向导完成安装（`oneClick:false` 传统向导；**per-user** 安装到当前用户，无需管理员权限）；安装后桌面与开始菜单会出现 `Classight` 快捷方式，可从「设置 → 应用」卸载。
3. 未做代码签名：SmartScreen 若提示，点「更多信息 → 仍要运行」；只从可信来源拿 MSI（SHA-256 见上表）。
4. 登录一次后长期保持（数据在 `%APPDATA%\Classight`）；下载文件默认进系统「下载」目录；窗口位置/大小会被记住。
5. 菜单：返回首页 `Alt+Home`、刷新 `Ctrl+R`、缩放/全屏、打开网站（默认浏览器）、打开下载目录、关于；右键有输入框编辑与链接菜单。

> 静默安装/卸载（企业或脚本）：`msiexec /i Classight-1.0.0-x64.msi /qn`、`msiexec /x {ProductCode} /qn`。MSI 升级使用固定 `upgradeCode`；重装同版本/高版本会替换旧安装；降级会被 Windows Installer 阻止。旧版本 portable zip 仍是自包含文件夹，但不会自动升级到 MSI 安装（两者并存时请手动卸载旧文件夹）。

## 实现要点

### Android（原生 Java + WebView，无第三方依赖）

- `MainActivity.java`：`WebView` + 顶部 3dp 进度条；`WebSettings`（JS/DOM storage/媒体、禁止文件访问、禁止混合内容、禁止 file URL 跨域）；持久 Cookie；站内/站外导航分流；`onShowFileChooser` 文件上传；`DownloadListener` → `DownloadManager`（带 Cookie/UA，`下载/`）；返回键；保存/恢复状态；`onReceivedError`/`onReceivedSslError` → `assets/error.html` 本地错误页（含重新加载）。
- `assets/inject.js`（每次站内页面加载后由 `evaluateJavascript` 注入）：
  - **blob 下载桥**：捕获 `a[download][href^="blob:"]` 的点击 → `fetch(blob)` → `FileReader` → `ClassightNative.saveBase64(name, mime, base64, false)` → Java 侧 `MediaStore.Downloads` 写入 `下载/Classight/`（Android 10+ 无需存储权限）。
  - **PDF iframe 助手**：检测 `iframe.pv__frame` 的 `src`：
    - `/api/v1/speech/preview/.../file` → 浮动按钮「在浏览器中打开 PDF」→ `ClassightNative.openInBrowser(abs)` → 系统浏览器（签名票匿名）；
    - `blob:`（PPTX 转 PDF 的即时回退场景）→ 按钮「保存 PDF 到下载」→ `saveBase64(..., 'application/pdf', ..., true)` → 保存后尝试用系统查看器打开。
- `res/`：应用名 `Classight`、图标（mipmap 48–192px，四角括号 + 橙点品牌母题）、白底深色状态栏主题、`forceDarkAllowed=false`。
- 清单：仅 `INTERNET`、`ACCESS_NETWORK_STATE` 权限；`allowBackup=false`；`usesCleartextTraffic=false`。
- 签名：`apps/android/keystore/classight-release.jks`（别名 `classight`，RSA 2048，10000 天；SHA-256 `a37dc2fc…`）。**请备份这两个文件**；后续升级需同一密钥。

### Electron（`apps/desktop/main.js`）

- `BrowserWindow` 1360×900（≥1000×680），`ready-to-show` 显示，窗口位置/大小/最大化持久化到 `%APPDATA%\Classight\window-state.json`；单实例锁；应用图标。
- 会话：默认持久 session；`setPermissionRequestHandler` / `setPermissionCheckHandler` 仅放行站内 `notifications/fullscreen/clipboard*`。
- 导航：`will-navigate` + `setWindowOpenHandler` 只允许 `hzqj2701.top` / `www.hzqj2701.top`；其它 `https/http/mailto/tel` 用 `shell.openExternal`，其它全部拒绝。
- 下载：`will-download` 自动保存到系统下载目录（重名递增）、任务栏进度、完成通知（点击打开所在文件夹）、失败弹窗。
- 错误兜底：主 frame `did-fail-load`（排除 ERR_ABORTED）→ `offline.html`（本地错误页，带重新加载链接与 `detail/url` 查询参数）；渲染进程崩溃提示重载。
- 右键菜单（编辑/链接/图片）；中文应用菜单；`contextIsolation:true / nodeIntegration:false / sandbox:true`、无 preload；不忽略证书错误。
- 打包：主分发用 **electron-builder 26.18.0**（`apps/desktop/electron-builder.yml`：`target: msi` x64、`oneClick:false`、`perMachine:false`、固定 `upgradeCode "{8E42D4E0-5C3D-4E1A-9F6B-2A7C9D5E1B34}"`、创建桌面/开始菜单快捷方式、`runAfterFinish`、`warningsAsErrors:false`、Electron 仅 zh-CN/en-US 语言包）→ `dist/apps/desktop/Classight-1.0.0-x64.msi`。`@electron/packager`（`scripts/build.cjs`）保留为便携 zip 备选（`npm run build:portable`，不对外展示）。

## 复现 / 重新构建

部署到其他站点时，先将 Android 和 Electron 源码中的目标域名及受信任域名列表改为自己的 HTTPS 域名。Android 发布包需要按 [Android 构建说明](../apps/android/README.md) 配置自己的签名。

```powershell
# Android（详见 apps/android/README.md）
cd apps/android
$env:JAVA_HOME="$env:USERPROFILE\.jdks\jbr-21.0.11"; $env:ANDROID_HOME="$env:LOCALAPPDATA\Android\Sdk"
.\gradlew.bat :app:assembleRelease

# Electron（详见 apps/desktop/README.md）
cd ..\desktop
npm install
$env:ELECTRON_MIRROR='https://npmmirror.com/mirrors/electron/'
$env:ELECTRON_BUILDER_BINARIES_MIRROR='https://npmmirror.com/mirrors/electron-builder-binaries/'
npm run build                 # = build:msi → dist/apps/desktop/Classight-1.0.0-x64.msi
```

## 安全 / 注意事项

- 两个客户端都硬编码生产域名 `https://hzqj2701.top/`；不加载其它站点、不绕过证书校验、不开放 Node/文件访问。
- APK 使用自建签名密钥（`apps/android/keystore/`，已 gitignore）；Electron 可执行文件与 MSI **未做 Windows 代码签名**（SmartScreen 提示属预期）。
- 均没有自动更新；升级需重新分发 APK / MSI。Android 升级必须同一签名密钥；MSI 升级必须保持 `upgradeCode` 不变（当前固定为 `{8E42D4E0-5C3D-4E1A-9F6B-2A7C9D5E1B34}`，不要修改）。
- 客户端登录与浏览器完全独立（各自 Cookie），修改密码/用户名等会即时生效；退出登录在网站右上角菜单。
- 不收集额外权限：Android 只有网络权限；Electron 不申请系统级权限，剪贴板写入仅通过系统菜单/控件发生。

## 已知限制（详见各端 README）

- Android：WebView 无内置 PDF 查看器 → 已做悬浮按钮降级（Chrome 打开签名 PDF / 保存 blob PDF）；无推送、无离线缓存；大文件 blob 下载走 base64 桥较慢；仅 Android 10+。
- Electron：仅 Windows x64；**MSI 安装包**（per-user；旧便携 zip 仅保留为开发备用，不对外展示）；无自动更新/静默升级；单窗口；离线只显示错误页。
- 未在真机/多品牌 Android 上做兼容性矩阵测试（仅 Android 17 模拟器），未在 Windows 10 上验证（本机 Windows 11）。
