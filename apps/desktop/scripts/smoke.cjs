'use strict'

// Smoke test for the packaged/dev Electron wrapper: loads a page, captures a PNG + JSON, exits.
// Usage: node scripts/smoke.cjs [url] [name]
const path = require('node:path')
const fs = require('node:fs')
const { spawnSync } = require('node:child_process')

const electron = require('electron') // absolute path to electron.exe when required from Node
const appDir = path.resolve(__dirname, '..')
const repoRoot = path.resolve(appDir, '..', '..')
const outDir = path.join(repoRoot, '.workbuddy', 'apps', 'desktop-smoke')
fs.mkdirSync(outDir, { recursive: true })
const url = process.argv[2] || 'https://hzqj2701.top/'
const name = process.argv[3] || 'home'
const png = path.join(outDir, `${name}.png`)
const json = path.join(outDir, `${name}.json`)
const env = {
  ...process.env,
  CLASSIGHT_SMOKE: '1',
  CLASSIGHT_SMOKE_URL: url,
  CLASSIGHT_SMOKE_OUT: png,
  CLASSIGHT_SMOKE_JSON: json,
}
// Some shells set ELECTRON_RUN_AS_NODE=1 (e.g. IDE terminals); Electron would then behave as plain Node.
delete env.ELECTRON_RUN_AS_NODE
delete env.ELECTRON_NO_ATTACH_CONSOLE
const r = spawnSync(electron, ['.'], { cwd: appDir, env, stdio: 'inherit', timeout: 60000 })
console.log('SMOKE_EXIT', r.status, 'png:', fs.existsSync(png) ? fs.statSync(png).size : 'missing')
if (r.status !== 0) process.exit(r.status || 1)
