import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const directory = (path: string) => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig({
  root: directory('./admin/'),
  envDir: directory('./'),
  base: '/admin/',
  publicDir: false,
  resolve: { alias: { '@': directory('./src/') } },
  plugins: [react()],
  build: { outDir: directory('./dist-admin/'), emptyOutDir: true },
})
