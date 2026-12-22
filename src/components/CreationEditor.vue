<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { MediaDraft } from '../ui/media.ts'
import { photoLocations } from '../ui/memoryLocation.ts'
import CreationField from './CreationField.vue'
import CreationPhotoRail from './CreationPhotoRail.vue'
import GlassButton from './GlassButton.vue'

interface Choice {
  label: string
  value: string
  disabled?: boolean
  suggested?: boolean
  select: () => void
}

const props = defineProps<{
  title: string
  busy: boolean
  locked?: boolean
  error: string
  markerLabel?: string
  coverKey?: string
  fieldsOnly?: boolean
  textLabel?: string
  placeholder?: string
  choices?: readonly Choice[]
  marker?: { name: string } | null
  suggestion?: string
}>()
const emit = defineEmits<{
  back: []
  add: []
  remove: [key: string]
  cover: [key: string]
  marker: []
}>()
const text = defineModel<string>({ default: '' })
const photos = defineModel<MediaDraft[]>('photos', { default: () => [] })
const scroll = defineModel<number>('scroll')
const editor = ref<HTMLElement>()
const disabled = computed(() => props.busy || props.locked)
const rows = computed<readonly Choice[]>(() => {
  if (props.marker === undefined) return props.choices ?? []
  const suggestion = props.suggestion || (photoLocations(photos.value).length ? '选择拍摄位置' : '')
  return [...(props.choices ?? []), {
    label: props.markerLabel || '标点',
    value: props.marker?.name || suggestion || '未设置',
    suggested: !props.marker && !!suggestion,
    select: () => emit('marker')
  }]
})

function reorder(from: number, to: number) {
  const next = [...photos.value]
  next.splice(to, 0, ...next.splice(from, 1))
  photos.value = next
}

onMounted(() => {
  if (editor.value && scroll.value) editor.value.scrollTop = scroll.value
})
onBeforeUnmount(() => {
  if (editor.value && scroll.value != null) scroll.value = editor.value.scrollTop
})
</script>

<template>
  <section class="creation-screen" role="dialog" aria-modal="true" :aria-label="title" @keydown.esc.stop="emit('back')">
    <header class="creation-header">
      <GlassButton icon="back" label="返回" :disabled="busy" @click="emit('back')" />
      <h2>{{ title }}</h2>
    </header>
    <div ref="editor" class="creation-scroll memory-edit">
      <div v-if="!fieldsOnly" class="hig-list memory-content">
        <CreationPhotoRail :photos="photos" :cover-key="coverKey" :disabled="disabled" allow-add
          @add="emit('add')" @remove="emit('remove', $event)" @move="reorder" @cover="emit('cover', $event)" />
        <textarea v-model="text" :disabled="disabled" :aria-label="textLabel" :placeholder="placeholder" rows="4" />
      </div>
      <slot name="fields" />
      <div v-if="rows.length || $slots.date" class="hig-list">
        <CreationField v-for="row in rows" :key="row.label" :label="row.label" :value="row.value"
          :suggested="row.suggested" :disabled="disabled || row.disabled" @click="row.select()" />
        <slot name="date" />
      </div>
      <slot name="extra" />
    </div>
    <footer class="creation-footer">
      <p v-if="error" class="ui-error" role="alert">{{ error }}</p>
      <slot v-else name="status" />
      <div class="creation-actions">
        <slot name="actions" />
      </div>
    </footer>
    <slot name="dialog" />
  </section>
</template>
