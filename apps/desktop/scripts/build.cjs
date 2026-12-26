'use strict'

// Package the Electron app into dist/apps/desktop/Classight-win32-x64 (and a zip next to it).
const path = require('node:path')
const fs = require('node:fs')
const { execFileSync } = require('node:child_process')
const { packager } = require('@electron/packager')

async function main() {
  const appDir = path.resolve(__dirname, '..')
  const repoRoot = path.resolve(appDir, '..', '..')
  const outDir = path.join(repoRoot, 'dist', 'apps', 'desktop')
  fs.mkdirSync(outDir, { recursive: true })
  const appPaths = await packager({
    dir: appDir,
    out: outDir,
    name: 'Classight',
    platform: 'win32',
    arch: 'x64',
    overwrite: true,
    asar: true,
    prune: true,
    icon: path.join(appDir, 'assets', 'icon.ico'),
    appVersion: '1.0.0',
    appCopyright: '© 2026 Classight',
    win32metadata: {
      CompanyName: 'Classight',
      FileDescription: 'Classight 桌面端',
      ProductName: 'Classight',
      OriginalFilename: 'Classight.exe',
      InternalName: 'Classight',
    },
    ignore: [/^\/scripts($|\/)/, /^\/out($|\/)/, /^\/node_modules($|\/)/, /^\/\.gitignore$/, '^\\/README\\.md$'],
  })
  console.log('PACKAGED', appPaths.join(', '))
}

main().catch((err) => { console.error(err); process.exit(1) })
