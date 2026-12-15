import test from 'node:test'
import assert from 'node:assert/strict'
import { equipmentReads } from '../../src/equipment/api.ts'
import { applyLibraryScope, equipmentTitle, formatYuan, libraryParams, rigLabel } from '../../src/equipment/library.ts'
import { catchParams } from '../../src/ui/catchFilters.ts'

test('装备库按多条件分页，独立搜索不修改原筛选', async () => {
  const filters = {owner_id:['甲','乙'], equipment_type:['rod'],status:['idle','active']}
  const list = libraryParams(filters, '', 16, 32)
  assert.deepEqual(list.getAll('owner_id'), ['甲','乙'])
  assert.deepEqual(list.getAll('status'), ['idle','active'])
  assert.equal(list.get('offset'),'32')
  const search = libraryParams({}, ' 月光银 水草 ', 48)
  assert.deepEqual([...search.keys()],['limit','offset','q'])
  assert.equal(search.get('q'),'月光银 水草')
  const calls = []
  const api = equipmentReads({ request(path, init) { calls.push([path, init.signal]) } })
  const signal = new AbortController().signal
  await api.browse('equipment', list, signal)
  await api.browse('rig', search, signal)
  assert.deepEqual(calls, [['/equipment/dex?'+list,signal],['/rigs?'+search,signal]])
})

test('地图进入业务页后，分页、重置和搜索持续保留标点与来源', () => {
  const marker = {markerId:'m',name:'岸边'}
  for (const [key,param] of [['equipmentId','equipment_id'],['rigId','rig_id'],['speciesId','preset_species_id']]) {
    const scope = {...marker,[key]:'target'}
    for (const params of [libraryParams({status:['active']},'',16,16),libraryParams({},'',1),libraryParams({},'装备',48)]) {
      const scoped = applyLibraryScope(params,scope)
      assert.equal(scoped.get('marker_id'),'m')
      assert.equal(scoped.get(param),'target')
    }
    const catches = catchParams({},'',scope.markerId,2,24,scope)
    assert.equal(catches.get('marker_id'),'m')
    assert.equal(catches.get(param),'target')
    assert.equal(catches.get('offset'),'24')
  }
  assert.equal(applyLibraryScope(libraryParams({},'',16)).has('marker_id'),false)
})

test('装备卡片保留零价、规格名称和未设置类型', () => {
  assert.deepEqual([null,0,100,1890].map(formatYuan),['','¥0','¥1','¥18.90'])
  assert.equal(equipmentTitle({title:'溪流',variant_name:'1.8 m'}),'溪流 · 1.8 m')
  assert.equal(rigLabel(''),'未设置')
})
