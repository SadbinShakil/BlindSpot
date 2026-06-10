import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
        secure: false,
        configure: (proxy) => {
          proxy.on('error', () => { /* backend not running — suppress ECONNREFUSED noise */ });
        },
      },
    },
    headers: {
      // Required for SharedArrayBuffer (MediaPipe WASM SIMD)
      // 'credentialless' allows CDN resources without CORP headers (unlike 'require-corp')
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'credentialless',
    },
  },
})
