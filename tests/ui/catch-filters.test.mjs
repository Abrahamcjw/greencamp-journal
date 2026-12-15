import test from 'node:test'
import assert from 'node:assert/strict'
import { catchParams, catchSearchLocation, choiceDraft, choiceLabel, filterAtlas, rankedSpecies } from '../../src/ui/catchFilters.ts'
import { presetSpecies } from '../../shared/species.ts'

test('渔获和图鉴的二级选项单独编辑，返回后重开保留上次确认的条件', () => {
  for (const field of ['owner_id', 'preset_species_id', 'group_id', 'state', 'family']) {
    const applied = { from: '2026-10-01', to: '2026-10-03' }
    const draft = choiceDraft(applied, field)
    assert.deepEqual(draft[field], [])
    draft[field].push('first')
    const pending = choiceDraft(draft, field)
    pending[field].push('second')
    assert.deepEqual(choiceDraft(draft, field)[field], ['first'])
    pending[field] = []
    assert.deepEqual(choiceDraft(draft, field)[field], ['first'])
    assert.deepEqual(pending, {...applied, [field]: []})
    assert.deepEqual(applied, {from: '2026-10-01', to: '2026-10-03'})
  }
})

test('渔获搜索显示标点现名，标点已删除或缺少现名时优先显示历史快照', () => {
  const post = {marker_name: '新码头', marker_removed_at: null, spot_snapshot: {name: '旧码头'}, group_name: '北岸'}
  assert.equal(catchSearchLocation(post), '新码头')
  assert.equal(catchSearchLocation({...post, marker_removed_at: '2026-10-01'}), '旧码头')
  assert.equal(catchSearchLocation({...post, marker_name: null}), '旧码头')
  assert.equal(catchSearchLocation({...post, marker_name: null, spot_snapshot: null}), '北岸')
})

test('鱼种查询匹配所有别名及中拉文科名，同分时保持图鉴顺序', () => {
  assert.equal(rankedSpecies(' 黑鱼 ')[0].name, '乌鳢')
  assert.equal(rankedSpecies('白条')[0].name, '餐条')
  assert.equal(rankedSpecies('cHANNa arGus')[0].name, '乌鳢')
  for (const fish of presetSpecies) {
    for (const term of [fish.name, fish.latin, fish.family, fish.familyLatin, ...fish.aliases]) {
      const q = term.toLowerCase()
      const score = s => Math.min(...[s.name, s.latin, s.family, s.familyLatin, ...s.aliases].map(value => {
        const label = value.toLowerCase()
        return label === q ? 0 : label.startsWith(q) ? 1 : label.includes(q) ? 2 : Infinity
      }))
      assert.deepEqual(rankedSpecies(term), presetSpecies.filter(s => score(s) < Infinity).sort((a, b) => score(a) - score(b)))
    }
  }
})

test('图鉴默认将已解锁鱼种排在前面，组内保持预设顺序，科属筛选沿用同一规则', () => {
  const [first, second, third] = presetSpecies.filter(fish => fish.family === '鲤科')
  const ids = new Set([third.id, second.id])
  const locked = presetSpecies.filter(fish => !ids.has(fish.id))
  const all = filterAtlas('', {}, ids)
  assert.deepEqual(all.items, [second, third, ...locked])
  assert.equal(all.collected, 2)
  assert.equal(all.counts.state.locked, locked.length)
  assert.deepEqual(filterAtlas('  ', {family:[first.family]}, ids).items,
    [second, third, ...locked.filter(fish => fish.family === first.family)])
  assert.deepEqual(filterAtlas('', {state:['locked']}, ids).items, locked)
  assert.deepEqual(filterAtlas('', {state:['unlocked']}, ids).items, [second, third])
  assert.deepEqual(filterAtlas('', {state:['locked','unlocked']}, ids).items, all.items)
  assert.deepEqual(filterAtlas('', {}, new Set()).items, presetSpecies)
  assert.deepEqual(filterAtlas('', {}, new Set(presetSpecies.map(fish => fish.id))).items, presetSpecies)
})

test('图鉴搜索保留匹配顺序，清空后恢复已解锁在前，不改变选鱼顺序', () => {
  const matches = rankedSpecies('鲤科')
  const fish = matches.at(-1)
  const ids = new Set([fish.id])
  assert.deepEqual(filterAtlas('鲤科', {}, ids).items, matches)
  assert.equal(filterAtlas('', {}, ids).items[0], fish)
  assert.deepEqual(rankedSpecies(''), presetSpecies)
})

test('图鉴条件取交集，各选项数量只使用其他类别条件', () => {
  const [a, b] = presetSpecies
  assert.notEqual(a.family, b.family)
  const ids = new Set([a.id, b.id])
  const picked = filterAtlas('', {state:['unlocked'], family:[a.family]}, ids)
  assert.deepEqual(picked.items, [a])
  assert.equal(picked.collected, 1)
  assert.equal(picked.counts.family[b.family], 1)
  assert.equal(picked.counts.state.unlocked, 1)
  assert.equal(picked.counts.state.locked, presetSpecies.filter(item => item.family === a.family).length - 1)
  assert.equal(filterAtlas('', {state:['unlocked','locked']}, ids).items.length, presetSpecies.length)
  assert.equal(filterAtlas('不存在的鱼种', {}, ids).collected, 0)
})

test('渔获固定按拍摄时间倒序，翻页保留来源、角色、鱼种、分组、搜索及日期', () => {
  const value = { owner_id:['alice','unassigned'], preset_species_id:['channa-argus'], group_id:['unlinked','ungrouped'], from:'2026-12-01',to:'2026-12-10' }
  const params = catchParams(value, ' 黑鱼 ', 'north', 3)
  for (const [key, expected] of Object.entries(value)) assert.deepEqual(params.getAll(key), [expected].flat())
  assert.equal(params.get('offset'), '48')
  assert.equal(params.get('limit'), '24')
  assert.equal(params.get('marker_id'), 'north')
  assert.equal(params.get('q'), '黑鱼')
  assert.equal(params.get('order'), 'desc')
  assert.equal(catchParams({}, '').get('order'), 'desc')
  assert.equal(choiceLabel(undefined, [], '角色'), '全部角色')
  assert.equal(choiceLabel(['unassigned'], [{id:'unassigned', name:'佚名'}], '角色'), '佚名')
})
