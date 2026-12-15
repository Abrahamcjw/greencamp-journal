<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { timeSeed } from '../../shared/time.ts'
import { mapReads } from '../map/api.ts'
import type { MediaLibraryItem } from '../map/types.ts'
import { mediaError } from '../ui/media.ts'
import AppIcon from './AppIcon.vue'
import GlassButton from './GlassButton.vue'
import IosBottomSheet from './IosBottomSheet.vue'
import PhotoImage from './PhotoImage.vue'
import PageBar, { type PageSize } from './PageBar.vue'

const props = defineProps<{
  open: boolean
  existingIds?: readonly string[]
  multiple?: boolean
}>()

const emit = defineEmits<{
  close: []
  pick: [MediaLibraryItem[]]
}>()

const items = ref<MediaLibraryItem[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = ref<PageSize>(16)
const loading = ref(false)
const error = ref('')
const selected = ref<string[]>([])

const existingSet = computed(() => new Set(props.existingIds ?? []))

async function load() {
  loading.value = true; error.value = ''
  try {
    const res = await mapReads.mediaLibrary(pageSize.value, (page.value - 1) * pageSize.value)
    items.value = res.items
    total.value = res.total
  } catch (e) {
    error.value = mediaError(e)
  } finally {
    loading.value = false
  }
}

watch(() => props.open, open => {
  if (open) {
    selected.value = []
    page.value = 1
    void load()
  }
})
watch([page, pageSize], () => { if (props.open) void load() })

function toggle(item: MediaLibraryItem) {
  if (existingSet.value.has(item.media_id)) return
  if (!props.multiple) {
    emit('pick', [item])
    emit('close')
    return
  }
  if (selected.value.includes(item.media_id)) {
    selected.value = selected.value.filter(id => id !== item.media_id)
  } else {
    selected.value = [...selected.value, item.media_id]
  }
}

function confirm() {
  const chosen = items.value.filter(i => selected.value.includes(i.media_id))
  if (chosen.length) emit('pick', chosen)
  emit('close')
}
</script>

<template>
  <IosBottomSheet :open="open" label="从手账照片选" :half-ratio="0.72" @close="emit('close')">
    <template #header>
      <h2>从手账照片选</h2>
      <div class="ui-row">
        <button v-if="multiple && selected.length" type="button" class="ios-bar-action" @click="confirm">选用 ({{ selected.length }})</button>
        <GlassButton label="完成" icon="close" @click="emit('close')" />
      </div>
    </template>

    <div class="vpicker-body">
      <p v-if="error" class="ui-error" role="alert">{{ error }}</p>
      <div v-if="items.length" class="photo-gallery cols-3">
        <button
          v-for="item in items"
          :key="item.media_id"
          type="button"
          class="photo-tile media-lib-tile"
          :class="{ 'is-picked': selected.includes(item.media_id), 'is-linked': existingSet.has(item.media_id) }"
          :disabled="existingSet.has(item.media_id)"
          @click="toggle(item)"
        >
          <PhotoImage :photo="{ key: item.media_id, media_id: item.media_id }" fit="cover" variant="thumb" />
          <span v-if="selected.includes(item.media_id) || existingSet.has(item.media_id)" class="media-lib-check">
            <AppIcon name="check" />
          </span>
          <div v-if="timeSeed(item.time)" class="photo-tile-scrim is-mini">
            <strong>{{ timeSeed(item.time)?.season }}</strong>
          </div>
        </button>
      </div>
      <p v-else class="ui-muted eq-empty">{{ loading ? '正在读取手账照片…' : '手账里还没有已保存的照片' }}</p>
      <PageBar :total="total" :page="page" :page-size="pageSize" @update:page="page = $event" @update:page-size="pageSize = $event" />
    </div>
  </IosBottomSheet>
</template>
