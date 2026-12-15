import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setup } from './support.mjs'

async function fixture(t) {
  const f=setup(t), objects=new Map()
  f.env.MEDIA={
    async put(key,data,options){objects.set(key,{data,type:options.httpMetadata.contentType})},
    async get(key){const item=objects.get(key);return item?{body:new Blob([item.data]).stream(),httpMetadata:{contentType:item.type}}:null},
    async delete(key){objects.delete(key)}
  }
  const login=await f.login();assert.equal(login.status,200)
  const auth={Cookie:login.headers.get('Set-Cookie').split(';')[0],'X-CSRF-Token':(await login.json()).csrf_token}
  const write=(path,method,data,key=crypto.randomUUID(),headers=auth)=>f.call(path,{method,headers:{...headers,'Content-Type':'application/json','X-Idempotency-Key':key},body:data===undefined?undefined:JSON.stringify(data)})
  const send=async(path,method,data,key,status=200)=>{const r=await write(path,method,data,key),body=await r.json();assert.equal(r.status,status,JSON.stringify(body));return body}
  const get=async(path,status=200)=>{const r=await f.call(path,{headers:auth}),body=await r.json();assert.equal(r.status,status,JSON.stringify(body));return body}
  const marker=(data={})=>send('/markers','POST',{name:'spot',kind:'fish',color:'#7960b7',lat:31.57,lon:120.3,...data},undefined,201)
  const a=await marker(),b=await marker()
  f.db.exec("INSERT INTO equipment(id,title,equipment_type) VALUES('e1','rod','rod'),('e2','reel','reel'),('e3','lure','lure')")
  const media=async()=>{const key=crypto.randomUUID(),form=new FormData();form.set('file',new File([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lZkAAAAASUVORK5CYII=','base64')],'one.png',{type:'image/png'}));form.set('lat','31.57');form.set('lon','120.3');const r=await f.call('/media',{method:'POST',headers:{...auth,'X-Idempotency-Key':key},body:form});assert.equal(r.status,201);return (await r.json()).id}
  const scalar=(sql,...args)=>Object.values(f.db.prepare(sql).get(...args)??{})[0]
  const trip='/trips/'+a.group_id, catches=trip+'/catches'
  const owner=await send('/equipment/owners','POST',{name:'钓手'},undefined,201)
  const defaults={owner_id:owner.id,preset_species_id:'channa-argus'}
  const create=async(data,key)=>{
    const saved=await send(catches,'POST',{...defaults,...data},key,201)
    return get('/catches/'+saved.id)
  }
  const patch=async(row,data,key)=>{
    await send('/catches/'+row.id,'PATCH',{preset_species_id:'channa-argus',...data},key)
    return get('/catches/'+row.id)
  }
  return {...f,a,b,trip,catches,defaults,auth,objects,write,send,get,marker,media,scalar,create,patch}
}
test('trip list and detail, notes only, photo metadata and historical empty group',async t=>{
  const f=await fixture(t),media=await f.media(),key=crypto.randomUUID()
  await f.send(f.trip+'/media','POST',{media_ids:[media],marker_id:f.a.marker_id},undefined,201)
  const result=await f.send(f.trip,'PATCH',{notes:'记录'},key)
  assert.deepEqual(await f.send(f.trip,'PATCH',{notes:'记录'},key),result)
  assert.equal((await f.write(f.trip,'PATCH',{notes:'other'},key)).status,409)
  assert.equal((await f.write(f.trip,'PATCH',{location_snapshots:[]})).status,400)
  await f.send('/markers/'+f.a.marker_id,'DELETE')
  const detail=await f.get(f.trip)
  assert.equal(detail.group.notes,'记录');assert.equal(detail.group.location_snapshots[0].id,f.a.marker_id)
  assert.equal(detail.media[0].media_id,media);assert.equal(detail.media[0].lat,31.57)
  assert.deepEqual(detail.catches,[]);assert.deepEqual(detail.equipment,[]);assert.deepEqual(detail.techniques,[])
  assert.equal((await f.get('/trips')).items.length,2)
  await f.get('/trips/missing',404)
})
test('species and techniques reuse trimmed same-name catalog records, including concurrent creates',async t=>{
  const f=await fixture(t)
  for(const path of ['/species','/techniques']){
    assert.deepEqual(await f.get(path),{items:[],total:0,has_more:false,next_offset:0})
    const key=crypto.randomUUID(),a=await f.send(path,'POST',{name:'  bass  '},key,201)
    assert.deepEqual(await f.send(path,'POST',{name:'  bass  '},key,201),a)
    assert.deepEqual(await f.send(path,'POST',{name:'bass'}),a)
    assert.equal((await f.write(path,'POST',{name:'   '})).status,400)
    const rs=await Promise.all([f.write(path,'POST',{name:'other'}),f.write(path,'POST',{name:'other'})])
    assert.deepEqual(rs.map(r=>r.status).sort(),[200,201]);assert.deepEqual(await rs[0].json(),await rs[1].json())
    assert.equal((await f.get(path)).items.length,2)
  }
})
test('legacy catches stay readable; trip entry requires images, a role and an explicit preset',async t=>{
  const f=await fixture(t),media=await f.media(),species=await f.send('/species','POST',{name:'bass'},undefined,201)
  f.db.prepare("INSERT INTO catches(id,group_id,name,species_id) VALUES('old',?,'bass',?)").run(f.a.group_id,species.id)
  f.db.prepare("INSERT INTO catches(id,group_id,name) VALUES('empty',?,'')").run(f.a.group_id)
  f.db.prepare("INSERT INTO media_links(id,media_id,catch_id,position) VALUES('old-photo',?,'empty',0)").run(media)
  assert.equal((await f.get('/catches/old')).species_id,species.id)
  assert.equal((await f.get('/catches/empty')).name,'未命名渔获')
  const good={...f.defaults,media_ids:[media]}
  const row=await f.create({media_ids:[media],length_cm:0,weight_g:2})
  assert.equal(row.length_cm,0)
  assert.equal(row.name,'乌鳢')
  assert.deepEqual(row.media_ids,[media])
  for(const data of [{name:'bass'},{media_ids:[media]},{...good,owner_id:null},{...good,media_ids:[]},{...good,length_cm:-1},{...good,weight_g:'1'},{...good,media_ids:[media,media]},{...good,spot_snapshot:{}},{...good,species_id:species.id}]) {
    assert.equal((await f.write(f.catches,'POST',data)).status,400)
  }
  assert.equal((await f.write(f.catches,'POST',{...good,media_ids:['missing']})).status,404)
  assert.equal((await f.get(f.trip)).catches.length,3)
})
test('catch historical spot survives marker move, kind change and deletion; explicit clear and new spot',async t=>{
  const f=await fixture(t),a=await f.create({marker_id:f.a.marker_id,length_cm:10,media_ids:[await f.media()]})
  const snapshot=a.spot_snapshot
  assert.equal(snapshot.group_id,f.a.group_id)
  assert.equal((await f.write(f.catches,'POST',{...f.defaults,media_ids:a.media_ids,marker_id:f.b.marker_id})).status,400)
  await f.send('/markers/'+f.a.marker_id,'PATCH',{name:'new',kind:'parking',group_id:f.b.group_id})
  await f.send('/markers/'+f.a.marker_id,'DELETE')
  const b=await f.patch(a,{note:'updated',length_cm:null,marker_id:f.a.marker_id})
  assert.deepEqual(b.spot_snapshot,snapshot);assert.equal(b.length_cm,null)
  assert.deepEqual((await f.get(f.trip)).catches[0].spot_snapshot,snapshot)
  const c=await f.patch(a,{marker_id:null})
  assert.equal(c.spot_id,null);assert.equal(c.spot_snapshot,null)
  assert.equal((await f.write('/catches/'+a.id,'PATCH',{marker_id:f.a.marker_id})).status,400)
  const fresh=await f.marker({group_id:f.a.group_id})
  assert.equal((await f.patch(a,{marker_id:fresh.marker_id})).spot_snapshot.id,fresh.marker_id)
})
test('catch replacement retains shared files and stable links, final photo is required even with a species',async t=>{
  const f=await fixture(t),a=await f.media(),b=await f.media(),c=await f.media()
  await f.send(f.trip+'/media','POST',{media_ids:[a]},undefined,201)
  const row=await f.create({media_ids:[a,b]})
  const old=f.scalar('SELECT id FROM media_links WHERE catch_id=? AND media_id=?',row.id,b)
  const next=await f.patch(row,{media_ids:[c,b]})
  assert.deepEqual(next.media_ids,[c,b])
  assert.equal(f.scalar('SELECT id FROM media_links WHERE catch_id=? AND media_id=?',row.id,b),old)
  assert.equal(f.objects.size,3)
  assert.equal((await f.write('/catches/'+row.id,'PATCH',{media_ids:[]})).status,400)
  assert.equal(f.scalar('SELECT count(*) FROM media_links WHERE catch_id=?',row.id),2)
  assert.equal((await f.write('/catches/'+row.id,'PATCH',{preset_species_id:'channa-argus',media_ids:[]})).status,400)
  await f.send('/catches/'+row.id,'DELETE')
  assert.equal(f.objects.size,1);assert.equal(f.scalar('SELECT id FROM media WHERE id=?',a),a)
  assert.deepEqual((await f.get(f.trip)).catches,[])
})
test('catch and receipt roll back on image insert failure; retry and delete cleanup recover',async t=>{
  const f=await fixture(t),media=await f.media(),key=crypto.randomUUID()
  f.db.exec("CREATE TRIGGER fail_catch_photo BEFORE INSERT ON media_links WHEN NEW.catch_id IS NOT NULL BEGIN SELECT RAISE(ABORT,'test failure'); END")
  assert.equal((await f.write(f.catches,'POST',{...f.defaults,media_ids:[media]},key)).status,500)
  assert.equal(f.scalar('SELECT count(*) FROM catches'),0)
  assert.equal(f.scalar('SELECT count(*) FROM request_receipts WHERE request_key=?',key),0)
  assert.equal(f.objects.size,1)
  f.db.exec('DROP TRIGGER fail_catch_photo')
  const row=await f.create({media_ids:[media]},key)
  assert.deepEqual(await f.create({media_ids:[media]},key),row)
  const delKey=crypto.randomUUID(),del=f.env.MEDIA.delete
  f.env.MEDIA.delete=async()=>{throw Error('offline')}
  assert.equal((await f.write('/catches/'+row.id,'DELETE',undefined,delKey)).status,503)
  assert.equal(f.scalar('SELECT count(*) FROM catches'),0)
  assert.equal(f.scalar('SELECT count(*) FROM media_cleanup WHERE media_id=?',media),1)
  f.env.MEDIA.delete=del
  await f.send('/catches/'+row.id,'DELETE',undefined,delKey)
  assert.equal(f.objects.size,0)
  assert.equal(f.scalar('SELECT count(*) FROM media_cleanup WHERE media_id=?',media),0)
})
test('equipment selection preserves edited data and soft-deleted historical links, explicit removal only',async t=>{
  const f=await fixture(t),path=f.trip+'/equipment',key=crypto.randomUUID()
  const first=await f.send(path,'PUT',{equipment_ids:['e1','e2']},key)
  assert.deepEqual(await f.send(path,'PUT',{equipment_ids:['e1','e2']},key),first)
  const a=first.items.find(x=>x.equipment_id==='e1'),b=first.items.find(x=>x.equipment_id==='e2')
  const media=await f.media()
  await f.send(path+'/'+a.id,'PATCH',{name:'my rod',note:'used',photo_media_id:media})
  f.db.exec("UPDATE equipment SET removed_at='2026-12-06' WHERE id IN ('e1','e3')")
  const next=await f.send(path,'PUT',{equipment_ids:['e2']})
  assert.equal(next.items.length,2);assert.equal(next.items.find(x=>x.id===a.id).name,'my rod')
  assert.equal(f.scalar("SELECT title FROM equipment WHERE id='e1'"),'rod')
  assert.equal((await f.write(path,'PUT',{equipment_ids:['e3']})).status,400)
  assert.equal((await f.write(path,'PUT',{equipment_ids:['e2','e2']})).status,400)
  assert.equal((await f.write(path,'PUT',{equipment_ids:['missing']})).status,404)
  assert.equal((await f.write('/trips/'+f.b.group_id+'/equipment/'+a.id,'DELETE')).status,404)
  await f.send(path+'/'+a.id,'DELETE')
  assert.equal(f.objects.size,0);assert.equal(f.scalar('SELECT count(*) FROM equipment'),3)
  assert.equal((await f.get(f.trip)).equipment[0].id,b.id)
})
test('technique selection and edit preserve source, single photo replacement and explicit removal',async t=>{
  const f=await fixture(t),x=await f.send('/techniques','POST',{name:'retrieve'},undefined,201),y=await f.send('/techniques','POST',{name:'jig'},undefined,201),path=f.trip+'/techniques'
  const first=await f.send(path,'PUT',{technique_ids:[x.id,y.id]})
  const row=first.items.find(r=>r.technique_id===x.id)
  const a=await f.media(),b=await f.media()
  await f.send(path+'/'+row.id,'PATCH',{name:'slow',note:'note',photo_media_id:a})
  const link=f.scalar('SELECT id FROM media_links WHERE group_technique_id=?',row.id)
  await f.send(path+'/'+row.id,'PATCH',{photo_media_id:a})
  assert.equal(f.scalar('SELECT id FROM media_links WHERE group_technique_id=?',row.id),link)
  await f.send(path+'/'+row.id,'PATCH',{photo_media_id:b})
  assert.equal(f.objects.size,1)
  assert.equal(f.scalar('SELECT name FROM techniques WHERE id=?',x.id),'retrieve')
  const next=await f.send(path,'PUT',{technique_ids:[x.id]})
  assert.equal(next.items[0].id,row.id);assert.equal(next.items[0].note,'note')
  await f.send(path+'/'+row.id,'DELETE')
  assert.equal(f.objects.size,0);assert.deepEqual((await f.get(f.trip)).techniques,[])
  assert.equal((await f.get('/techniques')).items.length,2)
})
test('usage replacement failure rolls back old photo, and stale concurrent edit rejects instead of losing update',async t=>{
  const f=await fixture(t),path=f.trip+'/equipment',row=(await f.send(path,'PUT',{equipment_ids:['e1']})).items[0]
  const a=await f.media(),b=await f.media()
  await f.send(path+'/'+row.id,'PATCH',{photo_media_id:a})
  f.db.exec("CREATE TRIGGER fail_usage_photo BEFORE INSERT ON media_links WHEN NEW.group_equipment_id IS NOT NULL BEGIN SELECT RAISE(ABORT,'test failure'); END")
  const key=crypto.randomUUID()
  assert.equal((await f.write(path+'/'+row.id,'PATCH',{photo_media_id:b},key)).status,500)
  assert.equal(f.scalar('SELECT media_id FROM media_links WHERE group_equipment_id=?',row.id),a)
  assert.equal(f.scalar('SELECT count(*) FROM request_receipts WHERE request_key=?',key),0)
  f.db.exec('DROP TRIGGER fail_usage_photo')
  await f.send(path+'/'+row.id,'PATCH',{photo_media_id:b},key)
  const c=await f.create({media_ids:[await f.media()]})
  const batch=f.adapter.batch.bind(f.adapter)
  let once=true
  f.adapter.batch=async statements=>{if(once){once=false;f.db.prepare('UPDATE catches SET note=? WHERE id=?').run('other',c.id)}return batch(statements)}
  const conflict=crypto.randomUUID()
  assert.equal((await f.write('/catches/'+c.id,'PATCH',{preset_species_id:'culter-alburnus'},conflict)).status,409)
  assert.equal(f.scalar('SELECT name FROM catches WHERE id=?',c.id),'乌鳢')
  assert.equal(f.scalar('SELECT note FROM catches WHERE id=?',c.id),'other')
  assert.equal(f.scalar('SELECT count(*) FROM request_receipts WHERE request_key=?',conflict),0)
})
test('all 17 endpoints require login; all writes require CSRF and an idempotency key',async t=>{
  const f=await fixture(t)
  const reads=['/trips',f.trip,'/catches','/species','/techniques']
  const writes=[[f.trip,'PATCH',{notes:'x'}],[f.catches,'POST',{name:'x'}],['/catches/x','PATCH',{name:'x'}],['/catches/x','DELETE'],[f.trip+'/equipment','PUT',{equipment_ids:[]}],[f.trip+'/equipment/x','PATCH',{name:'x'}],[f.trip+'/equipment/x','DELETE'],[f.trip+'/techniques','PUT',{technique_ids:[]}],[f.trip+'/techniques/x','PATCH',{name:'x'}],[f.trip+'/techniques/x','DELETE'],['/species','POST',{name:'x'}],['/techniques','POST',{name:'x'}]]
  for(const path of reads) assert.equal((await f.call(path)).status,401)
  for(const [path,method,data] of writes){
    assert.equal((await f.write(path,method,data,undefined,{})).status,401)
    assert.equal((await f.write(path,method,data,undefined,{Cookie:f.auth.Cookie})).status,403)
    assert.equal((await f.write(path,method,data,'invalid')).status,400)
  }
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(),[])
})

test('marker records isolate catches and usage in the same group',async t=>{
  const f=await fixture(t),second=await f.marker({group_id:f.a.group_id})
  const a='/markers/'+f.a.marker_id,b='/markers/'+second.marker_id
  await f.send(a+'/record','PATCH',{notes:'first'})
  await f.send(b+'/record','PATCH',{notes:'second'})
  const data={...f.defaults,media_ids:[await f.media()]}
  await f.send(a+'/catches','POST',data,undefined,201)
  await f.send(b+'/catches','POST',{...data,preset_species_id:'culter-alburnus'},undefined,201)
  await f.send(a+'/equipment','PUT',{equipment_ids:['e1']})
  await f.send(b+'/equipment','PUT',{equipment_ids:['e1']})
  const one=await f.get(a+'/record'),two=await f.get(b+'/record')
  assert.equal(one.notes,'first');assert.equal(two.notes,'second')
  assert.deepEqual(one.catches.map(c=>c.name),['乌鳢']);assert.deepEqual(two.catches.map(c=>c.name),['翘嘴鲌'])
  assert.equal(one.equipment.length,1);assert.equal(two.equipment.length,1)
})

test('marker photos and technique edits stay scoped; deleting a link can be retried',async t=>{
  const f=await fixture(t),a='/markers/'+f.a.marker_id,b='/markers/'+(await f.marker({group_id:f.a.group_id})).marker_id
  const photo=await f.media(),link=(await f.send(a+'/media','POST',{media_ids:[photo]},undefined,201)).items[0].id
  await f.send(a+'/record','PATCH',{cover_media_link_id:link})
  assert.equal((await f.get(a+'/record')).cover_media_link_id,link)
  assert.equal((await f.write(b+'/media/'+link,'DELETE')).status,404)
  const technique=(await f.send('/techniques','POST',{name:'slow'},undefined,201)).id
  const put=path=>f.send(path+'/techniques','PUT',{technique_ids:[technique]})
  const first=(await put(a)).items[0],second=(await put(b)).items[0]
  await f.send(a+'/techniques/'+first.id,'PATCH',{note:'first',photo_media_id:photo})
  const key=crypto.randomUUID()
  await f.send(a+'/media/'+link,'DELETE',undefined,key)
  await f.send(a+'/media/'+link,'DELETE',undefined,key)
  assert.equal((await f.get(a+'/record')).techniques[0].photo_media_id,photo)
  await f.send(a+'/techniques/'+first.id,'DELETE')
  assert.equal((await f.get(b+'/record')).techniques[0].id,second.id)
})

test('deleting marker cover advances to next photo and wraps from end',async t=>{
  const f=await fixture(t),a='/markers/'+f.a.marker_id
  const [p1,p2,p3]=[await f.media(),await f.media(),await f.media()]
  const links=(await f.send(a+'/media','POST',{media_ids:[p1,p2,p3]},undefined,201)).items.map(i=>i.id)
  await f.send(a+'/record','PATCH',{cover_media_link_id:links[1]})
  await f.send(a+'/media/'+links[1],'DELETE')
  assert.equal((await f.get(a+'/record')).cover_media_link_id,links[2])
  await f.send(a+'/media/'+links[2],'DELETE')
  assert.equal((await f.get(a+'/record')).cover_media_link_id,links[0])
})
