import { test } from 'node:test'
import assert from 'node:assert/strict'
import { api, ApiError } from '../../src/api/client.ts'
import { createMapWriter } from '../../src/map/api.ts'
import {
  applySelection, catchDraft, catchError, defaultOwner, draftTime, loadChoices, saveCatch,
  reconcileLinks, selectionDraft, toggleChoice
} from '../../src/ui/catchComposer.ts'
import { catchTime } from '../../src/ui/catchDetails.ts'

const owners = [{ id:'o1', name:'甲' }, { id:'o2', name:'乙' }]
const speciesId = 'culter-alburnus'
const photo = (key, time) => ({ key, media_id:key, metadata:{time} })
const legacy = {
  id:'old', name:'翘嘴', species_id:'catalogue', preset_species_id:null, owner_id:null,
  media_ids:['a','b'], photos:[{id:'a',lat:31,lon:120},{id:'b'}], cover_media_id:'b',
  equipment_ids:['e-old'], rig_ids:['r-old'], loadout_version_id:'history',
  occurred_at:'2025-09-25T17:30:00', ended_at:'2025-09-25T17:30:00',
  marker_id:'previous', marker_name:'旧钓点', note:'下雨', length_cm:0, weight_g:null
}

test('new catches use only the last valid owner and never assign an owner or infer a preset on a historic catch', () => {
  const data = { items:owners, last_owner_id:'o2' }
  assert.equal(defaultOwner(data),'o2')
  assert.equal(defaultOwner({ ...data, last_owner_id:null }),null)
  assert.equal(defaultOwner({ ...data, last_owner_id:'gone' }),null)
  assert.equal(defaultOwner(data,legacy),null)
  assert.equal(defaultOwner(data,{...legacy,owner_id:'o1'}),'o1')
  const draft = catchDraft(legacy)
  assert.equal(draft.ownerId,null)
  assert.equal(draft.speciesId,'')
  assert.match(catchError(draft,owners,legacy),/预设鱼种/)
  draft.speciesId = speciesId
  assert.equal(catchError(draft,owners,legacy),null)
})

test('species, owner and multiple equipment and rig choices stay independent until confirmed', () => {
  const draft = catchDraft(legacy)
  const pending = selectionDraft(draft)
  pending.speciesId = speciesId
  pending.ownerId = 'o2'
  for (const id of ['e1','e2','e1']) toggleChoice(pending.equipmentIds,id)
  for (const id of ['r1','r2']) toggleChoice(pending.rigIds,id)
  assert.deepEqual(draft,catchDraft(legacy))
  applySelection(draft,'species',pending)
  assert.equal(draft.speciesId,speciesId)
  assert.equal(draft.ownerId,null)
  applySelection(draft,'owner',pending)
  assert.equal(draft.ownerId,'o2')
  assert.deepEqual(draft.rigIds,['r-old'])
  applySelection(draft,'links',pending)
  assert.deepEqual(draft.equipmentIds,['e-old','e2'])
  assert.deepEqual(draft.rigIds,['r-old','r1','r2'])
  assert.equal(draft.note,legacy.note)
  assert.deepEqual(legacy.rig_ids,['r-old'])
  assert.equal(draft.photos[0].metadata.lon,120)
})

test('both association lists load every page, exclude removed options and do not filter by owner', async () => {
  for (const path of ['/equipment/dex?slim=1','/rigs']) {
    const offsets = []
    const client = { async request(url,options) {
      const params = new URL(url,'https://test.invalid').searchParams
      assert.equal(params.has('owner_id'),false)
      assert.equal(options.signal.aborted,false)
      const offset = Number(params.get('offset'))
      offsets.push(offset)
      return offset
        ? { items:[{id:'other',owner_id:'o2'}], has_more:false }
        : { items:[{id:'mine',owner_id:'o1'},{id:'gone',removed_at:'2026-10-05'}], has_more:true, next_offset:2 }
    } }
    const rows = await loadChoices(path,new AbortController().signal,client)
    assert.deepEqual(rows.map(r=>r.id),['mine','other'])
    assert.deepEqual(offsets,[0,2])
  }
  const stuck = { async request(){ return { items:[], has_more:true, next_offset:0 } } }
  await assert.rejects(loadChoices('/rigs',new AbortController().signal,stuck),/读取不完整/)
})

test('重新读取装备和钓组只清理失效的新选择，返回保留草稿，确认保留历史关联和有效项目的原顺序', () => {
  const draft = catchDraft(legacy)
  draft.equipmentIds.push('gone', 'b', 'a')
  draft.rigIds.push('r', 'missing')
  const choices = selectionDraft(draft)
  assert.equal(reconcileLinks(choices,[{id:'a'},{id:'b'}],[{id:'r'}],legacy),2)
  assert.deepEqual(draft.equipmentIds,['e-old','gone','b','a'])
  assert.deepEqual(draft.rigIds,['r-old','r','missing'])
  applySelection(draft,'links',choices)
  assert.deepEqual(draft.equipmentIds,['e-old','b','a'])
  assert.deepEqual(draft.rigIds,['r-old','r'])
  assert.equal(reconcileLinks(choices,[],[]),5)
  assert.deepEqual(choices.equipmentIds,[])
  assert.deepEqual(choices.rigIds,[])
})

test('all photos contribute to a single time range, ignoring unavailable times and hiding cross-year intervals', () => {
  const draft = catchDraft()
  draft.photos = [photo('untimed'),photo('invalid','2026-02-30T00:00:00')]
  assert.deepEqual(draftTime(draft),{occurred_at:null,ended_at:null})
  const earlier = '2026-01-06T06:15:00+08:00', later = '2026-01-06T09:45:00+08:00'
  draft.photos.push(photo('later',later))
  assert.deepEqual(draftTime(draft),{occurred_at:later,ended_at:later})
  draft.photos.push(photo('earlier',earlier))
  assert.deepEqual(draftTime(draft),{occurred_at:earlier,ended_at:later})
  assert.deepEqual(catchTime(earlier,later),{date:'2026年01月06日',time:'06:15--09:45'})
  draft.photos.push(photo('other-year','2025-08-30T20:00:00'))
  const range = draftTime(draft)
  assert.deepEqual(catchTime(range.occurred_at,range.ended_at),{date:'',time:''})
  const old = catchDraft(legacy)
  old.photos.reverse()
  assert.equal(draftTime(old,legacy).occurred_at,legacy.occurred_at)
  old.photos.pop()
  assert.equal(draftTime(old,legacy).occurred_at,null)
})

test('photo, preset, valid role and nonnegative measurements are checked before new uploads', async () => {
  const valid = { ...catchDraft(), photos:[{key:'pending'}], speciesId, ownerId:'o1' }
  const unexpected = () => assert.fail('unexpected upload or save')
  for (const invalid of [{ photos:[] }, {speciesId:'翘嘴'}, {ownerId:null}, {ownerId:'gone'},
    {length:'-0.1'}, {weight:'NaN'}, {length:'Infinity'}]) {
    const draft = {...valid,...invalid}
    assert.ok(catchError(draft,owners))
    await assert.rejects(saveCatch(draft,owners,undefined,unexpected,unexpected))
  }
  assert.equal(catchError(valid,owners),null)
  assert.match(catchError({...valid,photos:[]},owners,legacy),/图片/)
})

test('edit preserves historical references, timestamps, cover and combo version unless the user changes the relevant field', async () => {
  const draft = catchDraft(legacy)
  draft.speciesId = speciesId
  const calls = []
  const write = async (path,method,body) => { calls.push({ path,method,body }); return {id:'old'} }
  await saveCatch(draft,owners,legacy,write)
  assert.deepEqual(calls[0],{ path:'/catches/old',method:'PATCH',body:{
    preset_species_id:speciesId, note:'下雨',length_cm:0,weight_g:null
  } })
  draft.ownerId = 'o2'
  draft.marker = null
  draft.photos.shift()
  draft.rigIds.push('r1')
  await saveCatch(draft,owners,legacy,write)
  assert.deepEqual(calls[1].body,{...calls[0].body,owner_id:'o2',marker_id:null,media_ids:['b'],rig_ids:['r-old','r1'],
    offset_minutes:-new Date().getTimezoneOffset()})
})

test('interrupted uploads and lost save responses retry one catch with ordered distinct images', async t => {
  const draft = { ...catchDraft(), speciesId, ownerId:'o1', length:'0', weight:'412.5',
    photos:[{key:'one'},photo('library'),{key:'two'}], equipmentIds:['e1','e2'],rigIds:['r1','r2'] }
  const attempts = [], uploads = []
  t.mock.method(api,'request',async (path,options) => {
    attempts.push({ path,...options })
    if (attempts.length === 1) throw new ApiError(0,'NETWORK_ERROR','断开')
    return {id:'new'}
  })
  const upload = async item => {
    uploads.push(item.key)
    if (uploads.length === 2) throw new Error('上传中断')
    return { ...item,media_id:'shared' }
  }
  const write = createMapWriter()
  await assert.rejects(saveCatch(draft,owners,undefined,write,upload),/上传中断/)
  assert.equal(attempts.length,0)
  await assert.rejects(saveCatch(draft,owners,undefined,write,upload),/断开/)
  assert.deepEqual(await saveCatch(draft,owners,undefined,write,upload),{id:'new'})
  assert.deepEqual(uploads,['one','two','two'])
  assert.equal(attempts[0].requestKey,attempts[1].requestKey)
  assert.equal(attempts[1].path,'/catches')
  assert.equal(attempts[1].method,'POST')
  assert.deepEqual(attempts[1].body,{
    preset_species_id:speciesId,owner_id:'o1',length_cm:0,weight_g:412.5,note:'',
    media_ids:['shared','library'],marker_id:null,equipment_ids:['e1','e2'],rig_ids:['r1','r2'],
    offset_minutes:-new Date().getTimezoneOffset()
  })
})

test('新建丢失响应后修改备注、照片和关联，恢复原回执再编辑。编辑中断仍使用同一条渔获', async t => {
  const draft = { ...catchDraft(), speciesId, ownerId:'o1', photos:[photo('one')], rigIds:['r1'], note:'原备注' }
  const calls = []
  t.mock.method(api,'request',async (path,options) => {
    calls.push({path,...options})
    if (calls.length === 1 || calls.length === 3) throw new ApiError(0,'NETWORK_ERROR','断开')
    return {id:'saved'}
  })
  const write = createMapWriter()
  await assert.rejects(saveCatch(draft,owners,undefined,write), /断开/)
  draft.note = '新备注'
  draft.photos.push(photo('two'))
  draft.rigIds.pop()
  await assert.rejects(saveCatch(draft,owners,undefined,write), /断开/)
  assert.deepEqual(calls[0],calls[1])
  assert.deepEqual(calls[1].body.media_ids,['one'])
  assert.deepEqual(calls[1].body.rig_ids,['r1'])
  assert.equal(calls[2].body.note,'新备注')
  assert.deepEqual(calls[2].body.media_ids,['one','two'])
  assert.deepEqual(calls[2].body.rig_ids,[])
  draft.note = '再次修改'
  assert.deepEqual(await saveCatch(draft,owners,undefined,write),{id:'saved'})
  assert.deepEqual(calls.map(c=>c.method+' '+c.path),
    ['POST /catches','POST /catches','PATCH /catches/saved','PATCH /catches/saved'])
  assert.equal(calls[3].body.note,'再次修改')
})

test('新建明确被拒绝后，改正关联再保存只提交改正后的草稿', async t => {
  const draft = {...catchDraft(),speciesId,ownerId:'o1',photos:[photo('first')],equipmentIds:['gone']}
  const calls = []
  t.mock.method(api,'request',async (path,options) => {
    calls.push({path,...options})
    if (calls.length === 1) throw new ApiError(400,'INVALID_INPUT','装备不存在或已删除')
    return {id:'created'}
  })
  const write = createMapWriter()
  await assert.rejects(saveCatch(draft,owners,undefined,write), /装备/)
  reconcileLinks(draft,[],[])
  await saveCatch(draft,owners,undefined,write)
  assert.equal(calls.length,2)
  assert.notEqual(calls[0].requestKey,calls[1].requestKey)
  assert.deepEqual(calls[1].body.equipment_ids,[])
})

test('首次添加角色后须确认归属，其他渔获字段保留', async () => {
  const data = { items: [], last_owner_id: null }
  const draft = { ...catchDraft(), photos:[photo('first')], speciesId, note:'第一次', ownerId:defaultOwner(data) }
  const before = structuredClone(draft)
  assert.match(catchError(draft, data.items), /角色/)
  const created = {id:'first-role', name:'小鱼'}
  data.items.push(created)
  const selection = selectionDraft(draft)
  selection.ownerId = created.id
  assert.deepEqual(draft, before)
  assert.equal(defaultOwner(data), null)
  assert.match(catchError(draft, data.items), /角色/)
  applySelection(draft, 'owner', selection)
  assert.deepEqual(draft, {...before, ownerId:created.id})
  await saveCatch(draft, data.items, undefined, async (path, method, body) => {
    assert.equal(method + ' ' + path, 'POST /catches')
    assert.equal(body.owner_id, created.id)
    assert.equal(body.preset_species_id, speciesId)
    assert.deepEqual(body.media_ids, ['first'])
    assert.equal(body.note, '第一次')
    return {id:'saved'}
  })
})
