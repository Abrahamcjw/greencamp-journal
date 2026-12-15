<script setup lang="ts">
import { markerDisplayColor } from '../../../shared/markers.ts'
import { FISHING_MARKER_KINDS, isFishingMarkerKind } from '../../../shared/markers.ts'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import type { Coordinate, PlaceResult } from '../../../shared/coordinates.ts'
import { mapReads, mapWrites } from '../../map/api.ts'
import { markerKinds, type MapData, type Marker, type MarkerDraft } from '../../map/types.ts'
import { nearbyMarkers, photoLocations, photoDistance, toggleLocation, type MemoryFilterValue } from '../../ui/memoryLocation.ts'
import type { MediaDraft } from '../../ui/media.ts'
import GlassButton from '../GlassButton.vue'
import AppIcon from '../AppIcon.vue'
import MapCanvas from '../map/MapCanvas.vue'
import MapSearch from '../map/MapSearch.vue'
import MarkerEditor from '../map/MarkerEditor.vue'
import GroupPickerOverlay from '../map/GroupPickerOverlay.vue'

const props = defineProps<{
  catchOnly?: boolean
  markerId?: string | null
  photos?: readonly MediaDraft[]
  snapshot?: MapData | null
  filter?: MemoryFilterValue
  total?: number
}>()
const emit = defineEmits<{
  back: []
  confirm: [marker: Marker | null]
  updated: [snapshot: MapData]
  preview: [filter: MemoryFilterValue]
  apply: [filter: MemoryFilterValue]
}>()
const filtering = computed(() => !!props.filter)
const canvas = ref<InstanceType<typeof MapCanvas>>()
const emptyMap: MapData = { groups: [], markers: [], group_location_links: [] }
const data = ref<MapData | null>(props.snapshot ?? null)
const loadError = ref(''), mapError = ref('')
const searchOpen = ref(false)
const search = ref<InstanceType<typeof MapSearch>>()
const previewing = computed(() => searchOpen.value && search.value?.showingMap)
const searchPlaces = ref<PlaceResult[]>([])
const markers = computed(() => data.value?.markers.filter(m => !m.removed_at &&
  (!props.catchOnly || isFishingMarkerKind(m.kind))) ?? [])
const searchData = computed(() => ({ ...(data.value ?? emptyMap), markers: markers.value }))
const points = computed(() => photoLocations(props.photos ?? []))
const nearby = computed(() => nearbyMarkers(props.photos ?? [], markers.value))
const canUsePhoto = computed(() => points.value.some(p =>
  !nearby.value.some(({ marker }) => marker.lat === p.lat && marker.lon === p.lon)
))
const chosen = ref(props.markerId ?? null)
const selected = computed(() => markers.value.find(m => m.id === chosen.value))
const draft = ref<MarkerDraft | null>(null)
const busy = ref(false), pickingGroup = ref(false), moving = ref(false), editError = ref('')
const writer = mapWrites()
const manual = ref(props.filter?.mode === 'area' ? [] : [...(props.filter?.markerIds ?? [])])
const area = ref<string[] | undefined>(props.filter?.mode === 'area' ? props.filter.markerIds : undefined)
const mode = ref<MemoryFilterValue['mode']>(manual.value.length ? 'manual' : 'area')
const locationFilter = computed<MemoryFilterValue>(() => ({
  mode: mode.value,
  markerIds: mode.value === 'all' ? undefined : mode.value === 'manual' ? manual.value : area.value
}))
const matchingCount = computed(() => locationFilter.value.markerIds?.length ?? markers.value.length)
const waitingForArea = computed(() => filtering.value && mode.value === 'area' && !area.value)
const activeIds = computed(() => new Set(manual.value))
const pickedMarkers = computed(() => markers.value.filter(m => activeIds.value.has(m.id)))
const groupMode = computed(() => filtering.value && manual.value.length > 0)
const selectedId = computed(() => filtering.value ? manual.value[0] : chosen.value ?? undefined)
const distanceLabel = (metres: number) => metres < 1000 ? Math.round(metres) + ' 米' : (metres / 1000).toFixed(1) + ' 公里'
let initialCamera = false
function fit(points: Coordinate[]) {
  if (points.length) canvas.value?.fitBoundsWithSheet(points, 0, 0, points.length === 1 ? 15 : undefined)
}
function initCamera() {
  const camera = canvas.value?.getCamera()
  if (camera && props.filter?.mode === 'area' && props.filter.markerIds && props.filter.areaView) {
    canvas.value?.restoreCamera({...camera, ...props.filter.areaView}, 0)
    return
  }
  initialCamera = true
  const saved = new Set(props.filter?.markerIds)
  const initial = filtering.value ? markers.value.filter(m => saved.has(m.id))
    : [...points.value, ...(selected.value ? [selected.value] : nearby.value.map(n => n.marker))]
  fit(initial.length ? initial : markers.value)
  initialCamera = false
  if (!area.value) updateArea()
}
function updateArea() {
  if (!filtering.value || initialCamera || manual.value.length || mode.value === 'all') return
  const ids = canvas.value?.visibleMarkerIds()
  if (ids) area.value = ids
}
function mapMoved() {
  if (filtering.value && !manual.value.length) {
    mode.value = 'area'
    updateArea()
  }
}
function resetLocation() {
  canvas.value?.stopMovement()
  manual.value = []
  mode.value = 'all'
}
watch(locationFilter, value => {
  if (filtering.value && !waitingForArea.value) emit('preview', value)
})
async function load() {
  loadError.value = ''
  try {
    data.value = await mapReads.map()
    emit('updated', data.value)
  } catch (e) { loadError.value = e instanceof Error ? e.message : '标点读取失败' }
}
onMounted(() => { if (!data.value) void load() })

function previewSearch({ places, markers, sheetHeight }: { places: PlaceResult[]; markers: Marker[]; sheetHeight: number }) {
  searchPlaces.value = places
  canvas.value?.fitSearchPreview([...places, ...markers], sheetHeight)
}

function choose(marker: Marker, locate = false) {
  if (draft.value) return
  if (filtering.value) {
    manual.value = toggleLocation(manual.value, marker.id, locate)
    mode.value = manual.value.length ? 'manual' : 'area'
    if (!manual.value.length) updateArea()
  } else chosen.value = marker.id
  searchOpen.value = false
  if (locate) void nextTick(() => fit([marker]))
}
function newMarker(p: Coordinate, name = '') {
  if (filtering.value || busy.value || !data.value) return
  if (draft.value) {
    draft.value.coordinate = {lat: p.lat, lon: p.lon}
    moving.value = false
  } else {
    const kind = props.catchOnly ? 'fish' : 'pin'
    draft.value = { name, kind, color: markerKinds[kind].color, coordinate: {lat: p.lat, lon: p.lon}, groupId: '', newGroupName: '', photos: [] }
  }
  searchOpen.value = false
  editError.value = ''
  void nextTick(() => fit([p]))
}
function assignGroup(groupId: string, newGroupName: string) {
  if (draft.value) Object.assign(draft.value, {groupId, newGroupName})
  pickingGroup.value = false
}
async function create() {
  const d = draft.value
  if (!d?.coordinate || busy.value || !data.value) return
  busy.value = true
  editError.value = ''
  try {
    const created = await writer.createMarker({
      name: d.name, kind: d.kind, color: d.color, ...d.coordinate,
      ...(d.groupId ? {group_id: d.groupId} : d.newGroupName ? {new_group_name: d.newGroupName} : {group_id: null})
    })
    const marker: Marker = {id: created.marker_id, group_id: created.group_id, name: d.name.trim() || markerKinds[d.kind].label,
      kind: d.kind, color: d.color, ...d.coordinate, removed_at: null, thumbnail_media_id: null}
    data.value = {...data.value, markers: [...data.value.markers.filter(m => m.id !== marker.id), marker]}
    draft.value = null
    chosen.value = marker.id
    emit('updated', data.value)
    fit([marker])
    await load()
  } catch (e) { editError.value = e instanceof Error ? e.message : '创建标点失败' }
  finally { busy.value = false }
}
function confirm() {
  if (filtering.value) {
    canvas.value?.stopMovement()
    const camera = mode.value === 'area' ? canvas.value?.getCamera() : null
    const areaView = camera ? {center: camera.center, zoom: camera.zoom} : undefined
    emit('apply', {...locationFilter.value, areaView})
  } else emit('confirm', selected.value ?? null)
}
</script>

<template>
  <section class="memory-options map-shell" :aria-label="filtering ? '地点' : '标点'">
    <MapSearch v-if="!draft" ref="search" v-model:active="searchOpen" :data="searchData" :disabled="!data || busy"
      :center="canvas?.center() ?? points[0]" :picker="filtering ? 'filter' : 'location'" @preview="previewSearch"
      @select="choose($event, true)" @place="newMarker($event, $event.name)" @coordinate="newMarker">
      <template #back><GlassButton icon="back" label="返回" :disabled="busy" @click="emit('back')" /></template>
      <template #actions><GlassButton v-if="filtering" label="重置" variant="secondary" @click="resetLocation" /></template>
    </MapSearch>
    <div class="memory-options-body" :class="{ 'has-location-search': !draft }" :inert="searchOpen && !previewing">
      <header v-if="draft" class="memory-options-head">
        <GlassButton v-if="moving" icon="back" label="返回" :disabled="busy" @click="moving = false" />
        <span v-else></span>
        <h2>新建标点</h2>
      </header>
      <div :class="previewing ? 'map-shell' : 'memory-location-canvas'">
        <MapCanvas v-if="data" ref="canvas" :markers="markers" :selected="selectedId" :group-mode="groupMode"
          :photo-points="filtering || draft || previewing ? undefined : points" :search-results="searchPlaces" :related-ids="manual" :picking="moving" :detail="false" :draft="draft" embedded
          @select="choose($event, searchOpen)" @select-place="newMarker($event, $event.name)"
          @point="newMarker" @camera-ready="initCamera"
          @viewport-change="mapMoved" @status="mapError = $event" />
        <p v-else-if="!loadError" class="ui-muted">正在读取标点…</p>
        <div v-if="loadError" class="memory-location-error"><span class="ui-error">{{ loadError }}</span><GlassButton label="重新读取" variant="secondary" @click="load" /></div>
        <span v-if="mapError" class="memory-location-error" role="status">{{ mapError }}</span>
        <span v-if="moving" class="memory-location-error">点击地图重选位置</span>
      </div>
      <template v-if="!draft && !previewing">
        <template v-if="filtering">
          <div class="memory-location-row" v-if="pickedMarkers.length">
            <button v-for="m in pickedMarkers" type="button" :key="m.id" class="ui-glass" :aria-label="'取消选择' + m.name" @click="choose(m)">{{ m.name }}<AppIcon name="close" /></button>
          </div>
          <p aria-live="polite" class="memory-location-caption">{{ mode === 'all' ? '不限地点' : mode === 'manual' ? '已选' : '当前区域' }} · {{ matchingCount }} 个标点 · {{ total ?? '…' }} 篇回忆</p>
        </template>
        <template v-else>
          <div class="memory-location-choice">
            <span v-if="selected">
              <strong>{{ selected.name }}</strong>
              <small>{{ markerKinds[selected.kind].label }}<template v-if="points.length"> · 距最近照片 {{ distanceLabel(photoDistance(points, selected)) }}</template></small>
            </span>
            <span v-else class="ui-muted">{{ chosen ? '原标点暂不可用' : canUsePhoto ? '点按相机图标，可在拍摄位置新建标点' : '点击标点选择，长按地图新建' }}</span>
            <GlassButton v-if="chosen" label="清除标点" variant="secondary" @click="chosen = null" />
          </div>
          <div v-if="nearby.length" class="memory-location-row" aria-label="照片附近 200 米内的标点">
            <button type="button" v-for="item in nearby" :key="item.marker.id" class="ui-glass"
              :aria-pressed="item.marker.id === chosen" @click="choose(item.marker, true)">
              <AppIcon :name="item.marker.kind" :style="{color: markerDisplayColor(item.marker.color)}" />
              {{ item.marker.name }} · {{ distanceLabel(item.distance) }}
            </button>
          </div>
        </template>
        <div class="creation-actions">
          <GlassButton label="确认" variant="primary" :disabled="busy || waitingForArea || !!chosen && !selected" @click="confirm" />
        </div>
      </template>
      <MarkerEditor v-if="draft && data && !moving && !pickingGroup" :draft="draft" :groups="data.groups"
        :busy="busy" :error="editError" :allow-continue="false" :allowed-kinds="catchOnly ? FISHING_MARKER_KINDS : undefined" @update="draft = $event" @save="create"
        @cancel="draft = null" @group="pickingGroup = true" @relocate="moving = true" />
    </div>
    <GroupPickerOverlay v-if="draft && data && pickingGroup" :data="data" :draft="draft" @back="pickingGroup = false" @select="assignGroup" />
  </section>
</template>
