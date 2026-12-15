import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setup } from './support.mjs'
import { pruneReceipts } from '../server/idempotency.ts'

async function fixture(t) {
  const f = setup(t)
  const objects = new Map()
  f.env.MEDIA = {
    async put(key, data, options) { objects.set(key, { data: Buffer.from(data), type: options.httpMetadata.contentType }) },
    async get(key) {
      const item = objects.get(key)
      return item ? { body: new Blob([item.data]).stream(), httpMetadata: { contentType: item.type } } : null
    },
    async delete(key) { objects.delete(key) }
  }
  const login = await f.login()
  assert.equal(login.status, 200)
  const auth = {
    Cookie: login.headers.get('Set-Cookie').split(';')[0],
    'X-CSRF-Token': (await login.json()).csrf_token
  }
  const write = (path, method, data, key = crypto.randomUUID()) =>
    f.call(path, {
      method,
      headers: { ...auth, 'Content-Type': 'application/json', 'X-Idempotency-Key': key },
      body: data === undefined ? undefined : JSON.stringify(data)
    })
  const send = async (path, method, data, status = 200) => {
    const r = await write(path, method, data)
    const body = await r.json()
    assert.equal(r.status, status, JSON.stringify(body))
    return body
  }
  const get = async (path, status = 200) => {
    const r = await f.call(path, { headers: auth })
    const body = await r.json()
    assert.equal(r.status, status, JSON.stringify(body))
    return body
  }
  return { ...f, objects, auth, write, send, get }
}

test('P6-A: standalone markerless catch, rig binding, and hidden inbox isolation', async t => {
  const f = await fixture(t)
  f.db.exec("INSERT INTO media(id,object_key,content_type) VALUES('photo','photo','image/jpeg')")
  const rig = await f.send('/rigs', 'POST', { name: '微物亮片组', rig_type: 'spoon', media_ids:['photo'], components:[{slot:'lure',manual_text:'3g亮片'}] }, 201)

  // Create catch without any marker
  const owner = await f.send('/equipment/owners', 'POST', {name:'钓手'}, 201)
  const saved = await f.send('/catches', 'POST', {
    preset_species_id:'channa-argus', owner_id:owner.id, media_ids:['photo'],
    length_cm: 52,
    weight_g: 1450,
    note: '岸边草洞炸水',
    rig_ids:[rig.id]
  }, 201)
  const solo = await f.get('/catches/'+saved.id)
  assert.equal(solo.marker_id, null)
  assert.equal(solo.technique_id, rig.id)

  // Standalone inbox group must never leak into /map or /trips
  const map = await f.get('/map')
  assert.equal(map.groups.length, 0)
  assert.equal((await f.get('/trips')).items.length, 0)

  // Catch appears in /catches with technique_name and null group_name
  const list = await f.get('/catches?limit=10&offset=0')
  assert.equal(list.total, 1)
  assert.equal(list.has_more, false)
  assert.equal(list.items[0].name, '乌鳢')
  assert.equal(list.items[0].group_name, null)
  assert.equal(list.items[0].technique_name, '微物亮片组')

  // Later bind it to a newly created marker via PATCH
  const m = await f.send('/markers', 'POST', { name: '荷塘东口', kind: 'fish', color: '#f39a32', lat: 31.5, lon: 120.3, new_group_name: '太湖' }, 201)
  await f.send('/catches/' + solo.id, 'PATCH', { marker_id: m.marker_id })
  const patched = await f.get('/catches/'+solo.id)
  assert.equal(patched.marker_id, m.marker_id)
  assert.equal(patched.group_id, m.group_id)

  // Summary endpoint reflects exact counts in a single fast query
  const summary = await f.get('/summary')
  assert.deepEqual(summary, { trails:3, markers: 1, catches: 1, records: 0, rigs: 1, equipment: 0, loadouts: 0 })

  // SQL-pushed search preserves species aliases ('黑鱼' -> '乌鳢') and marker typo synonyms ('掉点' -> fish)
  const sAlias = await f.get('/search?q=' + encodeURIComponent('黑鱼'))
  assert.equal(sAlias.catches.length, 1)
  assert.equal(sAlias.catches[0].id, solo.id)
  const sTypo = await f.get('/search?q=' + encodeURIComponent('掉点'))
  assert.equal(sTypo.markers.length, 1)
  assert.equal(sTypo.markers[0].id, m.marker_id)
})

test('P6-A: thumbnail upload, ?v=thumb serving, ETag 304, and dual R2 cleanup', async t => {
  const f = await fixture(t)
  const fullBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lZkAAAAASUVORK5CYII=', 'base64')
  const thumbBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
  const key = crypto.randomUUID()
  const form = new FormData()
  form.set('file', new File([fullBytes], 'full.png', { type: 'image/png' }))
  form.set('thumb', new File([thumbBytes], 'thumb.png', { type: 'image/png' }))
  const up = await f.call('/media', { method: 'POST', headers: { ...f.auth, 'X-Idempotency-Key': key }, body: form })
  assert.equal(up.status, 201)
  assert.equal(f.objects.size, 2)

  // Attach to a standalone catch so cleanup isn't premature
  const owner = await f.send('/equipment/owners', 'POST', {name:'钓手'}, 201)
  const c = await f.send('/catches', 'POST', {preset_species_id:'hemiculter-leucisculus',owner_id:owner.id,media_ids:[key]}, 201)
  assert.equal(f.db.prepare('SELECT count(*) n FROM media_cleanup').get().n, 0)

  // ?v=thumb returns thumb bytes with ETag + immutable Cache-Control
  const thumbRes = await f.call(`/media/${key}?v=thumb`, { headers: f.auth })
  assert.equal(thumbRes.status, 200)
  assert.match(thumbRes.headers.get('Cache-Control'), /max-age=31536000, immutable/)
  assert.deepEqual(Buffer.from(await thumbRes.arrayBuffer()), thumbBytes)
  const etag = thumbRes.headers.get('ETag')
  assert.ok(etag)

  // Conditional request returns 304 Not Modified
  const notMod = await f.call(`/media/${key}?v=thumb`, { headers: { ...f.auth, 'If-None-Match': etag } })
  assert.equal(notMod.status, 304)

  // Full request returns full bytes
  const fullRes = await f.call(`/media/${key}`, { headers: f.auth })
  assert.deepEqual(Buffer.from(await fullRes.arrayBuffer()), fullBytes)

  // Deleting the catch releases BOTH full and thumb R2 objects
  await f.send('/catches/' + c.id, 'DELETE')
  assert.equal(f.objects.size, 0)
  assert.equal(f.db.prepare('SELECT count(*) n FROM media').get().n, 0)
  assert.equal(f.db.prepare('SELECT count(*) n FROM media_cleanup').get().n, 0)
})

test('P6-A: loadout kind rod_reel vs full_set, slim equipment dex pagination, and receipt pruning', async t => {
  const f = await fixture(t)
  const rod = (await f.send('/equipment', 'POST', { title: 'UL溪流竿', equipment_type: 'rod', price_minor: 58000 }, 201)).id
  const reel = (await f.send('/equipment', 'POST', { title: '飞鸽2000S', equipment_type: 'reel', price_minor: 35505 }, 201)).id
  const lure = (await f.send('/equipment', 'POST', { title: '米诺50S', equipment_type: 'lure', price_minor: 4500 }, 201)).id

  // rod_reel rejects lure slot
  assert.equal((await f.write('/loadouts', 'POST', { title: '溪流竿轮', kind: 'rod_reel', items: { rod, lure } })).status, 400)
  // rod_reel succeeds with rod + reel
  const rr = await f.send('/loadouts', 'POST', { title: '溪流竿轮', kind: 'rod_reel', items: { rod, reel } }, 201)
  const dex = await f.get('/loadouts/dex')
  assert.equal(dex.items.find(x => x.id === rr.id).kind, 'rod_reel')

  // Slim paginated equipment dex returns summary totals
  const eqPage = await f.get('/equipment/dex?slim=1&limit=2&offset=0')
  assert.equal(eqPage.items.length, 2)
  assert.equal(eqPage.total, 3)
  assert.equal(eqPage.active_count, 3)
  assert.equal(eqPage.total_price_minor, 98005)
  assert.equal(eqPage.has_more, true)
  assert.equal(eqPage.items[0].parameters, undefined)

  // Parallel equipment detail returns all relations intact
  const detail = await f.get('/equipment/' + rod)
  assert.equal(detail.equipment.title, 'UL溪流竿')
  assert.equal(detail.relations.loadouts.length, 1)

  // Receipt pruning removes old receipts while preserving recent ones
  f.db.prepare('UPDATE request_receipts SET created_at = ? WHERE rowid = (SELECT min(rowid) FROM request_receipts)').run(Date.now() - 10 * 86400 * 1000)
  const before = f.db.prepare('SELECT count(*) n FROM request_receipts').get().n
  await pruneReceipts(f.adapter)
  const after = f.db.prepare('SELECT count(*) n FROM request_receipts').get().n
  assert.equal(after, before - 1)
})
