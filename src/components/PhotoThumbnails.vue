<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import type { MediaDraft } from '../ui/media.ts'
import PhotoImage from './PhotoImage.vue'

const props = defineProps<{ photos: readonly MediaDraft[]; index: number; disabled?: boolean }>()
const emit = defineEmits<{ select: [index: number] }>()
const strip = ref<HTMLElement>()
function centerThumb() {
  const node = strip.value
  const button = node?.querySelector<HTMLElement>('[aria-pressed="true"]')
  if (node && button) {
    const rect = button.getBoundingClientRect()
    node.scrollLeft += rect.left - node.getBoundingClientRect().left - (node.clientWidth - rect.width) / 2
  }
}
onMounted(centerThumb)
watch([() => props.index, () => props.photos[props.index]?.key], centerThumb, {flush: 'post'})
</script>

<template>
  <div ref="strip" class="photo-thumbstrip">
    <button v-for="(photo, i) in photos" :key="photo.key" type="button" :aria-label="'照片 ' + (i + 1)"
      :aria-pressed="i === index" :disabled="disabled" @click="emit('select', i)">
      <PhotoImage :photo="photo" variant="thumb" />
    </button>
  </div>
</template>
