import { loadEnv } from 'vite'
import type { Connect, Plugin } from 'vite'
import { fileURLToPath, URL } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const adminDocuments: Connect.NextHandleFunction = (request, _, next) => {
  const [path, query] = (request.url ?? '').split('?', 2)
  if ((request.method === 'GET' || request.method === 'HEAD') && /^\/admin(?:\/|$)/.test(path ?? '') &&
      !/\.[^/]+$/.test(path ?? '') && request.headers.accept?.includes('text/html'))
    request.url = '/admin/index.html' + (query ? '?' + query : '')
  next()
}

const adminHistory: Plugin = {
  name: 'admin-history',
  configureServer(server) { server.middlewares.use(adminDocuments) },
  configurePreviewServer(server) { server.middlewares.use(adminDocuments) },
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), adminHistory, {
    name: 'classight-host-archive',
    apply: 'build',
    generateBundle(_, bundle) {
      if (loadEnv(mode, process.cwd(), 'VITE_').VITE_API_MODE !== 'http') return
      const business = /\/src\/(?:plugin-entries\/|features\/(?:queue|blog|chat|chess|guess|announcements|member-identity|timetable)\/|features\/auth\/CaptchaWidget\.tsx|features\/admin\/plugin-config\/captcha\.tsx|shared\/api\/mock\/transport\.ts)/
      for (const output of Object.values(bundle)) {
        if (output.type !== 'chunk') continue
        const included = Object.keys(output.modules).find(id => business.test(id.replaceAll('\\', '/')))
        if (included) this.error('Host includes a standalone plugin module: ' + included)
        if (Object.keys(output.modules).some(id => /\/(?:src\/features\/admin|web\/admin)\//.test(id.replaceAll('\\', '/'))))
          this.error('The public app includes administration screens: ' + output.fileName)
      }
      this.emitFile({ type: 'asset', fileName: 'classight-host-v2.json', source: '{"pluginDelivery":"external"}' })
    },
  }],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    watch: { ignored: ['**/dist-site/**', '**/dist-admin/**', '**/dist/**'] },
    proxy: { '/api': { target: 'http://localhost:5080', changeOrigin: true } },
  },
  test: {
    deps: { optimizer: { client: { enabled: true, include: ['tdesign-react'] } } },
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test-setup.ts'],
  },
}))
