<script setup lang="ts">
import type { MemoryPhoto } from '../../shared/memory-posts.ts'
import IosBottomSheet from './IosBottomSheet.vue'

defineProps<{ photo: MemoryPhoto; index: number }>()
const emit = defineEmits<{ close: [] }>()
</script>

<template>
  <IosBottomSheet label="照片信息" :compact-height="265" @close="emit('close')">
    <template #header><h2 class="memory-type-title">照片信息</h2></template>
    <div class="memory-info">
      <strong>{{ photo.filename || '照片 ' + (index + 1) }}</strong>
      <span v-if="photo.width && photo.height">{{ photo.width }} × {{ photo.height }}</span>
      <span v-if="photo.time">{{ photo.time.replace('T', ' ') }}</span>
      <span v-if="photo.lat != null && photo.lon != null">{{ photo.lat }}, {{ photo.lon }}</span>
    </div>
  </IosBottomSheet>
</template>
