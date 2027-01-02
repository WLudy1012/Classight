import { build } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { readFile, appendFile, readdir } from 'node:fs/promises'

const [id, target] = process.argv.slice(2)
if (!['blog', 'chat', 'chess', 'guess', 'announcements', 'timetable', 'meetings', 'member-identity', 'captcha'].includes(id) || !target)
  throw new Error('Expected a plugin ID and an output directory')
const root = fileURLToPath(new URL('../', import.meta.url))
const name = 'ClassightUi_' + id.replaceAll('-', '_')
const globals = {
  react: 'ClassightHost.react', 'react/jsx-runtime': 'ClassightHost.jsx', 'react-dom': 'ClassightHost.reactDom', 'react-router-dom': 'ClassightHost.router',
  'react-i18next': 'ClassightHost.translations', '@tanstack/react-query': 'ClassightHost.query',
  '@/shared/api': 'ClassightHost.api', '@/shared/api/client': 'ClassightHost.client', '@/shared/api/errors': 'ClassightHost.api',
  '@/shared/ui': 'ClassightHost.ui', '@/features/auth/store': 'ClassightHost.auth', '@/shared/i18n': 'ClassightHost.i18n',
  '@/shared/plugins': 'ClassightHost.plugins',
}
await build({
  root, configFile: false, publicDir: false, plugins: [react()], resolve: { alias: { '@': resolve(root, 'src') } },
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
    ...(id === 'chess' && { 'import.meta.url': 'undefined' }),
  },
  build: {
    outDir: target, emptyOutDir: false,
    lib: { entry: resolve(root, `src/plugin-entries/${id}.ts`), name, formats: ['iife'], fileName: () => 'client.js' },
    rolldownOptions: { external: (specifier) => Object.hasOwn(globals, specifier), output: { globals, exports: 'named', codeSplitting: false } },
  },
})
const css = (await readdir(target)).filter(file => file.endsWith('.css'))
const styles = (await Promise.all(css.map(file => readFile(resolve(target, file), 'utf8')))).join(' ')
await appendFile(resolve(target, 'client.js'), `
;document.currentScript.classightClient = { components: ${name}, css: ${JSON.stringify(styles)} };
`)
