import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setup } from './support.mjs'

async function fixture(t){
  const f=setup(t),objects=new Map()
  f.env.MEDIA={async put(key,data,options){objects.set(key,{data,type:options.httpMetadata.contentType})},async get(key){const o=objects.get(key);return o?{body:new Blob([o.data]).stream(),httpMetadata:{contentType:o.type}}:null},async delete(key){objects.delete(key)}}
  const login=await f.login(),auth={Cookie:login.headers.get('Set-Cookie').split(';')[0],'X-CSRF-Token':(await login.json()).csrf_token}
  const write=(path,method,data,key=crypto.randomUUID(),headers=auth)=>f.call(path,{method,headers:{...headers,'Content-Type':'application/json','X-Idempotency-Key':key},body:data===undefined?undefined:JSON.stringify(data)})
  const send=async(path,method,data,key,status=200)=>{const r=await write(path,method,data,key),body=await r.json();assert.equal(r.status,status,JSON.stringify(body));return body}
  const get=async(path,status=200)=>{const r=await f.call(path,{headers:auth}),body=await r.json();assert.equal(r.status,status,JSON.stringify(body));return body}
  const make=async(data={},key)=> (await send('/equipment','POST',{title:'rod',equipment_type:'rod',...data},key,201)).id
  const media=async()=>{const key=crypto.randomUUID(),form=new FormData();form.set('file',new File([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lZkAAAAASUVORK5CYII=','base64')],'one.png',{type:'image/png'}));const r=await f.call('/media',{method:'POST',headers:{...auth,'X-Idempotency-Key':key},body:form});assert.equal(r.status,201);return (await r.json()).id}
  const scalar=(sql,...args)=>Object.values(f.db.prepare(sql).get(...args)??{})[0]
  return {...f,objects,auth,write,send,get,make,media,scalar}
}
const pathOf=id=>'/loadouts/'+id
const create=(f,items,title='combo',key)=>f.send('/loadouts','POST',{title,items},key,201)
const next=(f,id,items,title='updated',key)=>f.send(pathOf(id)+'/versions','POST',{title,items},key,201)
const detail=(f,id)=>f.get(pathOf(id))
const version=(d,n)=>d.versions.find(v=>v.version_number===n)
async function records(f){
  const m=await f.send('/markers','POST',{name:'spot',kind:'fish',color:'#123456',lat:31,lon:120},undefined,201)
  const catchId=crypto.randomUUID()
  f.db.prepare("INSERT INTO catches(id,group_id,name) VALUES(?,?,'bass')").run(catchId,m.group_id)
  return {trip:m.group_id,catchId}
}
test('five slots, title, null slots, wrong type, deleted equipment and invalid identifiers',async t=>{
  const f=await fixture(t),items={}
  for(const slot of ['rod','reel','main_line','leader','lure'])items[slot]=await f.make({title:slot,equipment_type:slot})
  const accessory=await f.make({equipment_type:'accessory'}),removed=await f.make()
  await f.send('/equipment/'+removed,'DELETE')
  for(const bad of [{},{rod:null},{rod:items.reel},{rod:removed},{accessory},{rod:items.rod,reel:items.rod},{rod:[items.rod]},{all:items.rod},[],null])assert.equal((await f.write('/loadouts','POST',{title:'x',items:bad})).status,400,JSON.stringify(bad))
  assert.equal((await f.write('/loadouts','POST',{title:'x',items:{rod:'missing'}})).status,404)
  for(const title of [' ','x'.repeat(161)])assert.equal((await f.write('/loadouts','POST',{title,items})).status,400)
  assert.deepEqual(await f.get('/loadouts/dex'),{items:[],total:0,has_more:false,next_offset:0})
  const a=await create(f,items,'  five  '),d=await detail(f,a.id)
  assert.equal(d.title,'five');assert.equal(d.versions[0].id,a.version_id)
  assert.deepEqual(d.versions[0].items.map(i=>i.slot),Object.keys(items))
  const b=await create(f,{rod:items.rod,reel:null},'one')
  assert.equal((await detail(f,b.id)).versions[0].items.length,1)
  assert.equal((await f.get('/loadouts/dex')).items.length,2)
  await f.get('/loadouts/missing',404)
})
test('new versions freeze equipment, title, notes and photo identities and preserve v1',async t=>{
  const f=await fixture(t),a=await f.media(),b=await f.media(),c=await f.media()
  const rod=await f.make({title:'old',brand:'A',parameters:{length_m:2.1},price_minor:123,notes:'old note',media:[{media_id:a,role:'main',caption:'front'},{media_id:b,role:'detail',caption:'tip'}]})
  const key=crypto.randomUUID(),body={title:'v1',notes:'first',items:{rod}},l=await f.send('/loadouts','POST',body,key,201)
  assert.deepEqual(await f.send('/loadouts','POST',body,key,201),l)
  assert.equal((await f.write('/loadouts','POST',{...body,title:'other'},key)).status,409)
  const first=version(await detail(f,l.id),1),snap=first.items[0].snapshot
  assert.equal(snap.title,'old');assert.deepEqual(snap.parameters,{length_m:2.1});assert.equal(snap.price_minor,123);assert.equal(snap.notes,'old note')
  assert.deepEqual(snap.media.map(p=>[p.media_id,p.role,p.caption,p.position]),[[a,'main','front',0],[b,'detail','tip',1]])
  assert.equal(f.scalar('SELECT json_type(snapshot,\'$.media\') FROM loadout_version_items WHERE version_id=?',l.version_id),null)
  await f.send('/equipment/'+rod,'PATCH',{title:'new',parameters:{length_m:2.5},media:[{media_id:c,role:'main'}]})
  await f.send('/equipment/'+rod+'/events','POST',{event_type:'maintenance',occurred_at:'2026-12-06'},undefined,201)
  const editKey=crypto.randomUUID(),v2=await next(f,l.id,{rod},'v2',editKey)
  assert.deepEqual(await next(f,l.id,{rod},'v2',editKey),v2)
  const d=await detail(f,l.id);assert.deepEqual(d.versions.map(v=>v.version_number),[2,1]);assert.deepEqual(version(d,1),first)
  assert.equal(d.title,'v2');assert.equal(version(d,2).items[0].snapshot.status,'maintenance');assert.deepEqual(version(d,2).items[0].snapshot.media.map(p=>p.media_id),[c])
  const dex=(await f.get('/loadouts/dex')).items[0];assert.equal(dex.version_count,2);assert.deepEqual(dex.current_version,version(d,2))
  assert.equal(f.objects.size,3);assert.equal(f.scalar('SELECT count(*) FROM media'),3)
  await f.send('/equipment/'+rod,'DELETE');assert.equal(f.objects.size,3)
  assert.deepEqual(version(await detail(f,l.id),1),first)
  assert.equal((await f.write(pathOf(l.id)+'/versions','POST',{title:'v3',items:{rod}})).status,400)
  await f.send(pathOf(l.id),'DELETE');assert.equal(f.objects.size,0)
  for(const table of ['loadouts','loadout_versions','loadout_version_items','media_links','media','media_cleanup'])assert.equal(f.scalar('SELECT count(*) FROM '+table),0)
  assert.equal(f.scalar('SELECT count(*) FROM equipment'),1)
})
test('deleting unreferenced loadout preserves current equipment, group and thumbnail media references',async t=>{
  const f=await fixture(t),a=await f.media(),b=await f.media(),c=await f.media(),rod=await f.make({media:[{media_id:a},{media_id:b},{media_id:c}]})
  const l=await create(f,{rod}),r=await records(f)
  await f.send('/trips/'+r.trip+'/media','POST',{media_ids:[b]},undefined,201)
  f.db.prepare('UPDATE markers SET thumbnail_media_id=? WHERE group_id=?').run(c,r.trip)
  await f.send('/equipment/'+rod,'PATCH',{media:[{media_id:a}]})
  const key=crypto.randomUUID();assert.deepEqual(await f.send(pathOf(l.id),'DELETE',undefined,key),{id:l.id});assert.deepEqual(await f.send(pathOf(l.id),'DELETE',undefined,key),{id:l.id})
  assert.equal(f.objects.size,3);assert.equal(f.scalar('SELECT count(*) FROM media'),3)
  assert.equal(f.scalar('SELECT count(*) FROM loadout_version_items'),0)
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(),[])
})
test('trip uses current version; historical catch association stays fixed and prevents deletion',async t=>{
  const f=await fixture(t),rod=await f.make(),l=await create(f,{rod}),r=await records(f),trip=pathOf(l.id)+'/trips/'+r.trip,cat=pathOf(l.id)+'/catches/'+r.catchId,key=crypto.randomUUID()
  assert.deepEqual(await f.send(trip,'PUT',undefined,key),{tripId:r.trip})
  const v2=await next(f,l.id,{rod})
  assert.equal((await f.write(cat,'PUT',{})).status,409)
  f.db.prepare('UPDATE catches SET loadout_version_id=? WHERE id=?').run(v2.version_id,r.catchId)
  await f.send(trip,'PUT',undefined,key)
  assert.equal(f.scalar('SELECT loadout_version_id FROM groups WHERE id=?',r.trip),l.version_id)
  assert.equal(f.scalar('SELECT loadout_version_id FROM catches WHERE id=?',r.catchId),v2.version_id)
  const d=await detail(f,l.id);assert.equal(d.linked.trips[0].version_number,1);assert.equal(d.linked.catches[0].version_number,2)
  assert.equal((await f.write(pathOf(l.id),'DELETE')).status,409)
  assert.equal((await f.write(trip,'PUT',{version_id:l.version_id})).status,400)
  assert.equal((await f.write(pathOf(l.id)+'/trips/missing','PUT')).status,404)
  assert.equal((await f.write('/loadouts/missing/catches/'+r.catchId,'PUT')).status,404)
  const other=await create(f,{rod},'other')
  await f.send(pathOf(other.id)+'/trips/'+r.trip,'PUT');assert.equal((await f.write(pathOf(l.id),'DELETE')).status,409)
  assert.equal((await f.write(pathOf(other.id)+'/catches/'+r.catchId,'PUT')).status,409)
  assert.equal((await f.write(pathOf(l.id),'DELETE')).status,409)
  assert.equal(f.scalar('SELECT loadout_version_id FROM groups WHERE id=?',r.trip),other.version_id)
  assert.equal(f.scalar('SELECT loadout_version_id FROM catches WHERE id=?',r.catchId),v2.version_id)
  await f.send('/catches/'+r.catchId,'DELETE')
  await f.send(pathOf(l.id),'DELETE')
  assert.equal((await detail(f,other.id)).linked.trips.length,1)
})
test('version creation and association roll back with receipt on a forced SQL failure',async t=>{
  const f=await fixture(t),a=await f.media(),rod=await f.make({media:[{media_id:a}]}),key=crypto.randomUUID()
  f.db.exec("CREATE TRIGGER fail_version_photo BEFORE INSERT ON media_links WHEN NEW.version_id IS NOT NULL BEGIN SELECT RAISE(ABORT,'test failure'); END")
  assert.equal((await f.write('/loadouts','POST',{title:'fail',items:{rod}},key)).status,500)
  assert.equal(f.scalar('SELECT count(*) FROM loadouts'),0);assert.equal(f.scalar('SELECT count(*) FROM loadout_versions'),0);assert.equal(f.scalar('SELECT count(*) FROM request_receipts WHERE request_key=?',key),0)
  f.db.exec('DROP TRIGGER fail_version_photo');const l=await create(f,{rod},'original',key)
  f.db.exec("CREATE TRIGGER fail_version_item BEFORE INSERT ON loadout_version_items BEGIN SELECT RAISE(ABORT,'test failure'); END")
  const editKey=crypto.randomUUID();assert.equal((await f.write(pathOf(l.id)+'/versions','POST',{title:'bad',items:{rod}},editKey)).status,500)
  assert.equal((await detail(f,l.id)).title,'original');assert.equal(f.scalar('SELECT count(*) FROM loadout_versions'),1);assert.equal(f.scalar('SELECT count(*) FROM request_receipts WHERE request_key=?',editKey),0)
  f.db.exec('DROP TRIGGER fail_version_item');await next(f,l.id,{rod},'bad',editKey)
  const r=await records(f),linkKey=crypto.randomUUID(),p=pathOf(l.id)+'/trips/'+r.trip
  f.db.exec("CREATE TRIGGER fail_link BEFORE UPDATE OF loadout_version_id ON groups BEGIN SELECT RAISE(ABORT,'test failure'); END")
  assert.equal((await f.write(p,'PUT',undefined,linkKey)).status,500);assert.equal(f.scalar('SELECT loadout_version_id FROM groups WHERE id=?',r.trip),null);assert.equal(f.scalar('SELECT count(*) FROM request_receipts WHERE request_key=?',linkKey),0)
  f.db.exec('DROP TRIGGER fail_link');await f.send(p,'PUT',undefined,linkKey)
})
test('delete rollback preserves versions and files, cleanup failure can retry with original request key',async t=>{
  const f=await fixture(t),a=await f.media(),rod=await f.make({media:[{media_id:a}]}),l=await create(f,{rod}),key=crypto.randomUUID()
  await f.send('/equipment/'+rod,'DELETE')
  f.db.exec("CREATE TRIGGER fail_delete BEFORE DELETE ON loadout_versions BEGIN SELECT RAISE(ABORT,'test failure'); END")
  assert.equal((await f.write(pathOf(l.id),'DELETE',undefined,key)).status,500);assert.equal(f.scalar('SELECT count(*) FROM loadout_versions'),1);assert.equal(f.objects.size,1);assert.equal(f.scalar('SELECT count(*) FROM request_receipts WHERE request_key=?',key),0)
  f.db.exec('DROP TRIGGER fail_delete');const remove=f.env.MEDIA.delete;f.env.MEDIA.delete=async()=>{throw Error('offline')}
  assert.equal((await f.write(pathOf(l.id),'DELETE',undefined,key)).status,503);assert.equal(f.scalar('SELECT count(*) FROM loadouts'),0);assert.equal(f.scalar('SELECT count(*) FROM media_cleanup'),1)
  f.env.MEDIA.delete=remove;await f.send(pathOf(l.id),'DELETE',undefined,key);assert.equal(f.objects.size,0);assert.equal(f.scalar('SELECT count(*) FROM media_cleanup'),0)
})
test('concurrent version edits reject stale version and snapshot copies current equipment at commit',async t=>{
  const f=await fixture(t),rod=await f.make(),l=await create(f,{rod}),p=pathOf(l.id)+'/versions',body={title:'next',items:{rod}}
  const batch=f.adapter.batch.bind(f.adapter);let arrived=0,release
  const ready=new Promise(resolve=>{release=resolve})
  f.adapter.batch=async stmts=>{if(++arrived===2)release();await ready;return batch(stmts)}
  const results=await Promise.all([f.write(p,'POST',body),f.write(p,'POST',body)])
  assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);assert.deepEqual((await detail(f,l.id)).versions.map(v=>v.version_number),[2,1])
  let once=true
  f.adapter.batch=async stmts=>{if(once){once=false;f.db.prepare('UPDATE equipment SET title=? WHERE id=?').run('changed at commit',rod)}return batch(stmts)}
  await next(f,l.id,{rod});assert.equal((await detail(f,l.id)).versions[0].items[0].snapshot.title,'changed at commit')
  once=true;f.adapter.batch=async stmts=>{if(once){once=false;f.db.prepare('UPDATE equipment SET removed_at=? WHERE id=?').run('2026-12-06',rod)}return batch(stmts)}
  assert.equal((await f.write(p,'POST',body)).status,409);assert.equal((await detail(f,l.id)).versions.length,3)
})
test('seven endpoints require login and all writes require CSRF and request key',async t=>{
  const f=await fixture(t),writes=[['/loadouts','POST',{}],['/loadouts/a/versions','POST',{}],['/loadouts/a','DELETE'],['/loadouts/a/trips/b','PUT'],['/loadouts/a/catches/b','PUT']]
  for(const p of ['/loadouts/dex','/loadouts/a'])assert.equal((await f.call(p)).status,401)
  for(const [p,m,b] of writes){assert.equal((await f.write(p,m,b,undefined,{})).status,401);assert.equal((await f.write(p,m,b,undefined,{Cookie:f.auth.Cookie})).status,403);assert.equal((await f.write(p,m,b,'bad')).status,400)}
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(),[])
})
