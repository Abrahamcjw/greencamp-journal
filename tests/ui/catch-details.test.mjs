import test from 'node:test'
import assert from 'node:assert/strict'
import {
  catchCover, catchDay, catchMarker, catchMarkers, catchStats, catchTime, ownerInitial, photoClock, unlockDate
} from '../../src/ui/catchDetails.ts'

const morning = '2026-03-08T06:05:45+08:00'
const noon = '2026:03:08 12:37:00'
const later = '2026-05-19T22:16:00+08:00'
function record(id, data = {}) {
  return {
    id, occurred_at: null, ended_at: null, created_at: '2026-05-01T10:00:00Z',
    owner_id: null, owner_name: null, length_cm: null, weight_g: null,
    media_ids: [], photos: [], ...data
  }
}

test('CATCH-19/20: capture date, current photo time and cover are independent of image order', () => {
  const post = record('a', {
    occurred_at: morning, ended_at: noon,
    photos: [{time:noon}, {time:morning}, {time:null}],
    media_ids: ['1','2','3'], cover_media_id:'2'
  })
  assert.deepEqual(catchTime(morning, noon), { date:'2026年03月08日', time:'06:05--12:37' })
  assert.equal(catchDay(post), '3.8')
  assert.deepEqual(catchCover(post), {key:'2',media_id:'2'})
  assert.equal(photoClock(post,0), '12:37')
  assert.equal(photoClock(post,1), '06:05')
  assert.equal(photoClock(post,2), '')
  assert.equal(photoClock({...post, photos:[{time:morning}]},0), '')
  assert.equal(catchTime(morning, morning).time, '06:05')
  assert.equal(catchCover({...post,cover_media_id:null}).media_id, '1')
  assert.equal(catchCover(record('no-photo')), undefined)
})

test('CATCH-15/20: include month and day across days, hide the whole time display across years', () => {
  const post = record('a', {occurred_at:morning,ended_at:later,photos:[{time:morning},{time:later}]})
  assert.equal(photoClock(post, 0), '3.8 06:05')
  assert.equal(photoClock(post, 1), '5.19 22:16')
  post.ended_at = '2027-01-01T00:01:59+08:00'
  assert.deepEqual(catchTime(post.occurred_at, post.ended_at), {date:'',time:''})
  assert.equal(photoClock(post, 0), '')
  assert.equal(catchDay(post), '')
  assert.equal(catchTime('2026-02-29T00:01:00+08:00').date, '')
  assert.equal(catchDay(record('b')), '')
})

test('CATCH-21: an uncollected species has no statistics, personal best, unlock date or map', () => {
  assert.deepEqual(catchStats([]), {
    records:[], owners:[], longest:null, heaviest:null, first:null, pb:''
  })
  assert.deepEqual(catchMarkers([]), [])
})

test('CATCH-21/23: all owners and anonymous records contribute independently to totals and personal bests', () => {
  const old = record('earliest', { occurred_at:morning, weight_g:2080 })
  const owner = { owner_id:'a', owner_name:'小春' }
  const input = [
    record('newest',{...owner, occurred_at:later, length_cm:38.5}),
    record('missing',{owner_id:'b',owner_name:'小春',length_cm:28}),
    old, record('second',{...owner, occurred_at:noon, weight_g:850})
  ]
  const stats = catchStats(input)
  assert.equal(stats.records.length, 4)
  assert.deepEqual(stats.records.map(item=>item.id), ['newest','second','earliest','missing'])
  assert.deepEqual(input.map(item=>item.id), ['newest','missing','earliest','second'])
  assert.equal(stats.first, old)
  assert.equal(stats.heaviest, old)
  assert.equal(stats.longest.owner_id,'a')
  assert.equal(stats.pb, 'PB 38.5cm')
  assert.deepEqual(stats.owners.find(item=>item.id==='a'), {id:'a',name:'小春',count:2,unlocked:'2026.03.08'})
  assert.equal(stats.owners.find(item=>item.id==='b').unlocked, '')
  assert.equal(stats.owners.find(item=>!item.id).name, '佚名')
  assert.equal(ownerInitial(null), '佚')
  assert.equal(ownerInitial('  小春'), '小')
})

test('CATCH-28: no fallback from creation timestamps, unknown times sort last and zero is a measured value', () => {
  const older = record('older', { occurred_at:'bad-date', created_at:'2025-01-02T10:00:00Z', length_cm:0 })
  const newer = record('newer', { weight_g:0 })
  const stats = catchStats([older,newer])
  assert.equal(stats.first, null)
  assert.equal(unlockDate(older), '')
  assert.deepEqual(stats.records.map(item=>item.id), ['newer','older'])
  assert.equal(stats.owners[0].unlocked, '')
  assert.equal(stats.owners[0].count,2)
  assert.equal(stats.longest,older)
  assert.equal(stats.heaviest,newer)
  assert.equal(catchStats([record('only-weight',{ weight_g:1980 })]).pb,'PB 1.98kg')
})

test('CATCH-21: order using instants but show capture-local dates', () => {
  const early = record('a', {occurred_at:'2026-03-08T01:02:00+08:00'})
  const late = record('b', {occurred_at:'2026-03-07T19:00:00+00:00'})
  const stats = catchStats([early,late])
  assert.equal(stats.first, early)
  assert.equal(unlockDate(early), '2026.03.08')
  assert.equal(unlockDate(late), '2026.03.07')
})

test('LOC-10: show real locations once; skip missing, removed and invalid markers', () => {
  const location = {
    marker_id:'m',marker_name:'旧桥',marker_kind:'fish',marker_color:'#222',
    marker_lat:31.2,marker_lon:121.4,marker_group_id:'g',group_id:'record-group'
  }
  const valid = record('a',location)
  const hidden = [
    record('missing'), record('removed',{...location, marker_removed_at:'2026-10-01'}),
    record('invalid',{...location, marker_lat:110}),record('no-point',{...location,marker_lon:null})
  ]
  assert.deepEqual(catchMarkers(hidden), [])
  assert.equal(catchMarker({...valid, marker_group_id:null}).group_id,'')
  assert.deepEqual(catchMarkers([valid,...hidden,record('duplicate',location)]),[catchMarker(valid)])
  assert.deepEqual(catchMarker(valid),{
    id:'m',name:'旧桥',kind:'fish',color:'#222',lat:31.2,lon:121.4,group_id:'g',
    thumbnail_media_id:null,removed_at:null
  })
})
