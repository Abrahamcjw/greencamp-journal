import assert from 'node:assert/strict'
import test from 'node:test'
import { createRenderer, h, ref } from 'vue'
import { useTabGesture } from '../../src/ui/useTabGesture.ts'
import { trayGeometry } from '../../src/ui/tabMotion.ts'

function mountBar(t, top = false) {
  const ids = top ? ['equipment', 'rig'] : ['records', 'map', 'trails', 'equipment']
  const selection = ref(ids[0]), open = ref(false), visits = []
  const tabs = ids.map(id => ({ id }))
  let frame, bar
  globalThis.window = { matchMedia: () => ({ matches: false }) }
  globalThis.requestAnimationFrame = callback => { frame = callback; return 1 }
  globalThis.cancelAnimationFrame = () => { frame = undefined }
  const { createApp } = createRenderer({
    createElement: () => ({ getBoundingClientRect: () => ({ width: top ? 126 : 296, left: 0 }), setPointerCapture() {} }),
    insert() {}, remove() {}, patchProp() {}
  })
  const app = createApp({
    setup() {
      bar = useTabGesture(tabs, () => selection.value, id => {
        selection.value = id
        visits.push(id)
      }, top ? 'glass' : { available: () => true, open: () => open.value, toggle: () => { open.value = !open.value }, set: v => { open.value = v } })
      return () => h('div', { ref: bar.barRef })
    }
  })
  app.mount({})
  t.after(() => {
    app.unmount()
    delete globalThis.window
    delete globalThis.requestAnimationFrame
    delete globalThis.cancelAnimationFrame
  })
  const send = (type, x, y = 100) => bar.events[type]({
    isPrimary: true, pointerId: 1, button: 0, clientX: x, clientY: y, preventDefault() {}
  })
  function animate() {
    const start = performance.now()
    for (let i = 1; i <= 60 && frame; i++) {
      const step = frame
      frame = undefined
      step(start + 16 * i)
    }
  }
  return { send, visits, open, animate, motion: bar.motion }
}

test('顶部玻璃按三像素内边距对齐，保留按下位置，松手后切换一次', t => {
  const { send, visits, motion, animate } = mountBar(t, true)
  assert.equal(motion.lensStyle.value.width, 'calc((100% - 6px) / 2)')
  send('pointerdown', 14)
  send('pointermove', 21)
  animate()
  assert.ok(Math.abs(motion.current.value * 60 - 7) < .1)
  send('pointermove', 76)
  send('pointermove', 26)
  send('pointermove', 78)
  assert.deepEqual(visits, [])
  send('pointerup', 78)
  assert.deepEqual(visits, ['rig'])
})

test('顶部玻璃取消后回到原项，纵向拖动不切换或展开快捷区', t => {
  const { send, visits, motion, animate } = mountBar(t, true)
  send('pointerdown', 33)
  send('pointermove', 93)
  animate()
  send('pointercancel', 93)
  animate()
  assert.equal(motion.current.value, 0)
  send('pointerdown', 93)
  send('pointermove', 87, 52)
  assert.equal(motion.panel.value, 0)
  send('pointerup', 87, 52)
  assert.deepEqual(visits, [])
})

test('底栏保留按下位置，跨项后反向拖动只在松手时切换一次', t => {
  const { send, visits, motion, animate } = mountBar(t)
  send('pointerdown', 16)
  send('pointermove', 23)
  animate()
  assert.ok(Math.abs(motion.current.value * 72 - 7) < .1)
  send('pointermove', 232)
  send('pointermove', 88)
  assert.deepEqual(visits, [])
  send('pointerup', 88)
  assert.deepEqual(visits, ['map'])
})

test('底栏取消拖动时恢复选中项和快捷区，上拉时跟随手指', t => {
  const { send, visits, motion, open, animate } = mountBar(t)
  send('pointerdown', 40)
  send('pointermove', 235)
  animate()
  send('pointercancel', 235)
  animate()
  assert.equal(motion.current.value, 0)
  assert.deepEqual(visits, [])
  send('pointerdown', 40)
  send('pointermove', 40, 54)
  assert.equal(motion.panel.value, .5)
  send('pointercancel', 40, 54)
  animate()
  assert.equal(motion.panel.value, 0)
  send('pointerdown', 40)
  send('pointerup', 40, 65)
  assert.equal(open.value, true)
})

test('地图快捷区在窄屏和宽屏都给三个圆形按钮留出空间', () => {
  for (const width of [292, 362, 412]) {
    const style = trayGeometry(1, width - 66, 100, 66, 3, 'map')
    assert.equal(parseFloat(style['--tray-pill']) + 3 * (44 + 7) + 10, width)
    assert.equal(style['--tray-scale'], 1)
    assert.equal(style['--tray-text'], 1)
  }
})

test('页码占底栏宽度的三分之一，展开时玻璃背景覆盖整个底栏', () => {
  for (const width of [292, 362, 412]) {
    for (const origin of ['trails', 'equipment', 'records', 'map']) {
      const open = trayGeometry(1, width - 66, 100, 66, 0, origin)
      assert.equal(parseFloat(open['--page-width']), width / 3)
      assert.equal(open['--tray-search'], 1)
      const path = open['--dock-clip']
      assert.equal(path.match(/M/g).length, 1)
      assert.ok(path.includes('H' + (width + 8 - 30) + 'a30 30'))
    }
  }
})

test('分页展开 44 像素，地图与回忆保持原高度，收起后底栏位置一致', () => {
  for (const origin of ['trails', 'equipment', 'map', 'records']) {
    const height = origin === 'equipment' ? 44 : 57
    const closed = trayGeometry(0, 296, 100, 66, 0, origin)
    const open = trayGeometry(1, 296, 100, 66, 0, origin)
    assert.equal(closed['--dock-top'], '61px')
    assert.equal(open['--tray-height'], height + 'px')
    assert.equal(open['--dock-top'], (61 - height) + 'px')
    assert.equal(open['--tray-y'], '0px')
  }
})
