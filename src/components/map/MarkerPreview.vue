<script setup lang="ts">
import { api } from '../../api/client.ts'
import { trailQuery, type Trail } from '../../../shared/trails.ts'
import { onBeforeUnmount, ref, watch } from 'vue'
import type { LibraryScope } from '../../equipment/library.ts'
import { polaroidStyle, previewPhotos, type PreviewTab } from '../../map/preview.ts'
import { mediaError, type MediaDraft } from '../../ui/media.ts'
import GlassButton from '../GlassButton.vue'
import PhotoImage from '../PhotoImage.vue'

const props = defineProps<{ tab: PreviewTab; scope: LibraryScope; active: boolean; refresh: number }>()
const emit = defineEmits<{ more: [trailId?:string]; view: [MediaDraft[], number] }>()
const photos = ref<MediaDraft[]>()
const error = ref('')
const routes = ref<Trail[]>([])
let request: AbortController | undefined
let loaded: number | undefined

async function load() {
  request?.abort()
  const controller = request = new AbortController()
  error.value = ''
  const revision = props.refresh
  try {
    if (props.tab.kind === 'trail') {
      const result=await api.request<{items:Trail[]}>(trailQuery(props.scope),{signal:controller.signal})
      if (!controller.signal.aborted) { routes.value=result.items; loaded=revision; photos.value=[] }
      return
    }
    const result = await previewPhotos(props.tab.kind, props.scope, controller.signal)
    if (!controller.signal.aborted) {
      photos.value = result
      loaded = revision
    }
  } catch (e) {
    if (!controller.signal.aborted) {
      photos.value = undefined
      error.value = mediaError(e)
    }
  }
}

// Each slide is keyed by marker and business type. Don't fetch hidden pages.
watch(() => [props.active, props.refresh], () => {
  if (!props.active) request?.abort()
  else if (loaded !== props.refresh) void load()
}, {immediate: true})
onBeforeUnmount(() => request?.abort())
</script>

<template>
  <div class="dh-scroll dh-record-scroll" :class="{ 'is-centered': !photos?.length }">
    <template v-if="error">
      <p class="ui-error" role="alert">{{ error }}</p>
      <GlassButton label="重新读取" variant="secondary" @click="load" />
    </template>
    <p v-else-if="!photos" class="dh-empty-hint">正在读取{{ tab.label }}…</p>
    <template v-else-if="tab.kind === 'trail'">
      <GlassButton v-for="trail in routes.slice(0,3)" :key="trail.id" variant="secondary" icon="hike" :label="trail.name" @click="emit('more',trail.id)" />
      <p v-if="!routes.length" class="ui-muted">暂无关联路线</p>
    </template>
    <p v-else-if="!photos.length" class="ui-muted">暂无{{ tab.label }}照片</p>
    <div v-else class="dh-polaroid" :class="photos.length === 1 ? 'is-single' : photos.length === 2 ? 'is-pair' : 'is-pile'">
      <button v-for="(photo, i) in photos" :key="photo.key" type="button" :style="polaroidStyle(i, photos.length)"
        :aria-label="'查看' + tab.label + '照片 ' + (i + 1)" @click="emit('view', photos, i)">
        <PhotoImage :photo="photo" fit="contain" variant="thumb" />
      </button>
    </div>
  </div>
  <div class="dh-icon-dock is-pills">
    <GlassButton label="查看更多" :icon="tab.icon" variant="secondary" @click="emit('more')" />
  </div>
</template>
