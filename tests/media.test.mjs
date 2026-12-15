import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { setup } from './support.mjs'
import { drainMediaCleanup } from '../server/media-cleanup.ts'
import { selectionSignature } from '../shared/media-identity.ts'
import { DatabaseSync } from 'node:sqlite'
import { readdirSync, readFileSync } from 'node:fs'

async function fixture(t) {
  const f = setup(t)
  f.db.exec("INSERT INTO groups(id,name,date) VALUES('g1','one','2026-12-04'),('g2','two','2026-12-04'); INSERT INTO equipment(id,title,equipment_type) VALUES('e1','rod','rod'),('e2','reel','reel'); INSERT INTO markers(id,group_id,name,kind,color,lat,lon) VALUES('p1','g1','spot','fish','#7960b7',31.5,120.2),('p2','g2','spot','fish','#7960b7',31.5,120.2)")
  const objects = new Map()
  f.env.MEDIA = { async put(key, value, options) { objects.set(key, { data: value, type: options.httpMetadata.contentType }) }, async get(key) { const item = objects.get(key); return item ? { body: new Blob([item.data]).stream(), httpMetadata: { contentType: item.type } } : null }, async delete(key) { objects.delete(key) } }
  const login = await f.login(), session = await login.json()
  const auth = { Cookie: login.headers.get('Set-Cookie').split(';')[0], 'X-CSRF-Token': session.csrf_token }
  const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lZkAAAAASUVORK5CYII=', 'base64')
  const upload = (key, data = bytes, type = 'image/png', fields = {}, headers = auth) => {
    const body = new FormData(); body.set('file', new File([data], 'one.png', { type }))
    for (const [k, v] of Object.entries(fields)) body.set(k, v)
    return f.call('/media', { method: 'POST', headers: { ...headers, 'X-Idempotency-Key': key }, body })
  }
  const write = (path, method, data, key = crypto.randomUUID(), headers = auth) => f.call(path, { method, headers: { ...headers, 'X-Idempotency-Key': key, 'Content-Type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data) })
  const send = async (path, method, data, key, status = 200) => {
    const response = await write(path, method, data, key), result = await response.json()
    assert.equal(response.status, status, JSON.stringify(result)); return result
  }
  const make = async () => { const id = crypto.randomUUID(); assert.equal((await upload(id)).status, 201); return id }
  const add = (path, ids, extra = {}, key) => send(path, 'POST', { media_ids: ids, ...extra }, key, 201)
  const scalar = (sql, ...args) => Object.values(f.db.prepare(sql).get(...args) ?? {})[0]
  return { ...f, objects, auth, upload, bytes, write, send, make, add, scalar }
}
test('authenticated media upload, immediate read and retry', async t => {
  const f = await fixture(t), key = crypto.randomUUID()
  const saved = await f.upload(key, f.bytes, 'image/png', { lat: '31.5', lon: '120.2', width: '1', height: '1' })
  assert.equal(saved.status, 201); assert.equal((await saved.json()).id, key)
  const retry = await f.upload(key, f.bytes, 'image/png', { lat: '31.5', lon: '120.2', width: '1', height: '1' })
  assert.equal(retry.status, 201); assert.equal(f.objects.size, 1); assert.equal(f.scalar('SELECT count(*) FROM media'), 1)
  assert.equal((await f.upload(key)).status, 409)
  const response = await f.call('/media/' + key, { headers: f.auth }); assert.equal(response.status, 200)
  assert.equal(response.headers.get('Content-Type'), 'image/png'); assert.deepEqual(Buffer.from(await response.arrayBuffer()), f.bytes)
  assert.equal(f.scalar('SELECT lat FROM media'), 31.5)
})
test('invalid media, missing authorization and missing object', async t => {
  const f = await fixture(t)
  assert.equal((await f.upload(crypto.randomUUID(), f.bytes, 'image/png', {}, {})).status, 401)
  assert.equal((await f.upload(crypto.randomUUID(), f.bytes, 'image/png', {}, { Cookie: f.auth.Cookie })).status, 403)
  assert.equal((await f.upload(crypto.randomUUID(), Buffer.from('not a picture'))).status, 415)
  assert.equal((await f.upload(crypto.randomUUID(), f.bytes, 'image/jpeg')).status, 415)
  assert.equal((await f.upload(crypto.randomUUID(), f.bytes, 'image/png', { lat: '31.5' })).status, 400)
  const key = await f.make(); f.objects.clear(); assert.equal((await f.call('/media/' + key, { headers: f.auth })).status, 404)
})
test('R2 write failure does not create media metadata or receipt', async t => {
  const f = await fixture(t); f.env.MEDIA.put = async () => { throw new Error('storage unavailable') }
  assert.equal((await f.upload(crypto.randomUUID())).status, 500)
  assert.equal(f.scalar('SELECT count(*) FROM media'), 0)
  assert.equal(f.scalar('SELECT count(*) FROM request_receipts'), 0)
  assert.equal(f.scalar('SELECT count(*) FROM media_cleanup'), 0)
})
test('group and equipment bulk association, atomic validation and replay', async t => {
  const f = await fixture(t), a = await f.make(), b = await f.make(), key = crypto.randomUUID()
  const group = await f.add('/trips/g1/media', [a,b], { marker_id: 'p1' }, key)
  assert.deepEqual(await f.add('/trips/g1/media', [a,b], { marker_id: 'p1' }, key), group)
  assert.equal((await f.write('/trips/g1/media','POST',{media_ids:[a],marker_id:'p1'})).status,409)
  assert.equal((await f.write('/trips/g2/media','POST',{media_ids:[a],marker_id:'p1'})).status,400)
  assert.equal((await f.write('/trips/g2/media','POST',{media_ids:[a,'missing']})).status,404)
  assert.equal((await f.write('/equipment/e1/media','POST',{media_ids:[a,b]},undefined,{})).status,401)
  assert.equal((await f.write('/equipment/e1/media','POST',{media_ids:[a,b]},undefined,{Cookie:f.auth.Cookie})).status,403)
  const equipment = await f.add('/equipment/e1/media',[a,b],{role:'main'})
  assert.equal(f.scalar("SELECT count(*) FROM media_links WHERE group_id='g2'"),0)
  assert.deepEqual(f.db.prepare("SELECT position FROM media_links WHERE group_id='g1' ORDER BY position").all().map(r=>r.position),[0,1])
  assert.deepEqual(f.db.prepare("SELECT position FROM media_links WHERE equipment_id='e1' ORDER BY position").all().map(r=>r.position),[0,1])
  assert.equal(f.scalar("SELECT cover_media_link_id FROM groups WHERE id='g1'"),group.items[0].id)
  assert.equal(f.scalar("SELECT thumbnail_media_id FROM markers WHERE id='p1'"),a)
  assert.equal(f.scalar("SELECT id FROM media_links WHERE equipment_id='e1' AND role='main'"),equipment.items[0].id)
  assert.equal(f.scalar('SELECT count(*) FROM media_cleanup'),0)
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(),[])
})
test('equipment main switch, repeated deletion follows order then clears', async t => {
  const f=await fixture(t), ids=await Promise.all([f.make(),f.make(),f.make(),f.make()])
  const {items}=await f.add('/equipment/e1/media',ids)
  const main=()=>f.scalar("SELECT id FROM media_links WHERE equipment_id='e1' AND role='main'")
  const path=i=>'/equipment/e1/media/'+items[i].id
  assert.equal(main(),items[0].id)
  await f.send(path(1),'PATCH',{role:'main',caption:'cover'}); assert.equal(main(),items[1].id)
  assert.equal(f.scalar('SELECT caption FROM media_links WHERE id=?',items[1].id),'cover')
  await f.send(path(1),'DELETE'); assert.equal(main(),items[2].id)
  await f.send(path(2),'DELETE'); assert.equal(main(),items[3].id)
  await f.send(path(3),'DELETE'); assert.equal(main(),items[0].id)
  await f.send(path(0),'PATCH',{role:'detail'}); assert.equal(main(),items[0].id)
  await f.send(path(0),'DELETE'); assert.equal(main(),undefined)
  assert.equal(f.scalar('SELECT count(*) FROM media'),0); assert.equal(f.objects.size,0)
})
test('group cover switch, marker thumbnail and consecutive deletion', async t => {
  const f=await fixture(t), ids=await Promise.all([f.make(),f.make(),f.make()])
  const {items}=await f.add('/trips/g1/media',ids,{marker_id:'p1'})
  const cover=()=>f.scalar("SELECT cover_media_link_id FROM groups WHERE id='g1'")
  const thumbnail=()=>f.scalar("SELECT thumbnail_media_id FROM markers WHERE id='p1'")
  const path=i=>'/trips/g1/media/'+items[i].id
  await f.send(path(1),'PATCH',{role:'main'}); assert.equal(cover(),items[1].id); assert.equal(thumbnail(),ids[0])
  await f.send(path(1),'DELETE'); assert.equal(cover(),items[2].id); assert.equal(thumbnail(),ids[0])
  await f.send(path(0),'DELETE'); assert.equal(cover(),items[2].id); assert.equal(thumbnail(),ids[2])
  await f.send(path(2),'DELETE'); assert.equal(cover(),null); assert.equal(thumbnail(),null)
  assert.equal(f.scalar('SELECT count(*) FROM media'),0); assert.equal(f.objects.size,0)
})
test('shared file survives group, equipment, catch, usage and historical snapshot unlink', async t => {
  const f=await fixture(t), id=await f.make()
  const g1=(await f.add('/trips/g1/media',[id],{marker_id:'p1'})).items[0].id
  const g2=(await f.add('/trips/g2/media',[id],{marker_id:'p2'})).items[0].id
  const e=(await f.add('/equipment/e1/media',[id])).items[0].id
  f.db.exec("INSERT INTO catches(id,group_id,name) VALUES('c','g1','fish'); INSERT INTO group_equipment(id,group_id,equipment_id,name) VALUES('ge','g1','e1','rod'); INSERT INTO techniques(id,name) VALUES('t','retrieve'); INSERT INTO group_techniques(id,group_id,technique_id,name) VALUES('gt','g1','t','retrieve'); INSERT INTO loadouts(id,title) VALUES('l','combo'); INSERT INTO loadout_versions(id,loadout_id,version_number,title_snapshot,created_at) VALUES('v','l',1,'combo','2026-12-04'); INSERT INTO loadout_version_items(version_id,slot,equipment_id,snapshot) VALUES('v','rod','e1','{}')")
  for(const [link,col,owner] of [['catch','catch_id','c'],['gear','group_equipment_id','ge'],['technique','group_technique_id','gt']]) f.db.prepare('INSERT INTO media_links(id,media_id,'+col+',position) VALUES(?,?,?,0)').run(link,id,owner)
  f.db.prepare("INSERT INTO media_links(id,media_id,version_id,slot,role,position) VALUES('history',?,'v','rod','main',0)").run(id)
  await f.send('/trips/g1/media/'+g1,'DELETE'); assert.equal(f.scalar("SELECT thumbnail_media_id FROM markers WHERE id='p1'"),null)
  assert.equal(f.scalar("SELECT thumbnail_media_id FROM markers WHERE id='p2'"),id)
  await f.send('/equipment/e1/media/'+e,'DELETE'); await f.send('/trips/g2/media/'+g2,'DELETE')
  assert.equal(f.objects.size,1); assert.equal(f.scalar('SELECT count(*) FROM media_links'),4)
  f.db.exec("DELETE FROM catches WHERE id='c'; DELETE FROM group_equipment WHERE id='ge'; DELETE FROM group_techniques WHERE id='gt'")
  await drainMediaCleanup(f.env,f.adapter); assert.equal(f.objects.size,1)
  f.db.exec("DELETE FROM loadouts WHERE id='l'"); assert.equal(f.scalar('SELECT count(*) FROM media'),0)
  await drainMediaCleanup(f.env,f.adapter); assert.equal(f.objects.size,0); assert.equal(f.scalar('SELECT count(*) FROM media_cleanup'),0)
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(),[])
})
test('thumbnail-only references protect files until released', async t=>{
  const f=await fixture(t), id=await f.make(), link=(await f.add('/equipment/e1/media',[id])).items[0].id
  f.db.prepare("UPDATE markers SET thumbnail_media_id=? WHERE id='p1'").run(id)
  await f.send('/equipment/e1/media/'+link,'DELETE'); assert.equal(f.objects.size,1)
  f.db.exec("UPDATE markers SET thumbnail_media_id=NULL WHERE id='p1'")
  await drainMediaCleanup(f.env,f.adapter); assert.equal(f.objects.size,0); assert.equal(f.scalar('SELECT count(*) FROM media'),0)
})
test('R2 deletion failure retains durable task and same request retries cleanup', async t=>{
  const f=await fixture(t), id=await f.make(), link=(await f.add('/equipment/e1/media',[id])).items[0].id, key=crypto.randomUUID(), path='/equipment/e1/media/'+link
  const del=f.env.MEDIA.delete; f.env.MEDIA.delete=async()=>{throw Error('offline')}
  assert.equal((await f.write(path,'DELETE',undefined,key)).status,503)
  assert.equal(f.scalar('SELECT count(*) FROM media'),0); assert.equal(f.objects.size,1); assert.equal(f.scalar('SELECT count(*) FROM media_cleanup'),1)
  assert.equal((await f.call('/media/'+id,{headers:f.auth})).status,404)
  f.env.MEDIA.delete=del; await f.send(path,'DELETE',undefined,key)
  assert.equal(f.objects.size,0); assert.equal(f.scalar('SELECT count(*) FROM media_cleanup'),0)
  assert.equal((await f.upload(id)).status,404)
})
test('D1 upload failure removes orphan object and leaves no receipt', async t=>{
  const f=await fixture(t), key=crypto.randomUUID()
  f.db.exec("CREATE TRIGGER fail_media BEFORE INSERT ON media BEGIN SELECT RAISE(ABORT,'test failure'); END")
  assert.equal((await f.upload(key)).status,500); assert.equal(f.objects.size,0)
  assert.equal(f.scalar('SELECT count(*) FROM media'),0); assert.equal(f.scalar('SELECT count(*) FROM media_cleanup'),0); assert.equal(f.scalar('SELECT count(*) FROM request_receipts'),0)
  f.db.exec('DROP TRIGGER fail_media'); assert.equal((await f.upload(key)).status,201)
})
test('concurrent identical and conflicting uploads leave only committed object', async t=>{
  const f=await fixture(t), key=crypto.randomUUID()
  const put=f.env.MEDIA.put; let release; const gate=new Promise(r=>release=r); let waiting=0
  f.env.MEDIA.put=async(...args)=>{await put(...args); if(++waiting===2)release(); await gate}
  const result=await Promise.all([f.upload(key),f.upload(key)])
  assert.deepEqual(result.map(r=>r.status),[201,201]); assert.equal(f.objects.size,1); assert.equal(f.scalar('SELECT count(*) FROM media'),1)
  const key2=crypto.randomUUID(); let release2; const gate2=new Promise(r=>release2=r); waiting=0
  f.env.MEDIA.put=async(...args)=>{await put(...args); if(++waiting===2)release2(); await gate2}
  const other=await Promise.all([f.upload(key2),f.upload(key2,f.bytes,'image/png',{width:'1'})])
  assert.deepEqual(other.map(r=>r.status).sort(),[201,409]); assert.equal(f.objects.size,2); assert.equal(f.scalar('SELECT count(*) FROM media'),2)
})
test('abandoned uploads expire, attached files survive scheduled cleanup', async t=>{
  const f=await fixture(t), unused=await f.make(), retained=await f.make()
  await f.add('/trips/g1/media',[retained]); f.db.exec('UPDATE media_cleanup SET ready_at=0')
  await drainMediaCleanup(f.env,f.adapter)
  assert.equal(f.scalar('SELECT count(*) FROM media WHERE id=?',unused),0); assert.equal(f.scalar('SELECT count(*) FROM media WHERE id=?',retained),1)
  assert.equal(f.objects.size,1); assert.equal(f.scalar('SELECT count(*) FROM media_cleanup'),0)
})
test('concurrent association retries and failed deletion preserve references', async t=>{
  const f=await fixture(t), a=await f.make(), b=await f.make(), key=crypto.randomUUID(), path='/equipment/e1/media'
  const result=await Promise.all([f.add(path,[a,b],{},key),f.add(path,[a,b],{},key)])
  assert.deepEqual(result[0],result[1]); assert.equal(f.scalar('SELECT count(*) FROM media_links'),2)
  const cover=result[0].items[0].id
  assert.equal((await f.write('/equipment/e2/media/'+cover,'DELETE')).status,404)
  f.db.exec("CREATE TRIGGER reject_release BEFORE DELETE ON media BEGIN SELECT RAISE(ABORT,'test failure'); END")
  const deleteKey=crypto.randomUUID()
  assert.equal((await f.write(path+'/'+cover,'DELETE',undefined,deleteKey)).status,500)
  assert.equal(f.scalar("SELECT id FROM media_links WHERE equipment_id='e1' AND role='main'"),cover)
  assert.equal(f.objects.size,2); assert.equal(f.scalar('SELECT count(*) FROM media_cleanup'),0)
  f.db.exec('DROP TRIGGER reject_release')
  await f.send(path+'/'+cover,'DELETE',undefined,deleteKey)
  assert.equal(f.objects.size,1); assert.equal(f.scalar("SELECT id FROM media_links WHERE equipment_id='e1' AND role='main'"),result[0].items[1].id)
})

const uid = '0123456789abcdef0123456789abcdef'
const camera = {
  exif_original: '2026-11-30T17:04:10', exif_subsec: '004', exif_offset: '+08:00',
  exif_serial: 'DEVICE-9728', exif_make: 'Camera Maker', exif_model: 'Model A'
}
async function uploadId(f, fields, key = crypto.randomUUID(), bytes = f.bytes) {
  const result = await f.upload(key, bytes, 'image/png', fields)
  const data = await result.json()
  assert.equal(result.status, 201, JSON.stringify(data))
  assert.deepEqual(Object.keys(data), ['id'])
  return data.id
}

test('POST /media/selection authenticates, signs only requested linked captures and leaves media untouched', async t => {
  const f = await fixture(t)
  const photo = { ...camera, exif_uid: uid, lat: 31, lon: 120 }
  const id = await uploadId(f, photo)
  const noExif = await f.make()
  const weak = await uploadId(f, { exif_uid: '0'.repeat(32), exif_model: camera.exif_model })
  const unlinked = await uploadId(f, { exif_uid: uid.split('').reverse().join('') })
  const unrequested = await uploadId(f, { ...camera, exif_subsec: '007' })
  await f.send('/records/posts', 'POST', { media_ids: [id, noExif, weak] }, undefined, 201)
  await f.add('/equipment/e1/media', [unrequested])

  const snapshot = () => ['media', 'memory_post_media', 'media_links', 'media_cleanup', 'request_receipts']
    .map(table => f.db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all())
  const before = snapshot()
  const put = t.mock.method(f.env.MEDIA, 'put'), remove = t.mock.method(f.env.MEDIA, 'delete')
  const body = { media_ids: [noExif, weak, crypto.randomUUID(), unlinked, id] }
  const key = crypto.randomUUID()
  const query = (headers = f.auth) => f.write('/media/selection', 'POST', body, key, headers)
  assert.equal((await query({})).status, 401)
  assert.equal((await query({ Cookie: f.auth.Cookie })).status, 403)
  const digest = createHash('sha256').update(f.bytes).digest()
  async function check() {
    const res = await query()
    const data = await res.json()
    assert.equal(res.status, 200, JSON.stringify(data))
    assert.equal(typeof data.salt, 'string')
    assert.ok(data.salt.length)
    const signature = await selectionSignature(photo, data.salt)
    assert.ok(signature)
    assert.deepEqual(data, { salt: data.salt, items: [{ id, signature }] })
    const raw = JSON.stringify(data)
    for (const value of [camera.exif_serial, uid, camera.exif_original,
      digest.toString('hex'), digest.toString('base64'), digest.toString('base64url')]) {
      assert.ok(!raw.includes(value))
    }
    assert.doesNotMatch(raw, /[:,\[]"?(?:31|120)"?(?=[,\]}])/)
    return data
  }
  const first = await check(), second = await check()
  assert.notEqual(first.salt, second.salt)
  assert.notDeepEqual(first.items[0].signature, second.items[0].signature)
  assert.deepEqual(snapshot(), before)
  assert.equal(put.mock.callCount(), 0)
  assert.equal(remove.mock.callCount(), 0)
})

test('0014 leaves existing files, links and historic duplicates unclassified', t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const dir = new URL('../migrations/', import.meta.url)
  const migrate = name => db.exec(readFileSync(new URL(name, dir), 'utf8'))
  db.exec('PRAGMA foreign_keys=ON')
  for (const name of readdirSync(dir).filter(s => s.endsWith('.sql') && s < '0014').sort()) migrate(name)
  db.exec(`INSERT INTO media(id,object_key,filename,content_type,time)
    VALUES ('a','old/a','same.png','image/png','2026-11-30T17:04:10'),('b','old/b','same.png','image/png','2026-11-30T17:04:10');
    INSERT INTO equipment(id,title,equipment_type) VALUES('e','rod','rod');
    INSERT INTO media_links(id,media_id,equipment_id,role,position) VALUES('l','a','e','main',0);`)
  const original = db.prepare('SELECT * FROM media ORDER BY id').all()
  const links = db.prepare('SELECT * FROM media_links').all()
  migrate('0014_media_identity.sql')
  assert.deepEqual(db.prepare('SELECT * FROM media ORDER BY id').all().map(row => ({ ...row })),
    original.map(row => ({ ...row, capture_exif: null })))
  assert.deepEqual(db.prepare('SELECT * FROM media_links').all(), links)
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
})

test('MEDIA-06/09 repeated imports reuse the first active file and thumbnail across posts, equipment and catches', async t => {
  const f = await fixture(t)
  const put = f.env.MEDIA.put
  let writes = 0
  f.env.MEDIA.put = async (...args) => { writes++; return put(...args) }
  const thumb = new File([f.bytes], 'small.png', { type: 'image/png' })
  const id = await uploadId(f, { ...camera, exif_uid: uid.toUpperCase(), width: '900', lat: '31', lon: '120', thumb })
  const saved = f.db.prepare('SELECT * FROM media').get()
  const post = await f.send('/records/posts', 'POST', { media_ids: [id] }, undefined, 201)
  const edit = { exif_uid: uid, filename: 'crop.png', width: '100', time: '2026-12-13T10:00:00Z' }
  const cropped = Buffer.concat([f.bytes, Buffer.from('edited')])
  const key = crypto.randomUUID()
  assert.equal(await uploadId(f, edit, key, cropped), id)
  assert.equal(await uploadId(f, edit, key, cropped), id)
  assert.equal((await f.upload(key, cropped, 'image/png', { ...edit, exif_serial: 'other' })).status, 409)
  const link = (await f.add('/equipment/e1/media', [id])).items[0]
  assert.equal(await uploadId(f, camera), id)
  const owner = await f.send('/equipment/owners','POST',{name:'钓手'},undefined,201)
  const fish = await f.send('/catches', 'POST', {preset_species_id:'hemiculter-leucisculus',owner_id:owner.id,media_ids:[id]}, undefined, 201)
  assert.equal(writes, 2)
  assert.deepEqual(f.db.prepare('SELECT * FROM media').get(), saved)
  assert.equal(f.scalar('SELECT count(*) FROM media'), 1)
  for (const path of ['/media','/records/posts/'+post.id,'/equipment/e1','/catches']) {
    const response = await f.call(path, { headers: f.auth })
    assert.equal(response.status, 200, path)
    assert.doesNotMatch(await response.text(), /DEVICE-9728|exif_serial|capture_exif/)
  }
  await f.send('/records/posts/'+post.id,'DELETE')
  await f.send('/equipment/e1/media/'+link.id,'DELETE')
  assert.equal(f.objects.size, 2)
  await f.send('/catches/'+fish.id,'DELETE')
  assert.equal(f.objects.size, 0)
  assert.equal((await f.upload(key, cropped, 'image/png', edit)).status, 404)
  assert.notEqual(await uploadId(f, edit), id)
})

test('MEDIA-08 incomplete EXIF, placeholder values and file timestamps never establish identity', async t => {
  const f = await fixture(t)
  const weak = { time: camera.exif_original, lat: '31', lon: '120', exif_model: camera.exif_model }
  for (const fields of [{}, weak, { exif_uid: '0'.repeat(32) }, { exif_uid: '123' },
    ...[{ exif_original: '' }, { exif_original: '2026-02-30T13:00:00' }, { exif_serial: '' },
      { exif_serial: 'unknown' }, { exif_subsec: '00' }, { exif_subsec: '000' },
      { exif_make: '' }, { exif_model: '' }].map(part => ({ ...weak, ...camera, ...part }))]) {
    assert.notEqual(await uploadId(f, fields), await uploadId(f, fields))
  }
  const first = await uploadId(f, camera)
  assert.equal(await uploadId(f, { ...camera, exif_subsec: '0040' }), first)
  assert.notEqual(await uploadId(f, { ...camera, exif_subsec: '005' }), first)
  const identified = await uploadId(f, { ...camera, exif_uid: uid })
  assert.notEqual(identified, first)
  const different = await uploadId(f, { ...camera, exif_uid: uid.split('').reverse().join('') })
  assert.ok(![first, identified].includes(different))
  const ambiguous = await uploadId(f, camera)
  assert.ok(![first, identified, different].includes(ambiguous))
})

test('MEDIA-08 conflicting capture data and ambiguous partial matches remain separate', async t => {
  const f = await fixture(t)
  const photo = { ...camera, exif_uid: uid, lat: '31', lon: '120' }
  const first = await uploadId(f, photo)
  for (const conflict of [{ exif_uid: uid.split('').reverse().join('') },
    { exif_original: '2026-11-30T17:04:11' }, { exif_subsec: '014' }, { exif_offset: '+07:00' },
    { exif_serial: 'Other' }, { exif_make: 'B' }, { exif_model: 'C' }, { lat: '32' }, { lon: '121' }]) {
    assert.notEqual(await uploadId(f, { ...photo, ...conflict }), first)
  }
  assert.equal(await uploadId(f, photo), first)
  assert.notEqual(await uploadId(f, { exif_uid: uid }), first)
  assert.notEqual(await uploadId(f, camera), first)
})

test('overlapping camera and UID uploads wait for the first writer and renew unlinked files', async t => {
  const f = await fixture(t), put = f.env.MEDIA.put
  let started, writes = 0
  const ready = new Promise(resolve => started = resolve)
  f.env.MEDIA.put = async (...args) => {
    writes++
    started()
    await new Promise(resolve => setTimeout(resolve, 30))
    return put(...args)
  }
  const first = uploadId(f, { ...camera, exif_uid: uid })
  await ready
  const [id, byCamera, byUid] = await Promise.all([first, uploadId(f, camera), uploadId(f, { exif_uid: uid })])
  assert.equal(byCamera, id)
  assert.equal(byUid, id)
  assert.equal(writes, 1)
  assert.equal(f.scalar('SELECT count(*) FROM media_identity_locks'), 0)
  f.db.exec('UPDATE media_cleanup SET ready_at=unixepoch()*1000+60000')
  assert.equal(await uploadId(f, camera), id)
  assert.ok(f.scalar('SELECT ready_at-unixepoch()*1000 FROM media_cleanup') > 3000000)
  f.db.exec('UPDATE media_cleanup SET ready_at=0')
  assert.notEqual(await uploadId(f, camera), id)
  await drainMediaCleanup(f.env, f.adapter)
  assert.equal(f.objects.size, 1)
})

test('lost media lock or failed thumbnail upload rolls back file, receipt and lock before retry', async t => {
  const f = await fixture(t), put = f.env.MEDIA.put, key = crypto.randomUUID()
  const fields = { ...camera, exif_uid: uid, thumb: new File([f.bytes], 'small.png', { type: 'image/png' }) }
  for (const status of [503,500]) {
    f.env.MEDIA.put = async (...args) => {
      if (status === 503) f.db.exec('UPDATE media_identity_locks SET expires_at=0')
      if (status === 500 && args[0].includes('/thumb-')) throw new Error('offline')
      await new Promise(resolve => setTimeout(resolve, 2))
      return put(...args)
    }
    assert.equal((await f.upload(key, f.bytes, 'image/png', fields)).status, status)
    assert.equal(f.objects.size, 0)
    for (const table of ['media','media_cleanup','request_receipts','media_identity_locks']) {
      assert.equal(f.scalar('SELECT count(*) FROM '+table), 0, table)
    }
  }
  f.env.MEDIA.put = put
  assert.equal(await uploadId(f, fields, key), key)
  assert.equal(f.objects.size, 2)
})

test('an expired lock can be reclaimed and a concurrent deletion aborts reuse before the receipt commits', async t => {
  const f = await fixture(t), fields = { exif_uid: uid }
  f.db.prepare("INSERT INTO media_identity_locks(identity,owner,expires_at) VALUES(?,'expired',0)").run(uid)
  const original = await uploadId(f, fields)
  const key = crypto.randomUUID(), batch = f.adapter.batch
  f.adapter.batch = async statements => {
    f.db.prepare('DELETE FROM media WHERE id=?').run(original)
    return batch(statements)
  }
  assert.equal((await f.upload(key, f.bytes, 'image/png', fields)).status, 503)
  assert.equal(f.scalar('SELECT count(*) FROM request_receipts WHERE request_key=?', key), 0)
  assert.equal(f.scalar('SELECT count(*) FROM media_identity_locks'), 0)
  f.adapter.batch = batch
  assert.equal(await uploadId(f, fields, key), key)
  await drainMediaCleanup(f.env, f.adapter)
  assert.equal(f.objects.size, 1)
})
