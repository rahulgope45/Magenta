import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { API_PORT, WEB_PORT } from './src/core/config.ts'

const target = `http://127.0.0.1:${API_PORT}`
export default defineConfig({
  root: 'src/web',
  build: { outDir: '../../dist', emptyOutDir: true },
  plugins: [react()],
  server: {
    host: '127.0.0.1', port: WEB_PORT, strictPort: true,
    proxy: { '/api': target, '/ws': { target, ws: true } },
  },
})
