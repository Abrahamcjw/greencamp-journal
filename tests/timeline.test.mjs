import assert from 'node:assert/strict'
import test from 'node:test'
import { setup } from './support.mjs'

test('catches list and records timeline reflect unified timestamps and edits', async t => {
  const f = setup(t)
  const loginRes = await f.login()
  assert.equal(loginRes.status, 200)
  const auth = {
    Cookie: loginRes.headers.get('Set-Cookie').split(';')[0],
    'X-CSRF-Token': (await loginRes.json()).csrf_token
  }
  const send = async (path, method, data, status = 200) => {
    const r = await f.call(path, {
      method,
      headers: { ...auth, 'Content-Type': 'application/json', 'X-Idempotency-Key': crypto.randomUUID() },
      body: JSON.stringify(data)
    })
    const body = await r.json()
    assert.equal(r.status, status, JSON.stringify(body))
    return body
  }
  const get = async path => {
    const r = await f.call(path, { headers: auth })
    const body = await r.json()
    assert.equal(r.status, 200, JSON.stringify(body))
    return body
  }

  const { marker_id, group_id } = await send('/markers', 'POST', {
    name: '东堤回水湾', kind: 'fish', color: '#E07A2F', lat: 31.57, lon: 120.30, new_group_name: '太湖晨钓'
  }, 201)

  await send(`/markers/${marker_id}/record`, 'PATCH', { notes: '水面炸水频繁' })

  f.env.MEDIA = { async delete() {} }
  f.db.exec("INSERT INTO media(id,object_key,content_type,time) VALUES('old','one','image/jpeg','2026-12-10T06:30:00.000Z')")
  const owner = await send('/equipment/owners','POST',{name:'角色'},201)
  const createdCatch = await send(`/markers/${marker_id}/catches`, 'POST', {
    owner_id:owner.id,preset_species_id:'culter-alburnus',media_ids:['old'],length_cm:42,weight_g:780,note:'亮片中鱼'
  }, 201)
  assert.equal((await get('/catches/'+createdCatch.id)).occurred_at, '2026-12-10T06:30:00.000Z')

  f.db.exec("INSERT INTO media(id,object_key,content_type,time) VALUES('pic','test','image/jpeg','2026-12-10T07:15:00.000Z')")
  await send(`/catches/${createdCatch.id}`, 'PATCH', {
    media_ids:['pic'],preset_species_id:'culter-alburnus'
  })
  const patched = await get('/catches/'+createdCatch.id)
  assert.equal(patched.occurred_at, '2026-12-10T07:15:00.000Z')

  const { items: catches } = await get('/catches')
  assert.equal(catches.length, 1)
  assert.equal(catches[0].name, '翘嘴鲌')
  assert.equal(catches[0].marker_name, '东堤回水湾')
  assert.equal(catches[0].group_id, group_id)
  assert.equal(catches[0].occurred_at, '2026-12-10T07:15:00.000Z')

  const tl = await get('/records/timeline')
  assert.equal(tl.counts.catch, 1)
  assert.equal(tl.counts.record, 1)
  assert.equal(tl.counts.marker, 1)
  assert.equal(tl.counts.rig, 0)
  assert.equal(tl.counts.all, 3)
  assert.equal(tl.items.length, 3)

  // P3-3: Rigs CRUD + weak link to marker + battle stats aggregation
  const rig = await send('/rigs', 'POST', {
    name:'德州防挂钓组', rig_type:'texas', media_ids:['pic'],
    components:Object.entries({lure:'3.5寸卷尾蛆',hook:'2/0曲柄钩',weight:'7g子弹铅',leader:'12lb碳线',accessories:'八字环+挡珠'})
      .map(([slot,manual_text])=>({slot,manual_text}))
  }, 201)
  assert.equal(rig.name, '德州防挂钓组')
  assert.equal(rig.rig_type, 'texas')

  await send(`/markers/${marker_id}/techniques`, 'PUT', { technique_ids: [rig.id] })
  const { items: rigs } = await get('/rigs')
  const foundRig = rigs.find(r => r.id === rig.id)
  assert.ok(foundRig)
  assert.equal(foundRig.usage_count, 1)
  assert.equal(foundRig.spots.length, 1)
  assert.equal(foundRig.catch_count, 0)
  await send('/catches/'+createdCatch.id,'PATCH',{rig_ids:[rig.id]})
  assert.equal((await get('/rigs')).items[0].catch_count, 1)

  const tl2 = await get('/records/timeline')
  assert.equal(tl2.counts.rig, 0)
  assert.ok(tl2.items.every(item => item.type !== 'rig'))
  assert.equal(tl2.items.find(item => item.type === 'record').rigs[0].id, rig.id)
  assert.equal(tl2.counts.all, 3)

  // P3-4: Global categorized search
  const s1 = await get('/search?q=' + encodeURIComponent('德州'))
  assert.equal(s1.rigs.length, 1)
  assert.equal(s1.rigs[0].name, '德州防挂钓组')

  const s2 = await get('/search?q=' + encodeURIComponent('翘嘴'))
  assert.equal(s2.catches.length, 1)
  assert.equal(s2.catches[0].name, '翘嘴鲌')

  const s3 = await get('/search?q=' + encodeURIComponent('东堤'))
  assert.equal(s3.markers.length, 1)
  assert.equal(s3.markers[0].name, '东堤回水湾')
})
