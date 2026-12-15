<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { MapData } from '../../map/types.ts'
import { photoPlaces, type DraftPhoto } from '../../ui/memoryComposer.ts'
import { photoLocations } from '../../ui/memoryLocation.ts'
import MapCanvas from '../map/MapCanvas.vue'
import AppIcon from '../AppIcon.vue'
import GlassButton from '../GlassButton.vue'
import PhotoImage from '../PhotoImage.vue'

const props = defineProps<{ photos: DraftPhoto[]; snapshot: MapData | null; error: string }>()
const emit = defineEmits<{ choose: [photos: DraftPhoto[]]; confirm: []; back: []; retry: [] }>()
const canvas = ref<InstanceType<typeof MapCanvas>>()
const groups = computed(() => photoPlaces(props.photos))
const markers = computed(() => {
  const ids = new Set(props.photos.map(p => p.marker?.id))
  return props.snapshot?.markers.filter(m => ids.has(m.id) && !m.removed_at) ?? []
})
const points = computed(() => photoLocations(props.photos.filter(p => !p.marker)))
const keys = ref(new Set<string>())
const selected = computed(() => props.photos.filter(p => keys.value.has(p.key)))
const status = ref('')
function fit() {
  const all = [...markers.value, ...points.value]
  if (all.length) canvas.value?.fitBoundsWithSheet(all, 0, 0, all.length === 1 ? 15 : undefined)
}
watch([markers, points], fit, {flush:'post'})
function toggle(key: string) {
  if (!keys.value.delete(key)) keys.value.add(key)
}
function choose(photos: DraftPhoto[]) {
  keys.value.clear()
  emit('choose',photos)
}
</script>

<template>
  <section class="creation-screen memory-places" aria-label="地点" role="dialog" aria-modal="true" @keydown.esc.stop="emit('back')">
    <header class="creation-header">
      <GlassButton label="返回" icon="back" @click="emit('back')" />
      <h2>地点</h2>
    </header>
    <div class="creation-scroll">
      <div class="memory-location-canvas">
        <MapCanvas ref="canvas" embedded :markers="markers" :photo-points="points" :picking="false" :detail="false"
          @camera-ready="fit" @status="status = $event"
          @select="m => choose(photos.filter(photo => photo.marker?.id === m.id))"
          @point="p => choose(photos.filter(photo => !photo.marker && photo.metadata?.lat === p.lat && photo.metadata.lon === p.lon))" />
        <span v-if="status" class="memory-location-error" role="status">{{ status }}</span>
      </div>
      <button v-if="error && !snapshot" class="ios-bar-action" @click="emit('retry')">重新读取标点</button>
      <p class="ui-muted">点按地点修改全部所属照片，或选择部分照片修改。</p>
      <section v-for="place in groups" :key="place.key">
        <button class="hig-row" type="button" @click="choose(place.photos)">
          <AppIcon v-if="place.key.startsWith('gps:')" name="camera" />
          <strong>{{ place.name }}</strong>
          <span class="hig-row-tail">{{ place.photos.length }} 张<AppIcon name="back" class="hig-chevron" /></span>
        </button>
        <div class="photo-rail">
          <button v-for="photo in place.photos" :key="photo.key" class="photo-tile" type="button"
            :aria-label="'选择' + (photo.filename || '图片')" :aria-pressed="keys.has(photo.key)" @click="toggle(photo.key)">
            <PhotoImage :photo="photo" variant="thumb" />
            <span class="creation-number" :class="{'is-selected':keys.has(photo.key)}">
              <AppIcon v-if="keys.has(photo.key)" name="check" />
            </span>
          </button>
        </div>
      </section>
    </div>
    <footer class="creation-footer">
      <div class="creation-actions">
        <template v-if="selected.length">
          <GlassButton label="取消选择" variant="secondary" @click="keys.clear()" />
          <GlassButton :label="'修改地点 · ' + selected.length + ' 张'" variant="primary" @click="choose(selected)" />
        </template>
        <GlassButton v-else label="确认" variant="primary" @click="emit('confirm')" />
      </div>
    </footer>
  </section>
</template>
