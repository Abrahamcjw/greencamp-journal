import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useTabMotion } from './tabMotion.ts'

interface Tray {
  variableWidth?: () => boolean
  available: () => boolean
  open: () => boolean
  toggle: () => void
  set: (open: boolean) => void
}

// NAV-02 / NAV-08. Only the bottom navigation opens a vertical tray.
export function useTabGesture<T extends string>(
  tabs: readonly { id: T }[], active: () => T, select: (id: T) => void, behavior?: Tray | 'glass'
) {
  const tray = behavior === 'glass' ? undefined : behavior
  const barRef = ref<HTMLElement>()
  const barWidth = ref(0)
  const dragging = ref(false)
  const pulling = ref(false)
  const dragX = ref(0)
  const hoverIndex = ref<number | null>(null)

  const PAD = tray ? 4 : 3
  const activeIndex = computed(() => Math.max(0, tabs.findIndex(t => t.id === active())))
  const displayIndex = computed(() => hoverIndex.value ?? activeIndex.value)

  let observer: ResizeObserver | undefined
  function measure() {
    const bar = barRef.value
    if (bar) barWidth.value = behavior ? bar.getBoundingClientRect().width : bar.clientWidth
  }
  onMounted(() => {
    measure()
    if (barRef.value && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(measure)
      observer.observe(barRef.value)
    }
  })
  onBeforeUnmount(() => observer?.disconnect())

  const slotWidth = computed(() => Math.max(0, (barWidth.value - PAD * 2) / tabs.length))

  const motion = behavior ? useTabMotion(activeIndex, slotWidth, tabs.length, PAD, tray?.open) : undefined
  const lensStyle = motion?.lensStyle ?? computed(() => {
    const sw = slotWidth.value
    if (!sw) {
      return {
        width: `calc((100% - ${PAD * 2}px) / ${tabs.length})`,
        transform: `translate3d(${activeIndex.value * 100}%, 0, 0)`
      }
    }
    const x = dragging.value ? dragX.value : activeIndex.value * sw
    return {
      width: `${sw}px`,
      transform: dragging.value
        ? `translate3d(${x.toFixed(1)}px, 0, 0) scale(1.06, 1.08)`
        : `translate3d(${x.toFixed(1)}px, 0, 0)`
    }
  })

  type ScrubState = {
    id: number
    startX: number
    startY: number
    startIdx: number
    rectLeft: number
    sw: number
    maxX: number
    base: number
    panel: number
    axis: 'none' | 'x' | 'y'
  }
  let scrub: ScrubState | null = null

  function rubberBand(val: number, min: number, max: number) {
    if (val < min) return min + (val - min) * 0.22
    if (val > max) return max + (val - max) * 0.22
    return val
  }

  function indexAtClientX(clientX: number, rectLeft: number, sw: number) {
    return Math.max(0, Math.min(tabs.length - 1, Math.floor((clientX - rectLeft - PAD) / Math.max(1, sw))))
  }

  function onPointerDown(e: PointerEvent) {
    if (!e.isPrimary || e.button !== 0 || !barRef.value) return
    measure()
    const rect = barRef.value.getBoundingClientRect()
    const sw = (rect.width - PAD * 2) / tabs.length
    const maxX = sw * (tabs.length - 1)
    const hit = tray?.variableWidth?.() && e.target instanceof Element
      ? e.target.closest('[role="tab"]') : null
    const startIdx = hit ? Array.from(barRef.value.querySelectorAll('[role="tab"]')).indexOf(hit)
      : indexAtClientX(e.clientX, rect.left, sw)
    if ((motion && scrub) || sw <= 0) return
    let base = startIdx
    if (motion) {
      e.preventDefault()
      const current = motion.current.value
      if ((!hit || startIdx === activeIndex.value) && Math.abs((e.clientX - rect.left - PAD) / sw - .5 - current) < .51) {
        base = Math.max(0, Math.min(tabs.length - 1, current))
      }
      motion.aim(base)
      try { barRef.value.setPointerCapture(e.pointerId) } catch {}
    }
    scrub = { base, panel: motion?.panel.value ?? 0, id: e.pointerId, startX: e.clientX, startY: e.clientY, startIdx, rectLeft: rect.left, sw, maxX, axis: 'none' }
  }

  function onPointerMove(e: PointerEvent) {
    if (!scrub || scrub.id !== e.pointerId) return
    const dx = e.clientX - scrub.startX
    const dy = e.clientY - scrub.startY
    if (scrub.axis === 'none') {
      if (Math.hypot(dx, dy) < (motion ? 3 : 6)) return
      const verticalIntent = Math.abs(dy) > Math.abs(dx) * 1.15
      const startedOnActive = tabs[scrub.startIdx]?.id === active()
      if (behavior === 'glass' && verticalIntent) {
        // Let the page scroll without treating a vertical swipe as a tap.
        scrub.axis = 'y'
        motion?.aim(null)
      } else if (tray?.available() && startedOnActive && verticalIntent) {
        scrub.axis = 'y'
        pulling.value = true
        try { barRef.value?.setPointerCapture(e.pointerId) } catch {}
      } else if (Math.abs(dx) >= (motion ? 3 : 6)) {
        scrub.axis = 'x'
        dragging.value = true
        try { barRef.value?.setPointerCapture(e.pointerId) } catch {}
      } else {
        return
      }
    }
    if (scrub.axis === 'y') {
      if (tray) motion?.pull(scrub.panel - dy / 92)
      return
    }
    if (motion) {
      const raw = scrub.base + dx / scrub.sw
      const edge = Math.max(0, Math.min(tabs.length - 1, raw))
      motion.aim(edge + .115 * Math.tanh((raw - edge) * 2.5), true)
      hoverIndex.value = Math.round(edge)
      return
    }
    const rawX = e.clientX - scrub.rectLeft - PAD - scrub.sw / 2
    dragX.value = rubberBand(rawX, 0, scrub.maxX)
    const idx = indexAtClientX(e.clientX, scrub.rectLeft, scrub.sw)
    if (hoverIndex.value !== idx) {
      hoverIndex.value = idx
      const tab = tabs[idx]
      if (tab && tab.id !== active()) select(tab.id)
    }
  }

  let lastPointerHandledAt = -Infinity

  function onTabClick(id: T) {
    if (performance.now() - lastPointerHandledAt < 320) return
    if (id === active() && tray?.available()) tray?.toggle()
    else if (id !== active()) select(id)
  }

  function onPointerUp(e: PointerEvent, cancelled = false) {
    if (!scrub || scrub.id !== e.pointerId) return
    if (motion && !cancelled) onPointerMove(e)
    const state = scrub
    scrub = null
    try { if (barRef.value?.hasPointerCapture(e.pointerId)) barRef.value.releasePointerCapture(e.pointerId) } catch {}
    if (!cancelled) {
      lastPointerHandledAt = performance.now()
      if (state.axis === 'y') {
        const dy = e.clientY - state.startY
        if (Math.abs(dy) > 15) tray?.set(dy < 0)
      } else if (state.axis === 'x') {
        const idx = hoverIndex.value ?? indexAtClientX(e.clientX, state.rectLeft, state.sw)
        const tab = tabs[idx]
        if (tab && tab.id !== active()) select(tab.id)
      } else {
        const idx = tray?.variableWidth?.() ? state.startIdx
          : indexAtClientX(e.clientX, state.rectLeft, state.sw)
        const tab = tabs[idx]
        if (tab) {
          if (tab.id === active() && tray?.available()) tray?.toggle()
          else if (tab.id !== active()) select(tab.id)
        }
      }
    }
    dragging.value = false
    pulling.value = false
    motion?.aim(null)
    hoverIndex.value = null
  }

  const events = {
    pointerdown: onPointerDown, pointermove: onPointerMove, pointerup: onPointerUp,
    pointercancel: (event: PointerEvent) => onPointerUp(event, true),
    lostpointercapture: (event: PointerEvent) => {
      if (motion && event.target === barRef.value) onPointerUp(event, true)
    }
  }
  return { motion, slotWidth, barRef, dragging, pulling, displayIndex, lensStyle, events, onTabClick }
}
