<script setup lang="ts" generic="T extends string">
import { useTabGesture } from '../ui/useTabGesture.ts'

const props = defineProps<{ options: readonly { id: T; label: string }[]; label: string; glassMotion?: boolean }>()
const model = defineModel<T>({ required: true })
const { barRef, dragging, displayIndex, lensStyle, events, onTabClick, motion } =
  useTabGesture(props.options, () => model.value, id => { model.value = id }, props.glassMotion ? 'glass' : undefined)
function step(event: KeyboardEvent, delta: number) {
  const root = event.currentTarget as HTMLElement
  const i = props.options.findIndex(item => item.id === model.value)
  const next = (i + props.options.length + delta) % props.options.length
  root.querySelectorAll('button')[next]?.focus()
  model.value = props.options[next].id
}
</script>

<template>
  <div class="top-seg ui-glass sliding-tabs" :class="{ 'has-glass-motion': motion }" role="tablist" :aria-label="label"
    @keydown.left.prevent="step($event, -1)" @keydown.right.prevent="step($event, 1)"
    ref="barRef" v-on="events">
    <span class="ios-tabbar-lens" :class="{ 'is-dragging': dragging && !motion }" :style="lensStyle" aria-hidden="true"></span>
    <button v-for="(option, i) in options" :key="option.id" type="button" role="tab"
      class="top-seg-btn" :class="{ 'is-active': !motion && displayIndex === i }" :style="motion?.itemStyle(i)"
      :aria-selected="model === option.id" :tabindex="model === option.id ? 0 : -1"
      @click="onTabClick(option.id)">{{ option.label }}</button>
  </div>
</template>
