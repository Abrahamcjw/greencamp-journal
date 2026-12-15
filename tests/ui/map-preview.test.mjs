import assert from 'node:assert/strict'
import test from 'node:test'
import { markerKinds } from '../../shared/markers.ts'
import { api } from '../../src/api/client.ts'
import { markerTabs, markerPage, markerScope, previewPhotos, polaroidStyle, refreshMapSource } from '../../src/map/preview.ts'

const marker = {id: 'marker/A', name: '河湾'}
const sources = [
  [{equipmentId: 'e-1', name: '短竿'}, 'equipment_id', 'e-1'],
  [{rigId: 'r-2', name: '河岸钓组'}, 'rig_id', 'r-2'],
  [{speciesId: 's-3', name: '鲈鱼'}, 'preset_species_id', 's-3']
]

test('所有标点都有回忆、路线、装备和清单，越界时打开地点', () => {
  for (const kind of Object.keys(markerKinds)) {
    assert.deepEqual(markerTabs(kind).map(t => t.label), ['回忆', '路线', '装备', '清单'])
    for (let i = 0; i < 5; i++) assert.equal(markerPage(kind, i), i)
    for (const invalid of [-1, 1.5, 5, NaN]) assert.equal(markerPage(kind, invalid), 0)
  }
})

test('地图预览只查当前标点的普通回忆，保留照片顺序、去除重复预览和正文', async t => {
  const signal = new AbortController().signal
  t.mock.method(api, 'request', async (path, options) => {
    assert.equal(options.signal, signal)
    const url = new URL(path, 'https://example.test')
    assert.equal(url.pathname, '/records/posts')
    assert.deepEqual([...url.searchParams.keys()].sort(), ['limit', 'marker_id', 'offset'])
    assert.equal(url.searchParams.get('marker_id'), marker.id)
    return {items: [
      {body: '普通回忆正文', photos: [{id: 'a',marker_id:marker.id}, {id:'away',marker_id:'other'}, {id:'gps',marker_id:null}, {id: 'b',marker_id:marker.id}]},
      {photos: [{id: 'b',marker_id:marker.id}, {id: 'c',marker_id:marker.id}]},
      {photos: Array.from({length: 12}, (_, i) => ({id: String(i),marker_id:marker.id}))}
    ]}
  })
  const photos = await previewPhotos('memory', markerScope(marker, sources[0][0]), signal)
  assert.deepEqual(photos.map(photo => photo.media_id), ['a','b','c','0','1','2','3','4','5'])
  assert.ok(!JSON.stringify(photos).includes('普通回忆正文'))
  assert.deepEqual(polaroidStyle(0, 1), {'--tilt': '-1deg'})
  assert.deepEqual(polaroidStyle(1, 2), {'--tilt': '3.4deg'})
})

test('装备和清单预览按标点和来源取交集，无来源时只按标点', async t => {
  const signal = new AbortController().signal
  const routes = {
    equipment: ['/equipment/dex', [{main_media_id: 'cover'}, {main_media_id: 'next'}, {main_media_id: null}]],
    rig: ['/rigs', [{cover_media_id: 'cover'}, {cover_media_id: null, media_ids: ['next']}, {cover_media_id: null, media_ids: []}]]
  }
  const calls = []
  t.mock.method(api, 'request', async (path, options) => {
    assert.equal(options.signal, signal)
    assert.equal(options.method, undefined)
    const url = new URL(path, 'https://example.test')
    calls.push(url)
    return {items: Object.values(routes).find(([route]) => route === url.pathname)[1]}
  })
  for (const [source, key, id] of [[undefined], ...sources]) {
    const scope = markerScope(marker, source)
    assert.equal(scope.name, marker.name)
    assert.equal(scope.sourceName, source?.name)
    for (const [kind, [path]] of Object.entries(routes)) {
      const photos = await previewPhotos(kind, scope, signal)
      assert.deepEqual(photos.map(p => p.media_id), ['cover', 'next'])
      const url = calls.pop()
      assert.equal(url.pathname, path)
      assert.deepEqual(url.searchParams.getAll('marker_id'), [marker.id])
      for (const [, field] of sources) assert.deepEqual(url.searchParams.getAll(field), field === key ? [id] : [])
    }
  }
  for (const kind of ['memory', ...Object.keys(routes)]) {
    assert.deepEqual(await previewPhotos(kind, {markerId: '', name: ''}, signal), [])
  }
  assert.equal(calls.length, 0)
})

test('返回地图刷新全部来源匹配数，单点详情只取该标点计数，跨页渔获按编号去重', async t => {
  const signal = new AbortController().signal
  const catchAt = (id, point) => ({
    id, marker_id: point, marker_name: '河湾', marker_color: 'blue',
    marker_kind: 'fish', marker_lat: 31, marker_lon: 120
  })
  const calls = []
  t.mock.method(api, 'request', async (path, options) => {
    assert.equal(options.signal, signal)
    const url = new URL(path, 'https://example.test')
    assert.equal(url.pathname, '/catches')
    assert.equal(url.searchParams.has('marker_id'), false)
    calls.push(url.searchParams)
    return url.searchParams.get('offset') === '0'
      ? {items: [catchAt('a', marker.id), catchAt('b', marker.id)], has_more: true, next_offset: 2}
      : {items: [catchAt('b', marker.id), catchAt('c', 'other'), {id: 'd'}], has_more: false}
  })
  for (const [source, key, id] of sources) {
    const result = await refreshMapSource({...source, markerId: marker.id}, signal)
    assert.equal(result.total, 4)
    assert.deepEqual(result.counts, {[marker.id]: 2, other: 1})
    assert.deepEqual(calls.splice(0).map(query => query.get(key)), [id, id])
  }
})
