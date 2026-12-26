# Classight for Desktop（Electron · Windows MSI）

Classight 的 Windows 桌面客户端：用 Electron 给 **https://hzqj2701.top/** 套一个原生窗口，网页是唯一内容源，网站更新后桌面端自动跟进。

- 应用名 / productName：`Classight`；appId：`top.hzqj2701.classight`；版本 `1.0.0`
- Electron `45.8.2` / Chromium `156`；打包工具 **electron-builder 26.18.0**（MSI）
- **主分发产物**：`dist/apps/desktop/Classight-1.0.0-x64.msi`（118,579,200 字节 / 113.09 MB；SHA-256 `F28E64D608C1E445B4776056EF3742803E16C09651D7EDD9C776AF7597263CF8`）
- 旧便携 zip（`npm run build:portable`，`@electron/packager`）仅保留为开发备用，不再对外提供
- 平台：Windows 10/11 x64（本机 Windows 11 验证）；macOS/Linux 需在对应平台另配构建

## MSI 安装行为

- `electron-builder.yml` → `msi`：`oneClick: false`（传统向导：欢迎/许可/安装目录/完成）、`perMachine: false`（**per-user**，无需管理员权限）、`createDesktopShortcut` + `createStartMenuShortcut`（`Classight.lnk`）、`runAfterFinish: true`、`warningsAsErrors: false`。
- 安装位置：当前用户 `%LOCALAPPDATA%\Programs\Classight\Classight.exe`；卸载入口：Windows「设置 → 应用」或 `msiexec /x {ProductCode} /qn`。
- **升级码固定** `upgradeCode: "{8E42D4E0-5C3D-4E1A-9F6B-2A7C9D5E1B34}"`（不要修改；同一 upgradeCode 的更高版本 MSI 会替换旧安装；降级会被 Windows Installer 阻止）。首次发布后若修改 upgradeCode 会被当成另一个产品。
- 静默安装/卸载：`msiexec /i Classight-1.0.0-x64.msi /qn`、`msiexec /x {ProductCode} /qn`；`msiexec /i ... /passive` 显示进度条。
- **未做 Windows 代码签名**（无 EV/OV 证书）：SmartScreen 可能提示 →「更多信息 → 仍要运行」。MSI 与 exe 都未签名。
- 不包含自动更新（`electron-updater` 与 MSI 不适用）；新版本重新分发 MSI 覆盖安装。旧便携 zip 与 MSI 的安装目录不同，若两者都装请手动卸载旧文件夹。

## 功能

- **原生窗口**：默认 1360×900（最小 1000×680），记住窗口位置/大小/最大化；`ready-to-show` 后再显示避免白屏闪烁；浅色背景 `#f5f7fb`。
- **登录态保持**：Electron 默认 `session` 持久化 Cookie（`%APPDATA%\Classight`），一次登录长期有效；与浏览器互不影响。
- **导航边界**：只允许 `hzqj2701.top` / `www.hzqj2701.top` 在窗口内导航；站外链接、`mailto:`、`tel:` 交给系统默认程序；`target=_blank` 的同站链接在窗口内打开（单窗口）。
- **菜单**：应用（返回首页 `Alt+Home`、刷新 `Ctrl+R`、打开网站、打开下载目录、退出）、编辑（撤销/重做/剪切/复制/粘贴/删除/全选）、视图（实际大小/放大/缩小/全屏）、帮助（关于、访问网站）。
- **右键菜单**：输入框/选中文本的剪切复制粘贴全选；链接「在浏览器中打开 / 复制链接」；图片「在浏览器中打开」。
- **下载**：HTTP 与 `blob:` 下载都由 Chromium 原生支持；自动保存到系统「下载」目录（同名自动加 ` (1)`），任务栏进度条 + 完成后系统通知（点击打开所在目录），失败弹窗。站内课件下载/课程表 JSON 导出可直接用。
- **文件上传**：系统原生文件对话框（头像、班会课件等）。
- **权限**：只对 `hzqj2701.top` 放行 `notifications` / `fullscreen` / 剪贴板读写；其他权限一律拒绝。
- **错误兜底**：主文档加载失败/断网显示本地 `offline.html`（品牌图标 + 重新加载 + 技术信息），点击重新加载回到站点；渲染进程崩溃可重载。
- **安全基线**：`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`、无 preload 暴露 Node；无远程模块；`webSecurity` 默认开启；不绕过证书错误。
- 单实例锁：再次启动会聚焦已有窗口。

## 源码结构

```
apps/desktop/
├─ package.json             # electron 45.8.2 + electron-builder 26.18.0 + @electron/packager 20.3.1（备用）
├─ electron-builder.yml     # MSI 配置（appId / upgradeCode / per-user / 快捷方式 / 语言包 zh-CN,en-US）
├─ main.js                  # 主进程：窗口/菜单/导航/下载/权限/错误页
├─ offline.html             # 本地离线页（点击链接回 https://hzqj2701.top/）
├─ assets/icon.png|icon-256.png|icon.ico
└─ scripts/
   ├─ build.cjs             # 旧便携版：@electron/packager → dist/apps/desktop/Classight-win32-x64
   └─ smoke.cjs             # 启动→加载→capturePage→输出 PNG/JSON→退出（验证用）
```

## 开发与构建

```powershell
cd apps/desktop
npm install
# 开发运行（必须清除 ELECTRON_RUN_AS_NODE；否则 Electron 会按普通 Node 运行）
$env:ELECTRON_RUN_AS_NODE = $null
npm start
```

构建 MSI（主分发；生成 `dist/apps/desktop/Classight-1.0.0-x64.msi`）：

```powershell
cd apps/desktop
$env:ELECTRON_RUN_AS_NODE = $null
$env:ELECTRON_MIRROR = 'https://npmmirror.com/mirrors/electron/'
$env:ELECTRON_BUILDER_BINARIES_MIRROR = 'https://npmmirror.com/mirrors/electron-builder-binaries/'
$env:CSC_IDENTITY_AUTO_DISCOVERY = 'false'   # 未配置签名证书，跳过签名
npm run build                                 # = build:msi = electron-builder --win msi --x64 --publish never
```

- electron-builder 在 `dist/apps/desktop/win-unpacked` 生成未打包应用，再调用 WiX（缓存于 `%LOCALAPPDATA%\electron-builder\Cache\wix-4.0.0.5512.2`）生成 MSI；中间 `.wxs/.wixobj` 在 `dist/apps/desktop/__msi-x64`（可删）。
- 本机首次构建时 Electron 二进制/electron-builder 二进制从 npmmirror 下载；若只是少了 Electron 二进制，可 `node node_modules\electron\install.js`。
- 旧便携 zip：`npm run build:portable`（`scripts/build.cjs` + `@electron/packager`）→ `dist/apps/desktop/Classight-win32-x64`（可用 `Compress-Archive` 压缩，不对外提供）。

## 安装 / 升级

- 从 **https://hzqj2701.top/download** 下载 `Classight-1.0.0-x64.msi` 后双击，按向导安装（per-user，无需管理员权限）。
- 静默：`msiexec /i Classight-1.0.0-x64.msi /qn`；卸载：`msiexec /x {ProductCode} /qn` 或设置 → 应用 → Classight → 卸载。
- 升级：发布新的 MSI（同 `upgradeCode`、更高 `version`）；安装新 MSI 会替换旧安装。**不要修改 `upgradeCode`**。
- 数据目录：`%APPDATA%\Classight`（窗口状态、Chromium 缓存/Cookie）；下载文件在系统「下载」目录。

## 已知限制

- 只打包 Windows x64；无自动更新（新版本重新分发 MSI）；未做代码签名（SmartScreen 提示）；未做 MSIX / AppX / Store 包。
- 单窗口；站内 `target=_blank` 链接在当前窗口打开。
- 硬编码线上 URL `https://hzqj2701.top/`，如需换站点改 `main.js` 的 `HOME_URL`/`HOSTS`。
- 离线时只显示本地错误页，没有缓存页面可浏览。
- 旧便携 zip 与 MSI 并存时不会自动迁移；需要卸载旧文件夹再用 MSI。
