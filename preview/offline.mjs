import {readdirSync,writeFileSync,readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
const root='dist-preview'
const files=readdirSync(root,{recursive:true,withFileTypes:true}).filter(x=>x.isFile()).map(x=>(x.parentPath+'/'+x.name).replaceAll('\\','/').replace(/^dist-preview\//,'/')).filter(x=>x!='/sw.js')
const hash=createHash('sha256')
for(const path of files)hash.update(path).update(readFileSync('dist-preview'+path))
writeFileSync(root+'/sw.js',`
const version='camp-preview-${hash.digest('hex').slice(0,16)}'
const paths=${JSON.stringify(files)}
self.addEventListener('install',event=>event.waitUntil(caches.open(version).then(cache=>cache.addAll(paths))))
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith('camp-preview-')&&key!==version)await caches.delete(key)
  await self.clients.claim()
})()))
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url)
  if(event.request.method!=='GET'||url.origin!==location.origin)return
  const path=url.pathname==='/'?'/index.html':url.pathname
  if(event.request.mode==='navigate'&&paths.includes(path)){
    event.respondWith(fetch(event.request).catch(()=>caches.open(version).then(cache=>cache.match(path))))
    return
  }
  if(paths.includes(path))event.respondWith(caches.open(version).then(async cache=>await cache.match(path)||fetch(event.request)))
})
`)

