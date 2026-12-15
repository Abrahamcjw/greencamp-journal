import test from 'node:test'
import assert from 'node:assert/strict'
import { createNavState, pushNav, popNav, replaceRootNav, backNavLabel, moduleFromHash, navModuleLabels, rootTabs, tabHash } from '../../src/ui/navigationStack.ts'
import { isValidRigType } from '../../shared/rigs.ts'

test('NavigationStack pushes, pops with saved scroll positions, and resets on root switch', () => {
  let s = createNavState('trails')
  assert.equal(backNavLabel(s), '')

  // Push from trails (scrolled to 420px) -> map -> equipment (scrolled to 180px)
  s = pushNav(s, 'map', [420])
  assert.equal(s.current, 'map')
  assert.deepEqual(s.stack, [{ module: 'trails', scrolls: [420] }])
  assert.equal(backNavLabel(s), '返回路线')

  // Duplicate push is a no-op
  assert.equal(pushNav(s, 'map', [99]), s)

  s = pushNav(s, 'equipment', [180, 40])
  assert.equal(s.current, 'equipment')
  assert.equal(backNavLabel(s), '返回地图')

  // Pop restores previous module and exact scroll offsets
  s = popNav(s)
  assert.equal(s.current, 'map')
  assert.deepEqual(s.restoredScrolls, [180, 40])
  assert.equal(backNavLabel(s), '返回路线')

  s = popNav(s)
  assert.equal(s.current, 'trails')
  assert.deepEqual(s.restoredScrolls, [420])
  assert.equal(backNavLabel(s), '')

  // Pop on empty stack is safe no-op
  assert.deepEqual(popNav(s), s)

  // Root menu switch clears stack
  s = pushNav(s, 'records', [300])
  s = replaceRootNav('rigs')
  assert.equal(s.current, 'rigs')
  assert.deepEqual(s.stack, [])
  assert.equal(s.restoredScrolls, null)
})

test('shared rig_type validator accepts preset types or empty and rejects arbitrary strings', () => {
  assert.equal(isValidRigType(''), true)
  assert.equal(isValidRigType('texas'), true)
  assert.equal(isValidRigType('custom'), true)
  assert.equal(isValidRigType('invalid_rig_type'), false)
})

test('NAV-06 defaults to memories, keeps an explicit map URL and accepts existing deep links', () => {
  assert.deepEqual(rootTabs.map(id => navModuleLabels[id]), ['回忆', '地图', '路线', '装备'])
  assert.equal(moduleFromHash(''), 'records')
  assert.equal(moduleFromHash('#unknown'), 'records')
  assert.equal(tabHash('map'), '#map')
  assert.equal(tabHash('records'), '')
  for (const tab of rootTabs) assert.equal(moduleFromHash(tabHash(tab)), tab)
  for (const id of ['records', 'trails', 'rigs']) assert.equal(moduleFromHash('#' + id), id)
  const state = pushNav(createNavState(moduleFromHash('')), 'map', [340])
  assert.equal(backNavLabel(state), '返回回忆')
  assert.equal(popNav(state).current, 'records')
  assert.deepEqual(popNav(state).restoredScrolls, [340])
})
