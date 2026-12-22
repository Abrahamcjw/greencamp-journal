import {installStock,holdings,browseStock,saveStock} from './stock.js'
import init from 'sql.js'
import wasm from 'sql.js/dist/sql-wasm.wasm?url&inline'
import {get,set,del,clear} from 'idb-keyval'
import {handle} from '../server/index.ts'

const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('')
const token=random(),csrf=random()
let db
export let temporary=false
const sessionMedia=new Map()
function sample(){
  const encoded=document.getElementById('demo-db')?.textContent
  if(encoded)return Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))
  return fetch('/sample.sqlite').then(async response=>new Uint8Array(await response.arrayBuffer()))
}
function open(SQL,bytes){
  const database=new SQL.Database(bytes)
  try{
    database.exec('SELECT id FROM trails LIMIT 1')
    if(!database.exec("SELECT 1 FROM sqlite_master WHERE name='preview_stock'").length)installStock(database)
    return database
  }catch(e){database.close();throw e}
}
async function initialize(){
  const SQL=await init({wasmBinary:Uint8Array.from(atob(wasm.split(',')[1]),c=>c.charCodeAt(0))})
    .catch(async()=> (await import('sql.js/dist/sql-asm.js')).default())
  let timer
  try{
    if(new URLSearchParams(location.search).has('temporary'))throw Error('临时试用')
    const saved=await Promise.race([get('db'),new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(Error('读取本机数据超时')),4000)
    })])
    db=open(SQL,saved??await sample())
  }catch(e){
    console.warn('完整试用版使用临时数据',e)
    temporary=true
    db=open(SQL,await sample())
  }finally{clearTimeout(timer)}
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),x=>x.toString(16).padStart(2,'0')).join('')
  db.run('PRAGMA foreign_keys=ON; DELETE FROM auth_sessions;')
  db.run('INSERT INTO auth_sessions(token_hash,csrf_token,expires_at) VALUES(?,?,?)',[hash,csrf,Date.now()+864000000])
}
function prepare(sql,args=[]){
  function rows(){
    const stmt=db.prepare(sql)
    try{
      stmt.bind(args)
      const results=[]
      while(stmt.step())results.push(stmt.getAsObject())
      return {results,meta:{changes:db.getRowsModified()},success:true}
    }catch(e){console.error(e);throw e}finally{stmt.free()}
  }
  return {bind:(...values)=>prepare(sql,values),first:()=>rows().results[0]??null,all:rows,run:rows}
}
const DB={
  prepare,withSession:()=>DB,
  async batch(statements){
    db.run('BEGIN')
    try{
      const results=statements.map(s=>s.run())
      db.run('COMMIT')
      return results
    }catch(e){db.run('ROLLBACK');throw e}
  }
}
const MEDIA={
  async put(key,bytes,options){
    const blob=new Blob([bytes],{type:options.httpMetadata.contentType})
    if(temporary)sessionMedia.set(key,blob)
    else await set(key,blob)
  },
  delete:key=>temporary?sessionMedia.delete(key):del(key),
  async get(key){
    const file=key.startsWith('photos/')?await (await fetch('/'+key)).blob():temporary?sessionMedia.get(key):await get(key)
    return file?{body:file.stream(),httpMetadata:{contentType:file.type}}:null
  }
}
let queue=initialize()
export function localRequest(path,options){
  const run=queue.then(async()=>{
    if(!db)throw Error('示例库未加载')
    const headers=new Headers(options.headers)
    headers.set('Cookie','gcj_session='+token)
    const req=new Request(new URL(path,location.origin),{...options,headers})
    // Preserve the local session and the multipart boundary. No request leaves this browser.
    if(req.headers.has('Content-Type'))headers.set('Content-Type',req.headers.get('Content-Type'))
    Object.defineProperty(req,'headers',{value:headers})
    let res
    if(path==='/preview/routes' && req.method==='POST'){
      const r=await req.json()
      db.run("INSERT INTO trails(id,name,location,url,track,profile,distance_km,ascent_m,updated_at,sort_order) VALUES(?,?,?,'',?,?,?,?,?,-1)",
        [r.id,r.name,r.area,JSON.stringify(r.track),JSON.stringify({samples:r.track.map((_,i)=>[r.elevations?.[i]??null,null,r.speed?.[i]??null,r.heart?.[i]??null])}),r.distance||null,r.ascent,new Date().toISOString()])
      res=Response.json({id:r.id})
    }else if(path==='/preview/area'&&req.method==='POST'){
      const {from,to}=await req.json()
      db.run('UPDATE trails SET location=? WHERE location=?',[to,from])
      res=Response.json({ok:true})
    }else if(path.startsWith('/equipment/dex?')&&new URL(req.url).searchParams.has('stock')){
      res=browseStock(req,prepare)
    }else if(path.startsWith('/preview/stock?')){
      res=Response.json(holdings(prepare,new URL(req.url).searchParams.get('id')))
    }else if(path==='/preview/stock'&&req.method==='POST'){
      res=await saveStock(req,DB)
    }else if(path==='/preview/lists'){
      res=Response.json(prepare(`SELECT t.id,t.name,c.equipment_id product FROM techniques t
        LEFT JOIN rig_components c ON c.technique_id=t.id WHERE t.removed_at IS NULL ORDER BY t.name,c.position`).all().results)
    }else if(path==='/preview/gear'){
      const {results}=prepare('SELECT id,title,model,owner_id FROM equipment WHERE removed_at IS NULL ORDER BY title').all()
      res=Response.json(results.map(g=>({...g,stock:holdings(prepare,g.id)})))
    }else res=await handle(req,{DB,MEDIA})
    if(req.method==='GET'&&path.split('?')[0]==='/trails'&&res.ok){
      const data=await res.json()
      for(const t of data.items){
        const profile=prepare('SELECT profile FROM trails WHERE id=?',[t.id]).first()?.profile
        if(!profile)continue
        const samples=JSON.parse(profile).samples
        if(t.elevations?.some(v=>!Number.isFinite(v)))t.elevations=null
        t.speed=samples.map(p=>Number.isFinite(p[2])?p[2]*3.6:null)
        t.heart=samples.map(p=>p[3]??null)
      }
      res=Response.json(data)
    }
    if(!temporary&&req.method!=='GET'&&res.ok){
      const bytes=db.export()
      db.run('PRAGMA foreign_keys=ON')
      await set('db',bytes)
    }
    if(!res.ok)console.warn(req.method,path,res.status,await res.clone().text())
    return res
  })
  queue=run.catch(console.error)
  return run
}
export async function reset(){
  await queue
  if(temporary){location.reload();return}
  await clear()
  localStorage.removeItem('camp-outings')
  location.assign('/?reset='+Date.now())
}
