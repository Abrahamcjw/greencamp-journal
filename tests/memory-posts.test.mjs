import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, readdirSync } from 'node:fs'
import { setup } from './support.mjs'
import { drainMediaCleanup } from '../server/media-cleanup.ts'

const posts = '/records/posts'
const date = '2026-12-13'
const legacy = `
  INSERT INTO groups(id,name,date) VALUES('g','河道','2026-05-01'),('g2','湖泊','2026-05-01');
  INSERT INTO markers(id,group_id,name,kind,color,lat,lon,notes)
  VALUES('m','g','北岸','fish','#123456',31,120,'旧文字'),('m2','g2','南岸','waves','#abcdef',31,121,'');
  INSERT INTO media(id,object_key,thumb_object_key,content_type)
  VALUES('a','a.full','a.small','image/jpeg'),('b','b.full','b.small','image/jpeg'),('c','c.full',NULL,'image/jpeg');
  INSERT INTO media_links(id,media_id,group_id,marker_id,position) VALUES('old','a','g','m',0);
`

async function fixture(t) {
  const f = setup(t)
  f.db.exec(legacy)
  const removed = new Set()
  f.env.MEDIA = { async delete(key) { removed.add(key) } }
  const login = await f.login()
  const headers = { Cookie: login.headers.get('Set-Cookie').split(';')[0], 'X-CSRF-Token': (await login.json()).csrf_token }
  const request = (path, method, data, key = crypto.randomUUID()) => f.call(path, {
    method, headers: { ...headers, 'Content-Type': 'application/json', 'X-Idempotency-Key': key },
    body: data === undefined ? undefined : JSON.stringify(data)
  })
  async function send(path, method='GET', data, status=200, key) {
    const res = await request(path, method, data, key)
    const result = await res.json()
    assert.equal(res.status, status, JSON.stringify(result))
    return result
  }
  const create = (data, key) => send(posts, 'POST', data, 201, key)
  const scalar = (sql, ...args) => Object.values(f.db.prepare(sql).get(...args) ?? {})[0]
  return { ...f, send, create, headers, request, removed, scalar }
}

test('0013 keeps historic notes, photo links, covers and media unchanged without generating posts', t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec('PRAGMA foreign_keys=ON')
  const dir = new URL('../migrations/', import.meta.url)
  const run = name => db.exec(readFileSync(new URL(name, dir), 'utf8'))
  for (const name of readdirSync(dir).filter(s => s.endsWith('.sql') && s < '0013').sort()) run(name)
  db.exec(legacy)
  const existing = () => ['groups','markers','media','media_links','media_cleanup'].map(table =>
    db.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all())
  const before = existing()
  db.exec('BEGIN')
  run('0013_memory_posts.sql')
  db.exec('COMMIT')
  assert.deepEqual(existing(), before)
  assert.deepEqual(db.prepare('SELECT * FROM memory_posts').all(), [])
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
  assert.throws(() => db.exec("INSERT INTO memory_posts(id,cover_media_id,created_at) VALUES('bad','a','now')"), /FOREIGN KEY/)
})

test('posts require a session, CSRF, a write key and valid fields for creation or editing', async t => {
  const f = await fixture(t)
  assert.equal((await f.call(posts)).status, 401)
  assert.equal((await f.call(posts, { method: 'POST' })).status, 401)
  assert.equal((await f.call(posts, { method: 'POST', headers: { Cookie: f.headers.Cookie } })).status, 403)
  const data = { media_ids: ['b'] }
  assert.equal((await f.call(posts, { method: 'POST', headers: { ...f.headers, 'Content-Type': 'application/json' }, body: JSON.stringify(data) })).status, 400)
  for (const input of [{}, {body:'缺图'}, {media_ids:[]}, {media_ids:['a','a']}, {media_ids:['']},
    {...data,date:'2026-02-29'}, {...data,body:3}, {...data,cover_media_id:'a'}, {...data,liked:true}, {...data,tags:[]}]) {
    await f.send(posts,'POST',input,400)
  }
  await f.send(posts,'POST',{media_ids:['absent']},404)
  await f.send(posts,'POST',{...data,marker_id:'missing'},404)
  assert.equal(f.scalar('SELECT count(*) FROM memory_posts'),0)
  const {id} = await f.create(data)
  const path = posts + '/' + id
  for (const patch of [{},{media_ids:[]},{liked:1},{cover_media_id:'a'},{date:'13-12-2026'},{marker_id:''}]) {
    await f.send(path,'PATCH',patch,400)
  }
  await f.send(path,'PATCH',{media_ids:['missing']},404)
  assert.deepEqual((await f.send(path)).media_ids,['b'])
})

test('independent posts, fuzzy archive, edits, likes and cover fallback preserve identity and photo order', async t => {
  const f = await fixture(t)
  const {id} = await f.create({body:'第一行\n第二行', media_ids:['a','b','c']})
  const path = posts + '/' + id
  const original = await f.send(path)
  assert.equal(original.fuzzy,true)
  assert.equal(original.cover_media_id,'a')
  assert.equal(original.like_count,0)
  assert.equal((await f.send(posts)).total,0)
  await f.send(path,'PATCH',{marker_id:'m',liked:true,cover_media_id:'c'})
  const other = await f.create({marker_id:'m',date,media_ids:['a']})
  assert.equal((await f.send(posts)).total,1)
  assert.equal((await f.send(posts+'?scope=fuzzy')).items[0].id,id)
  await f.send(path,'PATCH',{date})
  assert.equal((await f.send(posts+'?scope=fuzzy')).total,0)
  assert.equal((await f.send(posts)).total,2)
  assert.notEqual(id,other.id)
  const expected = {...original,photos:original.photos.map(photo=>({...photo,marker_id:'m',marker_name:'北岸'})),liked:true,like_count:1,marker_id:'m',marker_name:'北岸',date,cover_media_id:'c',fuzzy:false}
  assert.deepEqual(await f.send(path),expected)
  await f.send(path,'PATCH',{media_ids:['c','b','a'],liked:true})
  assert.deepEqual(await f.send(path),{...expected,media_ids:['c','b','a'],photos:[...expected.photos].reverse()})
  await f.send(path,'PATCH',{media_ids:['b','a'],liked:false,date:null})
  assert.deepEqual(await f.send(path),{...expected,media_ids:['b','a'],photos:expected.photos.slice(0,2).reverse(),cover_media_id:'b',liked:false,like_count:0,date:null,fuzzy:true})
  await f.send(path,'PATCH',{date,marker_id:null})
  assert.equal((await f.send(path)).fuzzy,true)
  assert.equal(f.scalar("SELECT notes FROM markers WHERE id='m'"),'旧文字')
  assert.equal(f.scalar("SELECT cover_media_link_id FROM markers WHERE id='m'"),'old')
  assert.equal(f.scalar("SELECT cover_media_link_id FROM groups WHERE id='g'"),'old')
  assert.equal((await f.send(posts+'/'+other.id)).cover_media_id,'a')
})

test('regular, fuzzy, location and independent search results are filtered before paging', async t => {
  const f = await fixture(t)
  const list = async query => f.send(posts + '?' + new URLSearchParams(query))
  const data = {marker_id:'m',date,media_ids:['a','b'],body:'早上'}
  const a = await f.create(data), b = await f.create({...data,body:'傍晚'})
  const c = await f.create({...data,date:'2026-11-30',marker_id:'m2'})
  const d = await f.create({...data,date:null}), e = await f.create({...data,marker_id:null})
  assert.deepEqual((await list({scope:'fuzzy'})).items.map(p=>p.id),[e.id,d.id])
  const first = await list({limit:1})
  assert.equal(first.total,3)
  assert.equal(first.has_more,true)
  assert.equal(first.next_offset,1)
  assert.equal(first.items[0].id,b.id)
  assert.deepEqual((await list({order:'asc',offset:1})).items.map(p=>p.id),[a.id,b.id])
  assert.deepEqual((await list({order:'created'})).items.map(p=>p.id),[c.id,b.id,a.id])
  assert.deepEqual((await list({order:'created',limit:1,offset:1})).items.map(p=>p.id),[b.id])
  assert.deepEqual((await list({order:'created',marker_id:'m',from:date})).items.map(p=>p.id),[b.id,a.id])
  assert.equal((await list({offset:8})).total,3)
  assert.equal((await list({marker_id:'m',from:date,to:date})).total,2)
  assert.equal((await list({marker_id:''})).total,0)
  assert.equal((await list([['marker_id','m'],['marker_id','m2']])).total,3)
  assert.equal((await list({q:'北岸',marker_id:'m2',to:'2000-01-01'})).total,2)
  assert.equal((await list({q:'早上'})).total,2)
  assert.equal((await list({q:'湖泊'})).items[0].id,c.id)
  assert.equal((await list({q:'%'})).total,0)
  for (const query of ['scope=x','order=bad','to=2026-02-29','from=2026-12-12&to=2025-12-12']) {
    await f.send(posts+'?'+query,'GET',undefined,400)
  }
})

test('首页合并两种回忆，缺日期时按设备当地创建日排序，筛选与日历不补写日期', async t => {
  const f = await fixture(t)
  const data = {marker_id:'m', media_ids:['a']}
  const late = await f.create({...data,date:'2026-12-14'})
  const missing = await f.create({...data,date:null})
  const early = await f.create({...data,date:'2026-12-12',marker_id:null})
  const stamp = f.db.prepare('UPDATE memory_posts SET created_at=? WHERE id=?')
  stamp.run('2026-12-01T00:00:00Z',late.id)
  stamp.run('2026-12-12T16:10:00Z',missing.id)
  stamp.run('2026-12-12T17:00:00Z',early.id)
  const list = query => f.send(posts+'?'+query)
  const ids = async q => (await list(q)).items.map(p=>p.id)
  assert.deepEqual(await ids('scope=all&offset_minutes=480&order=asc'),[early.id,missing.id,late.id])
  assert.deepEqual(await ids('scope=all&offset_minutes=0&order=asc'),[missing.id,early.id,late.id])
  assert.deepEqual(await ids('scope=all&offset_minutes=480&order=desc'),[late.id,missing.id,early.id])
  assert.deepEqual(await ids('scope=all&order=created'),[early.id,missing.id,late.id])
  assert.deepEqual(await ids('scope=fuzzy&order=asc&offset_minutes=480'),[early.id,missing.id])
  assert.deepEqual(await ids('scope=all&marker_id=m&order=desc&limit=1&offset=1'),[missing.id])
  assert.deepEqual(await ids('scope=fuzzy&marker_id=m'),[missing.id])
  assert.deepEqual(await ids('scope=regular'),[late.id])
  assert.deepEqual(await ids('scope=all&q='),[late.id])
  assert.deepEqual(await list('scope=all&calendar=1'),{dates:['2026-12-12','2026-12-14'],total:3})
  assert.deepEqual(await list('scope=fuzzy&calendar=1'),{dates:['2026-12-12'],total:2})
  assert.deepEqual(await ids('scope=all&from=2026-12-13'),[late.id])
  assert.equal((await list('scope=all&offset=9')).total,3)
  assert.equal((await f.send(posts+'/'+missing.id)).date,null)
  await f.send(posts+'?scope=all&offset_minutes=999','GET',undefined,400)
})

test('shared files survive release from any other business, scheduled cleanup and marker deletion', async t => {
  const f = await fixture(t)
  f.db.exec("INSERT INTO media_cleanup(object_key,media_id,ready_at) VALUES('b.full','b',0),('b.small','b',0)")
  const one = await f.create({media_ids:['a','b'],date,marker_id:'m'})
  const two = await f.create({media_ids:['a','b']})
  assert.equal(f.scalar("SELECT count(*) FROM media_cleanup WHERE media_id='b'"),0)
  await f.send('/markers/m/media/old','DELETE')
  assert.deepEqual((await f.send('/media')).items.map(i=>i.id).sort(),['a','b'])
  f.db.exec("INSERT INTO media_cleanup(object_key,media_id,ready_at) VALUES('b.full','b',0)")
  await drainMediaCleanup(f.env,f.adapter)
  await f.send('/markers/m','DELETE')
  await f.send(posts,'POST',{marker_id:'m',media_ids:['a']},404)
  await f.send(posts+'/'+one.id,'PATCH',{body:'保留原引用'})
  assert.equal((await f.send(posts+'/'+one.id)).marker_id,'m')
  await f.send(posts+'/'+one.id,'DELETE')
  assert.equal(f.removed.size,0)
  await f.send(posts+'/'+two.id,'DELETE')
  assert.deepEqual([...f.removed].sort(),['a.full','a.small','b.full','b.small'])
  assert.equal(f.scalar("SELECT count(*) FROM media WHERE id IN ('a','b')"),0)
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(),[])
})

test('failed object deletion retries cleanup with the same receipt and leaves old references intact', async t => {
  const f = await fixture(t)
  const {id} = await f.create({media_ids:['a','b']})
  const path = posts + '/' + id, key = crypto.randomUUID()
  const remove = f.env.MEDIA.delete
  f.env.MEDIA.delete = async key => {
    if (key === 'b.small') throw Error('retry')
    await remove(key)
  }
  await f.send(path,'DELETE',undefined,503,key)
  await f.send(path,'GET',undefined,404)
  assert.equal(f.scalar('SELECT count(*) FROM media_cleanup'),1)
  assert.equal(f.scalar('SELECT object_key FROM media_cleanup'),'b.small')
  assert.deepEqual([...f.removed],['b.full'])
  f.env.MEDIA.delete = remove
  assert.deepEqual(await f.send(path,'DELETE',undefined,200,key),{id})
  assert.deepEqual([...f.removed].sort(),['b.full','b.small'])
  assert.equal(f.scalar("SELECT count(*) FROM media_links WHERE media_id='a'"),1)
  assert.equal(f.scalar('SELECT count(*) FROM media_cleanup'),0)
})

test('removing post links keeps marker thumbnails and historical version images until the last reference', async t => {
  const f = await fixture(t)
  f.db.exec(`
    UPDATE markers SET thumbnail_media_id='b' WHERE id='m2';
    INSERT INTO equipment(id,title,equipment_type) VALUES('e','竿','rod');
    INSERT INTO loadouts(id,title) VALUES('l','旧组合');
    INSERT INTO loadout_versions(id,loadout_id,version_number,title_snapshot,notes_snapshot,created_at)
      VALUES('v','l',1,'旧组合','','2026-05-01T00:00:00Z');
    INSERT INTO loadout_version_items VALUES('v','rod','e','{}');
    INSERT INTO media_links(id,media_id,version_id,slot,role,position)
      VALUES('snapshot','c','v','rod','main',0);
  `)
  const {id} = await f.create({media_ids:['b','c']})
  await f.send(posts+'/'+id,'DELETE')
  assert.equal(f.removed.size,0)
  assert.equal(f.scalar('SELECT count(*) FROM media'),3)
  f.db.exec("UPDATE markers SET thumbnail_media_id=NULL WHERE id='m2'")
  await drainMediaCleanup(f.env,f.adapter)
  assert.deepEqual([...f.removed].sort(),['b.full','b.small'])
  f.db.exec("DELETE FROM media_links WHERE id='snapshot'")
  await drainMediaCleanup(f.env,f.adapter)
  assert.deepEqual([...f.removed].sort(),['b.full','b.small','c.full'])
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(),[])
})

test('same-key retries return the original result and concurrent writes protect the record', async t => {
  const f = await fixture(t), key = crypto.randomUUID()
  const data = {media_ids:['a'],marker_id:'m',date}
  const [first,second] = await Promise.all([f.create(data,key),f.create(data,key)])
  assert.deepEqual(second,first)
  await f.send(posts,'POST',{...data,body:'变化'},409,key)
  assert.equal(f.scalar('SELECT count(*) FROM memory_posts'),1)
  const path = posts+'/'+first.id
  const batch = f.adapter.batch.bind(f.adapter)
  f.adapter.batch = async statements => {
    f.db.prepare("UPDATE memory_posts SET body='另一笔修改', revision=revision+1 WHERE id=?").run(first.id)
    return batch(statements)
  }
  const patchKey = crypto.randomUUID()
  await f.send(path,'PATCH',{body:'待保存',media_ids:['b']},409,patchKey)
  assert.equal(f.scalar('SELECT count(*) FROM request_receipts WHERE request_key=?',patchKey),0)
  const post = await f.send(path)
  assert.equal(post.body,'另一笔修改')
  assert.deepEqual(post.media_ids,['a'])
  assert.equal(f.removed.size,0)
})

test('long photo lists use bounded statement parameters, preserve order and roll back failures', async t => {
  const f = await fixture(t)
  const ids = Array.from({length:145}, (_,i)=>'image-'+i)
  const insert = f.db.prepare("INSERT INTO media(id,object_key,content_type) VALUES(?,?,'image/jpeg')")
  for (const id of ids) insert.run(id,id)
  const {id} = await f.create({media_ids:ids})
  const path = posts+'/'+id
  const reversed = ids.toReversed()
  await f.send(path,'PATCH',{media_ids:reversed})
  assert.deepEqual((await f.send(path)).media_ids,reversed)
  f.db.exec(`CREATE TRIGGER fail_photo BEFORE INSERT ON memory_post_media WHEN NEW.media_id='c'
    BEGIN SELECT RAISE(ABORT,'failed'); END;`)
  const key = crypto.randomUUID()
  await f.send(path,'PATCH',{media_ids:['a','c'],body:'撤销'},500,key)
  assert.deepEqual((await f.send(path)).media_ids,reversed)
  assert.equal((await f.send(path)).body,'')
  assert.equal(f.scalar('SELECT count(*) FROM request_receipts WHERE request_key=?',key),0)
  assert.equal(f.removed.size,0)
  const prepare = f.adapter.prepare.bind(f.adapter)
  let count = 0
  f.adapter.prepare = sql => { count++; return prepare(sql) }
  await f.send(path,'DELETE')
  assert.ok(count < 20, '145 photos must not trigger per-photo queries: ' + count)
  assert.deepEqual(f.removed,new Set(ids))
  assert.equal(f.scalar('SELECT count(*) FROM media_cleanup'),0)
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(),[])
})

test('feed calendar groups all matching dates and returns photo details without internal media fields', async t => {
  const f = await fixture(t)
  const data = { marker_id:'m', date, media_ids:['b','a'] }
  f.db.prepare("UPDATE media SET width=800,height=1200,filename='photo.jpg',time='2026-12-13T08:00:00',lat=31,lon=120 WHERE id='b'").run()
  const first = await f.create(data)
  await f.create(data)
  await f.create({...data,marker_id:'m2',date:'2026-11-30'})
  await f.create({...data,marker_id:null})
  const {photos} = await f.send(posts+'/'+first.id)
  assert.deepEqual(photos[0],{id:'b',marker_id:'m',marker_name:'北岸',filename:'photo.jpg',time:'2026-12-13T08:00:00',width:800,height:1200,lat:31,lon:120})
  assert.equal(photos[1].id,'a')
  const calendar = posts+'?calendar=1'
  assert.deepEqual(await f.send(calendar+'&limit=1'), {dates:['2026-11-30',date],total:4})
  assert.deepEqual(await f.send(calendar+'&marker_id=m&from='+date+'&to='+date), {dates:[date],total:2})
  assert.deepEqual(await f.send(calendar+'&marker_id='), {dates:[],total:0})
  assert.deepEqual(await f.send(calendar+'&scope=fuzzy'), {dates:[],total:0})
  for (const extra of ['&q=','&from=2026-02-29']) await f.send(calendar+extra,'GET',undefined,400)
})

test('多地点的搜索、日历与分页按帖子去重。调整图片顺序保留各自地点', async t => {
  const f=await fixture(t)
  const media_ids=['a','b','c']
  const {id}=await f.create({date,media_ids,photo_marker_ids:['m','m2',null]})
  const path=posts+'/'+id
  for (const q of ['?marker_id=m','?marker_id=m2','?marker_id=m&marker_id=m2','?q=湖泊','?q=北岸','?q=南岸']) {
    const page=await f.send(posts+q)
    assert.equal(page.total,1)
    assert.equal(page.items[0].id,id)
  }
  assert.deepEqual(await f.send(posts+'?marker_id=m&marker_id=m2&calendar=1'),{total:1,dates:[date]})
  await f.send(path,'PATCH',{media_ids:['c','b','a']})
  assert.deepEqual((await f.send(path)).photos.map(p=>p.marker_id),[null,'m2','m'])
  await f.send(path,'PATCH',{media_ids,photo_marker_ids:['m','missing',null]},404)
  for (const invalid of [[],['m',null],[false,null,null],'m']) {
    await f.send(path,'PATCH',{media_ids,photo_marker_ids:invalid},400)
  }
  await f.send(path,'PATCH',{media_ids,photo_marker_ids:[null,null,null],marker_id:'m'},400)
  await f.send('/markers/m','DELETE')
  await f.send(path,'PATCH',{media_ids,photo_marker_ids:['m',null,null]})
  await f.send(path,'PATCH',{media_ids,photo_marker_ids:['m','m',null]},404)
  await f.send(path,'PATCH',{media_ids:['b','c'],photo_marker_ids:[null,null]})
  assert.equal((await f.send(path)).fuzzy,true)
})

test('拍摄坐标可独立归档，周边只统计使用该坐标的照片，复用媒体不改变原帖',async t=>{
  const f=await fixture(t)
  f.db.exec("UPDATE media SET lat=31.014,lon=120 WHERE id IN ('a','b')")
  const {id}=await f.create({date,media_ids:['a','b','c'],photo_marker_ids:[null,null,null]})
  await f.create({date,media_ids:['a'],photo_marker_ids:['m']})
  await f.create({date:null,media_ids:['a']})
  const list='/records/photo-places?marker_id=m&radius='
  assert.equal((await f.send(list+1000)).items.length,0)
  const places=(await f.send(list+3000)).items
  assert.equal(places.length,1)
  assert.equal(places[0].photos,2)
  assert.equal((await f.send(posts+'?scope=fuzzy')).total,1)
  const page=await f.send(posts+'?photo_lat=31.014&photo_lon=120')
  assert.deepEqual(page.items.map(p=>p.id),[id])
  assert.equal((await f.send(posts+'?marker_id=m')).total,1)
  await f.send(list+0,'GET',undefined,400)
  await f.send(posts+'?photo_lat=12','GET',undefined,400)
  await f.send(posts+'/'+id,'DELETE')
  assert.equal((await f.send(list+3000)).items.length,0)
})

test('0017 历史帖继承地点，未标注的原图按已有坐标归档，保留封面、顺序和喜欢',async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec('PRAGMA foreign_keys=ON')
  const dir=new URL('../migrations/',import.meta.url)
  const run=name=>db.exec(readFileSync(new URL(name,dir),'utf8'))
  for (const name of readdirSync(dir).filter(n=>n.endsWith('.sql')&&n<'0017').sort()) run(name)
  db.exec(legacy)
  db.exec(`BEGIN;
    UPDATE media SET lat=0,lon=0 WHERE id='a';
    INSERT INTO memory_posts(id,marker_id,date,body,liked,cover_media_id,created_at)
      VALUES('p','m','2026-12-12','原文',1,'b','2026-12-13'),('q',NULL,'2026-12-12','坐标',0,'a','2026-12-13');
    INSERT INTO memory_post_media(post_id,media_id,position) VALUES('p','a',0),('p','b',1),('q','a',0);
    COMMIT;`)
  const before=db.prepare('SELECT * FROM memory_posts ORDER BY id').all()
  run('0017_memory_photo_locations.sql')
  run('0018_trails.sql')
  assert.deepEqual(db.prepare('SELECT * FROM memory_posts ORDER BY id').all(),before)
  assert.deepEqual(db.prepare('SELECT marker_id FROM memory_post_media ORDER BY post_id,position').all().map(p=>p.marker_id),['m','m',null])
  const {listMemoryPosts}=await import('../server/records/memory-posts.ts')
  const adapter={prepare(sql){return{bind(...args){return{all:()=>({results:db.prepare(sql).all(...args)})}}}}}
  const result=await (await listMemoryPosts(new Request('https://test.invalid/records/posts'),adapter)).json()
  assert.equal(result.total,2)
  assert.ok(result.items.every(p=>!p.fuzzy))
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[])
})
