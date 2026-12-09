import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// In development the host runs separately (see scripts/dev.mjs); Vite forwards RPC and file requests to it.
const host = process.env.TOPOS_HOST ?? 'http://127.0.0.1:3080'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/rpc': { target: host, ws: true },
      '/files': { target: host },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    chunkSizeWarningLimit: 4000,
  },
})
