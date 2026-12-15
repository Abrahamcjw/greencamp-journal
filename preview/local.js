import {installStock,holdings,browseStock,saveStock} from './stock.js'
import init from 'sql.js'
import wasm from 'sql.js/dist/sql-wasm.wasm?url'
import {get,set,del,clear} from 'idb-keyval'
import {handle} from '../server/index.ts'

const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('')
const token=random(),csrf=random()
let db
async function initialize(){
  const [SQL,bytes]=await Promise.all([init({locateFile:()=>wasm}),get('db').then(async saved=>saved??new Uint8Array(await (await fetch('/sample.sqlite')).arrayBuffer()))])
  db=new SQL.Database(bytes)
  if(!db.exec("SELECT 1 FROM sqlite_master WHERE name='preview_stock'").length)installStock(db)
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
  put:(key,bytes,options)=>set(key,new Blob([bytes],{type:options.httpMetadata.contentType})),
  delete:del,
  async get(key){
    const file=key.startsWith('photos/')?await (await fetch('/'+key)).blob():await get(key)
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
        [r.id,r.name,r.area,JSON.stringify(r.track),r.elevations?JSON.stringify({samples:r.elevations.map(h=>[h])}):null,r.distance||null,r.ascent,new Date().toISOString()])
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
    }else if(path==='/preview/gear'){
      const {results}=prepare('SELECT id,title,model,owner_id FROM equipment WHERE removed_at IS NULL ORDER BY title').all()
      res=Response.json(results.map(g=>({...g,stock:holdings(prepare,g.id)})))
    }else res=await handle(req,{DB,MEDIA})
    if(req.method!=='GET'&&res.ok){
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
  await clear()
  localStorage.removeItem('camp-outings')
  location.assign('/?reset='+Date.now())
}
