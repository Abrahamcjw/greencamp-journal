import test from 'node:test'
import assert from 'node:assert/strict'
import {
  isFishingMarkerKind,
  rankMarkersForPicker,
  rankRigsForPicker,
  rankSpeciesForPicker,
  extractKnownBrands,
} from '../../src/ui/memory.ts'

test('isFishingMarkerKind only allows fish and waves', () => {
  assert.equal(isFishingMarkerKind('fish'), true)
  assert.equal(isFishingMarkerKind('waves'), true)
  assert.equal(isFishingMarkerKind('parking'), false)
  assert.equal(isFishingMarkerKind('toilet'), false)
  assert.equal(isFishingMarkerKind('pin'), false)
})

test('rankMarkersForPicker prioritizes last marker, then fishing kinds, then activity', () => {
  const markers = [
    { id: 'm1', kind: 'parking', name: '停车场', catch_count: 5, visit_count: 5 },
    { id: 'm2', kind: 'fish', name: '东坝', catch_count: 1, visit_count: 2 },
    { id: 'm3', kind: 'waves', name: '南湾', catch_count: 4, visit_count: 3 },
    { id: 'm4', kind: 'fish', name: '老标点', catch_count: 0, visit_count: 0 },
  ]
  const ranked = rankMarkersForPicker(markers, 'm4')
  assert.deepEqual(ranked.map(m => m.id), ['m4', 'm3', 'm2', 'm1'])
})

test('rankRigsForPicker prioritizes last rig, then spot-matched rigs, then recency', () => {
  const rigs = [
    { id: 'r1', name: '无铅', last_used_at: '2026-06-01T10:00:00Z', spots: [] },
    { id: 'r2', name: '德州', last_used_at: '2026-05-01T10:00:00Z', spots: [{ marker_id: 'm1' }] },
    { id: 'r3', name: '飞蝇', last_used_at: '2026-04-01T10:00:00Z', spots: [] },
  ]
  const ranked = rankRigsForPicker(rigs, 'm1', 'r3')
  assert.deepEqual(ranked.map(r => r.id), ['r3', 'r2', 'r1'])
})

test('rankSpeciesForPicker ranks spot-local species first and ignores unnamed', () => {
  const catches = [
    { name: '翘嘴', marker_id: 'm2' },
    { name: '翘嘴', marker_id: 'm2' },
    { name: '翘嘴', marker_id: 'm2' },
    { name: '黑鱼', marker_id: 'm1' },
    { name: '未命名渔获', marker_id: 'm1' },
    { name: '鲈鱼', spot_id: 'm1' },
    { name: '鲈鱼', spot_id: 'm1' },
  ]
  assert.deepEqual(rankSpeciesForPicker(catches, 'm1'), ['鲈鱼', '黑鱼', '翘嘴'])
})

test('extractKnownBrands counts trimmed brand names in descending order', () => {
  const brands = extractKnownBrands([
    { brand: 'Shimano' },
    { brand: ' Daiwa ' },
    { brand: 'Shimano' },
    { brand: '' },
    { brand: null },
  ])
  assert.deepEqual(brands, ['Shimano', 'Daiwa'])
})
