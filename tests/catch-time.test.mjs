import test from 'node:test'
import assert from 'node:assert/strict'
import { catchStamp, catchTimeRange, catchWriteError } from '../shared/catches.ts'
import { catchStats, catchTime } from '../src/ui/catchDetails.ts'
import { setup } from './support.mjs'

const local = '2026-03-01T23:55:00'
const utc = '2026-03-01T16:05:00Z'
const explicit = '2026-03-01T21:30:00+05:30'

test('CATCH-09: use the device offset only to compare unzoned EXIF times', () => {
  assert.deepEqual(catchTimeRange([utc,local,explicit],480), {occurred_at:local,ended_at:utc})
  assert.deepEqual(catchTimeRange([utc,local,explicit],-300), {occurred_at:explicit,ended_at:local})
  assert.equal(catchStamp('2026:03:01 23:55:00',480).ms, Date.parse(local+'+08:00'))
  assert.equal(catchStamp('2026-03-01',480).value,'2026-03-01')
  assert.equal(catchStamp(explicit,-300).ms, Date.parse(explicit))
  assert.equal(catchStamp(utc,480).ms, Date.parse(utc))
  for (const offset_minutes of [null,'480',480.2,841,-841]) assert.ok(catchWriteError({offset_minutes},false))
})

test('CATCH-09/21: device-local preview, timeline, date filters and first unlock agree across midnight', async t => {
  const previous = process.env.TZ
  process.env.TZ = 'Asia/Hong_Kong'
  t.after(() => {
    if (previous === undefined) delete process.env.TZ
    else process.env.TZ = previous
  })
  const preview = catchTimeRange([utc,local])
  assert.deepEqual(preview,{occurred_at:local,ended_at:utc})
  assert.deepEqual(catchTime(preview.occurred_at,preview.ended_at),{
    date:'2026年03月01日 至 2026年03月02日',time:'23:55--00:05'
  })

  const f = setup(t)
  f.db.exec("INSERT INTO equipment_owners(id,name) VALUES('a','甲')")
  const insert = f.db.prepare("INSERT INTO media(id,object_key,content_type,time) VALUES(?,?,'image/jpeg',?)")
  for (const [id,time] of Object.entries({local,utc,explicit,unknown:null})) insert.run(id,id+'.jpg',time)
  const login = await f.login()
  const auth = {Cookie:login.headers.get('Set-Cookie').split(';')[0],'X-CSRF-Token':(await login.json()).csrf_token}
  async function send(path,method='GET',data,status=200) {
    const response = await f.call(path,{method,headers:{...auth,'Content-Type':'application/json','X-Idempotency-Key':crypto.randomUUID()},
      body:JSON.stringify(data)})
    const value = await response.json()
    assert.equal(response.status,status,JSON.stringify(value))
    return value
  }
  const create = media_ids => send('/catches','POST',{owner_id:'a',preset_species_id:'channa-argus',media_ids,offset_minutes:480},201)
  const mixed = await create(['utc','local'])
  const path = '/catches/'+mixed.id
  const saved = await send(path)
  assert.equal(saved.occurred_at,local)
  assert.equal(saved.ended_at,utc)
  await send(path,'PATCH',{media_ids:['local','utc'],offset_minutes:0})
  const detail = path+'?offset_minutes=480'
  assert.equal((await send(detail)).occurred_at,local)
  const middle = await create(['explicit'])
  const latest = await create(['utc'])
  const none = await create(['unknown'])
  const url = '/catches?offset_minutes=480'
  const page = await send(url)
  const ids = [latest.id,middle.id,mixed.id,none.id]
  assert.deepEqual(page.items.map(c=>c.id),ids)
  assert.deepEqual(page.dates,['2026-03-01','2026-03-02'])
  assert.deepEqual((await send(url+'&from=2026-03-02')).items.map(c=>c.id),[latest.id])
  const stats = catchStats(page.items)
  assert.deepEqual(stats.records.map(c=>c.id),ids)
  assert.equal(stats.first.id,mixed.id)
  assert.equal(stats.owners[0].unlocked,'2026.03.01')
  // Older saves compared unzoned EXIF as UTC. Correct only reversed endpoints on read.
  f.db.prepare('UPDATE catches SET occurred_at=?,ended_at=? WHERE id=?').run(utc,local,mixed.id)
  const corrected = await send(detail)
  assert.deepEqual([corrected.occurred_at,corrected.ended_at],[local,utc])
  const filtered = await send(url+'&to=2026-03-01&limit=1&offset=1')
  assert.equal(filtered.total,2)
  assert.equal(filtered.items[0].id,mixed.id)
  assert.equal(filtered.items[0].occurred_at,local)
  assert.deepEqual((await send(url)).items.map(c=>c.id),ids)
  const old = f.db.prepare('SELECT occurred_at,ended_at FROM catches WHERE id=?').get(mixed.id)
  assert.deepEqual([old.occurred_at,old.ended_at],[utc,local])
  // A normal historical single time stays as recorded, even when linked photos differ.
  const historical = '2025:03:24 19:12:00'
  f.db.prepare('UPDATE catches SET occurred_at=?,ended_at=? WHERE id=?').run(historical,historical,mixed.id)
  const unchanged = await send(detail)
  assert.deepEqual([unchanged.occurred_at,unchanged.ended_at],[historical,historical])
  const earlier = await send(url+'&to=2025-03-24')
  assert.deepEqual(earlier.items.map(c=>c.id),[mixed.id])
  // Replacing the selection recalculates the range at the requesting device's offset.
  await send(path,'PATCH',{media_ids:['utc','local','explicit'],offset_minutes:-300})
  const edited = await send(path+'?offset_minutes=-300')
  assert.deepEqual([edited.occurred_at,edited.ended_at],[explicit,local])
  await send(path+'?offset_minutes=841','GET',undefined,400)
  await send('/catches?offset_minutes=-841','GET',undefined,400)
  await send(path,'PATCH',{media_ids:['utc'],offset_minutes:900},400)
})
