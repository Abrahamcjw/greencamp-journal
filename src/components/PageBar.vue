<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { clampIndex, pageCount, pageStep } from '../ui/navigation.ts'

export type PageSize = 16 | 32 | 48
const sizes: readonly PageSize[] = [16, 32, 48]

const props = defineProps<{
  total: number
  page: number
  pageSize: PageSize | 24
}>()

const emit = defineEmits<{
  'update:page': [number]
  'update:pageSize': [PageSize]
}>()

const totalPages = computed(() => pageCount(props.total, props.pageSize))

function setSize(size: PageSize) {
  if (size === props.pageSize) return
  emit('update:pageSize', size)
  emit('update:page', 1)
}

const strip = ref<HTMLElement>()
const cursor = ref(props.page)
const moving = ref(false)
let timer: ReturnType<typeof setTimeout>
let drag: { x: number; left: number; moved: boolean } | undefined
let step = 66

function align(page: number) {
  if (!strip.value) return
  clearTimeout(timer)
  moving.value = false
  cursor.value = page
  strip.value.scrollLeft = (page - 1) * step
}
watch([strip, totalPages], ([el, pages], _, cleanup) => {
  if (!el) return
  function layout() {
    if (!el?.clientWidth) return
    step = pageStep(el.clientWidth, pages)
    el.style.setProperty('--page-step', step + 'px')
    align(props.page)
  }
  layout()
  const observer = new ResizeObserver(layout)
  observer.observe(el, {box: 'border-box'})
  cleanup(() => observer.disconnect())
}, {flush: 'post'})
watch(() => props.page, align, {flush: 'post'})
onBeforeUnmount(() => clearTimeout(timer))
function choose(page: number) {
  if (drag?.moved) return
  if (props.page !== page) emit('update:page', page)
  align(page)
}
function advanceTo(page: number, event: MouseEvent) {
  // 惯性滑动后的首次轻点可能只触发 pointerup。触屏用它换页，鼠标和键盘沿用 click。
  const touch = 'pointerType' in event && event.pointerType === 'touch'
  if ((event.type === 'pointerup') !== touch) return
  const el = strip.value
  if (!el || drag?.moved) return
  const left = (page - 1) * step
  if (Math.abs(el.scrollLeft - left) < 1 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    choose(page)
    return
  }
  clearTimeout(timer)
  el.scrollTo({ left, behavior: 'smooth' })
}
function track() {
  if (!strip.value) return
  const next = clampIndex(Math.round(strip.value.scrollLeft / step), totalPages.value) + 1
  if (!moving.value && !drag && Math.abs(strip.value.scrollLeft - (props.page - 1) * step) < 1) return
  cursor.value = next
  moving.value = true
  clearTimeout(timer)
  timer = setTimeout(() => { if (!drag) choose(cursor.value) }, 140)
}
function start(event: PointerEvent) {
  if (strip.value && event.pointerType === 'mouse' && event.button === 0) {
    drag = { x: event.clientX, left: strip.value.scrollLeft, moved: false }
  }
}
function move(event: PointerEvent) {
  if (!strip.value || !drag || !(event.buttons & 1)) return
  const dx = event.clientX - drag.x
  if (Math.abs(dx) <= 4 && !drag.moved) return
  if (!drag.moved) {
    strip.value.setPointerCapture(event.pointerId)
    strip.value.style.scrollSnapType = 'none'
    drag.moved = true
  }
  strip.value.scrollLeft = drag.left - dx
}
function stop() {
  const moved = drag?.moved
  drag = undefined
  if (moved && strip.value) {
    strip.value.style.scrollSnapType = ''
    track()
  }
}
</script>

<template>
  <nav v-if="pageSize === 24 && totalPages > 1" class="page-strip" :class="{ 'is-moving': moving, 'is-compact': totalPages >= 100 }" aria-label="列表分页">
    <div ref="strip" class="page-strip-scroll" @scroll.passive="track" @pointerdown="start" @pointermove="move"
      @pointerup="stop" @pointercancel="stop" @pointerleave="!drag?.moved && stop()">
      <button v-for="n in totalPages" :key="n" type="button" :aria-current="n === page ? 'page' : undefined"
        :aria-hidden="Math.abs(n - cursor) > 1" :tabindex="Math.abs(n - cursor) > 1 ? -1 : 0"
        :aria-label="'第 ' + n + ' 页，共 ' + totalPages + ' 页'"
        @pointerup="advanceTo(n, $event)" @click="advanceTo(n, $event)">{{ n }}</button>
    </div>
    <span class="is-current" aria-hidden="true" :style="{ '--digits': String(totalPages).length }">
      <strong>{{ cursor }}</strong><small>/ {{ totalPages }}</small>
    </span>
  </nav>
  <nav v-else-if="pageSize !== 24 && total > 16" class="ios-pagebar" aria-label="列表分页">
    <div class="ios-pagebar-sizes" role="group" aria-label="每页条数">
      <button
        v-for="s in sizes"
        :key="s"
        type="button"
        class="ios-bar-action"
        :class="{ 'is-current': pageSize === s }"
        @click="setSize(s)"
      >{{ s }}条</button>
    </div>
    <div v-if="totalPages > 1" class="ios-pagebar-nav">
      <button type="button" class="ios-bar-action" :disabled="page <= 1" @click="emit('update:page', page - 1)">上一页</button>
      <span class="ios-pagebar-num">{{ page }} / {{ totalPages }}</span>
      <button type="button" class="ios-bar-action" :disabled="page >= totalPages" @click="emit('update:page', page + 1)">下一页</button>
    </div>
  </nav>
</template>
