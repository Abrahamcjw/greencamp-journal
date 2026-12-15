import test from 'node:test'
import assert from 'node:assert/strict'
import { equipmentStatuses, lureFamilies, parameterKeys, parameterRules } from '../../shared/equipment.ts'
import { rigMultiple, rigSlots, rigTypes } from '../../shared/rigs.ts'
import { ApiError } from '../../src/api/client.ts'
import { editorWriter } from '../../src/ui/draftWriter.ts'
import { createEquipmentWriter, equipmentWrites } from '../../src/equipment/api.ts'
import {
  confirmedSpecification, currentSlot, rigBody, rigDraft, rigFields, selectEquipment, specificationDraft
} from '../../src/equipment/edit.ts'
import { equipmentBody, makeDraft, parameterRows, photoDraft, statusLabels } from '../../src/equipment/model.ts'

const photos = [{ key:'1', media_id:'photo-1', role:'angle' },{ key:'2', media_id:'photo-2', role:'main' }]

test('无类型的旧拟饵允许保留原潜深和钩号，改名不丢参数', () => {
  const original = {...makeDraft('lure'), title:'旧拟饵', parameters:{diving_depth_m:1.4,hook_size:'2'}}
  const draft = {...original, title:'拟饵新名称'}
  Object.assign(draft, confirmedSpecification('lure', draft, original.parameters))
  assert.deepEqual(equipmentBody(draft,original).parameters,original.parameters)
  assert.throws(() => equipmentBody(draft))
  assert.throws(() => equipmentBody({...draft,parameters:{hook_size:'3'}},original))
})

test('六类装备规格独立确认，零值保留，空值略过，旧参数保留显示', () => {
  const examples = {
    rod: [{length_m: '1.8', line_weight:'3-6', lure_weight:' 2-5 g ', action:'RF', sections:'一本半'}, ['1.8 m','3-6 lb','2-5 g','RF','一本半']],
    reel: [{size:'1000', max_drag_kg:'0', gear_ratio:'5.1:1', reel_type:'drum'}, ['1000','5.1:1','0 kg','鼓轮']],
    main_line: [{line_number:'0.8',strand_count:'8',line_type:'pe'}, ['0.8 号','8 股','PE']],
    leader: [{material:'fluorocarbon',line_number:'1'}, ['1 号','碳线']],
    lure: [{lure_family:'硬饵',lure_type:'米诺',diving_depth_m:'1.5',pack_count:8}, ['硬饵 · 米诺','1.5 m']],
    accessory: [{color:'红'}, []]
  }
  for (const [type,[values, expected]] of Object.entries(examples)) {
    const gear = makeDraft(type)
    assert.deepEqual(gear.parameters, {})
    const editing = specificationDraft(gear)
    editing.parameters = {...values,color:'   '}
    editing.custom_parameters.push({label:'自定义',value:' 测试 '},{label:'',value:''})
    const confirmed = confirmedSpecification(type, editing)
    assert.deepEqual(gear.custom_parameters, [])
    assert.deepEqual(gear.parameters, {})
    assert.deepEqual(parameterRows({...gear,...confirmed}).map(row=>row.value),[...expected,'测试'])
  }
  const old = {equipment_type:'rod',parameters:{action:'extra_fast',sections:2},custom_parameters:[]}
  assert.deepEqual(parameterRows(old).map(p=>p.value),['超快','2 节'])
  assert.deepEqual(confirmedSpecification('rod',old).parameters,old.parameters)
  assert.throws(()=>confirmedSpecification('main_line',{parameters:{strand_count:'1.5'},custom_parameters:[]}))
  assert.throws(()=>confirmedSpecification('leader',{parameters:{length_m:'非法'},custom_parameters:[]}))
  assert.deepEqual(parameterRules.rod.sections.options,['独节','一本半','两节','两本半','三节','四节','五节','伸缩杆'])
})

test('拟饵切换类型仅提交适用项目，保留编辑中的其他选项', () => {
  const draft = {parameters:{length_mm:60,diving_depth_m:1.5,hook_size:'#4',pack_count:3,buoyancy:'浮水（F）'},custom_parameters:[]}
  assert.deepEqual(confirmedSpecification('lure',draft).parameters,{length_mm:60})
  for (const [family, types] of Object.entries(lureFamilies)) {
    for (const type of types) {
      Object.assign(draft.parameters,{lure_family:family,lure_type:type})
      const { parameters } = confirmedSpecification('lure',draft)
      assert.equal(parameters.pack_count, family==='软虫' ? 3 : undefined)
      assert.equal(parameters.hook_size, family==='软虫' ? undefined : '#4')
      assert.equal(parameters.buoyancy, ['软虫','硬饵'].includes(family) || type==='雷蛙' ? '浮水（F）' : undefined)
      assert.equal(parameters.diving_depth_m, family==='硬饵' && !['铅笔','波爬','螺旋桨'].includes(type) ? 1.5 : undefined)
      assert.deepEqual(Object.keys(parameters).sort(),parameterKeys('lure',parameters).filter(key=>key in draft.parameters).sort())
    }
  }
  assert.equal(draft.parameters.diving_depth_m,1.5)
})

test('钓组编辑保留封面与原始资料，类型变化只在保存时清除不适用项目', () => {
  const old = {name:'记录',rig_type:'carolina',components:[
    {slot:'hook',manual_text:'配钩'}, {slot:'weight',equipment_id:'w',title:'配重'},
    {slot:'leader',equipment_id:'l',title:'前导线'}
  ],leader_length_cm:40,custom_parameters:[]}
  const draft=rigDraft(old)
  assert.equal(rigFields(draft).leader_length_cm,40)
  assert.equal(rigBody(draft,photos,old).components,undefined)
  draft.rig_type='weightless'
  const body=rigBody(draft,photos,old)
  assert.equal(body.leader_length_cm,null)
  assert.deepEqual(body.components,[{slot:'hook',manual_text:'配钩'},{slot:'leader',equipment_id:'l'}])
  assert.deepEqual(body.media_ids,['photo-1','photo-2'])
  assert.equal(body.cover_media_id,'photo-2')
  assert.equal(old.components.length,3)
  assert.equal(old.rig_type,'carolina')
  draft.rig_type='dropshot'
  draft.hook_distance_cm='-1'
  assert.throws(()=>rigFields(draft))
  draft.hook_distance_cm='1.2'
  assert.equal(rigFields(draft).hook_distance_cm,1.2)
  assert.throws(()=>rigBody(draft,[]),/图片/)
  assert.throws(()=>rigBody(rigDraft(),photos),/名称/)
  for (const type of [...rigTypes,'']) {
    draft.rig_type=type
    assert.ok(rigFields(draft).components.every(c=>rigSlots(type).includes(c.slot)))
    assert.equal(rigMultiple(type,'leader'),false)
  }
})

test('多选可混合手填和装备，单选切换来源后不保留上一次选择', () => {
  const draft=rigDraft()
  draft.name='测试'
  draft.rig_type='custom'
  draft.components=[{slot:'lure',manual_text:'文字'}]
  const a={id:'a',title:'文字'}, b={id:'b',title:'其他'}
  selectEquipment(draft.components,'lure',true,a)
  selectEquipment(draft.components,'lure',true,b)
  selectEquipment(draft.components,'lure',true,b)
  assert.deepEqual(rigFields(draft).components,[{slot:'lure',manual_text:'文字'},{slot:'lure',equipment_id:'a'}])
  draft.rig_type='texas'
  assert.equal(currentSlot(draft,'lure').length,1)
  selectEquipment(draft.components,'lure',false,b)
  assert.deepEqual(rigFields(draft).components,[{slot:'lure',equipment_id:'b'}])
  selectEquipment(draft.components,'lure',false,b)
  assert.deepEqual(rigFields(draft).components,[])
})

test('状态选择使用六项规范值，编辑时保留原照片的拍摄资料', async () => {
  assert.deepEqual(equipmentStatuses.map(status=>statusLabels[status]),['使用中','已出售','维修','闲置','丢失','损坏'])
  const calls=[]
  await equipmentWrites(async (...args)=>calls.push(args)).status('item','idle','2026-12-13','暂存')
  assert.deepEqual(calls,[['/equipment/item/events','POST',{status:'idle',occurred_at:'2026-12-13',notes:'暂存'}]])
  const metadata={time:'2026-05-03T12:00',width:300,height:400,lat:0,lon:120}
  assert.deepEqual(photoDraft({id:'old',media_id:'photo',...metadata}).metadata,metadata)
})

test('装备和钓组新建时响应丢失，修改草稿后仍只更新同一条记录',async()=>{
  for(const path of ['/equipment','/rigs']){
    const calls=[]
    const write=editorWriter(async (...args)=>{
      calls.push(args)
      if(calls.length===1||calls.length===3)throw new Error('网络中断')
      return {id:'one'}
    })
    const draft=path==='/equipment'?equipmentBody({...makeDraft('reel'),title:'测试'}):rigBody({...rigDraft(),name:'测试'}, photos)
    await assert.rejects(write(path,'POST',draft))
    draft.notes='更新'
    await assert.rejects(write(path,'POST',draft))
    await write(path,'POST',draft)
    assert.equal(calls[1][2].notes,'')
    assert.deepEqual(calls[0],calls[1])
    assert.deepEqual(calls[2],[path+'/one','PATCH',draft])
    assert.deepEqual(calls[3],calls[2])
  }
  let tries=0
  const retry=editorWriter(async(_,__,body)=>{
    if(!tries++)throw new ApiError(400,'INVALID','请选择有效装备')
    return {id:body.title}
  })
  await assert.rejects(retry('/equipment','POST',{title:'旧名字'}))
  assert.deepEqual(await retry('/equipment','POST',{title:'新名字'}),{id:'新名字'})
})

test('装备创建重试沿用原请求标识，修改后的规格与照片只更新已创建的装备', async () => {
  const calls = []
  const write = createEquipmentWriter({ async request(path, options) {
    calls.push({path, ...options})
    if (calls.length === 1) throw new ApiError(0, 'NETWORK_ERROR', '断开')
    return {id: 'a/b'}
  } })
  const saver = equipmentWrites(editorWriter(write))
  const draft = {...makeDraft('rod'), title:'装备', parameters:{length_m:1.8}}
  await assert.rejects(saver.save(undefined, draft, []))
  draft.parameters.length_m = 2.1
  await saver.save(undefined, draft, photos)
  assert.equal(calls.length, 3)
  const [first, retry, patch] = calls
  assert.equal(first.method, 'POST')
  assert.equal(first.body.parameters.length_m, 1.8)
  assert.deepEqual(retry, first)
  assert.notEqual(patch.requestKey, first.requestKey)
  assert.equal(patch.method, 'PATCH')
  assert.equal(patch.path, '/equipment/a%2Fb')
  assert.equal(patch.body.parameters.length_m, 2.1)
  assert.equal(patch.body.media.length, 2)
})
