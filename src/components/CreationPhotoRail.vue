<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import type { MediaDraft } from '../ui/media.ts'
import AppIcon from './AppIcon.vue'
import PhotoImage from './PhotoImage.vue'
import PhotoViewer from './PhotoViewer.vue'

const props = defineProps<{
  photos: readonly MediaDraft[]
  coverKey?: string
  allowAdd?: boolean
  disabled?: boolean
}>()
const emit = defineEmits<{
  add: []
  remove: [key: string]
  move: [from: number, to: number]
  cover: [key: string]
}>()

const rail = ref<HTMLElement>()
const viewer = ref(false)
const index = ref(0)
const dragging = ref('')
const target = ref(-1)
let timer: ReturnType<typeof setTimeout> | undefined
let pointer: { id: number; x: number; y: number; scroll: number; key: string } | undefined
let suppressClick = false

function down(e: PointerEvent, key: string) {
  if (props.disabled || !e.isPrimary || e.button !== 0 || !rail.value) return
  suppressClick = false
  if (props.photos.length < 2) return
  const button = e.currentTarget as HTMLButtonElement
  button.setPointerCapture(e.pointerId)
  pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, scroll: rail.value.scrollLeft, key }
  timer = setTimeout(() => {
    if (!pointer || !rail.value || !button.hasPointerCapture(e.pointerId)) return
    dragging.value = key
    suppressClick = true
    rail.value.setPointerCapture(pointer.id)
    if (e.pointerType === 'touch') rail.value.addEventListener('touchmove', onTouchMove, { passive: false })
  }, 360)
}

// 仅在长按排序时阻止浏览器滚动。
function onTouchMove(e: TouchEvent) {
  if (dragging.value && e.cancelable) e.preventDefault()
}

function move(e: PointerEvent) {
  const root = rail.value
  if (!pointer || pointer.id !== e.pointerId || !root) return
  const dx = e.clientX - pointer.x
  if (!dragging.value) {
    if (Math.abs(dx) < 6 && Math.abs(e.clientY - pointer.y) < 6) return
    clearTimeout(timer)
    suppressClick = true
    if (e.pointerType === 'mouse') root.scrollLeft = pointer.scroll - dx
    return
  }
  const bounds = root.getBoundingClientRect()
  if (e.clientX < bounds.left + 18) root.scrollLeft -= 12
  if (e.clientX > bounds.right - 18) root.scrollLeft += 12
  let closest = Infinity
  root.querySelectorAll<HTMLElement>('.photo-rail-item').forEach((item, i) => {
    const box = item.getBoundingClientRect()
    const distance = Math.abs(e.clientX - (box.left + box.width / 2))
    if (distance < closest) { closest = distance; target.value = i }
  })
}

function finish(e?: PointerEvent) {
  if (e && pointer?.id !== e.pointerId) return
  if (e?.type === 'pointerup' && dragging.value && target.value >= 0 && !props.disabled) {
    const from = props.photos.findIndex(p => p.key === dragging.value)
    if (from >= 0 && from !== target.value) emit('move', from, target.value)
  }
  clearTimeout(timer)
  if (pointer && rail.value?.hasPointerCapture(pointer.id)) rail.value.releasePointerCapture(pointer.id)
  rail.value?.removeEventListener('touchmove', onTouchMove)
  pointer = undefined
  dragging.value = ''
  target.value = -1
}
function open(e: MouseEvent, i: number) {
  if (suppressClick && e.detail) return
  index.value = i
  viewer.value = true
}
function arrow(i: number, direction: number) {
  if (!props.disabled && props.photos[i + direction]) emit('move', i, i + direction)
}
onBeforeUnmount(finish)
</script>

<template>
  <div ref="rail" class="photo-rail creation-rail" aria-label="已选图片"
    @pointermove="move" @pointerup="finish" @pointercancel="finish" @contextmenu.prevent>
    <div v-for="(photo, i) in photos" :key="photo.key" class="photo-rail-item"
      :class="{ 'is-moving': dragging === photo.key, 'is-target': target === i }">
      <button type="button" class="photo-rail-open" :aria-label="'查看第 ' + (i + 1) + ' 张图片'" :disabled="disabled"
        @pointerdown="down($event, photo.key)" @click="open($event, i)"
        @keydown.alt.left.prevent="arrow(i, -1)" @keydown.alt.right.prevent="arrow(i, 1)">
        <PhotoImage :photo="photo" variant="thumb" />
      </button>
      <button type="button" class="photo-rail-del" :aria-label="'移除第 ' + (i + 1) + ' 张图片'" :disabled="disabled"
        @click="emit('remove', photo.key)"><AppIcon name="close" /></button>
      <button v-if="coverKey && photos.length > 1" type="button" class="photo-rail-role"
        :class="{ 'is-main': photo.key === coverKey }" :disabled="disabled" :aria-pressed="photo.key === coverKey"
        @click="emit('cover', photo.key)">{{ photo.key === coverKey ? '封面' : '设为封面' }}</button>
    </div>
    <button v-if="allowAdd" type="button" class="creation-add" :disabled="disabled" @click="emit('add')">
      <AppIcon name="plus" />添加图片
    </button>
  </div>
  <PhotoViewer :open="viewer" :photos="photos" v-model:index="index" @close="viewer = false" />
</template>
