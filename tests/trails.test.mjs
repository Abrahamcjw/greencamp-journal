import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from './support.mjs'
import { trailQuery,trailUrl } from '../shared/trails.ts'

const url='https://www.2bulu.com/track/t-test%252Fabc%253D.htm?from=share'
const track=[[120,31],[120.005,31.015],[120.01,31.01]]
const path='/trails/forest'
function preset(db){
  db.prepare("INSERT INTO trails(id,name,url,location,track,updated_at) VALUES('forest','林间步道','','西山',?,'2026-12-01')").run(JSON.stringify(track))
}
async function fixture(t) {
  const f=setup(t)
  const login=await f.login()
  const headers={Cookie:login.headers.get('Set-Cookie').split(';')[0],'X-CSRF-Token':(await login.json()).csrf_token}
  async function send(path,method='GET',body,status=200,key=crypto.randomUUID()){
    const response=await f.call(path,{method,headers:{...headers,'Content-Type':'application/json','X-Idempotency-Key':key},body:JSON.stringify(body)})
    const result=await response.json()
    assert.equal(response.status,status,JSON.stringify(result))
    return result
  }
  return {...f,send,headers}
}

test('两步路预设路线按顺序显示，逐点海拔与坐标对应，个人记录为空',async t=>{
  const {db,send}=await fixture(t)
  const {items}=await send('/trails')
  assert.deepEqual(items.slice(0,3).map(t=>[t.name,t.track.length,t.distance_km,t.ascent_m,Math.max(...t.elevations)]),[
    ['百丈岭探雪',940,10.54,968,1474.28],
    ['临安大树王国野路线',714,8.06,719,1155.86],
    ['大雷山',1402,13.58,1131,1238.47]
  ])
  for(const [i,item] of items.slice(0,3).entries()){
    const data=JSON.parse(db.prepare('SELECT profile FROM trails WHERE id=?').get(item.id).profile)
    assert.equal(data.waypoints.length,[28,13,127][i])
    assert.equal(data.samples.length,item.track.length)
    assert.deepEqual(item.elevations,data.samples.map(p=>p[0]))
    assert.ok(data.samples.every(([height,time,speed])=>[height,time,speed].every(Number.isFinite)))
    assert.equal(item.unlocked_on,null)
    assert.deepEqual(item.media_ids,[])
    assert.deepEqual(item.markers,[])
    assert.ok(!('profile' in item))
  }
})

test('图鉴只读权限，禁止新建、导入、删除和修改预设资料',async t=>{
  const {call,send,headers,env,db}=await fixture(t)
  assert.equal((await call('/trails')).status,401)
  env.PUBLIC_READ_ACCESS='true'
  assert.equal((await call('/trails')).status,200)
  assert.equal((await call(path,{method:'PATCH'})).status,401)
  assert.equal((await call(path,{method:'PATCH',headers:{Cookie:headers.Cookie}})).status,403)
  assert.equal((await send(trailQuery({trailId:'forest'}))).items.length,0)
  preset(db)
  await send('/trails','POST',{name:'林间步道',url},404)
  await send(path,'DELETE',undefined,404)
  for(const field of ['name','track','location','url','distance_km','ascent_m','profile','elevations']){
    await send(path,'PATCH',{revision:1,[field]:'修改'},400)
  }
  await send('/trails/unknown','PATCH',{revision:1,notes:'更新'},404)
  await send('/trails/options?kind=unknown','GET',undefined,400)
  const {items}=await send(trailQuery({},'西山'))
  assert.deepEqual(items[0].track,track)
  assert.equal(items[0].unlocked_on,null)
  assert.equal((await send('/search?q=西山')).trails[0].id,'forest')
  db.prepare("INSERT INTO trails(id,name,url,updated_at) VALUES('old','旧路线',?,'2026-12-01')").run(url)
  assert.equal(trailUrl((await send(trailQuery({trailId:'old'}))).items[0].url),url)
  assert.equal(trailUrl('https://other.example/a'),'')
})

test('解锁和照片可分开保存，调整顺序和移除后保留其他记录的照片',async t=>{
  const {db,send,env}=await fixture(t)
  preset(db)
  env.MEDIA={delete:async()=>{}}
  db.exec(`INSERT INTO media(id,object_key,content_type) VALUES('a','a','image/jpeg'),('b','b','image/jpeg');
    INSERT INTO trails(id,name,url,updated_at) VALUES('another','另一条路线','','2026-12-01');
    INSERT INTO trail_media VALUES('another','a',0);`)
  await send(path,'PATCH',{revision:1,unlocked_on:'2026-02-30'},400)
  await send(path,'PATCH',{revision:1,media_ids:['x']},404)
  await send(path,'PATCH',{revision:1,media_ids:['a','b']})
  const read=async()=> (await send(trailQuery({trailId:'forest'}))).items[0]
  assert.equal((await read()).unlocked_on,null)
  assert.equal((await send('/media')).total,2)
  await send(path,'PATCH',{revision:2,unlocked_on:'2026-12-08',hikers:' 小明 ',media_ids:['b','a']})
  const item=await read()
  assert.equal(item.unlocked_on,'2026-12-08')
  assert.equal(item.hikers,'小明')
  assert.deepEqual(item.media_ids,['b','a'])
  await send(path,'PATCH',{revision:3,unlocked_on:null})
  assert.equal((await read()).hikers,'')
  assert.deepEqual((await read()).media_ids,['b','a'])
  await send(path,'PATCH',{revision:4,media_ids:[]})
  assert.deepEqual(db.prepare('SELECT id FROM media').all().map(r=>r.id),['a'])
})

test('路线与标点、装备、清单、回忆双向关联，重复提交不重复保存，解除关联保留原资料',async t=>{
  const {db,send}=await fixture(t)
  preset(db)
  db.exec(`INSERT INTO groups(id,name,date) VALUES('g','周末','2026-05-01');
    INSERT INTO markers(id,group_id,name,kind,color,lat,lon) VALUES('a','g','林口','hike','#123456',31,120),('b','g','营地','camp','#123456',31,121);
    INSERT INTO media(id,object_key,content_type) VALUES('img','cover','image/jpeg');`)
  const gear=await send('/equipment','POST',{title:'登山包',equipment_type:'pack',parameters:{volume_l:40,weight_g:950}},201)
  const list=await send('/rigs','POST',{name:'露营装备',rig_type:'camping',media_ids:[],components:[{slot:'pack',equipment_id:gear.id},{slot:'shelter',manual_text:'双人帐'}]},201)
  const post=await send('/records/posts','POST',{date:'2026-12-10',body:'山林',media_ids:['img'],photo_marker_ids:['a']},201)
  const body={revision:1,markers:['b','a'],equipment:[gear.id],lists:[list.id],posts:[post.id]}
  for(const kind of ['equipment','lists','markers','posts']){
    const options=await send('/trails/options?kind='+kind)
    assert.ok(options.items.some(x=>x.id===body[kind][0]))
  }
  const token=crypto.randomUUID()
  const result=await send(path,'PATCH',body,200,token)
  assert.deepEqual(await send(path,'PATCH',body,200,token),result)
  for (const scope of [{},{markerId:'a'},{rigId:list.id},{equipmentId:gear.id},{postId:post.id},{trailId:result.id}]){
    const {items}=await send(trailQuery(scope,'营地'))
    assert.equal(items.length,1)
    assert.deepEqual(items[0].markers.map(m=>m.id),['b','a'])
    assert.equal(items[0].posts[0].cover,'img')
    assert.deepEqual(items[0].track,track)
  }
  assert.equal((await send('/summary')).trails,4)
  assert.equal((await send('/search?q=山林')).posts[0].id,post.id)
  assert.equal((await send('/records/posts?post_id='+post.id)).items[0].id,post.id)
  assert.equal((await send('/search?q=林间')).trails[0].id,result.id)
  assert.equal((await send('/records/posts/'+post.id)).trails[0].name,'林间步道')
  await send(path,'PATCH',{revision:2,equipment:[],notes:'过夜'})
  await send(path,'PATCH',{revision:1,notes:'旧版'},409)
  await send(path,'PATCH',{revision:3,markers:['missing'],notes:'未保存'},400)
  await send(path,'PATCH',{revision:3,markers:['a','a']},400)
  assert.equal((await send('/equipment/dex?marker_id=b')).items[0].id,gear.id)
  assert.equal((await send('/rigs?marker_id=b')).items[0].id,list.id)
  assert.equal((await send(trailQuery({equipmentId:gear.id}))).items[0].notes,'过夜')
  await send('/markers/b','DELETE')
  assert.equal((await send(trailQuery({trailId:'forest'}))).items[0].markers[0].removed,1)
  await send(path,'PATCH',{revision:3,markers:['b','a']})
  await send(path,'PATCH',{revision:4,markers:[],lists:[],posts:[]})
  assert.equal((await send(trailQuery({trailId:'forest'}))).items.length,1)
  assert.deepEqual((await send('/records/posts/'+post.id)).trails,[])
  assert.equal((await send('/rigs/'+list.id)).name,'露营装备')
  assert.equal((await send('/equipment/'+gear.id)).equipment.title,'登山包')
  assert.equal(db.prepare('SELECT count(*) n FROM markers WHERE removed_at IS NULL').get().n,1)
})

test('路线标点与地图共用编号，重试不重复，未知路线不写入',async t=>{
  const {db,send}=await fixture(t)
  preset(db)
  const body={name:'山脊',kind:'pin',color:'#123456',group_id:null,lat:31,lon:120,trail_id:'forest'}
  const key=crypto.randomUUID()
  const result=await send('/markers','POST',body,201,key)
  assert.deepEqual(await send('/markers','POST',body,201,key),result)
  const trail=(await send('/trails?trailId=forest')).items.find(x=>x.id==='forest')
  assert.equal(trail.revision,2)
  assert.deepEqual(trail.markers.map(m=>[m.id,m.lon,m.lat]),[[result.marker_id,120,31]])
  await send('/markers','POST',{...body,trail_id:'unknown'},404)
  assert.equal(db.prepare("SELECT count(*) n FROM markers WHERE name='山脊'").get().n,1)
})
