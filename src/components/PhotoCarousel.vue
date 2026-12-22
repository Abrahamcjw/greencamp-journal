<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { MediaDraft } from '../ui/media.ts'
import { photoHeightRatio, slideAxis, slideTarget } from '../ui/memoryFeed.ts'
import PhotoImage from './PhotoImage.vue'
import PhotoThumbnails from './PhotoThumbnails.vue'

const props = defineProps<{ photos: MediaDraft[]; fan?: boolean; disableView?: boolean; thumbnails?: boolean; progressive?: boolean }>()
const emit = defineEmits<{ view: [index: number]; actions: [index: number] }>()
const index = defineModel<number>('index', {default: 0})
const offset = ref(0), counting = ref(false)
const measured = ref<Record<string, number>>({})
const ratios = computed(() => props.photos.map(p => photoHeightRatio({
  width: p.metadata?.width ?? null, height: p.metadata?.height ?? null
}) || measured.value[p.key] || 0))
const ratio = computed(() => ratios.value.reduce((a, b) => Math.max(a, b), 0) || 1)
const multiple = computed(() => props.photos.length > 1)
let counter: ReturnType<typeof setTimeout>, hold: ReturnType<typeof setTimeout>
let press: { id: number; x: number; y: number; width: number; time: number; dragging: boolean } | null = null
const fanStart = computed(() => Math.max(0, Math.min(index.value - 1, props.photos.length - 3)))
function fanStyle(i: number) {
  const distance = i - fanStart.value - (Math.min(3, props.photos.length) - 1) / 2
  return {
    '--distance': distance,
    '--drag': offset.value * .32 + 'px',
    visibility: Math.abs(distance) > 1 ? 'hidden' as const : undefined,
    zIndex: i === index.value ? 2 : 1
  }
}
function measure(e: Event, key: string) {
  const img = e.target
  if (img instanceof HTMLImageElement && img.naturalWidth) measured.value[key] = img.naturalHeight / img.naturalWidth
}
function indicate() {
  counting.value = true
  clearTimeout(counter)
  counter = setTimeout(() => { counting.value = false }, 3000)
}
function select(i: number) {
  if (!multiple.value || i < 0 || i >= props.photos.length) return
  index.value = i
  indicate()
}
function cancel() {
  press = null
  offset.value = 0
  clearTimeout(hold)
}
function actions() {
  cancel()
  emit('actions', index.value)
}
function down(event: PointerEvent) {
  cancel()
  if (event.button !== 0 || !event.isPrimary) return
  const node = event.currentTarget as HTMLElement
  node.setPointerCapture(event.pointerId)
  press = { id: event.pointerId, x: event.clientX, y: event.clientY, width: node.clientWidth, time: performance.now(), dragging: false }
  hold = setTimeout(actions, 510)
}
function lockAxis(point: PointerEvent | Touch) {
  if (!press || press.dragging) return
  const axis = slideAxis(point.clientX - press.x, point.clientY - press.y)
  if (!axis) return
  if (axis === 'vertical' || !multiple.value) return cancel()
  clearTimeout(hold)
  press.dragging = true
}
// 浏览器开始滚动后会取消指针事件。横滑时从首次可取消的触摸移动开始阻止滚动。
function touchMove(event: TouchEvent) {
  if (!press) return
  if (event.touches.length !== 1) return cancel()
  lockAxis(event.touches[0])
  if (press?.dragging && event.cancelable) event.preventDefault()
}
function move(event: PointerEvent) {
  if (!press || press.id !== event.pointerId) return
  lockAxis(event)
  if (!press?.dragging) return
  const dx = event.clientX - press.x
  const edge = dx > 0 ? index.value === 0 : index.value === props.photos.length - 1
  offset.value = Math.min(press.width, Math.max(-press.width, dx)) * (edge ? .16 : 1)
  indicate()
}
function view() {
  if (!props.disableView) emit('view', index.value)
}
function up(e: PointerEvent) {
  if (!press || press.id !== e.pointerId) return
  const { dragging, width, time, x } = press
  cancel()
  if (dragging) select(slideTarget(index.value, props.photos.length, e.clientX - x, width, performance.now() - time))
  else if (props.fan) {
    const frame = document.elementFromPoint(e.clientX, e.clientY)?.closest('.picture-frame')
    const i = frame?.parentElement ? Array.from(frame.parentElement.children).indexOf(frame) : -1
    if (i >= 0 && i !== index.value) select(i)
    else view()
  } else view()
}
watch(() => props.photos.map(p => p.key).join(','), () => {
  cancel()
  index.value = Math.min(index.value, Math.max(0, props.photos.length - 1))
})
onBeforeUnmount(() => { cancel(); clearTimeout(counter) })
</script>

<template>
  <div class="picture-carousel" :class="{ fan }">
    <!-- Pointer events already handle taps and holds. A synthetic click on release can dismiss the newly opened sheet. -->
    <div v-if="photos.length || $slots.empty" class="picture-window" :class="{ 'ui-empty-box': !photos.length }"
      :role="disableView ? 'group' : 'button'" tabindex="0" @touchmove="touchMove" @touchend="$event.cancelable && $event.preventDefault()"
      :aria-label="photos.length ? (disableView ? '照片 ' : '查看照片 ') + (index + 1) + ' / ' + photos.length : undefined"
      :style="photos.length ? { aspectRatio: '1 / ' + ratio } : undefined"
      @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="cancel" @lostpointercapture="cancel"
      @contextmenu.prevent="press && actions()" @keydown.enter.prevent="view"
      @keydown.space.prevent="view" @keydown.left.prevent="select(index - 1)"
      @keydown.right.prevent="select(index + 1)" @keydown.shift.f10.prevent="actions">
      <slot v-if="!photos.length" name="empty" />
      <div v-else class="picture-strip" :class="{ dragging: offset }" :style="{ transform: 'translate3d(calc(' + (-index * 100) + '% + ' + offset + 'px),0,0)' }">
        <div v-for="(photo, i) in photos" :key="photo.key" class="picture-frame"
          :style="fan ? fanStyle(i) : undefined" :aria-hidden="i !== index"
          @load.capture="measure($event, photo.key)">
          <PhotoImage v-if="ratios[i] && ratios[i] < ratio && Math.abs(i - index) <= 1" class="picture-blur" variant="thumb" :photo="photo" />
          <PhotoImage v-if="fan ? i >= fanStart && i < fanStart + 3 : Math.abs(i - index) <= 1" :photo="photo" :fit="fan ? 'cover' : 'contain'"
            :variant="i === index ? 'full' : 'thumb'" :progressive="progressive" :alt="'照片 ' + (i + 1)" />
        </div>
      </div>
      <span v-if="multiple && counting" class="picture-count">{{ index + 1 }} / {{ photos.length }}</span>
    </div>
    <PhotoThumbnails v-if="multiple && thumbnails" :photos="photos" :index="index" @select="select" />
    <div v-else-if="multiple" class="picture-dots">
      <button v-for="(photo, i) in photos" :key="photo.key" type="button" :aria-pressed="i === index"
        :aria-label="'显示第 ' + (i + 1) + ' 张照片'" @click="select(i)"><span /></button>
    </div>
  </div>
</template>
