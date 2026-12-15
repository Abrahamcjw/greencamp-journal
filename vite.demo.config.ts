import {defineConfig} from 'vite'
import vue from '@vitejs/plugin-vue'
export default defineConfig({
  plugins:[vue()],
  base:'./',
  build:{target:'es2022',outDir:'dist-demo',rollupOptions:{input:'demo.html'}},
  server:{host:'127.0.0.1',port:5198,strictPort:true,fs:{deny:['.env','.env.*','*.{crt,pem}','**/.git/**','**/.dev.vars*','**/.wrangler/**']}},
  preview:{host:'127.0.0.1',port:5199,strictPort:true}
})
