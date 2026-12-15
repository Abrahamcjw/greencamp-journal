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
test('all six equipment types accept contract fields and reject range, step, enum, text and unknown keys',async t=>{
  const f=await fixture(t)
  const cases=[['rod',{length_m:2.13,power:'ML',action:'extra_fast',sections:2,material:'carbon'},[{length_m:.09},{length_m:10.01},{length_m:2.135},{power:'XXH'},{action:'other'},{sections:1.5},{sections:11},{material:'x'.repeat(61)}]],['reel',{reel_type:'spinning',gear_ratio:'5.2:1',max_drag_kg:4.1,weight_g:180,bearing_count:6},[{reel_type:'rod'},{max_drag_kg:4.15},{weight_g:20001},{bearing_count:-1},{gear_ratio:'x'.repeat(31)}]],['main_line',{line_type:'pe',diameter_mm:.12,strength_lb:12.5,length_m:150,color:'red'},[{diameter_mm:.001},{strength_lb:1.25},{length_m:1.1},{color:'x'.repeat(41)}]],['leader',{material:'fluorocarbon',diameter_mm:.3,strength_lb:8,length_m:1.5},[{material:'pe'},{length_m:1.1},{length_m:1000.5}]],['lure',{lure_type:'minnow',length_mm:100,weight_g:12.3,diving_depth_m:1.5,hook_size:'6'},[{lure_type:'rod'},{length_mm:1.2},{weight_g:-1},{diving_depth_m:100.1},{hook_size:'x'.repeat(31)}]],['accessory',{},[{length_m:1}]]]
  for(const [type,parameters,invalids] of cases){
    const id=await f.make({equipment_type:type,parameters});assert.deepEqual((await f.get('/equipment/'+id)).equipment.parameters,parameters)
    for(const bad of [...invalids,{unknown:1},[],null])assert.equal((await f.write('/equipment','POST',{title:'bad',equipment_type:type,parameters:bad})).status,400,JSON.stringify([type,bad]))
  }
  for(const type of ['all','line','unassigned','__proto__'])assert.equal((await f.write('/equipment','POST',{title:'bad',equipment_type:type})).status,400)
  assert.equal((await f.get('/equipment/dex')).items.length,6)
})
test('owners, title fallback, price, custom parameters, filters and type change',async t=>{
  const f=await fixture(t),key=crypto.randomUUID(),o=await f.send('/equipment/owners','POST',{name:' Alice '},key,201)
  assert.deepEqual(await f.send('/equipment/owners','POST',{name:' Alice '},key,201),o)
  await f.send('/equipment/owners/'+o.id,'PATCH',{name:'Bob'})
  assert.deepEqual(await f.get('/equipment/owners'),{items:[{id:o.id,name:'Bob'}],last_owner_id:null})
  for(const name of [' ', 'x'.repeat(81)])assert.equal((await f.write('/equipment/owners','POST',{name})).status,400)
  assert.equal((await f.write('/equipment/owners/missing','PATCH',{name:'new'})).status,404)
  const a=await f.make({title:' ',brand:'Shimano',model:'Z',owner_id:o.id,price_minor:12345,currency:'CNY',purchased_at:'2024-02-29',parameters:{length_m:1.1},custom_parameters:[{label:' ',value:' '},{label:' test ',value:' value '}]})
  const b=await f.make({title:'line',equipment_type:'main_line'}),c=await f.make({title:'leader',equipment_type:'leader'})
  const detail=await f.get('/equipment/'+a);assert.equal(detail.equipment.title,'Shimano Z');assert.equal(detail.equipment.currency,'CNY');assert.equal(detail.equipment.price_minor,12345);assert.deepEqual(detail.equipment.custom_parameters,[{label:'test',value:'value'}]);assert.equal(detail.owner.name,'Bob');assert.equal(detail.events[0].occurred_at,'2024-02-29')
  assert.deepEqual((await f.get('/equipment/dex?equipment_type=line')).items.map(r=>r.id).sort(),[b,c].sort())
  assert.deepEqual((await f.get('/equipment/dex?owner_id=unassigned')).items.map(r=>r.id).sort(),[b,c].sort())
  assert.equal((await f.get('/equipment/dex?equipment_type=rod&owner_id='+o.id+'&q=SHIMANO&status=active')).items[0].id,a)
  for(const bad of [{currency:'USD'},{price_minor:-1},{price_minor:1.5},{price_minor:'100'},{purchased_at:'2025-02-29'},{custom_parameters:[{label:'x',value:''}]},{custom_parameters:[{label:'x',value:1}]},{title:'',brand:'',model:''},{title:'x'.repeat(161)},{status:'sold'}])assert.equal((await f.write('/equipment/'+a,'PATCH',bad)).status,400)
  assert.equal((await f.write('/equipment/'+a,'PATCH',{owner_id:'missing'})).status,404)
  await f.send('/equipment/'+a,'PATCH',{equipment_type:'reel',owner_id:null,price_minor:null,purchased_at:'2026-01-01'})
  const after=await f.get('/equipment/'+a);assert.deepEqual(after.equipment.parameters,{});assert.equal(after.equipment.owner_id,null);assert.equal(after.events[0].occurred_at,'2026-01-01')
})
test('single save creates purchased event and ordered photos; patch preserves links, updates cover and cleanup',async t=>{
  const f=await fixture(t),a=await f.media(),b=await f.media(),c=await f.media(),key=crypto.randomUUID(),data={title:'rod',equipment_type:'rod',media:[{media_id:a},{media_id:b,role:'main',caption:'cover'}]}
  const r=await f.send('/equipment','POST',data,key,201),path='/equipment/'+r.id
  assert.deepEqual(await f.send('/equipment','POST',data,key,201),r);assert.equal((await f.write('/equipment','POST',{...data,title:'different'},key)).status,409)
  const first=await f.get(path);assert.equal(first.events.length,1);assert.equal(first.events[0].event_type,'purchased');assert.equal(first.media[1].role,'main');const link=first.media[1].id
  await f.send(path,'PATCH',{title:'updated',media:[{media_id:c,role:'main'},{media_id:b,role:'detail',caption:'retained'}]})
  const after=await f.get(path);assert.equal(after.equipment.title,'updated');assert.equal(after.media[0].role,'main');assert.equal(after.media[1].id,link);assert.equal(after.media[1].caption,'retained');assert.equal(f.objects.size,2)
  for(const media of [[{media_id:b},{media_id:b}],[{media_id:b,role:'main'},{media_id:c,role:'main'}],[{media_id:b,role:'bad'}]])assert.equal((await f.write(path,'PATCH',{media})).status,400)
  assert.equal((await f.write(path,'PATCH',{media:[{media_id:'missing'}]})).status,404)
  await f.send(path,'PATCH',{notes:'only notes'});assert.equal((await f.get(path)).media.length,2)
  await f.send(path,'PATCH',{media:[]});assert.equal(f.objects.size,0);assert.deepEqual((await f.get(path)).media,[])
})
test('all seven event mappings and rollback of event with status, including retry',async t=>{
  const f=await fixture(t),key=await f.make(),path='/equipment/'+key,events={purchased:'active',maintenance:'maintenance',repaired:'active',retired:'retired',sold:'sold',lost:'lost',reactivated:'active'}
  for(const [type,status] of Object.entries(events)){
    const data={event_type:type,occurred_at:'2026-02-01',notes:type},requestKey=crypto.randomUUID(),r=await f.send(path+'/events','POST',data,requestKey,201)
    assert.deepEqual(await f.send(path+'/events','POST',data,requestKey,201),r)
    const d=await f.get(path);assert.equal(d.equipment.status,status);assert.equal(d.events.find(e=>e.id===r.id).status_after,status)
  }
  assert.equal((await f.get(path)).events.length,8)
  for(const bad of [{event_type:'active',occurred_at:'2026-02-01'},{event_type:'lost',occurred_at:'bad'},{event_type:'lost',occurred_at:'2026-02-01',status_after:'active'}])assert.equal((await f.write(path+'/events','POST',bad)).status,400)
  f.db.exec("CREATE TRIGGER fail_status BEFORE UPDATE OF status ON equipment BEGIN SELECT RAISE(ABORT,'test failure'); END")
  const requestKey=crypto.randomUUID(),data={event_type:'lost',occurred_at:'2026-02-01'}
  assert.equal((await f.write(path+'/events','POST',data,requestKey)).status,500);assert.equal((await f.get(path)).events.length,8);assert.equal(f.scalar('SELECT count(*) FROM request_receipts WHERE request_key=?',requestKey),0)
  f.db.exec('DROP TRIGGER fail_status');await f.send(path+'/events','POST',data,requestKey,201);assert.equal((await f.get(path)).equipment.status,'lost')
})
test('soft delete retains direct usage, events and historical version references; relations deduplicate and order',async t=>{
  const f=await fixture(t),a=await f.media(),b=await f.media(),id=await f.make({media:[{media_id:a},{media_id:b}]}),path='/equipment/'+id
  f.db.exec("INSERT INTO loadouts(id,title) VALUES('l','combo'); INSERT INTO loadout_versions(id,loadout_id,version_number,title_snapshot,created_at) VALUES('v','l',1,'old','2026-01-01'); INSERT INTO groups(id,name,date,loadout_version_id) VALUES('g1','first','2026-01-01','v'),('g2','second','2026-01-02',NULL); INSERT INTO catches(id,group_id,name,loadout_version_id) VALUES('c1','g1','fish','v'),('c2','g2','fish','v')")
  f.db.prepare("INSERT INTO loadout_version_items(version_id,slot,equipment_id,snapshot) VALUES('v','rod',?,?)").run(id,JSON.stringify({title:'old rod'}))
  f.db.prepare("INSERT INTO media_links(id,media_id,version_id,slot,role,position) VALUES('history',?,'v','rod','main',0)").run(a)
  await f.send('/trips/g1/equipment','PUT',{equipment_ids:[id]});await f.send('/trips/g2/equipment','PUT',{equipment_ids:[id]})
  f.db.exec("INSERT INTO loadout_versions(id,loadout_id,version_number,title_snapshot,created_at) VALUES('v2','l',2,'new','2026-02-01')");f.db.prepare("INSERT INTO loadout_version_items(version_id,slot,equipment_id,snapshot) VALUES('v2','rod',?,?)").run(id,'{}')
  const first=await f.get(path);assert.deepEqual(first.relations.trips.map(r=>r.id),['g2','g1']);assert.deepEqual(first.relations.catches.map(r=>r.id),['c2','c1']);assert.equal(first.relations.loadouts.length,1);assert.deepEqual(first.relations.loadouts[0].versions.map(v=>v.version_id),['v2','v']);assert.equal(first.relations.catches[0].version_number,1)
  assert.equal((await f.write(path,'PATCH',{equipment_type:'reel'})).status,409)
  const key=crypto.randomUUID(),r=await f.send(path,'DELETE',undefined,key);assert.deepEqual(await f.send(path,'DELETE',undefined,key),r)
  assert.equal((await f.get('/equipment/dex')).items.length,0);const d=await f.get(path);assert.ok(d.equipment.removed_at);assert.equal(d.equipment.status,'active');assert.equal(d.events.length,1);assert.deepEqual(d.media,[]);assert.deepEqual(d.relations.trips,first.relations.trips);assert.equal(f.objects.size,1)
  assert.equal(f.scalar("SELECT media_id FROM media_links WHERE id='history'"),a);assert.equal(f.scalar("SELECT snapshot FROM loadout_version_items WHERE version_id='v'"),'{"title":"old rod"}')
  assert.equal((await f.get('/trips/g1')).equipment[0].equipment_id,id);assert.equal((await f.write(path,'PATCH',{title:'new'})).status,404);assert.equal((await f.write(path+'/events','POST',{event_type:'sold',occurred_at:'2026-02-01'})).status,404)
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(),[])
})
test('create and patch failures roll back all writes and receipts; cleanup can retry',async t=>{
  const f=await fixture(t),a=await f.media(),b=await f.media(),key=crypto.randomUUID(),data={title:'rod',equipment_type:'rod',media:[{media_id:a}]}
  f.db.exec("CREATE TRIGGER fail_photo BEFORE INSERT ON media_links WHEN NEW.equipment_id IS NOT NULL BEGIN SELECT RAISE(ABORT,'test failure'); END")
  assert.equal((await f.write('/equipment','POST',data,key)).status,500);assert.equal(f.scalar('SELECT count(*) FROM equipment'),0);assert.equal(f.scalar('SELECT count(*) FROM equipment_events'),0);assert.equal(f.scalar('SELECT count(*) FROM request_receipts WHERE request_key=?',key),0)
  f.db.exec('DROP TRIGGER fail_photo');const r=await f.send('/equipment','POST',data,key,201),path='/equipment/'+r.id
  f.db.exec("CREATE TRIGGER fail_photo BEFORE UPDATE OF role ON media_links WHEN NEW.equipment_id IS NOT NULL BEGIN SELECT RAISE(ABORT,'test failure'); END")
  const patchKey=crypto.randomUUID(),patch={title:'changed',media:[{media_id:b}]};assert.equal((await f.write(path,'PATCH',patch,patchKey)).status,500)
  const old=await f.get(path);assert.equal(old.equipment.title,'rod');assert.equal(old.media[0].media_id,a);assert.equal(f.scalar('SELECT count(*) FROM request_receipts WHERE request_key=?',patchKey),0)
  f.db.exec('DROP TRIGGER fail_photo');const del=f.env.MEDIA.delete;f.env.MEDIA.delete=async()=>{throw Error('offline')}
  assert.equal((await f.write(path,'PATCH',patch,patchKey)).status,503);assert.equal((await f.get(path)).media[0].media_id,b);assert.equal(f.scalar('SELECT count(*) FROM media_cleanup WHERE media_id=?',a),1)
  f.env.MEDIA.delete=del;await f.send(path,'PATCH',patch,patchKey);assert.equal(f.objects.size,1)
})
test('stale equipment edit and stale photo state reject without overwriting concurrent change',async t=>{
  const f=await fixture(t),id=await f.make(),path='/equipment/'+id,a=await f.media(),batch=f.adapter.batch.bind(f.adapter)
  let once=true;f.adapter.batch=async statements=>{if(once){once=false;f.db.prepare('UPDATE equipment SET notes=? WHERE id=?').run('concurrent',id)}return batch(statements)}
  assert.equal((await f.write(path,'PATCH',{title:'stale'})).status,409);assert.equal((await f.get(path)).equipment.notes,'concurrent')
  await f.send(path,'PATCH',{media:[{media_id:a}]});once=true;f.adapter.batch=async statements=>{if(once){once=false;f.db.prepare('UPDATE media_links SET caption=? WHERE equipment_id=?').run('concurrent',id)}return batch(statements)}
  assert.equal((await f.write(path,'PATCH',{media:[]})).status,409);assert.equal((await f.get(path)).media[0].caption,'concurrent')
})
test('equipment and owner routes enforce login, CSRF and write keys',async t=>{
  const f=await fixture(t),id=await f.make(),path='/equipment/'+id
  for(const p of ['/equipment/dex',path,'/equipment/owners'])assert.equal((await f.call(p)).status,401)
  for(const [p,m,d] of [['/equipment','POST',{title:'x',equipment_type:'rod'}],[path,'PATCH',{title:'x'}],[path,'DELETE'],[path+'/events','POST',{event_type:'lost',occurred_at:'2026-01-01'}],['/equipment/owners','POST',{name:'x'}],['/equipment/owners/x','PATCH',{name:'x'}],['/equipment/owners/x','DELETE']]){
    assert.equal((await f.write(p,m,d,undefined,{})).status,401);assert.equal((await f.write(p,m,d,undefined,{Cookie:f.auth.Cookie})).status,403);assert.equal((await f.write(p,m,d,'invalid')).status,400)
  }
  assert.equal((await f.get('/equipment/dex')).items.length,1)
  assert.equal(f.scalar("SELECT count(*) FROM pragma_table_list WHERE schema='main' AND strict=1"),33)
  assert.equal(f.scalar("SELECT count(*) FROM sqlite_master WHERE type='trigger'"),27)
})

test('EQUIP-05 records all six current states without replacing purchase or historical events',async t=>{
  const f=await fixture(t),key=await f.make(),path='/equipment/'+key
  const retired=await f.send(path+'/events','POST',{event_type:'retired',occurred_at:'2020-01-01'},undefined,201)
  for(const status of ['active','sold','maintenance','idle','lost','damaged']) {
    const data={status,occurred_at:'2026-02-28',notes:'保存状态'},token=crypto.randomUUID()
    const event=await f.send(path+'/events','POST',data,token,201)
    assert.deepEqual(await f.send(path+'/events','POST',data,token,201),event)
    const detail=await f.get(path)
    assert.equal(detail.equipment.status,status)
    const row=detail.events.find(e=>e.id===event.id)
    assert.equal(row.status_after,status)
    assert.equal(row.notes,'保存状态')
    assert.equal(row.occurred_at,'2026-02-28')
  }
  const {events}=await f.get(path)
  assert.equal(events.length,8)
  assert.equal(events.filter(e=>e.event_type==='purchased').length,1)
  assert.equal(events.find(e=>e.id===retired.id).status_after,'retired')
  for(const data of [{status:'retired'},{status:'active',event_type:'lost'},{status:'active',occurred_at:'2026-02-29'}])
    await f.send(path+'/events','POST',{occurred_at:'2026-02-28',...data},undefined,400)
})

test('EQUIP-08 to 13: matching presets, inactive lure fields and category-specific numbers',async t=>{
  const f=await fixture(t)
  const cases=[
    ['rod',{sections:'两本半',action:'RF',power:'ML',line_weight:'8~12',lure_weight:'3~10'}],
    ['reel',{reel_type:'drum',size:'2000',bearing_count:4}],
    ['main_line',{line_number:.8,strand_count:8,line_type:'pe'}],
    ['leader',{line_number:2.5,material:'nylon'}],
    ['lure',{lure_family:'软虫',lure_type:'多足虫',pack_count:10,buoyancy:'缓沉（SS）'}],
    ['lure',{lure_family:'硬饵',lure_type:'米诺',hook_size:'#3',diving_depth_m:1.8}],
    ['lure',{lure_family:'金属饵',lure_type:'金属VIB',hook_size:'1/0'}],
    ['lure',{lure_family:'复合饵',lure_type:'雷蛙',buoyancy:'浮水（F）'}],
    ['accessory',{}]
  ]
  for(const [equipment_type,parameters] of cases) {
    const id=await f.make({equipment_type,parameters})
    assert.deepEqual((await f.get('/equipment/'+id)).equipment.parameters,parameters)
  }
  for(const [equipment_type,parameters] of [
    ['rod',{action:'X'}],['reel',{reel_type:'drumm'}],['main_line',{strand_count:2.5}],
    ['leader',{strand_count:8}],['leader',{line_number:-1}],['accessory',{length_m:1}],
    ['lure',{lure_family:'软虫',lure_type:'雷蛙'}],['lure',{lure_family:'软虫',lure_type:'T尾',hook_size:'1/0'}],
    ['lure',{lure_family:'硬饵',lure_type:'波爬',diving_depth_m:1.5}],
    ['lure',{lure_family:'复合饵',lure_type:'复合亮片',buoyancy:'浮水（F）'}],
    ['lure',{lure_family:'金属饵',lure_type:'铁板',pack_count:3}],['lure',{buoyancy:'浮水（F）'}]
  ]) await f.send('/equipment','POST',{title:'测试',equipment_type,parameters},undefined,400)
})

test('EQUIP-23/24: filters exclude their own facet, search ranks names, models, prefixes, fragments and specifications before paging',async t=>{
  const f=await fixture(t)
  f.db.exec("INSERT INTO equipment_owners(id,name) VALUES('p','甲'),('q','乙')")
  const insert=f.db.prepare('INSERT INTO equipment(id,title,model,equipment_type,status,owner_id,brand,parameters) VALUES(?,?,?,?,?,?,?,?)')
  for(let i=0;i<205;i++)insert.run('r'+i,'A'+i,'','rod','active','q','','{}')
  insert.run('model','Z1','Ｚ－８','lure','idle','p','Ｐｅａｒｌ','{"lure_family":"软虫","lure_type":"T尾","pack_count":3}')
  insert.run('name','Z-8','','lure','idle','p','','{}')
  insert.run('prefix','Z-8S','','reel','damaged','p','','{}')
  insert.run('partial','AZ-8','','reel','sold',null,'','{}')
  insert.run('spec','ABC','','rod','idle',null,'','{"material":"z-8"}')
  const page=await f.get('/equipment/dex?owner_id=p&owner_id=unassigned&equipment_type=lure&equipment_type=reel&status=idle&status=sold&limit=1')
  assert.equal(page.total,3)
  assert.deepEqual(page.counts,{owner_id:{p:2,unassigned:1},equipment_type:{rod:1,lure:2,reel:1},status:{idle:2,sold:1,damaged:1}})
  const q='/equipment/dex?q='+encodeURIComponent('  ｚ-8  ')
  const ranked=await f.get(q)
  assert.deepEqual(ranked.items.map(e=>e.id),['name','model','prefix','partial','spec'])
  assert.equal((await f.get(q+'&limit=1&offset=4')).items[0].id,'spec')
  const terms=await f.get('/equipment/dex?q='+encodeURIComponent('  pearL   软虫　T尾   3 '))
  assert.deepEqual(terms.items.map(e=>e.id),['model'])
  assert.equal((await f.get('/equipment/dex?q='+encodeURIComponent('3个 软虫'))).items[0].id,'model')
  assert.ok((await f.get('/equipment/dex?q=pea')).suggestions.includes('Ｐｅａｒｌ'))
  assert.equal((await f.get(q+'&equipment_type=leader')).total,0)
  await f.send('/equipment/model','DELETE')
  assert.equal((await f.get('/equipment/dex?q=pearl')).total,0)
})

test('EQUIP-07: 145 photos remain ordered with one cover, stable links and a bounded batch',async t=>{
  const f=await fixture(t)
  const insert=f.db.prepare("INSERT INTO media(id,object_key,content_type,time,lat,lon) VALUES(?,?,'image/jpeg','2026-12-12',31,120)")
  const pictures=Array.from({length:145},(_,i)=>{insert.run('photo'+i,'file'+i);return {media_id:'photo'+i}})
  const batch=f.adapter.batch.bind(f.adapter)
  f.adapter.batch=async statements=>{assert.ok(statements.length<20);return batch(statements)}
  const id=await f.make({media:pictures}),path='/equipment/'+id
  const old=(await f.get(path)).media
  pictures.reverse()
  pictures[34].role='main'
  await f.send(path,'PATCH',{media:pictures})
  const current=(await f.get(path)).media
  assert.deepEqual(current.map(row=>row.id),old.reverse().map(row=>row.id))
  assert.equal(current[34].role,'main')
  assert.equal(current.filter(row=>row.role==='main').length,1)
  assert.deepEqual([current[0].time,current[0].lat,current[0].lon],['2026-12-12',31,120])
})

test('EQUIP-12: updating an untyped old lure preserves saved depth and hook size without enabling new hidden values',async t=>{
  const f=await fixture(t),p=await f.media()
  const old={diving_depth_m:2.2,hook_size:'2/0'}
  f.db.prepare("INSERT INTO equipment(id,title,equipment_type,parameters) VALUES('legacy','旧饵','lure',?)").run(JSON.stringify(old))
  const path='/equipment/legacy'
  await f.send(path,'PATCH',{title:'改名',media:[{media_id:p}]})
  assert.deepEqual((await f.get(path)).equipment.parameters,old)
  await f.send(path,'PATCH',{parameters:{...old,color:'白色'}})
  await f.send(path,'PATCH',{parameters:{...old,hook_size:'4/0'}},undefined,400)
  await f.send('/equipment','POST',{title:'新饵',equipment_type:'lure',parameters:old},undefined,400)
})

test('EQUIP-19: old rod and reel links protect categories and parameters before and after rig deletion',async t=>{
  const f=await fixture(t)
  const rod=await f.make({parameters:{length_m:1.9}}),reel=await f.make({equipment_type:'reel',parameters:{size:'2000'}})
  f.db.prepare("INSERT INTO techniques(id,name,rod_equipment_id,reel_equipment_id) VALUES('old','旧钓组',?,?)").run(rod,reel)
  for(const removed of [false,true]) {
    if(removed)await f.send('/rigs/old','DELETE')
    for(const id of [rod,reel]) {
      const path='/equipment/'+id
      const before=await f.get(path)
      const result=await f.send(path,'PATCH',{equipment_type:'lure',parameters:{}},undefined,409)
      assert.equal(result.error.code,'EQUIPMENT_TYPE_IN_USE')
      assert.deepEqual(await f.get(path),before)
    }
  }
  await f.send('/equipment/'+rod,'PATCH',{title:'改名'})
  assert.equal((await f.get('/rigs/old')).rod_title,'改名')
})

test('EQUIP-19: a legacy rig link added during a category change aborts the write and its receipt',async t=>{
  const f=await fixture(t),batch=f.adapter.batch.bind(f.adapter)
  const id=await f.make({parameters:{length_m:2.1}}),path='/equipment/'+id,token=crypto.randomUUID()
  const before=await f.get(path)
  f.adapter.batch=async statements=>{
    f.db.prepare("INSERT INTO techniques(id,name,rod_equipment_id,removed_at) VALUES('old','旧钓组',?,'2026-12-12')").run(id)
    return batch(statements)
  }
  const result=await f.send(path,'PATCH',{equipment_type:'lure',parameters:{}},token,409)
  assert.equal(result.error.code,'RECORD_CHANGED')
  assert.deepEqual(await f.get(path),before)
  assert.equal(f.scalar('SELECT count(*) FROM request_receipts WHERE request_key=?',token),0)
})
