import {defineConfig} from 'vite'
import vue from '@vitejs/plugin-vue'
export default defineConfig({
  plugins:[vue()],
  build:{rollupOptions:{input:['index.html','preview/terrain.html']},copyPublicDir:false,target:'es2022',outDir:'dist-preview'},
  preview:{host:'127.0.0.1',port:5199,strictPort:true}
})
