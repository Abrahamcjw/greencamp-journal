import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clampIndex, swipeStep, pageCount, pageStep } from '../../src/ui/navigation.ts'
import { catchPageSize } from '../../shared/catches.ts'

// Use the existing API client with an isolated fetch implementation; no Worker or R2 is contacted.
let calls=[],fail=false
const actualFetch=globalThis.fetch
globalThis.fetch=async (path,options)=>{
  calls.push({path,options})
  if(path==='/auth/session')return Response.json({authenticated:true,csrf_token:'test-token'})
  if(path==='/media'&&options.method==='POST'){
    if(fail){fail=false;throw new Error('network')}
    return Response.json({id:'uploaded'},{status:201})
  }
  if(path==='/media/photo-1')return new Response(new Blob(['test'],{type:'image/jpeg'}))
  return Response.json({error:{message:'not found'}},{status:404})
}
const { normalizeRoles, chooseMain, removeDraft, changeRole, equipmentMedia, mediaIds, uploadDraft }=await import('../../src/ui/media.ts')
const { acquirePhoto }=await import('../../src/ui/photo-source.ts')
const { api }=await import('../../src/api/client.ts')
globalThis.fetch=actualFetch

const photos=()=>[{key:'a',media_id:'a',role:'main'},{key:'b',media_id:'b',role:'detail'},{key:'c',media_id:'c',role:'angle'}]
test('cover role selection, removal and demotion preserve exactly one main and source immutability',()=>{
  const list=photos()
  assert.deepEqual(chooseMain(list,'c').map(p=>p.role),['angle','detail','main'])
  assert.deepEqual(removeDraft(list,'a',true).map(p=>[p.key,p.role]),[['b','main'],['c','angle']])
  assert.deepEqual(removeDraft(chooseMain(list,'c'),'c',true).map(p=>p.role),['main','detail'])
  assert.deepEqual(changeRole(list,'a','detail').map(p=>p.role),['detail','main','angle'])
  assert.equal(changeRole([list[0]],'a','detail')[0].role,'main')
  assert.equal(list[0].role,'main')
  assert.deepEqual(normalizeRoles([]),[])
  assert.deepEqual(removeDraft(list,'a',false),list.slice(1))
})
test('only uploaded IDs and editable media fields enter business payloads',()=>{
  assert.deepEqual(equipmentMedia(photos()),[
    {media_id:'a',role:'main',caption:''},{media_id:'b',role:'detail',caption:''},{media_id:'c',role:'angle',caption:''}
  ])
  assert.deepEqual(mediaIds(photos()),['a','b','c'])
  assert.throws(()=>equipmentMedia([{key:'pending',file:new File(['x'],'x.jpg')}]))
  assert.throws(()=>mediaIds([{key:'pending'}]))
})
test('swipe requires a horizontal gesture and indices stay within the list',()=>{
  assert.equal(swipeStep(-55,5),1);assert.equal(swipeStep(55,5),-1)
  assert.equal(swipeStep(30,2),0);assert.equal(swipeStep(60,80),0)
  assert.equal(clampIndex(-1,3),0);assert.equal(clampIndex(5,3),2);assert.equal(clampIndex(1,0),0)
})
test('upload through the existing client retains its request key after a network error',async()=>{
  await api.request('/auth/session')
  const draft={key:'pending',requestKey:crypto.randomUUID(),file:new File(['x'],'x.jpg',{type:'image/jpeg'}),metadata:{filename:'source.jpg',lat:31.57,lon:120.3,width:12,height:20}}
  fail=true
  await assert.rejects(uploadDraft(draft),error=>error.code==='NETWORK_ERROR'&&error.requestKey===draft.requestKey)
  const saved=await uploadDraft(draft)
  assert.equal(saved.media_id,'uploaded')
  assert.equal(await uploadDraft(saved),saved)
  const requests=calls.filter(c=>c.path==='/media')
  assert.equal(requests.length,2)
  for(const {options} of requests){
    assert.equal(options.headers.get('X-CSRF-Token'),'test-token')
    assert.equal(options.headers.get('X-Idempotency-Key'),draft.requestKey)
    assert.equal(options.body.get('lat'),'31.57')
    assert.equal(options.body.get('filename'),'source.jpg')
  }
})
test('the photo pool shares one authenticated binary request and releases when all users leave',async()=>{
  const a=acquirePhoto('photo-1'),b=acquirePhoto('photo-1')
  assert.equal(await a.ready,await b.ready)
  assert.equal(calls.filter(c=>c.path==='/media/photo-1').length,1)
  a.release();b.release();b.release()
  const c=acquirePhoto('photo-1')
  assert.ok(await c.ready)
  assert.equal(calls.filter(c=>c.path==='/media/photo-1').length,2)
  c.release()
  const missing=acquirePhoto('missing')
  await assert.rejects(missing.ready);missing.release()
})

test('空列表和单页渔获不显示分页', () => {
  for (const n of [0, 1, 2, 16, 17, 24]) assert.equal(pageCount(n, catchPageSize), 1)
})

test('渔获超过一页时显示分页，末页只剩一条时仍可翻页', () => {
  for (const [n, expected] of [[25, 2], [48, 2], [49, 3]]) assert.equal(pageCount(n, catchPageSize), expected)
})

test('不同屏宽的分页均只显示上一页、当前页和下一页', () => {
  for (const width of [97, 115, 121, 134, 137]) {
    for (const pages of [2, 7, 12, 101]) {
      const step = pageStep(width, pages)
      assert.ok(step * 2 > width / 2)
      assert.ok(step + 9 < width / 2)
      if (pages >= 100) assert.ok(step - 9 > 25)
    }
  }
})
