import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Only `npm run dev` uses the server, for live reload. The finished app has no port.
// The port is also in src-tauri/tauri.conf.json.
export default defineConfig({
  root: 'src/web',
  // Fonts stay files: the app's security policy does not allow them inside the CSS.
  build: {
    outDir: '../../dist', emptyOutDir: true, assetsInlineLimit: 0,
    // The window, and the hidden one that draws pictures for agents.
    rolldownOptions: { input: ['src/web/index.html', 'src/web/look.html'] },
  },
  plugins: [react()],
  server: { host: '127.0.0.1', port: 4821, strictPort: true },
})
