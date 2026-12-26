'use strict'

const { app, BrowserWindow, Menu, Notification, shell, dialog, session, screen, clipboard } = require('electron')
const path = require('node:path')
const fs = require('node:fs')

const HOME_URL = 'https://hzqj2701.top/'
const APP_NAME = 'Classight'
const APP_ID = 'top.hzqj2701.classight'
const HOSTS = new Set(['hzqj2701.top', 'www.hzqj2701.top'])
const SMOKE = process.env.CLASSIGHT_SMOKE === '1'

let mainWindow = null

function isInternalUrl(value) {
  try {
    const u = new URL(value)
    return (u.protocol === 'https:' || u.protocol === 'http:') && HOSTS.has(u.hostname)
  } catch {
    return false
  }
}

function openExternalSafe(value) {
  try {
    const u = new URL(value)
    if (['https:', 'http:', 'mailto:', 'tel:'].includes(u.protocol)) void shell.openExternal(value)
  } catch { /* ignore invalid URL */ }
}

function stateFile() {
  return path.join(app.getPath('userData'), 'window-state.json')
}

function loadWindowState() {
  try {
    const raw = JSON.parse(fs.readFileSync(stateFile(), 'utf8'))
    if (!raw || typeof raw.width !== 'number' || typeof raw.height !== 'number') return null
    const width = Math.max(1000, Math.min(2400, Math.round(raw.width)))
    const height = Math.max(680, Math.min(1600, Math.round(raw.height)))
    let x, y
    if (typeof raw.x === 'number' && typeof raw.y === 'number') {
      // Only restore the position if it is visible on a currently connected display.
      const visible = screen.getAllDisplays().some((d) => {
        const a = d.workArea
        return raw.x + 80 <= a.x + a.width && raw.x + width - 80 >= a.x && raw.y + 40 <= a.y + a.height && raw.y + height - 40 >= a.y
      })
      if (visible) { x = raw.x; y = raw.y }
    }
    return { width, height, x, y, maximized: !!raw.maximized }
  } catch {
    return null
  }
}

function saveWindowState() {
  if (!mainWindow || mainWindow.isDestroyed()) return
  try {
    const maximized = mainWindow.isMaximized()
    const bounds = maximized ? mainWindow.getNormalBounds() : mainWindow.getBounds()
    fs.mkdirSync(path.dirname(stateFile()), { recursive: true })
    fs.writeFileSync(stateFile(), JSON.stringify({ ...bounds, maximized }, null, 2))
  } catch { /* best effort */ }
}

function showAbout() {
  void dialog.showMessageBox(mainWindow, {
    type: 'info',
    title: '关于 Classight',
    message: 'Classight 桌面端',
    detail: `版本 ${app.getVersion()}\n网站：${HOME_URL}\n\nClassight 桌面客户端基于 Electron，仅为 https://hzqj2701.top 提供原生窗口外壳。`,
    buttons: ['好的'],
  })
}

function buildMenu() {
  const isMac = process.platform === 'darwin'
  const template = [
    ...(isMac ? [{
      label: APP_NAME,
      submenu: [
        { label: '关于 Classight', click: showAbout },
        { type: 'separator' },
        { role: 'hide', label: '隐藏 Classight' },
        { role: 'hideOthers', label: '隐藏其他' },
        { role: 'unhide', label: '全部显示' },
        { type: 'separator' },
        { role: 'quit', label: '退出 Classight' },
      ],
    }] : []),
    {
      label: '应用',
      submenu: [
        { label: '返回首页', accelerator: 'Alt+Home', click: () => { if (mainWindow) void mainWindow.loadURL(HOME_URL) } },
        { label: '刷新页面', accelerator: 'CmdOrCtrl+R', click: () => { if (mainWindow) mainWindow.webContents.reload() } },
        { type: 'separator' },
        { label: '打开网站（默认浏览器）', click: () => void shell.openExternal(HOME_URL) },
        { label: '打开下载目录', click: () => void shell.openPath(app.getPath('downloads')) },
        { type: 'separator' },
        ...(isMac ? [{ role: 'close', label: '关闭窗口' }] : [{ role: 'quit', label: '退出 Classight' }]),
      ],
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'delete', label: '删除' },
        { type: 'separator' },
        { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '视图',
      submenu: [
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '切换全屏' },
        ...(process.env.CLASSIGHT_DEVTOOLS === '1' ? [{ type: 'separator' }, { role: 'toggleDevTools', label: '开发者工具' }] : []),
      ],
    },
    {
      label: '帮助',
      submenu: [
        { label: '关于 Classight', click: showAbout },
        { label: '访问 Classight 网站', click: () => void shell.openExternal(HOME_URL) },
      ],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function configureSession() {
  const ses = session.defaultSession
  const allowed = new Set(['notifications', 'fullscreen', 'clipboard-read', 'clipboard-sanitized-write'])
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    const origin = details && details.requestingUrl ? details.requestingUrl : (wc && wc.getURL ? wc.getURL() : '')
    callback(isInternalUrl(origin) && allowed.has(permission))
  })
  ses.setPermissionCheckHandler((wc, permission, origin) => isInternalUrl(origin || '') && allowed.has(permission))

  ses.on('will-download', (event, item, webContents) => {
    try {
      const dir = app.getPath('downloads')
      const original = item.getFilename() || 'download'
      const ext = path.extname(original)
      const base = path.basename(original, ext)
      let target = path.join(dir, original)
      let n = 1
      while (fs.existsSync(target)) target = path.join(dir, `${base} (${n++})${ext}`)
      item.setSavePath(target)
      if (webContents && !webContents.isDestroyed()) {
        webContents.setProgressBar(-1)
        item.on('updated', (_e, state) => {
          if (webContents.isDestroyed() || state !== 'progressing') return
          const total = item.getTotalBytes()
          webContents.setProgressBar(total > 0 ? item.getReceivedBytes() / total : -1)
        })
      }
      item.once('done', (_e, state) => {
        try { if (webContents && !webContents.isDestroyed()) webContents.setProgressBar(-1) } catch { /* ignore */ }
        if (state === 'completed') {
          if (Notification.isSupported()) {
            const note = new Notification({ title: 'Classight 下载完成', body: original })
            note.on('click', () => void shell.showItemInFolder(target))
            note.show()
          }
        } else if (state === 'interrupted') {
          dialog.showErrorBox('下载失败', `文件 ${original} 下载未完成，请重试。`)
        }
      })
    } catch (err) {
      dialog.showErrorBox('下载失败', String(err && err.message ? err.message : err))
    }
  })
}

function attachWebContentsHandlers(win) {
  const wc = win.webContents

  // External links open in the system browser; same-site links stay inside the app.
  wc.setWindowOpenHandler(({ url }) => {
    if (isInternalUrl(url)) {
      void win.loadURL(url)
    } else {
      openExternalSafe(url)
    }
    return { action: 'deny' }
  })

  wc.on('will-navigate', (event, url) => {
    if (isInternalUrl(url)) return
    event.preventDefault()
    openExternalSafe(url)
  })

  // Main-frame load failures -> friendly offline page with a retry link (offline.html links back to HOME_URL).
  wc.on('did-fail-load', (event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3 /* ERR_ABORTED */) return
    if (SMOKE) return // smoke runs fail loudly if offline
    void win.loadFile(path.join(__dirname, 'offline.html'), {
      query: { detail: `${errorDescription || 'load failed'} (${errorCode})`, url: validatedURL || HOME_URL },
    })
  })

  wc.on('page-title-updated', (event, title) => {
    event.preventDefault()
    const clean = String(title || '').trim()
    win.setTitle(clean ? (clean.includes(APP_NAME) ? clean : `${clean} — ${APP_NAME}`) : APP_NAME)
  })

  // Basic editing + link context menu.
  wc.on('context-menu', (_event, params) => {
    const items = []
    if (params.isEditable) {
      items.push(
        { role: 'cut', label: '剪切', enabled: params.editFlags.canCut },
        { role: 'copy', label: '复制', enabled: params.editFlags.canCopy },
        { role: 'paste', label: '粘贴', enabled: params.editFlags.canPaste },
        { type: 'separator' },
        { role: 'selectAll', label: '全选' },
      )
    } else if (params.selectionText) {
      items.push({ role: 'copy', label: '复制' })
    }
    if (params.linkURL && /^https?:/i.test(params.linkURL)) {
      if (items.length) items.push({ type: 'separator' })
      items.push(
        { label: '在浏览器中打开链接', click: () => openExternalSafe(params.linkURL) },
        { label: '复制链接地址', click: () => clipboard.writeText(params.linkURL) },
      )
    }
    if (params.mediaType === 'image' && params.srcURL && /^https?:/i.test(params.srcURL)) {
      if (items.length) items.push({ type: 'separator' })
      items.push({ label: '在浏览器中打开图片', click: () => openExternalSafe(params.srcURL) })
    }
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win })
  })

  wc.on('render-process-gone', (_event, details) => {
    if (details && details.reason !== 'clean-exit' && !SMOKE) {
      dialog.showMessageBox(win, {
        type: 'error', title: '页面进程异常退出', message: 'Classight 页面进程意外退出', detail: `原因：${details.reason}\n是否重新加载？`,
        buttons: ['重新加载', '关闭'],
      }).then((r) => { if (r.response === 0 && !win.isDestroyed()) void win.loadURL(HOME_URL) }).catch(() => {})
    }
  })
}

function createWindow() {
  const state = loadWindowState()
  const win = new BrowserWindow({
    width: state?.width ?? 1360,
    height: state?.height ?? 900,
    x: state?.x,
    y: state?.y,
    minWidth: 1000,
    minHeight: 680,
    show: false,
    title: APP_NAME,
    backgroundColor: '#f5f7fb',
    icon: path.join(__dirname, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    autoHideMenuBar: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  })
  mainWindow = win
  attachWebContentsHandlers(win)
  if (SMOKE) runSmoke(win) // attach before loadURL: did-finish-load can fire before ready-to-show

  win.once('ready-to-show', () => {
    if (state?.maximized) win.maximize()
    win.show()
  })

  win.on('close', saveWindowState)
  win.on('closed', () => { if (mainWindow === win) mainWindow = null })

  const startUrl = SMOKE && process.env.CLASSIGHT_SMOKE_URL && isInternalUrl(process.env.CLASSIGHT_SMOKE_URL)
    ? process.env.CLASSIGHT_SMOKE_URL
    : HOME_URL
  if (!SMOKE) {
    // If the initial page fails, did-fail-load shows offline.html.
  }
  void win.loadURL(startUrl)
  return win
}

function runSmoke(win) {
  // Used by the build verification script: load, capture a PNG + JSON, then quit.
  let settled = false
  const finish = async () => {
    if (settled) return
    settled = true
    try {
      await new Promise((r) => setTimeout(r, 3500))
      const info = {
        url: win.webContents.getURL(),
        title: await win.webContents.executeJavaScript('document.title'),
        body: String(await win.webContents.executeJavaScript('document.body.innerText.slice(0,300)')).replace(/\s+/g, ' '),
        version: app.getVersion(),
        electron: process.versions.electron,
        chrome: process.versions.chrome,
      }
      if (process.env.CLASSIGHT_SMOKE_OUT) {
        const img = await win.webContents.capturePage()
        fs.writeFileSync(process.env.CLASSIGHT_SMOKE_OUT, img.toPNG())
      }
      if (process.env.CLASSIGHT_SMOKE_JSON) fs.writeFileSync(process.env.CLASSIGHT_SMOKE_JSON, JSON.stringify(info, null, 2))
      console.log('SMOKE ' + JSON.stringify(info))
    } catch (err) {
      console.error('SMOKE_ERROR ' + (err && err.stack ? err.stack : err))
      process.exitCode = 1
    } finally {
      app.quit()
    }
  }
  win.webContents.once('did-finish-load', () => { void finish() })
  win.webContents.once('did-fail-load', (_e, code, desc) => { console.error('SMOKE_LOAD_FAILED', code, desc); process.exitCode = 2; app.quit() })
  setTimeout(() => { console.error('SMOKE_TIMEOUT'); process.exitCode = 3; app.quit() }, 30000).unref?.()
}

if (process.platform === 'win32') app.setAppUserModelId(APP_ID)

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.show()
      mainWindow.focus()
    }
  })

  app.whenReady().then(() => {
    configureSession()
    buildMenu()
    createWindow()
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
  }).catch((err) => {
    dialog.showErrorBox('Classight 启动失败', String(err && err.stack ? err.stack : err))
    app.quit()
  })

  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
  app.on('before-quit', saveWindowState)
}
