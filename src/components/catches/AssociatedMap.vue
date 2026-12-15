<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Marker } from '../../map/types.ts'
import MapCanvas from '../map/MapCanvas.vue'

const props = defineProps<{ markers: Marker[]; preview?: boolean }>()
const emit = defineEmits<{ enter: [markerId?: string] }>()
const canvas = ref<InstanceType<typeof MapCanvas>>()
const status = ref('')
const boundsKey = computed(() => props.markers.map(m => [m.id, m.lat, m.lon].join(':')).join(','))
function fit() {
  canvas.value?.fitBoundsWithSheet(props.markers, 0, 0, 14, true)
}
// Retain the user's viewport when other fields in the originating object change.
watch(boundsKey, fit, { flush: 'post' })
</script>

<template>
  <div v-if="markers.length" class="associated-map" :class="{ 'is-preview': preview }" :inert="preview">
    <MapCanvas ref="canvas" :markers="markers" :picking="false" :detail="false" embedded
      @camera-ready="fit" @select="!preview && emit('enter', $event.id)" @status="status = $event" />
    <p v-if="status" class="associated-map-status" role="status">{{ status }}</p>
    <button v-if="!preview" class="ui-glass associated-map-entry" type="button" @click="emit('enter')">进入地图</button>
  </div>
</template>
