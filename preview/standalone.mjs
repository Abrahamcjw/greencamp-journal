import {build} from 'vite'
import vue from '@vitejs/plugin-vue'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'

// Run after build:demo. Reuse only the packaged public sample tracks.
const page=readFileSync('dist-preview/preview/terrain.html','utf8')
const presets=page.match(/<script id="presets" type="application\/json">([\s\S]*?)<\/script>/)?.[1]
if(!presets||!JSON.parse(presets).length)throw Error('Run npm run build:demo before exporting')
const {output}=await build({
  configFile:false,plugins:[vue()],base:'./',define:{'process.env.NODE_ENV':'"production"'},
  build:{target:'es2022',write:false,copyPublicDir:false,cssCodeSplit:false,assetsInlineLimit:20000000,
    rollupOptions:{input:'src/preview/terrain-main.ts',output:{format:'iife',inlineDynamicImports:true}}}
})
const js=output.find(o=>o.type==='chunk')?.code
const css=output.find(o=>o.fileName.endsWith('.css'))?.source
if(!js||!css||output.length!==2)throw Error('Unexpected external dependencies')
const html=readFileSync('preview/terrain.html','utf8')
  .replace('</head>',()=>'<style>'+css+'</style></head>')
  .replace('type="application/json">[]',()=> 'type="application/json">'+presets)
  .replace(/<script type="module"[^>]*><\/script>/,()=>'<script>'+js.replace(/<\/script/gi,'<\\/script')+'</script>')
mkdirSync('offline-preview',{recursive:true})
writeFileSync('offline-preview/Greencamp-3D.html',html)
