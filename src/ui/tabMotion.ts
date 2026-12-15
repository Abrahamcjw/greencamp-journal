import { computed, onBeforeUnmount, ref, watch, type Ref } from 'vue'
import { pageTrayHeight } from './navigation.ts'
import type { RootTab } from './navigationStack.ts'

const clamp = (x: number, low = 0, high = 1) => Math.max(low, Math.min(high, x))
const ease = (t: number) => clamp(t) ** 2 * (3 - 2 * clamp(t))
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const spring = (p: number) => ({ p, v: 0 })

function advance(s: ReturnType<typeof spring>, target: number, frequency: number, damping: number, dt: number) {
  s.v += ((target - s.p) * frequency ** 2 - 2 * damping * frequency * s.v) * dt
  s.p += s.v * dt
  if (Math.abs(target - s.p) < .00035 && Math.abs(s.v) < .006) {
    s.p = target
    s.v = 0
  }
}

// The rail, search button and expanding tray share a single backdrop filter.
// Subpaths run clockwise so their overlaps stay filled.
function rounded(left: number, top: number, right: number, bottom: number, radius: number) {
  const r = Math.min(radius, (right - left) / 2, (bottom - top) / 2)
  const arc = 'a' + r + ' ' + r + ' 0 0 1 '
  return 'M' + (left + r) + ' ' + top + 'H' + (right - r) + arc + r + ' ' + r +
    'V' + (bottom - r) + arc + -r + ' ' + r + 'H' + (left + r) + arc + -r + ' ' + -r +
    'V' + (top + r) + arc + r + ' ' + -r + 'Z'
}

export function trayGeometry(t: number, width: number, anchor: number, extra: number, circles: number, origin: RootTab) {
  const map = origin === 'map'
  const paging = origin === 'equipment'
  const height = paging ? pageTrayHeight : 57
  const pad = 4 * ease(t / .68)
  const spread = ease(Math.sqrt(t / .57))
  const room = height * (1 - (1 - t) ** 2.15)
  const end = width + extra
  const pageWidth = end / 3
  // Local coordinates include 4px of outer glass on every side.
  const rail = rounded(4 - pad, 61, width + 4 + pad, 117 + pad, 28 + pad)
  const search = extra ? rounded(end - 52 - pad, 61, end + 4 + pad, 117 + pad, 28 + pad) : ''
  const cap = rounded(mix(anchor - 21, 4 - pad, spread), 61 - room,
    mix(anchor + 29, end + 4 + pad, spread), 101 + 20 * spread ** 4, 30)
  const path = t === 1 ? rounded(0, 61 - height, end + 8, 121, 30) : rail + search + (t ? cap : '')
  const amount = ease((t - .13) / .59)
  const show = ease((t - .14) / .24)
  const full = end - 10 - circles * 51
  const left = mix(anchor - 17, 0, amount)
  const pill = mix(24, full, amount)
  const labelStart = map ? .5 : .32
  const shift = ease((t - labelStart + .085) / .16)
  const scale = clamp(Math.min(.42 + .58 * show, (room - 8) / 44), .36)
  return {
    '--dock-clip': 'path("' + path + '")',
    '--dock-top': 61 - room + 'px',
    '--tray-height': height + 'px',
    '--page-width': pageWidth + 'px',
    '--tray-y': (height - room) * .5 + 'px',
    '--tray-show': show,
    '--tray-extra': ease((t - .46) / .27),
    '--tray-pill': pill + 'px',
    '--tray-x': left + 'px',
    '--tray-scale': scale,
    '--tray-text': ease((t - labelStart) / .15),
    '--tray-icon': -(map ? (end < 322 ? 39 : 45) : 17) * shift + 'px',
    '--tray-search': ease((t - .43) / .46)
  }
}

export function useTabMotion(index: Ref<number>, slot: Ref<number>, count: number, padding: number, isOpen = () => false) {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  const position = spring(index.value), lift = spring(0), stretch = spring(0)
  const panel = ref(Number(isOpen()))
  const origin = ref(index.value)
  const current = ref(position.p)
  const pressure = ref(0), velocity = ref(0), size = ref(0)
  let target: number | null = null
  let dragging = false, manual = false
  let start = panel.value, destination = start, began = 0, duration = 0
  let frame = 0, last = 0

  function run() {
    if (frame) return
    last = performance.now()
    frame = requestAnimationFrame(tick)
  }
  function tick(now: number) {
    frame = 0
    const dt = clamp((now - last) / 1000, .001, .05)
    last = now
    const goal = target ?? index.value
    const pressed = Number(target !== null)
    if (reduced.matches) {
      position.p = goal
      position.v = lift.p = lift.v = stretch.p = stretch.v = 0
    } else {
      // Small integration steps keep the same response at 60 and 120 Hz.
      const steps = Math.ceil(dt * 240)
      for (let i = 0; i < steps; i++) {
        const follow = 101 - 73 * clamp((Math.abs(goal - position.p) - .32) / 1.8)
        advance(position, goal, dragging ? follow : 23, dragging ? .97 : .77, dt / steps)
        advance(lift, pressed, pressed ? 31 : 19, .82, dt / steps)
        advance(stretch, Math.tanh(Math.abs(position.v) / 9), 34, .78, dt / steps)
      }
    }
    current.value = position.p
    pressure.value = clamp(lift.p)
    velocity.value = Math.tanh(Math.abs(position.v) / 8)
    size.value = clamp(stretch.p)
    if (!manual) {
      const u = reduced.matches || !duration ? 1 : clamp((now - began) / duration)
      panel.value = u === 1 ? destination : mix(start, destination, 1 - (1 - u) ** 3 * (1 + 3 * u))
    }
    if ((!manual && panel.value !== destination) || position.v || lift.v || stretch.v) run()
  }
  function settle(open: boolean) {
    if (open) origin.value = index.value
    manual = false
    start = panel.value
    destination = Number(open)
    duration = (open ? 505 : 429) * Math.sqrt(Math.abs(destination - start))
    began = performance.now()
    run()
  }
  function pull(value: number) {
    if (!manual) origin.value = index.value
    manual = true
    panel.value = clamp(value)
  }
  function aim(value: number | null, drag = false) {
    target = value
    dragging = drag
    if (value === null && manual) settle(isOpen())
    run()
  }
  watch(index, run)
  watch(isOpen, settle)
  onBeforeUnmount(() => cancelAnimationFrame(frame))

  const lensStyle = computed(() => {
    const sw = slot.value
    const extra = .17 * size.value + .035 * pressure.value
    const left = clamp(sw * (current.value - extra / 2), -1, sw * (count - 1 - extra) + 1)
    return {
      width: 'calc((100% - ' + padding * 2 + 'px) / ' + count + ')',
      transform: 'translate3d(' + left + 'px,0,0) scale(' + (1 + extra) + ',' + (1 + .034 * pressure.value - .025 * size.value) + ')',
      '--press': clamp(pressure.value + .65 * size.value)
    }
  })
  function itemStyle(i: number) {
    const d = i - current.value
    const weight = ease(1 - Math.abs(d))
    return {
      '--tab-lit': weight * 100 + '%',
      '--tab-cue': weight * (.32 + .32 * panel.value),
      transform: 'translate3d(' + -d * weight * 3 + 'px,' + -.45 * pressure.value * weight + 'px,0) scale(' +
        (1 + weight * (.025 + .052 * pressure.value + .02 * velocity.value)) + ')'
    }
  }
  return { current, aim, panel, origin, pull, settle, lensStyle, itemStyle }
}
