import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// Local integration only; the production build remains same-origin.
const proxy = { '^/(auth|trails|map|markers|groups|trips|media|catches|records|species|techniques|equipment|loadouts|rigs|search|summary)(/|\\?|$)': { target: 'http://127.0.0.1:8797', changeOrigin: false } }
export default defineConfig({
  plugins: [vue()],
  build: { target: 'es2022' },
  server: { host: '127.0.0.1', port: 5197, strictPort: true, proxy,
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.dev.vars*', '**/.wrangler/**'] } },
  preview: { host: '127.0.0.1', proxy },
})
