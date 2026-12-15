import { test } from 'node:test'
import assert from 'node:assert/strict'
import { memoryBoard, memoryPageQuery, memoryPhotos, photoHeightRatio, slideAxis, slideTarget } from '../../src/ui/memoryFeed.ts'

test('回忆首页传递范围和排序，独立搜索不继承首页条件', () => {
  const conditions = 'marker_id=a&marker_id=b&from=2026-12-10&to=2026-12-13&order=asc'
  const params = (mode, q = '') => new URL(memoryPageQuery(mode, conditions, q, 24), 'https://test.invalid').searchParams
  const home = params('home')
  assert.deepEqual(home.getAll('marker_id'), ['a','b'])
  assert.equal(home.get('order'), 'asc')
  assert.equal(home.get('offset'), '24')
  assert.equal(home.has('q'), false)
  for (const key of ['marker_id','from','to','order','scope']) assert.equal(params('search').has(key), false)
  assert.equal(params('search').get('q'), '')
  assert.equal(params('search',' 北岸 & 4+ ').get('q'), '北岸 & 4+')
  const all = memoryPageQuery('home','scope=all&order=created','',0)
  assert.equal(all, '/records/posts?scope=all&order=created&limit=24&offset=0')
})

test('memory image metadata retains original order, zero coordinates and the tallest aspect ratio', () => {
  const items = [{id:'portrait',width:300,height:480,lat:0,lon:0}, {id:'wide',width:480,height:300}, {id:'old'}]
  const photos = memoryPhotos({photos:items,cover_media_id:'wide'})
  assert.deepEqual(photos.map(p => p.media_id),['portrait','wide','old'])
  assert.equal(photos[0].metadata.lat,0)
  assert.equal(photos[0].metadata.lon,0)
  assert.deepEqual(items.map(photoHeightRatio),[1.6,0.625,0])
})

test('双列图版按首图比例排入较短列，忽略另选的搜索封面，补齐尺寸后重新排列', () => {
  const posts = [2, 0.5, null, 1].map((height, id) => ({
    id, cover_media_id: 'cover', photos: [{ id: String(id), width: 1, height }, { id: 'cover', width: 1, height: 3 }]
  }))
  const board = memoryBoard(posts, { '2': 0.5 })
  assert.deepEqual(board.tiles.map(t => t.photo.id), ['0','1','2','3'])
  assert.deepEqual(board.tiles.map(t => t.style.left), ['0%', '51%', '51%', '51%'])
  assert.deepEqual(board.tiles.map(t => t.style.marginTop), ['0%', '0%', '26.5%', '53%'])
  assert.equal(board.height, '102%')
  assert.equal(memoryBoard(posts, {}).tiles[2].style.aspectRatio, '1 / 1')
  assert.equal(memoryBoard([], {}).height, '0%')
})

test('轮播忽略轻触抖动，轻微斜滑换图，明显纵滑浏览列表', () => {
  assert.equal(slideAxis(3, -5), undefined)
  for (const direction of [-1, 1]) {
    assert.equal(slideAxis(10 * direction, -12), 'horizontal')
    assert.equal(slideAxis(16 * direction, 18), 'horizontal')
    assert.equal(slideAxis(8, 14 * direction), 'vertical')
    assert.equal(slideAxis(0, 9 * direction), 'vertical')
  }
})

test('carousel handles short flicks, ignores small movement and stops at each end', () => {
  assert.equal(slideTarget(0,3,-20,390,30),1)
  assert.equal(slideTarget(1,3,-20,390,300),1)
  assert.equal(slideTarget(1,3,95,390,600),0)
  assert.equal(slideTarget(0,3,120,390,250),0)
  assert.equal(slideTarget(2,3,-120,390,100),2)
  assert.equal(slideTarget(0,1,-200,390,80),0)
})
