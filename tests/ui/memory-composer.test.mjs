import test from 'node:test'
import assert from 'node:assert/strict'
import { editMemory, fromLibrary, appendPhotos, photoPlaces, refreshDate, photoDate, postBody, publishMemory } from '../../src/ui/memoryComposer.ts'
import { ApiError } from '../../src/api/client.ts'

const time = '2026-12-13T00:01:02+08:00'
const photo = (key, lon, timestamp = time) => ({
  key, media_id: key, metadata: { time: timestamp, lat: 31, lon }
})
const markers = [{ id: 'a', lat: 31, lon: 120 }, { id: 'b', lat: 31, lon: 121 }]
function makeDraft(photos) {
  const draft = { photos: [], date: null, body: '' }
  appendPhotos(draft, photos, markers)
  return draft
}

test('一次多选只生成一篇回忆，跨日期保留顺序，每张照片选中最近的有效标点', () => {
  const draft = makeDraft([photo('1',120),photo('2',121),photo('3',120.001),
    photo('4',120,'2026-12-12'),photo('5',120.01),photo('6',undefined,null)])
  assert.deepEqual(postBody(draft).photo_marker_ids,['a','b','a','a',null,null])
  assert.deepEqual(photoPlaces(draft.photos).map(g=>g.photos.map(p=>p.key)),[['1','3','4'],['2'],['5'],['6']])
  assert.equal(draft.date,'2026-12-12')
  assert.equal(photoDate('2026-02-29T00:00:00Z'), null)
  assert.equal(photoDate(''), null)
  appendPhotos(draft,[photo('7',120.0011)],[
    ...markers,{ id:'removed',lat:31,lon:120.0011,removed_at:'2026-01-01' },
    {id:'nearest',lat:31,lon:120.001}])
  assert.equal(draft.photos.at(-1).marker.id,'nearest')
})

test('补选只识别新增图片，排序保留地点，手动清除日期后不再自动补齐', () => {
  const draft=makeDraft([photo('a',120),photo('b',121)])
  draft.photos[0].marker=null
  appendPhotos(draft,[photo('c',120,'2026-10-11')],markers)
  assert.equal(draft.date,'2026-10-11')
  draft.photos.reverse()
  assert.deepEqual(postBody(draft).photo_marker_ids,['a','b',null])
  draft.photos.shift()
  refreshDate(draft)
  assert.equal(draft.date,'2026-12-13')
  draft.dateEdited=true
  draft.date=null
  appendPhotos(draft,[photo('d',119)],markers)
  assert.equal(draft.date,null)
})

test('移除全部图片后替换，保留正文，重新识别地点及日期', () => {
  const draft=makeDraft([photo('old',120)])
  draft.body='晚霞'
  draft.photos=[]
  appendPhotos(draft,[photo('new',121,'2026-12-11')],markers)
  assert.equal(draft.body,'晚霞')
  assert.equal(draft.date,'2026-12-11')
  assert.deepEqual(postBody(draft).photo_marker_ids,['b'])
})

test('editing reuses stored image metadata, preserves cover, allows replacement and leaves likes untouched', async () => {
  const original = {
    id: 'record', date:'2026-12-13', marker_id:'a', marker_name:'港口', body:'内容',
    media_ids: ['1','2'], cover_media_id:'2', liked:true,
    photos: ['1','2'].map(id => ({ id, time, lat: 31, lon: 120, marker_id:'a', marker_name:'港口' }))
  }
  const draft = editMemory(original)
  assert.equal(draft.photos[0].metadata.time, time)
  assert.equal(postBody(draft).cover_media_id, '2')
  draft.coverKey = '1'
  assert.equal(postBody(draft).cover_media_id, '1')
  draft.photos.shift()
  const library = fromLibrary({ id:'3',media_id:'3', time,lat:31,lon:121 })
  draft.photos.push(library)
  assert.equal(library.metadata.lon, 121)
  await publishMemory(draft, () => assert.fail('re-upload'), {
    async request(url, options) {
      assert.equal(url, '/records/posts/record')
      assert.equal(options.method, 'PATCH')
      assert.deepEqual(options.body, {media_ids:['2','3'],cover_media_id:'2',date:'2026-12-13',body:'内容',photo_marker_ids:['a',null]})
    }
  })
  assert.equal(original.photos.length,2)
})

test('一篇多地点回忆仅提交一次，响应丢失再遇到限流时保留请求编号',async()=>{
  const draft=makeDraft([photo('1',120),photo('2',121),photo('3',119)])
  const calls=[]
  const client={async request(url,options){
    assert.equal(url,'/records/posts')
    calls.push(options)
    if (calls.length===1) throw new ApiError(0,'NETWORK_ERROR','断开')
    if (calls.length===2) throw new ApiError(429,'RATE_LIMIT','限流')
  }}
  await assert.rejects(publishMemory(draft,undefined,client),/断开/)
  await assert.rejects(publishMemory(draft,undefined,client),/限流/)
  await publishMemory(draft,undefined,client)
  assert.equal(new Set(calls.map(c=>c.requestKey)).size,1)
  assert.deepEqual(calls[2].body.photo_marker_ids,['a','b',null])
  assert.deepEqual(calls[2].body.media_ids,['1','2','3'])
})

test('duplicates returned by uploads keep the first media ID, failed validation permits corrections', async () => {
  const draft = makeDraft(Array.from({length:55}, (_,i) => ({ key:String(i) })))
  let uploads = 0
  const upload = async item => {
    uploads++
    return {...item, media_id:item.key === '54' ? '1' : item.key}
  }
  const requests = []
  const client = { async request(_, options) {
    requests.push(options)
    if (requests.length === 1) throw new ApiError(400,'INVALID','无效')
  }}
  await assert.rejects(publishMemory(draft,upload,client), /无效/)
  draft.body = '更新'
  await publishMemory(draft,upload,client)
  assert.equal(uploads,55)
  assert.equal(requests[1].body.body,'更新')
  assert.notEqual(requests[0].requestKey, requests[1].requestKey)
  assert.deepEqual(requests[1].body.media_ids, Array.from({length:54}, (_,i)=>String(i)))
  draft.photos = []
  await assert.rejects(publishMemory(draft,upload,client),/图片/)
})
