import test from 'node:test'
import assert from 'node:assert/strict'
import {
  calendarLabel, datePresets, presetDates, rangeDays, isoDay, memoryFilterParams, memoryFilterSummary, monthDays,
  nearbyMarkers, photoDistance, photoLocations, toggleLocation, validRange
} from '../../src/ui/memoryLocation.ts'

const photo = (lat, lon) => ({metadata: {lat, lon}})
const markers = [
  {id:'a', name:'河湾', lat:31, lon:120},
  {id:'b', name:'湖心', lat:32, lon:121},
  {id:'c', name:'旧地点', lat:31, lon:120, removed_at:'2026-04-05'},
  {id:'d', name:'远处', lat:31.01, lon:120}
]

test('LOC-03 uses all valid photos and retains one match per active marker within 200 metres', () => {
  const input = [{}, photo(NaN,120), photo(31.001,120), photo(32,121), photo(31,120)]
  assert.deepEqual(photoLocations(input), [{lat:31.001,lon:120},{lat:32,lon:121},{lat:31,lon:120}])
  const matches = nearbyMarkers(input, markers)
  assert.deepEqual(matches.map(item => [item.marker.id, item.distance]), [['a',0],['b',0]])
  assert.deepEqual(nearbyMarkers([photo(31,undefined), photo(null,null)], markers), [])
  const around = [{id:'1',lat:0.00179,lon:0},{id:'2',lat:0.00181,lon:0}]
  assert.deepEqual(nearbyMarkers([photo(0,0)], around).map(item=>item.marker.id), ['1'])
  assert.ok(photoDistance([{lat:0,lon:0}], around[1]) > 200)
})

test('FEED-15 preserves cross-area selections, and repeated search selections do not deselect markers', () => {
  const old = ['a']
  const both = toggleLocation(old, 'b')
  assert.deepEqual(old, ['a'])
  assert.deepEqual(both, ['a','b'])
  assert.deepEqual(toggleLocation(both, 'a', true), ['a','b'])
  assert.deepEqual(toggleLocation(toggleLocation(both,'b'), 'a'), [])
})

test('FEED-12 and FEED-15 distinguish unlimited, empty area and manual location IDs', () => {
  assert.deepEqual(memoryFilterSummary({}, markers), {title:'全部回忆', time:'全部时间'})
  assert.equal(memoryFilterParams({}).toString(), 'scope=all')
  assert.equal(memoryFilterParams({scope:'fuzzy'}).get('scope'), 'fuzzy')
  assert.equal(memoryFilterSummary({scope:'regular'}, markers).title,'普通回忆')
  assert.equal(memoryFilterSummary({scope:'fuzzy'}, markers).title,'模糊的记忆')
  assert.equal(memoryFilterParams({mode:'area', markerIds:[]}).toString(), 'scope=all&marker_id=')
  assert.equal(memoryFilterSummary({mode:'area', markerIds:[]},markers).title,'0 个标点')
  assert.equal(memoryFilterSummary({mode:'area', markerIds:['a']},markers).title,'1 个标点')
  const frozen = {mode:'area', markerIds:['b'], areaView:{center:[121,32], zoom:16}}
  assert.equal(memoryFilterParams(frozen).toString(), 'scope=all&marker_id=b')
  assert.equal(memoryFilterSummary({mode:'manual', markerIds:['a']},markers).title,'河湾')
  assert.deepEqual(memoryFilterParams({markerIds:['a','a','b']}).getAll('marker_id'), ['a','b'])
})

test('FEED-14 keeps a fixed map marker through editing and reset', () => {
  const draft = {from:'2025-01-12', to:'2025-01-12', markerIds:['a']}
  assert.deepEqual(memoryFilterSummary(draft, markers, 'b'), {title:'湖心', time:'2025-01-12'})
  assert.deepEqual([...memoryFilterParams(draft,'b')], [['from',draft.from],['to',draft.to],['marker_id','b']])
  assert.equal(memoryFilterParams({},'b').toString(), 'marker_id=b')
})

test('地图来源回忆无需读取整张地图，日期重置和区域为零均保留来源标点', () => {
  const source = {id:'b & 2', name:'湖心'}
  for (const value of [{}, {mode:'area', markerIds:[]}, {mode:'manual', markerIds:['a','b']}]) {
    assert.deepEqual(memoryFilterSummary(value, [source], source.id), {title:'湖心', time:'全部时间'})
    assert.deepEqual(memoryFilterParams(value, source.id).getAll('marker_id'), [source.id])
  }
})

test('CATCH-22 date presets use local dates and inclusive endpoints across years and leap days', () => {
  const presets = datePresets(new Date(2025,0,1,0,5))
  assert.deepEqual(presets.map(item=>item.label), ['全部时间','今天','昨天','最近 7 天','最近 30 天','本月','上月','今年'])
  assert.deepEqual(presets[3].range,{from:'2024-12-26', to:'2025-01-01'})
  assert.deepEqual(presets[4].range,{from:'2024-12-03', to:'2025-01-01'})
  assert.deepEqual(presets[6].range,{from:'2024-12-01', to:'2024-12-31'})
  assert.equal(datePresets(new Date(2024,2,1))[6].range.to, '2024-02-29')
  assert.equal(isoDay(new Date(2026,0,1,0,1)),'2026-01-01')
  const feb = monthDays(new Date(2024,1,22))
  assert.equal(feb.offset,3)
  assert.equal(feb.days[28],'2024-02-29')
  assert.equal(monthDays(new Date(2025,8,1)).offset,0)
})

test('Date filter rejects incomplete, invalid, reversed and future ranges', () => {
  const today = '2026-03-01'
  assert.equal(validRange({},today),true)
  assert.equal(validRange({from:today,to:today},today),true)
  assert.equal(validRange({from:today},today),false)
  assert.equal(validRange({from:'2026-02-29',to:today},today),false)
  assert.equal(validRange({from:today,to:'2026-02-28'},today),false)
  assert.equal(validRange({from:today,to:'2026-03-02'},today),false)
})

test('Quick dates show exact endpoints and custom day counts include both dates', () => {
  const choices = datePresets(new Date(2026, 11, 14))
  assert.equal(presetDates(choices[0].range), '')
  assert.equal(presetDates(choices[1].range), '12月14日')
  assert.equal(presetDates(choices[3].range), '12月8日 – 12月14日')
  assert.equal(calendarLabel('2026-11-30'), '2026年11月30日')
  const span = datePresets(new Date(2026, 0, 1))[3].range
  assert.equal(presetDates(span), '2025年12月26日 – 2026年1月1日')
  assert.equal(rangeDays(span), 7)
  assert.equal(rangeDays(choices[1].range), 1)
  assert.equal(rangeDays({from:'2024-02-28',to:'2024-03-01'}), 3)
  assert.equal(rangeDays({}), 0)
})
