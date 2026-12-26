# Classight for Android（WebView 套壳）

原生 Android 启动器：把线上站点 **https://hzqj2701.top/** 装进一个轻量的 WebView 外壳，不复制前端代码，网站更新后 App 自动跟进。

- 包名：`top.hzqj2701.classight`
- 版本：`1.0.0`（versionCode 1）
- 最低系统：Android 10（API 29）；编译 SDK 35，目标 SDK 34
- 产物：`dist/apps/android/Classight-1.0.0.apk`（约 0.1 MB，v2 签名、zipaligned）

## 功能

- 打开即加载 `https://hzqj2701.top/`；同站链接留在 App 内，站外链接用系统浏览器打开。
- 持久化 Cookie / localStorage：登录一次后重开 App 仍然登录（已验证：强制停止再启动后仍显示已登录首页）。
- 文件上传：`<input type=file>` 走系统文件选择器（头像、班会课件等）。
- 下载：
  - 普通 HTTP 下载走系统 `DownloadManager`（带站内 Cookie/UA，保存到 `下载/`）。
  - 站内「下载课件」「导出课程表 JSON」等是带鉴权的 **blob 下载**；`assets/inject.js` 拦截 `a[download][href^="blob:"]`，用原生桥 `ClassightNative.saveBase64` 写入 `下载/Classight/`（MediaStore Downloads，无需存储权限，Android 10+）。
- PDF 预览/展示的降级：
  - Android WebView **没有内置 PDF 查看器**；网站用 iframe 显示 PDF（`/api/v1/speech/preview/.../file`）。`inject.js` 检测到这种 iframe 时会在右下角浮出「**在浏览器中打开 PDF**」按钮，点击用 Chrome 打开（签名票是匿名的，免登录即可看）。
  - 若是 blob PDF iframe（前端刚拿到 PDF 字节的回退场景），浮动按钮为「**保存 PDF 到下载**」，保存到 `下载/Classight/` 后调用系统查看器打开。
  - PPTX 的客户端渲染（`PptxSlides`）、其它页面完全不受影响。
- 失败兜底：主文档加载失败/SSL 失败显示本地 `assets/error.html`（品牌图标 + 重新加载按钮 + 技术信息），不会停在 WebView 默认错误页。
- 返回键：WebView 可后退时后退，否则退出；支持保存/恢复 WebView 状态；输入框弹出键盘时 `adjustResize`。
- 状态栏/导航栏白底深色图标、浅色主题；`forceDarkAllowed=false` 避免系统强制反色。

## 源码结构

```
apps/android/
├─ settings.gradle / build.gradle / gradle.properties
├─ gradlew.bat / gradlew / gradle/wrapper/        # Gradle 8.9 wrapper
├─ keystore/classight-release.jks                  # 发布签名密钥（.gitignore；请备份）
├─ keystore.properties                             # 签名口令（.gitignore）
└─ app/
   ├─ build.gradle                                 # AGP 8.7.2, compileSdk 35, minSdk 29, targetSdk 34
   └─ src/main/
      ├─ AndroidManifest.xml
      ├─ java/top/hzqj2701/classight/MainActivity.java
      ├─ assets/inject.js                          # blob 下载 + PDF iframe 助手（JS 注入）
      ├─ assets/error.html
      └─ res/values/*, res/mipmap-*/ic_launcher*.png
```

`apps/shared/generate-icons.py` 用 Pillow 生成 Android mipmap 与桌面端图标（取自站点 favicon 的「四角括号 + 橙点」母题）。

## 构建

本地试用可直接执行 `./gradlew :app:assembleDebug`。发布版请自行生成签名密钥，在 `apps/android/keystore.properties` 中配置 `storeFile`（相对于 `apps/android/` 的路径）、`storePassword`、`keyAlias` 和 `keyPassword`。签名文件和口令应留在本地。

前置：JDK 17/21、Android SDK（platform 35、build-tools 35）、Gradle 8.9。以下为 Windows 示例，请按本机路径修改。

- `JAVA_HOME=%USERPROFILE%\.jdks\jbr-21.0.11`
- `ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk`
- Gradle 8.9（wrapper 也会用同一版本）

```powershell
cd apps/android
$env:JAVA_HOME = "$env:USERPROFILE\.jdks\jbr-21.0.11"
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
.\gradlew.bat :app:assembleRelease
# 产物：app\build\outputs\apk\release\app-release.apk
copy app\build\outputs\apk\release\app-release.apk ..\..\dist\apps\android\Classight-1.0.0.apk
```

调试构建：`.\gradlew.bat :app:assembleDebug`（`FLAG_DEBUGGABLE` 时开启 `WebView.setWebContentsDebuggingEnabled(true)`，便于 DevTools；release 不开启）。

## 安装 / 升级

```powershell
adb install -r dist\apps\android\Classight-1.0.0.apk
# 或把 APK 发到手机，用文件管理器允许“安装未知应用”后点击安装
```

- 首次安装需要允许「安装未知来源应用」；APK 使用本项目自有密钥签名（`CN=Classight`，SHA-256 `a37dc2fc…`）。
- **签名密钥**：`apps/android/keystore/classight-release.jks` + `keystore.properties`。后续版本必须用同一密钥签名才能覆盖安装；请把这两个文件另存备份（它们已在 `.gitignore` 中，不随仓库提交）。若丢失密钥，只能卸载旧版后再装新版（会丢本地登录状态，重新登录即可）。
- 该 APK 未上架应用商店，仅班级内分发。

## 已知限制

- Android WebView 不能内嵌渲染 PDF（见上，已提供浏览器打开/保存按钮）；若希望 App 内直接看 PDF，需要额外集成 PDF 渲染器（如 Android PdfRenderer）。
- 没有推送通知（站内公告/审批目前靠打开 App 查看）；没有离线缓存（断网显示错误页）。
- 只硬编码线上 URL `https://hzqj2701.top/`；如需换站点要改 `MainActivity.HOME_URL` 并重新打包。
- 大文件 blob 下载通过 base64 JS bridge 过桥，几十 MB 的课件会有额外内存/耗时；普通下载走 DownloadManager 不受影响。
