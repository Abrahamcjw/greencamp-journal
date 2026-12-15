import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, readdirSync } from 'node:fs'
import { catchStamp, catchTimeRange } from '../shared/catches.ts'
import { setup } from './support.mjs'

const seed = `
  INSERT INTO groups(id,name,date) VALUES ('g','河湾','2026-05-01'),('h','西湖','2026-05-02');
  INSERT INTO groups(id,name,date,deleted_at) VALUES ('u','隐藏分组','2026-05-03','2026-05-03');
  INSERT INTO markers(id,group_id,name,kind,color,lat,lon,notes) VALUES
    ('bank','g','南岸','fish','#123456',31,120,'历史文字'),
    ('bay','u','北岸','waves','#123456',31,121,''),
    ('camp','h','营地','camp','#123456',31,122,'');
  INSERT INTO group_location_links(group_id,marker_id) VALUES ('h','bank');
  INSERT INTO equipment_owners(id,name) VALUES ('a','甲'),('b','乙');
  INSERT INTO equipment(id,title,equipment_type,owner_id) VALUES
    ('rod','竿','rod','b'),('l1','甲饵','lure','b'),('l2','乙饵','lure','a');
  INSERT INTO techniques(id,name,rig_type,notes,lure_equipment_id) VALUES
    ('r1','经典飞蝇','fly','历史钓组','l1'),('r2','亮片','spoon','','l1');
  INSERT INTO media(id,object_key,content_type,time,lat,lon) VALUES
    ('p','p.jpg','image/jpeg','2026-04-01T09:25:00+08:00',31,120),
    ('s','s.jpg','image/jpeg','2026-03-30T19:10:00Z',NULL,NULL),
    ('t','t.jpg','image/jpeg','invalid',NULL,NULL),('x','x.jpg','image/jpeg',NULL,NULL,NULL);
`

async function fixture(t) {
  const f=setup(t)
  f.db.exec(seed)
  f.db.exec("INSERT INTO rig_components(technique_id,slot,position,equipment_id) SELECT id,'lure',0,lure_equipment_id FROM techniques WHERE lure_equipment_id IS NOT NULL")
  const removed=[]
  f.env.MEDIA={async delete(key){removed.push(key)}}
  const login=await f.login()
  const headers={Cookie:login.headers.get('Set-Cookie').split(';')[0],'X-CSRF-Token':(await login.json()).csrf_token}
  async function send(path,method='GET',data,status=200,key=crypto.randomUUID()) {
    const response=await f.call(path,{method,headers:{...headers,'Content-Type':'application/json','X-Idempotency-Key':key},
      body:data===undefined?undefined:JSON.stringify(data)})
    const value=await response.json()
    assert.equal(response.status,status,JSON.stringify(value))
    return value
  }
  const base={preset_species_id:'channa-argus',owner_id:'a',media_ids:['p']}
  const create=(data={},key)=>send('/catches','POST',{...base,...data},201,key)
  return {...f,headers,send,base,create,removed}
}

test('0015 preserves legacy times, snapshots, media, direct rig and combo references without inferring ambiguous species', t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec('PRAGMA foreign_keys=ON')
  const dir=new URL('../migrations/',import.meta.url)
  const run=name=>db.exec(readFileSync(new URL(name,dir),'utf8'))
  for(const file of readdirSync(dir).filter(f=>f.endsWith('.sql')&&f<'0015').sort())run(file)
  db.exec(seed+`
    INSERT INTO loadouts(id,title) VALUES('set','原组合');
    INSERT INTO loadout_versions(id,loadout_id,version_number,title_snapshot,created_at) VALUES ('v','set',1,'旧组合','2025-05-01');
    INSERT INTO catches(id,group_id,name,spot_id,spot_snapshot,technique_id,loadout_version_id,occurred_at) VALUES
      ('old','g','黑鱼','bank','{"name":"旧位置"}','r1','v','2025-03-20T11:11:00'),
      ('amb','g','生鱼',NULL,NULL,NULL,NULL,NULL);
    INSERT INTO media_links(id,media_id,catch_id,position) VALUES ('pic','p','old',0);
  `)
  run('0015_catch_records.sql')
  const old=db.prepare("SELECT * FROM catches WHERE id='old'").get()
  assert.equal(old.preset_species_id,'channa-argus')
  assert.equal(old.name,'黑鱼')
  assert.equal(old.spot_snapshot,'{"name":"旧位置"}')
  assert.equal(old.loadout_version_id,'v')
  assert.equal(old.cover_media_id,'p')
  assert.equal(old.ended_at,old.occurred_at)
  assert.deepEqual(db.prepare('SELECT * FROM catch_rigs').all().map(r=>({...r})),[{catch_id:'old',technique_id:'r1',position:0}])
  assert.equal(db.prepare('SELECT count(*) n FROM catches WHERE owner_id IS NULL').get().n,2)
  assert.equal(db.prepare("SELECT count(*) n FROM catches WHERE id='amb' AND ended_at IS NULL AND preset_species_id IS NULL").get().n,1)
  assert.equal(db.prepare('SELECT notes FROM markers WHERE id=?').get('bank').notes,'历史文字')
  assert.equal(db.prepare("SELECT count(*) n FROM media_links WHERE id='pic'").get().n,1)
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[])
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
})

test('CATCH-09 uses all valid photo times, preserves offsets and rejects invalid dates',()=>{
  const first='2026-03-02T00:00:00+08:00', last='2026-03-01T23:30:00Z'
  assert.deepEqual(catchTimeRange([null,last,first,'invalid']),{occurred_at:first,ended_at:last})
  assert.deepEqual(catchTimeRange([first]),{occurred_at:first,ended_at:first})
  assert.deepEqual(catchTimeRange([null,undefined,'','2025-02-29T08:00:00Z']),{occurred_at:null,ended_at:null})
  assert.equal(catchStamp('2026-01-01T25:00:00'),null)
  assert.equal(catchStamp('2024:02:29 12:30:00').value,'2024-02-29T12:30:00')
})

test('CATCH-04/12/14 validation, authentication, CSRF, write keys and disabled manual fields',async t=>{
  const f=await fixture(t)
  for(const path of ['/catches','/catches/x'])assert.equal((await f.call(path)).status,401)
  for(const [method,path] of [['POST','/catches'],['PATCH','/catches/x'],['DELETE','/catches/x']]){
    assert.equal((await f.call(path,{method})).status,401)
    assert.equal((await f.call(path,{method,headers:{Cookie:f.headers.Cookie}})).status,403)
    assert.equal((await f.call(path,{method,headers:{...f.headers,'Content-Type':'application/json'},body:method==='DELETE'?undefined:JSON.stringify(f.base)})).status,400)
  }
  for(const patch of [{owner_id:null},{owner_id:'z'},{preset_species_id:'黑鱼'},{preset_species_id:null},
    {media_ids:[]},{media_ids:['p','p']},{marker_id:'camp'},{rig_ids:['r1','r1']},{equipment_ids:['z']},
    {length_cm:-1},{weight_g:'1'},{cover_media_id:'s'},{occurred_at:'2026-01-01'},{loadout_version_id:'v'}]) {
    await f.send('/catches','POST',{...f.base,...patch},400)
  }
  await f.send('/catches','POST',{...f.base,media_ids:['none']},404)
  await f.send('/catches/x','GET',undefined,404)
  assert.equal((await f.send('/catches')).total,0)
})

test('Legacy marker and trip creation paths enforce the same required fields and location rules',async t=>{
  const f=await fixture(t)
  for(const path of ['/markers/bank/catches','/trips/g/catches']){
    await f.send(path,'POST',{name:'黑鱼'},400)
    await f.send(path,'POST',{...f.base,media_ids:[]},400)
    await f.send(path,'POST',{...f.base,owner_id:null},400)
    await f.send(path,'POST',{...f.base,marker_id:'bay'},400)
    await f.send(path,'POST',{...f.base,occurred_at:'2026-01-01'},400)
  }
  await f.send('/markers/camp/catches','POST',f.base,400)
  await f.send('/trips/missing/catches','POST',f.base,404)
  assert.equal((await f.send('/catches')).total,0)
  assert.equal((await f.send('/equipment/owners')).last_owner_id,null)
})

test('CATCH-09/20 a large selection creates one catch and reordering keeps the original cover',async t=>{
  const f=await fixture(t)
  const insert=f.db.prepare("INSERT INTO media(id,object_key,content_type) VALUES(?,?,'image/jpeg')")
  const ids=Array.from({length:51},(_,i)=>'img'+i)
  for(const id of ids)insert.run(id,id+'.jpg')
  const {id}=await f.send('/markers/bank/catches','POST',{...f.base,media_ids:ids},201)
  const path='/catches/'+id
  assert.deepEqual((await f.send(path)).media_ids,ids)
  const reversed=[...ids].reverse()
  await f.send(path,'PATCH',{media_ids:reversed})
  const result=await f.send('/catches')
  assert.equal(result.total,1)
  assert.equal(result.items[0].marker_id,'bank')
  assert.equal(result.items[0].cover_media_id,ids[0])
  assert.deepEqual(result.items[0].media_ids,reversed)
})

test('CATCH-20 one catch with ordered photos, fallback cover, time recomputation and shared photo cleanup',async t=>{
  const f=await fixture(t), key=crypto.randomUUID()
  const body={media_ids:['p','s','t'],marker_id:'bank',cover_media_id:'s',length_cm:0,weight_g:120,note:'桥下'}
  const saved=await f.create(body,key)
  assert.deepEqual(await f.create(body,key),saved)
  const path='/catches/'+saved.id
  const record=await f.send(path)
  assert.equal(record.occurred_at,'2026-03-30T19:10:00Z')
  assert.equal(record.ended_at,'2026-04-01T09:25:00+08:00')
  assert.deepEqual(record.media_ids,body.media_ids)
  assert.equal(record.photos[0].lon,120)
  assert.equal(record.cover_media_id,'s')
  assert.equal(record.marker_name,'南岸')
  assert.equal(record.length_cm,0)
  assert.equal(record.owner_name,'甲')
  await f.send(path,'PATCH',{cover_media_id:'x'},400)
  await f.send(path,'PATCH',{media_ids:[]},400)
  await f.send(path,'PATCH',{cover_media_id:'p'})
  await f.send('/records/posts','POST',{media_ids:['p']},201)
  await f.send(path,'PATCH',{media_ids:['t','x']})
  const changed=await f.send(path)
  assert.equal(changed.cover_media_id,'t')
  assert.equal(changed.occurred_at,null)
  assert.equal(changed.ended_at,null)
  assert.deepEqual(f.removed,['s.jpg'])
  await f.send(path,'DELETE')
  assert.deepEqual(f.removed.sort(),['s.jpg','t.jpg','x.jpg'])
  assert.equal(f.db.prepare("SELECT count(*) n FROM media WHERE id='p'").get().n,1)
  assert.equal((await f.send('/records/posts?scope=fuzzy')).total,1)
  assert.equal(f.db.prepare('SELECT count(*) n FROM markers').get().n,3)
})

test('CATCH-20 changing only a legacy cover preserves the unresolved species and all other fields',async t=>{
  const f=await fixture(t), path='/catches/legacy', key=crypto.randomUUID()
  f.db.exec(`
    INSERT INTO catches(id,group_id,name,note,spot_id,spot_snapshot,occurred_at,ended_at,cover_media_id)
      VALUES ('legacy','g','生鱼','原备注','bank','{"name":"原位置"}','2025-03-20T11:11:00','2025-03-20T12:12:00','p');
    INSERT INTO media_links(id,media_id,catch_id,position) VALUES ('first','p','legacy',0),('second','s','legacy',1);
  `)
  const row=()=>({...f.db.prepare("SELECT * FROM catches WHERE id='legacy'").get()})
  const before=row()
  assert.equal(before.preset_species_id,null)
  await f.send('/catches','POST',{cover_media_id:'s'},400)
  await f.send(path,'PATCH',{cover_media_id:'x'},400)
  for (const change of [{note:'改动'},{media_ids:['p','s']},{owner_id:'a'},{preset_species_id:null}]) {
    await f.send(path,'PATCH',{cover_media_id:'s',...change},400)
  }
  assert.deepEqual(row(),before)
  const setCover=()=>f.send(path,'PATCH',{cover_media_id:'s'},200,key)
  assert.deepEqual(await setCover(),{id:'legacy'})
  assert.deepEqual(await setCover(),{id:'legacy'})
  assert.deepEqual(row(),{...before,cover_media_id:'s'})
  const result=await f.send(path)
  assert.deepEqual(result.media_ids,['p','s'])
  assert.equal(result.cover_media_id,'s')
  assert.equal(result.name,'生鱼')
  assert.deepEqual(f.removed,[])
})

test('CATCH-04/14 legacy catches without photos can be deleted or edited with a photo and a confirmed species',async t=>{
  const f=await fixture(t), path='/catches/empty'
  f.db.exec("INSERT INTO catches(id,group_id,name) VALUES ('empty','g','生鱼'),('discard','g','生鱼')")
  assert.deepEqual((await f.send(path)).photos,[])
  await f.send(path,'PATCH',{cover_media_id:'p'},400)
  await f.send(path,'PATCH',{preset_species_id:f.base.preset_species_id},400)
  await f.send(path,'PATCH',{media_ids:['p']},400)
  await f.send(path,'PATCH',{media_ids:['p'],preset_species_id:f.base.preset_species_id})
  const after=await f.send(path)
  assert.deepEqual(after.media_ids,['p'])
  assert.equal(after.cover_media_id,'p')
  assert.equal(after.preset_species_id,f.base.preset_species_id)
  assert.equal(after.owner_id,null)
  await f.send('/catches/discard','DELETE')
  await f.send('/catches/discard','GET',undefined,404)
  assert.deepEqual(f.removed,[])
})

test('CATCH-23/25 default owner follows successful creation only, deleting a role unassigns retained records',async t=>{
  const f=await fixture(t)
  const one=await f.create(), two=await f.create({owner_id:'b'})
  const owner=async()=> (await f.send('/equipment/owners')).last_owner_id
  assert.equal(await owner(),'b')
  await f.send('/catches/'+two.id,'PATCH',{owner_id:'a'})
  assert.equal(await owner(),'b')
  await f.send('/catches/'+two.id,'DELETE')
  assert.equal(await owner(),'b')
  await f.send('/equipment/owners/b','DELETE')
  assert.equal(await owner(),null)
  await f.send('/equipment/owners/a','DELETE')
  const kept=await f.send('/catches/'+one.id)
  assert.equal(kept.owner_id,null)
  assert.equal(kept.preset_species_id,'channa-argus')
  await f.send('/catches/'+one.id,'PATCH',{owner_id:null,note:'保留佚名'})
  assert.equal((await f.send('/catches?owner_id=unassigned')).total,1)
})

test('CATCH-22 combines sources and filters, counts each option against other conditions and keeps date dots',async t=>{
  const f=await fixture(t)
  const a=await f.create({marker_id:'bank',media_ids:['s'],rig_ids:['r1']})
  await f.create({marker_id:'bay',owner_id:'b',preset_species_id:'culter-alburnus'})
  await f.create({media_ids:['t']})
  const query='/catches?owner_id=a&group_id=g&group_id=h&from=2026-03-31&offset_minutes=480'
  const page=await f.send(query)
  assert.equal(page.total,1)
  assert.equal(page.items[0].id,a.id)
  assert.deepEqual(page.counts.group_id,{g:1,h:1})
  assert.deepEqual(page.dates,['2026-03-31'])
  const other=await f.send('/catches?preset_species_id=culter-alburnus&owner_id=a')
  assert.equal(other.total,0)
  assert.deepEqual(other.counts.owner_id,{b:1})
  assert.deepEqual(other.counts.preset_species_id,{'channa-argus':2})
  assert.equal((await f.send('/catches?group_id=ungrouped&group_id=unlinked')).total,2)
  assert.equal((await f.send('/catches?marker_id=bank&rig_id=r1')).total,1)
  assert.equal((await f.send('/catches?marker_id=bay&rig_id=r1')).total,0)
  assert.equal((await f.send('/catches?q=黑鱼')).total,2)
  assert.equal((await f.send('/catches?q=飞蝇')).total,1)
  await f.send('/catches?from=2026-02-30','GET',undefined,400)
})

test('CATCH-22 sorts the entire collection before paging, missing times stay last in both directions',async t=>{
  const f=await fixture(t)
  const statement=f.db.prepare('INSERT INTO catches(id,group_id,name,occurred_at,created_at) VALUES(?,?,?,?,?)')
  for(let day=1;day<=26;day++){
    const stamp='2026-01-'+String(day).padStart(2,'0')
    statement.run('c'+day,'g','渔获',day>24?null:stamp,stamp)
  }
  for(const order of ['asc','desc']) {
    const page=await f.send('/catches?order='+order)
    assert.equal(page.items.length,24)
    assert.equal(page.total,26)
    assert.equal(page.items[0].id,order==='asc'?'c1':'c24')
    assert.equal(page.has_more,true)
    const end=await f.send('/catches?order='+order+'&offset='+page.next_offset)
    assert.deepEqual(end.items.map(c=>c.id),order==='asc'?['c25','c26']:['c26','c25'])
    assert.equal(end.has_more,false)
    assert.equal(end.counts.owner_id.unassigned,26)
  }
})

test('CATCH-28 direct, rig and historical version equipment sources deduplicate, including edited and deleted rigs',async t=>{
  const f=await fixture(t)
  const body={equipment_ids:['rod'],rig_ids:['r2','r1'],marker_id:'bank'}
  const {id}=await f.create(body)
  const path='/catches/'+id
  f.db.exec(`
    INSERT INTO loadouts(id,title) VALUES ('combo','新搭配');
    INSERT INTO loadout_versions(id,loadout_id,version_number,title_snapshot,created_at) VALUES ('v','combo',1,'原搭配','2026-05-01');
    INSERT INTO loadout_version_items(version_id,slot,equipment_id,snapshot) VALUES ('v','rod','rod','{}');
  `)
  f.db.prepare("UPDATE catches SET loadout_version_id='v' WHERE id=?").run(id)
  f.db.exec("UPDATE techniques SET rod_equipment_id='rod' WHERE id='r1'")
  await f.send('/rigs/r1','PATCH',{rig_type:'spoon',media_ids:['s'],components:[{slot:'lure',equipment_id:'l2'}]})
  const count=async item=>(await f.send('/catches?equipment_id='+item)).total
  assert.equal(await count('rod'),1)
  assert.equal(await count('l2'),1)
  assert.equal((await f.send('/equipment/rod')).relations.catches.length,1)
  assert.equal((await f.send('/catches?q=原搭配')).total,1)
  assert.deepEqual((await f.send(path)).rig_ids,['r2','r1'])
  const timeline=await f.send('/records/timeline')
  assert.deepEqual(timeline.items.find(c=>c.catch_id===id).rigs.map(r=>r.id),['r2','r1'])
  await f.send('/rigs/r2','PATCH',{media_ids:['s'],components:[{slot:'lure',equipment_id:'l2'}]})
  assert.equal(await count('l1'),0)
  assert.equal(await count('l2'),1)
  await f.send('/rigs/r2','DELETE')
  await f.send('/techniques','POST',{name:'亮片'},409)
  await f.send('/markers/bank/techniques','PUT',{technique_ids:['r2']},400)
  await f.send('/equipment/rod','DELETE')
  await f.send('/markers/bank','DELETE')
  assert.deepEqual((await f.send('/rigs')).items.map(r=>r.id),['r1'])
  await f.send(path,'PATCH',{...body,note:'历史引用'})
  const kept=await f.send(path)
  assert.ok(kept.rigs[0].removed_at && kept.equipment[0].removed_at && kept.marker_removed_at)
  assert.equal(kept.loadout_version_id,'v')
  for(const data of [{rig_ids:['r2']},{equipment_ids:['rod']},{marker_id:'bank'}]) {
    await f.send('/catches','POST',{...f.base,...data},400)
  }
  await f.send(path,'PATCH',{rig_ids:[],equipment_ids:[]})
  assert.equal(await count('l2'),0)
  assert.equal(await count('rod'),1)
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(),[])
})

test('Failed association writes roll back the catch, photos, default owner and receipt; retries are idempotent',async t=>{
  const f=await fixture(t),key=crypto.randomUUID(),body={...f.base,rig_ids:['r1','r2'],equipment_ids:['rod']}
  f.db.exec("CREATE TRIGGER interrupted BEFORE INSERT ON catch_rigs WHEN NEW.position=1 BEGIN SELECT RAISE(ABORT,'failed'); END")
  await f.send('/catches','POST',body,500,key)
  for(const table of ['catches','catch_equipment','catch_rigs','media_links','request_receipts']) {
    assert.equal(f.db.prepare('SELECT count(*) n FROM '+table).get().n,0)
  }
  assert.equal((await f.send('/equipment/owners')).last_owner_id,null)
  f.db.exec('DROP TRIGGER interrupted')
  const created=await f.create(body,key)
  assert.deepEqual(await f.create(body,key),created)
  assert.equal((await f.send('/catches')).total,1)
})
