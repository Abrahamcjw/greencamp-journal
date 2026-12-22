<script setup lang="ts">
import { experiment } from '../ui/glassExperiment'
import { computed, onBeforeUnmount, ref, watch } from 'vue'

const props = withDefaults(defineProps<{
  open?: boolean
  label?: string
  initialDetent?: 'half' | 'full'
  halfRatio?: number
  compactHeight?: number
}>(), { open: true, label: '浮窗', initialDetent: 'half', halfRatio: 0.64 })

const emit = defineEmits<{ close: [] }>()

const detent = ref<'half' | 'full'>(props.initialDetent)
const dragHeight = ref<number | null>(null)
const dragOffsetY = ref(0)
const snapMs = ref(300)
const scrollRef = ref<HTMLElement>()

watch(() => props.open, v => {
  if (v) {
    detent.value = props.initialDetent
    dragHeight.value = null
    dragOffsetY.value = 0
  }
})

function vpHeight() {
  return window.innerHeight || document.documentElement.clientHeight || 720
}
function halfPx() {
  return props.compactHeight ? Math.min(props.compactHeight, fullPx()) : Math.round(vpHeight() * props.halfRatio)
}
function fullPx() { return Math.round(vpHeight() * 0.94) }
function currentBaseHeight() { return detent.value === 'full' ? fullPx() : halfPx() }

type DragState = {
  id: number
  startY: number
  lastY: number
  lastTime: number
  vy: number
  baseH: number
  fromBody: boolean
  active: boolean
}
let drag: DragState | null = null
let skipGrabClick = false

function beginDrag(e: PointerEvent, fromBody: boolean) {
  if (!e.isPrimary || e.button !== 0) return
  if (fromBody && (scrollRef.value?.scrollTop ?? 0) > 2) return
  // Ignore interactive inputs inside header
  const target = e.target as HTMLElement | null
  if (!fromBody && target?.closest('button:not(.sheet-grabber), input, select, a')) return
  drag = {
    id: e.pointerId,
    startY: e.clientY,
    lastY: e.clientY,
    lastTime: performance.now(),
    vy: 0,
    baseH: currentBaseHeight(),
    fromBody,
    active: false
  }
  if (!fromBody) {
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) } catch {}
  }
}

function moveDrag(e: PointerEvent) {
  if (!drag || drag.id !== e.pointerId) return
  const dy = e.clientY - drag.startY
  if (!drag.active) {
    if (Math.abs(dy) < 6) return
    // Body handoff only triggers when pulling downward at scrollTop === 0
    if (drag.fromBody && (dy < 0 || (scrollRef.value?.scrollTop ?? 0) > 2)) {
      drag = null
      return
    }
    drag.active = true
  }
  if (e.cancelable) e.preventDefault()
  const now = performance.now()
  const dt = Math.max(1, now - drag.lastTime)
  const instVy = (e.clientY - drag.lastY) / dt
  drag.vy = drag.vy * 0.5 + instVy * 0.5
  drag.lastY = e.clientY
  drag.lastTime = now

  const maxH = fullPx()
  const minH = halfPx()
  const rawH = drag.baseH - dy
  if (rawH > maxH) {
    // Gentle rubber-band resistance above full height
    dragHeight.value = maxH + (rawH - maxH) * 0.22
    dragOffsetY.value = 0
  } else if (rawH < minH) {
    // Below half detent: shrink slightly then translate down for crisp iOS dismiss feel
    dragHeight.value = minH
    dragOffsetY.value = Math.max(0, minH - rawH)
  } else {
    dragHeight.value = rawH
    dragOffsetY.value = 0
  }
}

function endDrag(e: PointerEvent, cancelled = false) {
  if (!drag || drag.id !== e.pointerId) return
  const state = drag
  drag = null
  const moved = state.active
  skipGrabClick = moved
  if (cancelled || !moved) {
    dragHeight.value = null
    dragOffsetY.value = 0
    return
  }

  const maxH = fullPx()
  const minH = halfPx()
  const currentH = (dragHeight.value ?? state.baseH) - dragOffsetY.value
  const projectedH = currentH - state.vy * 145

  // Dismiss when swiped down past threshold or fast flick downward from half
  const shouldDismiss =
    dragOffsetY.value > minH * 0.34
    || projectedH < minH * 0.62
    || (detent.value === 'half' && state.vy > 0.68 && dragOffsetY.value > 24)

  if (shouldDismiss) {
    dragHeight.value = null
    dragOffsetY.value = 0
    emit('close')
    return
  }

  const nextDetent: 'half' | 'full' =
    Math.abs(projectedH - maxH) < Math.abs(projectedH - minH) ? 'full' : 'half'
  const targetH = nextDetent === 'full' ? maxH : minH
  const dist = Math.abs(targetH - currentH)
  snapMs.value = Math.round(Math.max(210, Math.min(360, dist / Math.max(0.6, Math.abs(state.vy)))))
  detent.value = nextDetent
  dragHeight.value = null
  dragOffsetY.value = 0
}

function beginTouchBody(e: TouchEvent) {
  if (e.touches.length !== 1 || drag || (scrollRef.value?.scrollTop ?? 0) > 2) return
  const t = e.touches[0]
  drag = {
    id: t.identifier,
    startY: t.clientY,
    lastY: t.clientY,
    lastTime: performance.now(),
    vy: 0,
    baseH: currentBaseHeight(),
    fromBody: true,
    active: false
  }
}
function moveTouchBody(e: TouchEvent) {
  if (!drag || !drag.fromBody) return
  const t = Array.from(e.touches).find(x => x.identifier === drag!.id)
  if (!t) return
  const dy = t.clientY - drag.startY
  if (!drag.active) {
    if (Math.abs(dy) < 6) return
    if (dy < 0 || (scrollRef.value?.scrollTop ?? 0) > 2) { drag = null; return }
    drag.active = true
  }
  if (e.cancelable) e.preventDefault()
  const now = performance.now()
  const dt = Math.max(1, now - drag.lastTime)
  const instVy = (t.clientY - drag.lastY) / dt
  drag.vy = drag.vy * 0.5 + instVy * 0.5
  drag.lastY = t.clientY
  drag.lastTime = now
  const maxH = fullPx(), minH = halfPx(), rawH = drag.baseH - dy
  if (rawH < minH) { dragHeight.value = minH; dragOffsetY.value = Math.max(0, minH - rawH) }
  else { dragHeight.value = Math.min(maxH, rawH); dragOffsetY.value = 0 }
}
function endTouchBody(e: TouchEvent, cancelled = false) {
  if (!drag || !drag.fromBody) return
  const t = Array.from(e.changedTouches).find(x => x.identifier === drag!.id)
  if (!t) return
  endDrag({ pointerId: drag.id } as PointerEvent, cancelled)
}

function toggleGrabber() {
  if (skipGrabClick) { skipGrabClick = false; return }
  snapMs.value = 280
  detent.value = detent.value === 'half' ? 'full' : 'half'
}

const isDragging = computed(() => dragHeight.value !== null || dragOffsetY.value > 0)
const sheetStyle = computed(() => {
  const h = dragHeight.value !== null ? `${Math.round(dragHeight.value)}px` : `${currentBaseHeight()}px`
  return {
    height: h,
    transform: dragOffsetY.value > 0 ? `translate3d(0, ${Math.round(dragOffsetY.value)}px, 0)` : undefined,
    '--sheet-snap': `${snapMs.value}ms`
  }
})
const backdropStyle = computed(() => {
  if (dragOffsetY.value <= 0) return undefined
  const ratio = Math.max(0, 1 - dragOffsetY.value / Math.max(160, halfPx()))
  return { opacity: String(Math.max(0.15, ratio)) }
})

onBeforeUnmount(() => { drag = null })
</script>

<template>
  <Transition name="sheet-fade" :appear="experiment">
    <div v-if="open" class="ios-sheet-backdrop" :style="backdropStyle" @click.self="emit('close')" @keydown.esc.stop="emit('close')">
      <section
        class="ios-drag-sheet ui-glass"
        :class="{ 'is-full': detent === 'full', 'is-dragging': isDragging }"
        :style="sheetStyle"
        role="dialog"
        aria-modal="true"
        :aria-label="label"
      >
        <div
          class="ios-sheet-handle"
          @pointerdown="beginDrag($event, false)"
          @pointermove="moveDrag"
          @pointerup="endDrag($event)"
          @pointercancel="endDrag($event, true)"
        >
          <button type="button" class="sheet-grabber" aria-label="展开或收起浮窗" @click="toggleGrabber"><span></span></button>
          <div v-if="$slots.header" class="ios-sheet-head">
            <slot name="header" />
          </div>
        </div>

        <div v-if="$slots.tools" class="ios-sheet-tools">
          <slot name="tools" />
        </div>

        <div
          ref="scrollRef"
          class="ios-sheet-scroll overlay-list"
          @touchstart.passive="beginTouchBody"
          @touchmove="moveTouchBody"
          @touchend="endTouchBody($event)"
          @touchcancel="endTouchBody($event, true)"
        >
          <slot />
        </div>
      </section>
    </div>
  </Transition>
</template>
