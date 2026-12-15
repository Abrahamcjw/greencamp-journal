import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, readdirSync } from 'node:fs'
import { setup } from './support.mjs'
import { timeSeed } from '../shared/time.ts'

async function fixture(t) {
  const f=setup(t)
  f.env.MEDIA={async delete(){}}
  const login=await f.login()
  const auth={Cookie:login.headers.get('Set-Cookie').split(';')[0],'X-CSRF-Token':(await login.json()).csrf_token}
  const write=(path,method,data,key=crypto.randomUUID())=>f.call(path,{method,headers:{...auth,'Content-Type':'application/json','X-Idempotency-Key':key},body:data===undefined?undefined:JSON.stringify(data)})
  const send=async(path,method,data,status=200,key)=>{
    const response=await write(path,method,data,key),body=await response.json()
    assert.equal(response.status,status,JSON.stringify(body));return body
  }
  const get=async path=>{const response=await f.call(path,{headers:auth});const body=await response.json();assert.equal(response.status,200,JSON.stringify(body));return body}
  const marker=()=>send('/markers','POST',{name:'河湾',kind:'fish',color:'#123456',lat:31,lon:120},201)
  return {...f,auth,send,write,get,marker}
}

test('P7 migration upgrades existing rows and leaves historical snapshots intact', t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec('PRAGMA foreign_keys=ON')
  const dir=new URL('../migrations/',import.meta.url)
  const files=readdirSync(dir).filter(n=>n.endsWith('.sql')).sort()
  for(const name of files.filter(n=>!n.startsWith('0012_')))db.exec(readFileSync(new URL(name,dir),'utf8'))
  db.exec(`INSERT INTO groups(id,name,date) VALUES('g','旧出钓','2025-06-02T01:02:03Z');
    INSERT INTO markers(id,group_id,name,kind,color,lat,lon) VALUES('m','g','旧地点','fish','#123456',31,120);
    INSERT INTO equipment(id,title,equipment_type) VALUES('e','旧装备','rod');
    INSERT INTO loadouts(id,title) VALUES('l','旧搭配');
    INSERT INTO loadout_versions(id,loadout_id,version_number,title_snapshot,notes_snapshot,created_at) VALUES('v','l',1,'旧搭配','','2025-06-02T01:02:03Z');
    INSERT INTO loadout_version_items VALUES('v','rod','e','{"title":"旧快照"}');`)
  db.exec(readFileSync(new URL(files.find(n=>n.startsWith('0012_')),dir),'utf8'))
  assert.equal(db.prepare('SELECT visited FROM markers').get().visited,null)
  assert.equal(db.prepare('SELECT variant_of FROM equipment').get().variant_of,null)
  assert.equal(db.prepare('SELECT snapshot FROM loadout_version_items').get().snapshot,'{"title":"旧快照"}')
  assert.throws(()=>db.exec('UPDATE markers SET visited=2'),/CHECK/)
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[])
})

test('P7 map single-statement activity counts, manual overrides, clearing and stale writes',async t=>{
  const f=await fixture(t),m=await f.marker(),other=await f.marker()
  const path='/markers/'+m.marker_id
  let row=(await f.get('/map')).markers.find(r=>r.id===m.marker_id)
  assert.equal(row.visited,0);assert.equal(row.visited_override,null);assert.equal(row.visit_count,0)
  await f.send(path+'/record','PATCH',{notes:'晨钓'})
  f.db.prepare('UPDATE markers SET created_at=? WHERE id=?').run('2025-06-01T01:02:03Z',m.marker_id)
  const owner=await f.send('/equipment/owners','POST',{name:'甲'},201)
  for(const date of ['2025-06-01T04:05:06Z','2025-06-01T05:06:07Z','2025-08-02T01:02:03Z']) {
    f.db.prepare("INSERT INTO media(id,object_key,content_type,time) VALUES(?,?,'image/jpeg',?)").run(date,date,date)
    await f.send(path+'/catches','POST',{preset_species_id:'micropterus-salmoides',owner_id:owner.id,media_ids:[date]},201)
  }
  f.db.exec("INSERT INTO media(id,object_key,content_type,time) VALUES('photo','photo','image/jpeg','2025-06-01T00:00:01Z')")
  f.db.prepare('INSERT INTO media_links(id,media_id,group_id,marker_id,created_at,position) VALUES(?,?,?,?,?,0)').run('photo-link','photo',m.group_id,m.marker_id,'2025-12-01T00:00:00Z')
  let mapQueries=0
  const prepare=f.adapter.prepare
  f.adapter.prepare=sql=>{if(sql.includes('markers_json'))mapQueries++;return prepare(sql)}
  row=(await f.get('/map')).markers.find(r=>r.id===m.marker_id)
  assert.equal(mapQueries,1);assert.equal(row.visited,1);assert.equal(row.visit_count,2);assert.equal(row.catch_count,3);assert.deepEqual(row.active_months,[6,8])
  assert.equal((await f.get('/map')).markers.find(r=>r.id===other.marker_id).visited,0)
  const key=crypto.randomUUID()
  await f.send(path,'PATCH',{visited:0},200,key)
  await f.send(path,'PATCH',{visited:0},200,key)
  row=(await f.get('/map')).markers.find(r=>r.id===m.marker_id)
  assert.equal(row.visited,0);assert.equal(row.visited_override,0);assert.equal(row.catch_count,3)
  await f.send(path,'PATCH',{visited:null})
  assert.equal((await f.get('/map')).markers.find(r=>r.id===m.marker_id).visited,1)
  await f.send('/markers/'+other.marker_id,'PATCH',{visited:1})
  const manual=(await f.get('/map')).markers.find(r=>r.id===other.marker_id)
  assert.equal(manual.visited,1);assert.equal(manual.visit_count,0)
  for(const visited of [true,false,'1',2,[],{}])assert.equal((await f.write(path,'PATCH',{visited})).status,400)
  const batch=f.adapter.batch.bind(f.adapter);let once=true
  f.adapter.batch=async statements=>{if(once){once=false;f.db.prepare('UPDATE markers SET visited=0 WHERE id=?').run(m.marker_id)}return batch(statements)}
  assert.equal((await f.write(path,'PATCH',{name:'旧请求'})).status,409)
  assert.equal(f.db.prepare('SELECT visited FROM markers WHERE id=?').get(m.marker_id).visited,0)
})

test('P7 variants stay independently selectable and preserve loadout snapshots after edits and deletion',async t=>{
  const f=await fixture(t)
  const root=await f.send('/equipment','POST',{equipment_type:'lure',title:'同款饵',brand:'A',variant_name:'5g 红',parameters:{weight_g:5,color:'红'}},201)
  const variant=await f.send('/equipment','POST',{equipment_type:'lure',title:'同款饵',variant_of:root.id,variant_name:'10g 蓝',parameters:{weight_g:10,color:'蓝'},price_minor:2500},201)
  const loadout=await f.send('/loadouts','POST',{title:'蓝饵搭配',items:{lure:variant.id}},201)
  const old=(await f.get('/loadouts/'+loadout.id)).versions[0].items[0].snapshot
  assert.equal(old.variant_of,root.id);assert.equal(old.variant_name,'10g 蓝');assert.equal(old.parameters.weight_g,10)
  const cards=await f.get('/equipment/dex?group_variants=1&limit=16')
  assert.equal(cards.total,1);assert.equal(cards.items.length,1);assert.equal(cards.items[0].variants.length,2)
  assert.equal((await f.get('/equipment/dex?variant_of='+root.id)).items.length,2)
  assert.equal((await f.get('/equipment/dex?slim=1')).items.find(r=>r.id===variant.id).variant_of,root.id)
  await f.send('/equipment/'+variant.id,'PATCH',{variant_name:'12g 蓝',parameters:{weight_g:12,color:'蓝'}})
  assert.deepEqual((await f.get('/loadouts/'+loadout.id)).versions[0].items[0].snapshot,old)
  const next=await f.send('/loadouts/'+loadout.id+'/versions','POST',{title:'新版',items:{lure:variant.id}},201)
  assert.equal((await f.get('/loadouts/'+loadout.id)).versions.find(v=>v.id===next.version_id).items[0].snapshot.variant_name,'12g 蓝')
  for(const data of [{variant_of:variant.id},{variant_of:root.id},{equipment_type:'rod'}])assert.equal((await f.write('/equipment/'+root.id,'PATCH',data)).status,400)
  assert.equal((await f.write('/equipment','POST',{title:'错误分类',equipment_type:'rod',variant_of:root.id})).status,400)
  assert.equal((await f.write('/equipment','POST',{title:'第三层',equipment_type:'lure',variant_of:variant.id})).status,400)
  await f.send('/equipment/'+root.id,'DELETE')
  await f.send('/equipment/'+variant.id,'PATCH',{notes:'保留规格'})
  const remaining=await f.get('/equipment/dex?group_variants=1')
  assert.equal(remaining.total,1);assert.equal(remaining.items[0].id,variant.id)
  await f.send('/equipment/'+variant.id,'DELETE')
  assert.deepEqual((await f.get('/loadouts/'+loadout.id)).versions.find(v=>v.id===loadout.version_id).items[0].snapshot,old)
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(),[])
})

test('Historical catches retain versions, return fly type, use exact date and add direct rig spots once',async t=>{
  const f=await fixture(t),m=await f.marker()
  const equipment=await f.send('/equipment','POST',{title:'竿',equipment_type:'rod'},201)
  const loadout=await f.send('/loadouts','POST',{title:'原搭配',items:{rod:equipment.id}},201)
  const rig={id:'historical-fly'}
  f.db.prepare("INSERT INTO techniques(id,name,rig_type) VALUES(?,'飞蝇','fly')").run(rig.id)
  const at='2025-06-04T01:02:03.000Z'
  f.db.prepare("INSERT INTO media(id,object_key,content_type,time) VALUES('photo','photo','image/jpeg',?)").run(at)
  const owner=await f.send('/equipment/owners','POST',{name:'乙'},201)
  const body={preset_species_id:'micropterus-salmoides',owner_id:owner.id,media_ids:['photo'],rig_ids:[rig.id]}
  const created=await f.send('/catches','POST',body,201)
  f.db.prepare('UPDATE catches SET loadout_version_id=? WHERE id=?').run(loadout.version_id,created.id)
  const solo=await f.get('/catches/'+created.id)
  assert.equal(solo.technique_rig_type,'fly');assert.equal(solo.loadout_version_id,loadout.version_id)
  assert.equal((await f.get('/loadouts/'+loadout.id)).linked.catches[0].date,at)
  assert.equal((await f.get('/equipment/'+equipment.id)).relations.catches[0].date,at)
  for(const path of ['/markers/'+m.marker_id+'/catches','/trips/'+m.group_id+'/catches']) {
    assert.equal((await f.write(path,'POST',{...body,loadout_version_id:loadout.version_id})).status,400)
    const c=await f.send(path,'POST',body,201)
    assert.equal((await f.get('/catches/'+c.id)).loadout_version_id,null)
  }
  await f.send('/catches/'+solo.id,'PATCH',{preset_species_id:'micropterus-salmoides',marker_id:m.marker_id})
  let detail=(await f.get('/rigs')).items.find(r=>r.id===rig.id)
  assert.equal(detail.spots.length,1);assert.equal(detail.spots[0].marker_id,m.marker_id)
  assert.equal(detail.catches.find(c=>c.id===solo.id).loadout.title,'原搭配')
  await f.send('/markers/'+m.marker_id+'/techniques','PUT',{technique_ids:[rig.id]})
  detail=(await f.get('/rigs')).items.find(r=>r.id===rig.id)
  assert.equal(detail.spots.length,1);assert.equal(detail.catch_count,3)
  assert.equal((await f.get('/catches')).items[0].technique_rig_type,'fly')
  assert.equal((await f.get('/trips/'+m.group_id)).catches[0].technique_rig_type,'fly')
  assert.equal((await f.get('/markers/'+m.marker_id+'/record')).catches[0].technique_rig_type,'fly')
  const newer=await f.send('/loadouts/'+loadout.id+'/versions','POST',{title:'新搭配',items:{rod:equipment.id}},201)
  assert.equal((await f.get('/catches')).items.find(c=>c.id===solo.id).loadout_version_id,loadout.version_id)
  for(const value of [newer.version_id,'missing',null]) {
    assert.equal((await f.write('/catches/'+solo.id,'PATCH',{loadout_version_id:value})).status,400)
  }
  assert.equal((await f.get('/catches/'+solo.id)).loadout_version_id,loadout.version_id)
})

test('P7 media excludes orphan files, deduplicates reuse and retains version-only references',async t=>{
  const f=await fixture(t),m=await f.marker()
  assert.equal((await f.call('/media')).status,401)
  f.db.exec("INSERT INTO media(id,object_key,content_type,time) VALUES('shared','shared','image/jpeg','2025-06-01T00:00:00Z'),('orphan','orphan','image/jpeg','2026-01-01T00:00:00Z'),('thumb','thumb','image/png',NULL)")
  f.db.prepare('UPDATE markers SET thumbnail_media_id=? WHERE id=?').run('thumb',m.marker_id)
  const equipment=await f.send('/equipment','POST',{title:'竿',equipment_type:'rod',media:[{media_id:'shared'}]},201)
  await f.send('/markers/'+m.marker_id+'/media','POST',{media_ids:['shared']},201)
  await f.send('/loadouts','POST',{title:'快照',items:{rod:equipment.id}},201)
  let page=await f.get('/media?limit=1')
  assert.equal(page.total,2);assert.equal(page.items[0].media_id,'shared');assert.equal(page.has_more,true)
  assert.equal(page.items[0].object_key,undefined)
  const record=await f.get('/markers/'+m.marker_id+'/record')
  await f.send('/markers/'+m.marker_id+'/media/'+record.media[0].id,'DELETE')
  await f.send('/equipment/'+equipment.id,'DELETE')
  page=await f.get('/media?limit=16')
  assert.ok(page.items.some(r=>r.id==='shared'));assert.ok(!page.items.some(r=>r.id==='orphan'))
  const past=await f.get('/media?limit=16&offset=999')
  assert.equal(past.total,page.total);assert.equal(past.items.length,0);assert.equal(past.has_more,false)
})

test('P7 main lists support 16/32/48 pages, stable offsets, totals and end pages',async t=>{
  const f=await fixture(t)
  f.db.exec('BEGIN')
  for(let i=0;i<65;i++) {
    const id=String(i).padStart(3,'0'),at='2025-06-01T01:02:03.000Z'
    f.db.prepare('INSERT INTO groups(id,name,date) VALUES(?,?,?)').run('g'+id,'出钓'+id,at)
    f.db.prepare('INSERT INTO techniques(id,name,created_at) VALUES(?,?,?)').run('t'+id,'钓组'+id,at)
    f.db.prepare('INSERT INTO species(id,name) VALUES(?,?)').run('s'+id,'鱼种'+id)
    f.db.prepare('INSERT INTO catches(id,group_id,name,occurred_at,created_at) VALUES(?,?,?,?,?)').run('c'+id,'g'+id,'鱼'+id,at,at)
    f.db.prepare('INSERT INTO equipment(id,title,equipment_type) VALUES(?,?,?)').run('e'+id,'装备'+id,'rod')
    f.db.prepare('INSERT INTO loadouts(id,title) VALUES(?,?)').run('l'+id,'搭配'+id)
    f.db.prepare('INSERT INTO loadout_versions(id,loadout_id,version_number,title_snapshot,notes_snapshot,created_at) VALUES(?,?,1,?,?,?)').run('v'+id,'l'+id,'搭配'+id,'',at)
    f.db.prepare('INSERT INTO media(id,object_key,content_type,time) VALUES(?,?,?,?)').run('p'+id,'p'+id,'image/jpeg',at)
    f.db.prepare("INSERT INTO media_links(id,media_id,equipment_id,role,position) VALUES(?,?,?,'angle',0)").run('ml'+id,'p'+id,'e'+id)
  }
  f.db.exec('COMMIT')
  for(const path of ['/trips','/rigs','/species','/techniques','/catches','/equipment/dex','/loadouts/dex','/media','/records/timeline']) {
    for(const limit of [16,32,48]) {
      const a=await f.get(`${path}?limit=${limit}&offset=0`),b=await f.get(`${path}?limit=${limit}&offset=${a.next_offset}`)
      assert.equal(a.items.length,limit,path);assert.equal(a.total,65,path);assert.equal(a.has_more,true,path)
      assert.equal(b.items.length,Math.min(limit,65-limit),path)
      assert.equal(new Set([...a.items,...b.items].map(r=>r.id)).size,a.items.length+b.items.length,path)
    }
    const tail=await f.get(path+'?limit=16&offset=64'),past=await f.get(path+'?limit=16&offset=999')
    assert.equal(tail.items.length,1,path);assert.equal(tail.has_more,false,path);assert.equal(past.total,65,path)
    assert.equal(past.items.length,0,path);assert.equal(past.has_more,false,path)
    assert.equal((await f.get(path+'?offset=64')).items.length,1,path)
  }
})

test('P7 time seeds are deterministic at season, year and period boundaries',()=>{
  assert.deepEqual(timeSeed('2025-06-01T00:00:00Z'),{year:2025,season:'初夏',period:'早口',label:'2025 · 初夏 · 早口'})
  assert.equal(timeSeed('2025-12-31T16:00:00Z').year,2026)
  for(const [hour,period] of [[4,'夜口'],[5,'早口'],[10,'早口'],[11,'午口'],[14,'午口'],[15,'晚口'],[18,'晚口'],[19,'夜口']]) {
    assert.equal(timeSeed(`2025-06-01T${String(hour).padStart(2,'0')}:00:00+08:00`).period,period)
  }
  assert.equal(timeSeed('2025-06-01T00:00:00Z',0).period,'夜口')
  assert.deepEqual(timeSeed('2025-06-01T08:00:00+08:00'),timeSeed('2025-06-01T00:00:00Z'))
  for(const value of [null,undefined,'','bad','2025-06-01','2025-02-30T00:00:00Z'])assert.equal(timeSeed(value),null)
})

test('P7 variant references and catch equipment writes roll back when the target changes',async t=>{
  const f=await fixture(t)
  const root=await f.send('/equipment','POST',{title:'主款',equipment_type:'rod'},201)
  const batch=f.adapter.batch.bind(f.adapter)
  let once=true
  f.adapter.batch=async statements=>{
    if(once){once=false;f.db.prepare('UPDATE equipment SET removed_at=? WHERE id=?').run('2026-01-01T00:00:00Z',root.id)}
    return batch(statements)
  }
  const key=crypto.randomUUID()
  assert.equal((await f.write('/equipment','POST',{title:'规格',equipment_type:'rod',variant_of:root.id},key)).status,409)
  assert.equal(f.db.prepare('SELECT count(*) n FROM equipment').get().n,1)
  assert.equal(f.db.prepare('SELECT count(*) n FROM request_receipts WHERE request_key=?').get(key).n,0)
  f.adapter.batch=batch
  const equipment=await f.send('/equipment','POST',{title:'另一竿',equipment_type:'rod'},201)
  f.db.exec("INSERT INTO media(id,object_key,content_type) VALUES('item','item','image/jpeg')")
  const owner=await f.send('/equipment/owners','POST',{name:'钓手'},201)
  const body={preset_species_id:'channa-argus',owner_id:owner.id,media_ids:['item'],equipment_ids:[equipment.id]}
  f.db.exec("CREATE TRIGGER fail_catch BEFORE INSERT ON catches BEGIN SELECT RAISE(ABORT,'forced failure'); END;")
  const catchKey=crypto.randomUUID()
  assert.equal((await f.write('/catches','POST',body,catchKey)).status,500)
  assert.equal(f.db.prepare('SELECT count(*) n FROM catches').get().n,0)
  assert.equal(f.db.prepare('SELECT count(*) n FROM request_receipts WHERE request_key=?').get(catchKey).n,0)
  f.db.exec('DROP TRIGGER fail_catch')
  const saved=await f.send('/catches','POST',body,201,catchKey)
  assert.deepEqual((await f.get('/catches/'+saved.id)).equipment_ids,[equipment.id])
})
