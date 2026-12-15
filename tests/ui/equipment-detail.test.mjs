import assert from 'node:assert/strict'
import test from 'node:test'
import { photoActions, rigRows, usageRecords, usageScope } from '../../src/equipment/detail.ts'
import { equipmentTitle, rigLabel } from '../../src/equipment/library.ts'

test('装备和钓组共用名称与类型，历史类型保留原名称', () => {
  assert.equal(equipmentTitle({title: '溪流竿', variant_name: '短款'}), '溪流竿 · 短款')
  assert.equal(equipmentTitle({title: '溪流竿'}), '溪流竿')
  assert.equal(rigLabel('texas'), '德州钓组')
  assert.equal(rigLabel('fly'), '飞蝇钩')
  assert.equal(rigLabel(''), '未设置')
})

test('单件装备和钓组按规定顺序列出图片操作，只读记录隐藏写入操作', () => {
  const actions = (kind, hasPhoto, readOnly = false) => photoActions(kind, hasPhoto, readOnly).map(a => a.label)
  assert.deepEqual(actions('equipment', true), ['编辑', '设为封面', '状态变化'])
  assert.deepEqual(actions('rig', true), ['编辑', '设为封面'])
  assert.deepEqual(actions('equipment', false), ['编辑补图', '状态变化'])
  assert.deepEqual(actions('rig', false), ['编辑补图'])
  for (const kind of ['equipment', 'rig']) {
    assert.deepEqual(actions(kind, true, true), [])
    assert.deepEqual(actions(kind, false, true), [])
  }
})

test('组成展示按钓组排列。手填同名物品不生成链接，已删除装备保留原编号', () => {
  const rig = {
    rig_type: 'carolina', leader_length_cm: 35,
    components: [
      {slot: 'leader', manual_text: '碳线'},
      {slot: 'accessories', equipment_id: 'snap', title: '别针', removed_at: '2026-12-12'},
      {slot: 'hook', manual_text: '1/0'},
      {slot: 'lure', equipment_id: 'bait', title: '软虾'},
      {slot: 'accessories', manual_text: '别针'},
      {slot: 'weight', manual_text: '  '}
    ],
    custom_parameters: [{label: '颜色', value: '灰色'}]
  }
  assert.deepEqual(rigRows(rig), [
    {label: '拟饵', value: '软虾', equipmentId: 'bait'},
    {label: '配钩', value: '1/0'},
    {label: '前导线长度', value: '35 cm'},
    {label: '前导线', value: '碳线'},
    {label: '其他配件', value: '别针', equipmentId: 'snap'},
    {label: '其他配件', value: '别针'},
    {label: '颜色', value: '灰色'}
  ])
  assert.deepEqual(rigRows({...rig, rig_type: 'dropshot', hook_distance_cm: 18})[2], {label: '钩坠间距', value: '18 cm'})
  assert.deepEqual(rigRows({rig_type: '', components: [], custom_parameters: []}), [])
  assert.deepEqual(rigRows({
    rig_type: '', components: [{slot: 'lure', equipment_id: 'old', title: '原拟饵'}, {slot: 'hook', manual_text: '旧配钩'}],
    custom_parameters: []
  }), [{label: '拟饵', value: '原拟饵', equipmentId: 'old'}, {label: '配钩', value: '旧配钩'}])
  assert.deepEqual(rigRows({
    rig_type: 'jighead', rod_equipment_id: 'rod', rod_title: '短竿', reel_equipment_id: 'reel', reel_title: '纺车轮',
    components: [{slot: 'jighead', manual_text: '3 g'}], custom_parameters: []
  }), [
    {label: '鱼竿', value: '短竿', equipmentId: 'rod'},
    {label: '渔轮', value: '纺车轮', equipmentId: 'reel'},
    {label: '铅头钩', value: '3 g'}
  ])
})

test('装备和钓组的使用记录读取全部分页，标点和记录按各自编号去重', async () => {
  const marker = {
    marker_id: 'm', marker_name: '桥下', marker_kind: 'fish', marker_color: '#555',
    marker_lat: 31.3, marker_lon: 121.2, marker_group_id: 'g'
  }
  const first = Array.from({length: 200}, (_, i) => ({id: String(i), ...(i === 0 ? marker : {})}))
  const second = [{id: '0', ...marker}, {id: '200', ...marker}, {id: '201', ...marker, marker_id: 'n', marker_removed_at: '2026-12-12'}]
  const {signal} = new AbortController()
  for (const kind of ['equipment', 'rig']) {
    const offsets = []
    const result = await usageRecords({kind, id: 'active'}, signal, async (params, s) => {
      assert.equal(s, signal)
      assert.equal(params.get(kind + '_id'), 'active')
      assert.equal(params.has(kind === 'rig' ? 'equipment_id' : 'rig_id'), false)
      assert.equal(params.get('order'), 'desc')
      offsets.push(params.get('offset'))
      return offsets.length === 1 ? {items: first, has_more: true, next_offset: 200} : {items: second, has_more: false}
    })
    assert.deepEqual(offsets, ['0', '200'])
    assert.equal(result.length, 202)
    assert.deepEqual(usageScope([...result, ...first]), {
      ids: ['m'], counts: {m: 2}, total: 202, catchIds: result.map(r => r.id)
    })
  }
})

test('关联记录分页停滞或读取期间离开页面时不采用部分结果', async () => {
  const controller = new AbortController()
  const target = {kind: 'equipment', id: 'rod'}
  await assert.rejects(usageRecords(target, controller.signal, async () => ({
    items: [{id: 'first'}], has_more: true, next_offset: 0
  })), /读取不完整/)
  await assert.rejects(usageRecords(target, controller.signal, async () => {
    controller.abort()
    return {items: [], has_more: false}
  }), {name: 'AbortError'})
  await assert.rejects(usageRecords(target, controller.signal, () => assert.fail('离开后不应再读取')), {name: 'AbortError'})
})
