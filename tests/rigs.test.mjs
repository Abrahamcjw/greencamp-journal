import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { drainMediaCleanup } from '../server/media-cleanup.ts'
import { rigSlots, rigTypes } from '../shared/rigs.ts'
import { setup } from './support.mjs'

async function fixture(t) {
  const f=setup(t)
  const deleted=[]
  f.env.MEDIA={async delete(object){deleted.push(object)}}
  f.db.exec(`
    INSERT INTO groups(id,name,date) VALUES('g','河湾','2026-12-10');
    INSERT INTO markers(id,group_id,name,kind,color,lat,lon) VALUES
      ('m','g','湾口','fish','#123456',31,120),('n','g','桥下','waves','#123456',32,121);
    INSERT INTO equipment_owners(id,name) VALUES ('own','甲');
    INSERT INTO equipment(id,title,equipment_type,brand,model) VALUES
      ('a','小鱼','lure','ＡＢＣ','Minnow-10'),('b','亮片','lure','Blue','spoon-5'),
      ('h','曲柄钩','accessory','',''),('w','子弹铅','accessory','',''),('l','碳线','leader','','');
    INSERT INTO media(id,object_key,content_type,thumb_object_key,time) VALUES
      ('p','p.jpg','image/jpeg','p-thumb.jpg','2026-12-11T09:00:00Z'),
      ('z','z.jpg','image/jpeg','z-thumb.jpg','2026-12-12T09:00:00Z');
  `)
  const login=await f.login()
  const headers={Cookie:login.headers.get('Set-Cookie').split(';')[0],'X-CSRF-Token':(await login.json()).csrf_token}
  async function send(path,method='GET',data,status=200,key=crypto.randomUUID()) {
    const response=await f.call(path,{method,headers:{...headers,'Content-Type':'application/json','X-Idempotency-Key':key},
      body:data===undefined?undefined:JSON.stringify(data)})
    const value=await response.json()
    assert.equal(response.status,status,JSON.stringify(value))
    return value
  }
  const base={name:'河湾钓组',rig_type:'texas',media_ids:['p','z'],components:[
    {slot:'lure',equipment_id:'a'},{slot:'hook',equipment_id:'h'},{slot:'weight',equipment_id:'w'},
    {slot:'leader',equipment_id:'l'},{slot:'accessories',manual_text:'八字环'}]}
  const create=(data={},key)=>send('/rigs','POST',{...base,...data},201,key)
  const fish=(rigId,params={})=>send('/catches','POST',{preset_species_id:'channa-argus',owner_id:'own',media_ids:['z'],rig_ids:[rigId],...params},201)
  return {...f,send,base,create,fish,deleted}
}

test('0016 preserves equipment history, variant links, historical rod/reel and migrated terminal links',t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec('PRAGMA foreign_keys=ON')
  const dir=new URL('../migrations/',import.meta.url)
  const run=name=>db.exec(readFileSync(new URL(name,dir),'utf8'))
  for(const name of readdirSync(dir).filter(f=>f.endsWith('.sql')&&f<'0016').sort())run(name)
  db.exec(`
    INSERT INTO equipment(id,title,equipment_type,status) VALUES
      ('a','饵','lure','active'),('b','竿','rod','retired'),('c','轮','reel','maintenance');
    INSERT INTO equipment(id,title,equipment_type,variant_of) VALUES ('d','同款','lure','a');
    INSERT INTO equipment_events(id,equipment_id,event_type,status_after,occurred_at) VALUES
      ('old','b','retired','retired','2024-03-01'),('fixed','c','repaired','active','2025-12-01');
    INSERT INTO techniques(id,name,rig_type,rod_equipment_id,reel_equipment_id,lure_equipment_id,lure,hook,line)
      VALUES('t','老钓组','texas','b','c','d','同款','曲柄钩','12lb');
    INSERT INTO groups(id,name,date) VALUES ('g','原地点','2026-12-11');
    INSERT INTO markers(id,group_id,name,kind,color,lat,lon) VALUES ('m','g','旧点','fish','#123456',31,120);
    INSERT INTO group_equipment(id,group_id,equipment_id,marker_id,name) VALUES ('old','g','d','m','旧饵');
    INSERT INTO group_techniques(id,group_id,technique_id,marker_id,name) VALUES ('direct','g','t','m','旧钓组');
    INSERT INTO loadouts(id,title) VALUES('kit','旧组合');
    INSERT INTO loadout_versions(id,loadout_id,version_number,title_snapshot,created_at)
      VALUES('v','kit',1,'原组合','2025-10-05');
    INSERT INTO loadout_version_items(version_id,slot,equipment_id,snapshot) VALUES('v','lure','d','{}');
    INSERT INTO catches(id,group_id,marker_id,technique_id,loadout_version_id) VALUES ('f','g','m','t','v');
    INSERT INTO catch_rigs(catch_id,technique_id,position) VALUES('f','t',0);
    INSERT INTO catch_equipment(catch_id,equipment_id,position) VALUES('f','b',0);
    INSERT INTO media(id,object_key,content_type) VALUES('p','p','image/jpeg');
    INSERT INTO media_links(id,media_id,equipment_id,position,role) VALUES('l','p','a',0,'main');
    INSERT INTO media_links(id,media_id,group_technique_id,position) VALUES('r','p','direct',0);
    INSERT INTO media_links(id,media_id,group_equipment_id,position) VALUES('e','p','old',0);
    INSERT INTO media_links(id,media_id,catch_id,position) VALUES('c','p','f',0);
    UPDATE catches SET cover_media_id='p' WHERE id='f';
    UPDATE equipment SET removed_at='2026-01-01' WHERE id='d';
    UPDATE techniques SET removed_at='2026-02-01' WHERE id='t';
    BEGIN;
    INSERT INTO memory_posts(id,marker_id,date,cover_media_id,created_at) VALUES('j','m','2026-11-01','p','2026-12-03');
    INSERT INTO memory_post_media(post_id,media_id,position) VALUES('j','p',0);
    COMMIT;
  `)
  const tables=['equipment','equipment_events','techniques','catch_equipment','catch_rigs','catches','markers',
    'group_techniques','group_equipment','loadout_version_items','media_links','memory_posts','memory_post_media','retained_media']
  const columns=tables.map(table=>db.prepare('PRAGMA table_info('+table+')').all().map(c=>c.name).join(','))
  const archive=()=>tables.map((table,i)=>db.prepare('SELECT '+columns[i]+' FROM '+table+' ORDER BY 1').all())
  const before=archive()
  const usage=()=>db.prepare('SELECT * FROM catch_equipment_usage ORDER BY equipment_id').all()
  const used=usage()
  db.exec('BEGIN')
  run('0016_equipment_and_rigs.sql')
  db.exec('COMMIT')
  assert.deepEqual(archive(),before)
  assert.deepEqual(usage(),used)
  assert.deepEqual(usage().map(row=>row.equipment_id),['b','c','d'])
  assert.deepEqual(db.prepare("SELECT slot,coalesce(equipment_id,manual_text) value FROM rig_components WHERE technique_id='t' ORDER BY position").all()
    .map(r=>[r.slot,r.value]),[['lure','d'],['hook','曲柄钩'],['leader','12lb']])
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[])
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
})

test('EQUIP-14/15: optional slots, mixed multiple selections, numeric fields and confirmed type switches',async t=>{
  const f=await fixture(t)
  assert.equal(rigTypes.length,20)
  assert.deepEqual(rigSlots(null),['leader','accessories'])
  assert.deepEqual(rigSlots('ned'),['lure','jighead','leader','accessories'])
  for(const data of [{name:' '},{rig_type:'fly'},{media_ids:[]},{media_ids:['p','p']},{cover_media_id:'missing'},
    {custom_parameters:[{label:'参数',value:''}]},{rig_type:'carolina',leader_length_cm:-1},
    {components:[{slot:'lure',equipment_id:'l'}]},{components:[{slot:'leader',equipment_id:'w'}]},
    {components:[{slot:'rod',equipment_id:'a'}]},{components:[{slot:'lure',equipment_id:'a',manual_text:'测试'}]},
    {components:[{slot:'lure',equipment_id:'a'},{slot:'lure',manual_text:'亮片'}]}])
    await f.send('/rigs','POST',{...f.base,...data},400)
  await f.send('/rigs','POST',{name:'无图片'},400)
  await f.send('/rigs','POST',{name:'图片不存在',media_ids:['missing']},404)
  const key=crypto.randomUUID(),created=await f.create({},key)
  assert.deepEqual(await f.create({},key),created)
  const path='/rigs/'+created.id
  await f.send(path,'PATCH',{media_ids:[]},400)
  await f.send(path,'PATCH',{rig_type:'weightless'})
  const next=await f.send(path)
  assert.deepEqual(next.components.map(p=>p.slot),['lure','hook','leader','accessories'])
  assert.equal(next.components[0].title,'小鱼')
  await f.send(path,'PATCH',{rig_type:'carolina',leader_length_cm:28.5,hook_distance_cm:10})
  assert.equal((await f.send(path)).leader_length_cm,28.5)
  await f.send(path,'PATCH',{rig_type:'dropshot',hook_distance_cm:12})
  const drop=await f.send(path)
  assert.equal(drop.leader_length_cm,null)
  assert.equal(drop.hook_distance_cm,12)
  const mixed=[{slot:'lure',equipment_id:'b'},{slot:'lure',manual_text:'手作'},
    {slot:'accessories',manual_text:'止线结'},{slot:'accessories',equipment_id:'w'}]
  await f.send(path,'PATCH',{rig_type:'custom',components:mixed})
  assert.deepEqual((await f.send(path)).components.map(p=>p.equipment_id??p.manual_text),['b','手作','止线结','w'])
  await f.send(path,'PATCH',{rig_type:'custom',components:[mixed[0],mixed[0]]},400)
  await f.send(path,'PATCH',{rig_type:null})
  assert.deepEqual((await f.send(path)).components.map(p=>p.slot),['accessories','accessories'])
  assert.equal((await f.send('/rigs?rig_type=unset')).total,1)
})

test('EQUIP-04/16/19: rig changes reassign uses, never infer matches from text or nearby catches, retain soft-deleted references',async t=>{
  const f=await fixture(t),{id}=await f.create(),path='/rigs/'+id
  const moved=await f.fish(id,{marker_id:'m'})
  const direct=await f.fish(id,{equipment_ids:['a'],marker_id:'n'})
  await f.fish(id,{rig_ids:[],marker_id:'m'})
  const uses=async q=>(await f.send('/catches?'+q)).items.map(c=>c.id).sort()
  assert.deepEqual(await uses('equipment_id=a'),[moved.id,direct.id].sort())
  assert.deepEqual(await uses('rig_id='+id+'&marker_id=m'),[moved.id])
  assert.deepEqual(await uses('equipment_id=b'),[])
  assert.equal((await f.send(path)).catch_count,2)
  await f.send(path,'PATCH',{components:[{slot:'lure',equipment_id:'b'},{slot:'accessories',manual_text:'子弹铅'}]})
  assert.deepEqual(await uses('equipment_id=a'),[direct.id])
  assert.deepEqual(await uses('equipment_id=b&marker_id=m'),[moved.id])
  assert.deepEqual(await uses('equipment_id=w'),[])
  await f.send('/equipment/b','DELETE')
  await f.send(path,'PATCH',{components:[{slot:'lure',equipment_id:'b'}],notes:'沿用历史引用'})
  const kept=(await f.send(path)).components[0]
  assert.ok(kept.removed_at)
  assert.equal(kept.title,'亮片')
  await f.send('/rigs','POST',{...f.base,name:'新增',components:[{slot:'lure',equipment_id:'b'}]},400)
  await f.send(path,'DELETE')
  assert.equal((await f.send('/rigs')).total,0)
  const removed=await f.send(path)
  assert.ok(removed.removed_at)
  assert.deepEqual(removed.media_ids,['p','z'])
  assert.deepEqual(await uses('equipment_id=b'),[moved.id,direct.id].sort())
  const history=(await f.send('/catches/'+moved.id)).rigs[0]
  assert.equal(history.cover_media_id,'p')
  assert.ok(history.removed_at)
  await f.send(path,'PATCH',{notes:'改动'},404)
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(),[])
})

test('EQUIP-18: shared media survives reordering, cover changes, reference release and scheduled cleanup',async t=>{
  const f=await fixture(t)
  f.db.exec("INSERT INTO media_cleanup(object_key,media_id,ready_at) VALUES('p.jpg','p',0),('p-thumb.jpg','p',0)")
  const {id}=await f.create(),path='/rigs/'+id
  assert.equal(f.db.prepare('SELECT count(*) n FROM media_cleanup').get().n,0)
  assert.equal((await f.send('/media')).total,2)
  await f.send(path,'PATCH',{cover_media_id:'z'})
  await f.send(path,'PATCH',{media_ids:['z','p']})
  const rig=await f.send(path)
  assert.equal(rig.cover_media_id,'z')
  assert.deepEqual(rig.photos.map(p=>p.id),['z','p'])
  const other=await f.create({name:'共享图片',media_ids:['z']})
  await f.send(path,'PATCH',{media_ids:['p']})
  assert.equal((await f.send(path)).cover_media_id,'p')
  assert.deepEqual(f.deleted,[])
  await f.send('/rigs/'+other.id,'PATCH',{media_ids:['p']})
  assert.deepEqual(f.deleted.sort(),['z-thumb.jpg','z.jpg'])
  f.db.exec("INSERT INTO media_cleanup(object_key,media_id,ready_at) VALUES('p.jpg','p',0)")
  await f.send(path,'DELETE')
  await drainMediaCleanup(f.env,f.adapter)
  assert.equal((await f.send('/media')).total,1)
  assert.deepEqual(f.deleted.sort(),['z-thumb.jpg','z.jpg'])
})

test('EQUIP-23/24: rig filters and multi-field search read through all pages, use current components and hide deleted rigs',async t=>{
  const f=await fixture(t),{id}=await f.create({custom_parameters:[{label:'水层',value:'中下层'}]})
  const insert=f.db.prepare("INSERT INTO techniques(id,name,rig_type,created_at) VALUES(?,?,?,'2100-01-01')")
  for(let i=0;i<210;i++)insert.run('rig'+i,'旧钓组'+i,i%2?'ned':'weightless')
  const page=await f.send('/rigs?rig_type=texas&rig_type=ned&limit=1&offset=105')
  assert.equal(page.total,106)
  assert.deepEqual(page.counts.rig_type,{texas:1,ned:105,weightless:105})
  assert.equal(page.items[0].id,id)
  const search=async q=>f.send('/rigs?q='+encodeURIComponent(q))
  assert.equal((await search('  ＭＩＮＮＯＷ－１０  八字  abc   中下层 德州')).total,1)
  assert.equal((await f.send('/search?q=abc')).rigs[0].id,id)
  await f.send('/rigs/'+id,'PATCH',{components:[{slot:'lure',equipment_id:'b'}]})
  assert.equal((await search('Minnow-10')).total,0)
  assert.equal((await f.send('/search?q=abc')).rigs.length,0)
  assert.equal((await f.send('/search?q=blue')).rigs[0].subtitle,'亮片')
  assert.equal((await f.send('/rigs/'+id)).lure,'亮片')
  assert.equal((await search('亮片   BLUE')).total,1)
  await f.send('/rigs/'+id,'DELETE')
  assert.equal((await search('亮片')).total,0)
})

test('EQUIP-14: rollback and retry include composition, selected photos and receipt',async t=>{
  const f=await fixture(t),{id}=await f.create(),path='/rigs/'+id
  const old=await f.send(path)
  const key=crypto.randomUUID(),patch={notes:'修改',components:[{slot:'lure',equipment_id:'b'}],media_ids:['z']}
  f.db.exec("CREATE TRIGGER fail_rig BEFORE UPDATE OF is_cover ON rig_media BEGIN SELECT RAISE(ABORT,'test failure'); END")
  await f.send(path,'PATCH',patch,500,key)
  assert.deepEqual(await f.send(path),old)
  assert.equal(f.db.prepare('SELECT count(*) n FROM request_receipts WHERE request_key=?').get(key).n,0)
  f.db.exec('DROP TRIGGER fail_rig')
  await f.send(path,'PATCH',patch,200,key)
  const updated=await f.send(path)
  assert.deepEqual(updated.media_ids,['z'])
  assert.equal(updated.components[0].equipment_id,'b')
  const batch=f.adapter.batch.bind(f.adapter)
  f.adapter.batch=async statements=>{
    f.db.exec("UPDATE equipment SET removed_at='2026-12-13' WHERE id='a'")
    return batch(statements)
  }
  await f.send(path,'PATCH',{components:[{slot:'lure',equipment_id:'a'}]},409)
  assert.deepEqual((await f.send(path)).components,updated.components)
})

test('EQUIP-14/19: edits of historical untyped and fly rigs preserve hidden components until the type changes',async t=>{
  const f=await fixture(t)
  f.db.exec(`
    INSERT INTO equipment(id,title,equipment_type) VALUES('rod','旧竿','rod'),('reel','旧轮','reel');
    INSERT INTO techniques(id,name,rig_type,rod_equipment_id,reel_equipment_id) VALUES
      ('no-type','未归类','','rod','reel'),('old-fly','原飞蝇','fly','rod','reel');
    INSERT INTO rig_components(technique_id,slot,position,equipment_id,manual_text)
      SELECT id,'lure',0,'a',NULL FROM techniques
      UNION ALL SELECT id,'hook',1,NULL,'旧配钩' FROM techniques
      UNION ALL SELECT id,'weight',2,'w',NULL FROM techniques;
  `)
  for(const [id,type] of [['no-type',''],['old-fly','fly']]) {
    const path='/rigs/'+id
    const {id:catchId}=await f.fish(id)
    const uses=()=>f.db.prepare('SELECT equipment_id FROM catch_equipment_usage WHERE catch_id=? ORDER BY equipment_id').all(catchId).map(r=>r.equipment_id)
    const before=await f.send(path)
    await f.send(path,'PATCH',{name:before.name+'改名',rig_type:type||null,notes:'补图',media_ids:['p']})
    assert.deepEqual((await f.send(path)).components,before.components)
    await f.send(path,'PATCH',{rig_type:type||null,components:[{slot:'accessories',manual_text:'别针'}]})
    const updated=await f.send(path)
    assert.deepEqual(updated.components.slice(0,3),before.components)
    assert.equal(updated.components[3].manual_text,'别针')
    assert.deepEqual(uses(),['a','reel','rod','w'])
    await f.send(path,'PATCH',{rig_type:'weightless'})
    assert.deepEqual((await f.send(path)).components.map(p=>p.slot),['lure','hook','accessories'])
    assert.deepEqual(uses(),['a','reel','rod'])
  }
})

test('MAP-04/06/11 and LOC-10: marker previews, object counts and page results share the same catch scope',async t=>{
  const f=await fixture(t)
  const {id:texas}=await f.create({cover_media_id:'z'})
  const {id:ned}=await f.create({name:'桥下钓组',rig_type:'ned',components:[{slot:'lure',equipment_id:'b'}]})
  const {id:other}=await f.create({name:'同组异点',rig_type:'custom',components:[]})
  const {id:one}=await f.fish(texas,{marker_id:'m',equipment_ids:['a']})
  await f.fish(texas,{marker_id:'m'})
  await f.fish(ned,{marker_id:'m',preset_species_id:'culter-alburnus'})
  await f.fish(other,{marker_id:'n',equipment_ids:['a']})
  await f.fish(other,{equipment_ids:['a']})
  f.db.exec(`
    INSERT INTO equipment(id,title,equipment_type) VALUES ('old','旧竿','rod'),('outside','旧轮','reel');
    INSERT INTO media_links(id,media_id,equipment_id,position,role) VALUES
      ('second','z','a',1,'main'),('first','p','a',0,'angle'),('missing-main','p','old',0,'angle');
    UPDATE media_links SET role='angle' WHERE id='missing-main';
    INSERT INTO group_equipment(id,group_id,equipment_id,marker_id,name) VALUES
      ('legacy','g','old','m','旧竿'),('same','g','a','m','已有'),('different','g','outside','n','旧轮');
    INSERT INTO techniques(id,name,rig_type) VALUES('legacy','旧钓组','fly');
    INSERT INTO rig_media(technique_id,media_id,position) VALUES('legacy','p',0);
    INSERT INTO group_techniques(id,group_id,technique_id,marker_id,name) VALUES ('old','g','legacy','m','旧钓组');
    INSERT INTO loadouts(id,title) VALUES('kit','旧组合');
    INSERT INTO loadout_versions(id,loadout_id,version_number,title_snapshot,created_at)
      VALUES('v1','kit',1,'原组合','2025-10-05'),('v2','kit',2,'新组合','2026-01-01');
    INSERT INTO loadout_version_items(version_id,slot,equipment_id,snapshot)
      VALUES('v1','lure','a','{}'),('v2','reel','outside','{}');
    UPDATE markers SET notes='旧备注' WHERE id='m';
    BEGIN;
    INSERT INTO memory_posts(id,marker_id,date,cover_media_id,created_at)
      VALUES('regular','m','2026-11-01','p','2026-11-03'),('fuzzy','m',NULL,'p','2026-11-01'),
        ('nearby','n','2026-11-01','z','2026-11-01');
    INSERT INTO memory_post_media(post_id,media_id,position,marker_id) SELECT id,cover_media_id,0,marker_id FROM memory_posts;
    COMMIT;
  `)
  f.db.prepare("UPDATE catches SET loadout_version_id='v1',marker_id=NULL,spot_id='m',spot_snapshot='{}' WHERE id=?").run(one)
  const atM='?marker_id=m',gear='/equipment/dex'+atM,rigs='/rigs'+atM
  const ids=async path=>(await f.send(path)).items.map(item=>item.id).sort()
  assert.deepEqual(await ids('/records/posts'+atM),['regular'])
  assert.deepEqual(await ids(gear),['a','b','h','l','old','w'])
  assert.deepEqual(await ids(rigs),[texas,ned,'legacy'].sort())
  const snapshot=await f.send('/markers/m/record')
  assert.equal(snapshot.catches.length,3)
  assert.equal(snapshot.techniques[0].photo_media_id,'p')
  assert.equal(snapshot.equipment.find(e=>e.equipment_id==='old').photo_media_id,'p')
  const eq=await f.send(gear+'&equipment_type=lure&limit=1')
  assert.equal(eq.total,2)
  assert.equal(eq.has_more,true)
  assert.deepEqual(eq.counts.equipment_type,{lure:2,leader:1,accessory:2,rod:1})
  assert.deepEqual((await f.send(rigs+'&limit=1&offset=1')).counts.rig_type,{texas:1,ned:1,fly:1})
  const main=async (path,id,key)=>(await f.send(path)).items.find(item=>item.id===id)[key]
  assert.equal(await main(gear,'a','main_media_id'),'z')
  assert.equal(await main(gear,'old','main_media_id'),'p')
  assert.equal(await main(rigs,texas,'cover_media_id'),'z')
  assert.equal(await main(rigs,'legacy','cover_media_id'),'p')
  const source='&equipment_id=a'
  assert.equal((await f.send('/catches?equipment_id=a&limit=1')).total,4)
  assert.equal((await f.send('/catches'+atM+source+'&limit=1')).total,2)
  for(const key of [source,'&rig_id='+texas,'&preset_species_id=channa-argus']) {
    assert.deepEqual(await ids(gear+key),['a','h','l','w'])
    assert.deepEqual(await ids(rigs+key),[texas])
    assert.equal((await f.send(gear+key+'&q=blue')).total,0)
    assert.equal((await f.send(gear+key+'&status=active&equipment_type=accessory')).total,2)
    assert.deepEqual((await f.send(rigs+key+'&rig_type=ned')).counts.rig_type,{texas:1})
  }
  assert.deepEqual(await ids(gear+'&preset_species_id=culter-alburnus'),['b'])
  assert.deepEqual(await ids(rigs+source+'&rig_id='+ned),[])
  await f.send('/rigs/'+texas,'PATCH',{components:[]})
  assert.equal((await f.send('/catches'+atM+source)).total,1)
  assert.deepEqual(await ids(gear+source),['a'])
  assert.deepEqual(await ids(rigs+source),[texas])
  await f.send('/rigs/'+texas,'DELETE')
  await f.send('/equipment/a','DELETE')
  assert.deepEqual(await ids(gear+source),[])
  assert.deepEqual(await ids(rigs+source),[])
  assert.equal((await f.send('/catches'+atM+source)).total,1)
  f.db.exec("UPDATE markers SET removed_at='2026-12-13' WHERE id='m'")
  for(const path of ['/catches'+atM,'/records/posts'+atM,gear,rigs])assert.equal((await f.send(path)).total,0)
  assert.equal((await f.send('/catches/'+one)).marker_removed_at,'2026-12-13')
})
