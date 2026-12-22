<script setup lang="ts">
import { markerDisplayColor } from '../../../shared/markers.ts'
import { vImageSrc } from '../../ui/imageLoad.ts'
import { computed, onMounted, ref, watch } from 'vue'
import { fromDatetimeLocal, toDatetimeLocal } from '../../../shared/time.ts'
import { distanceKm } from '../../../shared/coordinates.ts'
import { matchPresetSpecies, presetSpecies, type PresetSpecies } from '../../../shared/species.ts'
import { rigTypeLabels, type RigItem } from '../../../shared/rigs.ts'
import { isFishingMarkerKind, loadLastCatchContext, rankMarkersForPicker, rankRigsForPicker, saveLastCatchContext } from '../../ui/memory.ts'
import { mediaError, type MediaDraft } from '../../ui/media.ts'
import { createMapWriter, mapReads, mapWrites, uploadPhotos } from '../../map/api.ts'
import type { CatchRecord, CatalogItem, Marker } from '../../map/types.ts'
import { inspectOriginal } from '../../map/exif.ts'
import GlassPanel from '../GlassPanel.vue'
import GlassButton from '../GlassButton.vue'
import GlassSearch from '../GlassSearch.vue'
import AppIcon from '../AppIcon.vue'
import MediaEditor from '../MediaEditor.vue'
import VisualPickerSheet, { type VisualPickerItem } from '../VisualPickerSheet.vue'

const DEFAULT_QUICK_SPECIES = ['翘嘴', '白条', '大口黑鲈', '乌鳢', '鳜鱼', '马口鱼']

const props = defineProps<{
  markerId?: string | null
  record?: CatchRecord
  defaultSpotId?: string
  speciesOnly?: boolean
  markers?: Marker[]
  rigs?: RigItem[]
  frequentSpecies?: string[]
}>()

const emit = defineEmits<{ back: []; saved: [string]; delete: [string] }>()
const old = props.record, write = mapWrites(), catalogWrite = mapWrites(), associateSpecies = createMapWriter()
const lastCtx = old ? {} : loadLastCatchContext()

const name = ref(old?.raw_name ?? old?.name ?? '')
const species = ref(old?.species_id ?? '')
const spot = ref(old ? old.spot_id ?? '' : props.defaultSpotId ?? '')
const chosenMarkerId = ref<string>(old?.marker_id ?? props.markerId ?? lastCtx.markerId ?? '')
const chosenRigId = ref<string>(old?.technique_id ?? lastCtx.rigId ?? '')
const length = ref(old?.length_cm?.toString() ?? '')
const weight = ref(old?.weight_g?.toString() ?? '')
const note = ref(old?.note ?? '')
const occurredAt = ref(toDatetimeLocal(old?.occurred_at ?? old?.created_at))
const autoMatchedHint = ref('')
let timeTouched = !!old?.occurred_at
let markerTouched = !!old?.marker_id || !!props.markerId

const photos = ref<MediaDraft[]>((old?.media_ids ?? []).map(id => ({ key: id, media_id: id })))

const availableMarkers = ref<Marker[]>(props.markers ?? [])
const availableRigs = ref<RigItem[]>(props.rigs ?? [])
const pickerSheet = ref<'marker' | 'rig' | null>(null)
const showAllMarkers = ref(false)

watch(photos, list => {
  if (!timeTouched) {
    const exifTime = list.find(p => p.metadata?.time)?.metadata?.time
    if (exifTime) occurredAt.value = toDatetimeLocal(exifTime)
  }
  // Auto-match nearest marker within 2km from EXIF GPS if user hasn't picked a marker yet
  if (!markerTouched && !chosenMarkerId.value && availableMarkers.value.length) {
    const gpsPhoto = list.find(p => p.metadata?.lat !== undefined && p.metadata?.lon !== undefined)
    if (gpsPhoto?.metadata?.lat !== undefined && gpsPhoto?.metadata?.lon !== undefined) {
      const pt = { lat: gpsPhoto.metadata.lat, lon: gpsPhoto.metadata.lon }
      let best: { m: Marker; km: number } | null = null
      for (const m of availableMarkers.value) {
        const km = distanceKm(pt, m)
        if (km <= 2 && (!best || km < best.km)) best = { m, km }
      }
      if (best) {
        chosenMarkerId.value = best.m.id
        autoMatchedHint.value = `已按照片定位匹配「${best.m.name}」`
      }
    }
  }
}, { deep: true })

const catalog = ref<CatalogItem[]>([])
const busy = ref(false), processing = ref(false), error = ref('')
const query = ref(''), catalogReady = ref(false), pickingSpecies = ref(false)

const quickChips = computed(() => {
  const merged: string[] = []
  for (const s of [...(props.frequentSpecies ?? []), ...DEFAULT_QUICK_SPECIES]) {
    const clean = s.trim()
    if (clean && !merged.includes(clean)) merged.push(clean)
    if (merged.length >= 6) break
  }
  return merged
})

const filteredPresets = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return presetSpecies
  return presetSpecies.filter(p =>
    p.name.toLowerCase().includes(q)
    || p.latin.toLowerCase().includes(q)
    || p.family.toLowerCase().includes(q)
    || p.aliases.some(a => a.toLowerCase().includes(q))
  )
})
const customSpecies = computed(() => {
  const q = query.value.trim().toLowerCase()
  return catalog.value.filter(s => {
    if (matchPresetSpecies(s.name)) return false
    return !q || s.name.toLowerCase().includes(q)
  })
})

const locked = computed(() => busy.value || processing.value || (!!props.speciesOnly && !catalogReady.value))
const canCreateFromName = computed(() => !locked.value && !species.value && !!name.value.trim() && !matchPresetSpecies(name.value) && !catalog.value.some(s => s.name === name.value.trim()))
const canCreateFromQuery = computed(() => !locked.value && !!query.value.trim() && !matchPresetSpecies(query.value) && !catalog.value.some(s => s.name === query.value.trim()))
const linkedSpeciesName = computed(() => catalog.value.find(s => s.id === species.value)?.name ?? '')
const activePreset = computed(() => matchPresetSpecies(linkedSpeciesName.value || name.value))
const showMarkerPicker = computed(() => !props.markerId || !!old)

onMounted(async () => {
  try {
    const tasks: Promise<unknown>[] = [mapReads.species().then(res => { catalog.value = res; catalogReady.value = true })]
    if (!props.markers && showMarkerPicker.value) {
      tasks.push(mapReads.map().then(m => { availableMarkers.value = m.markers }))
    }
    if (!props.rigs) {
      tasks.push(mapReads.rigs().then(list => { availableRigs.value = list }))
    }
    await Promise.all(tasks)
    if (chosenMarkerId.value && availableMarkers.value.length && !availableMarkers.value.some(m => m.id === chosenMarkerId.value)) {
      chosenMarkerId.value = ''
    }
    if (chosenRigId.value && availableRigs.value.length && !availableRigs.value.some(r => r.id === chosenRigId.value)) {
      chosenRigId.value = ''
    }
  } catch (e) {
    error.value = mediaError(e)
  }
})

function onNameInput() {
  if (species.value && name.value.trim() !== linkedSpeciesName.value) species.value = ''
}
const quickPresets = computed(() => {
  const seen = new Set<string>()
  const out: PresetSpecies[] = []
  for (const label of quickChips.value) {
    const p = matchPresetSpecies(label)
    if (p && !seen.has(p.id)) { seen.add(p.id); out.push(p) }
  }
  return out
})
function isPresetSelected(p: PresetSpecies) {
  const cur = linkedSpeciesName.value || (!props.speciesOnly ? name.value : '')
  if (!cur) return false
  return matchPresetSpecies(cur)?.id === p.id
}
function chooseSpecies(item: CatalogItem | null) {
  if (locked.value) return
  if (!item) { species.value = ''; pickingSpecies.value = false; return }
  species.value = item.id; name.value = item.name; pickingSpecies.value = false; query.value = ''
}
async function choosePreset(p: PresetSpecies) {
  if (locked.value) return
  const existing = catalog.value.find(s => s.name === p.name || p.aliases.includes(s.name))
  if (existing) {
    species.value = existing.id
    if (!props.speciesOnly) { name.value = p.name; pickingSpecies.value = false; query.value = '' }
    return
  }
  busy.value = true; error.value = ''
  try {
    const item = await catalogWrite.catalog('species', p.name)
    if (!catalog.value.some(s => s.id === item.id)) catalog.value.push(item)
    species.value = item.id
    if (!props.speciesOnly) { name.value = p.name; pickingSpecies.value = false; query.value = '' }
  } catch (e) { error.value = mediaError(e) } finally { busy.value = false }
}
async function createSpecies(raw: string) {
  const trimmed = raw.trim()
  if (!trimmed || locked.value) return
  busy.value = true; error.value = ''
  try {
    const item = await catalogWrite.catalog('species', trimmed)
    if (!catalog.value.some(s => s.id === item.id)) catalog.value.push(item)
    species.value = item.id; name.value = item.name; pickingSpecies.value = false; query.value = ''
  } catch (e) { error.value = mediaError(e) } finally { busy.value = false }
}
function measurement(v: string | number) {
  if (String(v).trim() === '') return null
  const n = Number(v)
  if (!Number.isFinite(n) || n < 0) throw new Error('体长及重量须为非负数')
  return n
}

const rankedMarkers = computed(() => {
  const pool = showAllMarkers.value ? availableMarkers.value : availableMarkers.value.filter(m => isFishingMarkerKind(m.kind) || m.id === chosenMarkerId.value)
  return rankMarkersForPicker(pool, lastCtx.markerId)
})
const markerPickerItems = computed<VisualPickerItem[]>(() => rankedMarkers.value.map(m => ({
  id: m.id,
  title: m.name,
  subtitle: m.catch_count ? `出过 ${m.catch_count} 尾` : m.visited === false ? '还没去过' : undefined,
  photo: m.thumbnail_media_id ? { key: m.thumbnail_media_id, media_id: m.thumbnail_media_id } : undefined,
  icon: m.kind,
  iconColor: markerDisplayColor(m.color)
})))
const rankedRigs = computed(() => rankRigsForPicker(availableRigs.value, chosenMarkerId.value || null, lastCtx.rigId))
const rigPickerItems = computed<VisualPickerItem[]>(() => rankedRigs.value.map(r => ({
  id: r.id,
  title: r.name,
  subtitle: [(rigTypeLabels as Record<string, string>)[r.rig_type] || '', r.lure, r.weight].filter(Boolean).join(' · ') || undefined,
  badge: r.catch_count ? `${r.catch_count}尾` : undefined,
  icon: 'link',
  iconColor: '#142800'
})))
const chosenMarkerLabel = computed(() => availableMarkers.value.find(m => m.id === chosenMarkerId.value)?.name ?? '暂不关联标点')
const chosenRigLabel = computed(() => availableRigs.value.find(r => r.id === chosenRigId.value)?.name ?? '不选')
const showMoreDetails = ref(Boolean(old?.length_cm != null || old?.weight_g != null || old?.note))
const quickSpeciesCards = computed(() => quickChips.value.map(sp => {
  const preset = matchPresetSpecies(sp)
  return { name: sp, image: preset?.image ?? '' }
}))

function pickQuickSpecies(spName: string) {
  const preset = matchPresetSpecies(spName)
  if (preset) { void choosePreset(preset); return }
  name.value = spName
  onNameInput()
}

async function save() {
  if (locked.value) return
  busy.value = true; error.value = ''
  try {
    if (props.speciesOnly) {
      if (!old) throw new Error('请选择渔获')
      const saved = await associateSpecies<CatchRecord>('/catches/' + encodeURIComponent(old.id), 'PATCH', { species_id: species.value || null })
      emit('saved', saved.id); return
    }
    if (!name.value.trim() && !species.value && !photos.value.length) throw new Error('请填写鱼种名称或添加照片')
    const length_cm = measurement(length.value), weight_g = measurement(weight.value)
    const media_ids = await uploadPhotos(photos.value, next => photos.value = next)
    const targetMarker = chosenMarkerId.value || null
    const body = {
      name: name.value,
      species_id: species.value || null,
      spot_id: targetMarker && spot.value ? spot.value : null,
      length_cm,
      weight_g,
      note: note.value,
      media_ids,
      occurred_at: fromDatetimeLocal(occurredAt.value),
      technique_id: chosenRigId.value || null,
      ...(showMarkerPicker.value ? { marker_id: targetMarker } : {})
    }
    const saved = await write.saveCatch(old ? old.marker_id : targetMarker, old?.id, body)
    if (!old) {
      saveLastCatchContext({
        markerId: targetMarker ?? undefined,
        rigId: chosenRigId.value || undefined,
      })
    }
    emit('saved', saved.id)
  } catch (e) { error.value = mediaError(e) } finally { busy.value = false }
}
</script>

<template>
  <GlassPanel v-if="speciesOnly || pickingSpecies" title="鱼种图鉴" :busy="busy" :done="speciesOnly && catalogReady ? '完成' : undefined" @back="speciesOnly ? emit('back') : (pickingSpecies = false)" @done="save">
    <div class="vpicker-body">
      <GlassSearch v-model="query" placeholder="搜索鱼种、俗称（如青稍、白条）或学名" :disabled="locked" />
      <div class="vdrill-head">
        <button v-if="canCreateFromQuery" type="button" class="ios-bar-action" :disabled="locked" @click="createSpecies(query)">+ 新建「{{ query.trim() }}」</button>
        <span v-else class="ui-muted" style="font-size:12.5px">点图鉴直接选用</span>
        <button v-if="species" type="button" class="ios-bar-action" :disabled="locked" @click="speciesOnly ? (species = '') : chooseSpecies(null)">清除图鉴</button>
      </div>
      <div v-if="filteredPresets.length" class="vtile-grid is-cols-3">
        <button
          v-for="p in filteredPresets"
          :key="p.id"
          type="button"
          class="vtile-card"
          :class="{ 'is-active': isPresetSelected(p) }"
          :disabled="locked"
          @click="choosePreset(p)"
        >
          <span class="vtile-card-media is-plate">
            <img v-image-src="p.image" :alt="p.name" decoding="async" />
          </span>
          <span class="vtile-card-copy">
            <strong>{{ p.name }}</strong>
          </span>
        </button>
      </div>
      <div v-if="customSpecies.length" class="vtile-grid">
        <button
          v-for="item in customSpecies"
          :key="item.id"
          type="button"
          class="vtile-card is-compact"
          :class="{ 'is-active': species === item.id }"
          :disabled="locked"
          @click="speciesOnly ? (species = item.id) : chooseSpecies(item)"
        >
          <span class="vtile-card-copy">
            <strong>{{ item.name }}</strong>
            <small>自定义鱼种</small>
          </span>
        </button>
      </div>
      <p v-if="catalogReady && !filteredPresets.length && !customSpecies.length && !canCreateFromQuery" class="dh-empty-hint">未找到匹配鱼种，可直接新建</p>
      <p v-if="error" class="ui-error" role="alert">{{ error }}</p>
    </div>
  </GlassPanel>

  <GlassPanel v-else :title="record ? '编辑渔获' : '记一尾渔获'" :busy="locked" done="保存" @back="emit('back')" @done="save">
    <div class="vcomposer-hero">
      <!-- 1. 照片先行 -->
      <MediaEditor v-model="photos" mode="map" :inspect-original="inspectOriginal" :disabled="busy" @busy="processing = $event" />

      <!-- 2. 看图直选常用鱼种 + 轻输入框 -->
      <div v-if="quickSpeciesCards.length" class="vspecies-shelf" role="group" aria-label="常中鱼种">
        <button
          v-for="sp in quickSpeciesCards"
          :key="sp.name"
          type="button"
          class="vspecies-card"
          :class="{ 'is-active': name.trim() === sp.name }"
          :disabled="locked"
          @click="pickQuickSpecies(sp.name)"
        >
          <img v-if="sp.image" v-image-src="sp.image" :alt="sp.name" decoding="async" />
          <span v-else class="vtile-card-icon" style="background:#f39a32;width:28px;height:28px"><AppIcon name="fish" /></span>
          <span>{{ sp.name }}</span>
        </button>
      </div>

      <div class="vdrill-head">
        <input v-model="name" class="vcomposer-name-input" :disabled="locked" placeholder="中了什么鱼？（选图或直接输入）" @input="onNameInput" />
        <button v-if="canCreateFromName" type="button" class="ios-bar-action" style="flex:none" @click.prevent="createSpecies(name)">+ 图鉴</button>
        <button type="button" class="ios-bar-action" style="flex:none" :disabled="locked" @click.prevent="pickingSpecies = true">
          {{ activePreset ? '换图鉴' : '鱼种图鉴' }}
        </button>
      </div>

      <!-- 3. 标点 / 钓组（自动带出上次，点卡片看图更换） -->
      <div class="vctx-grid">
        <button v-if="showMarkerPicker" type="button" class="vctx-card" :class="{ 'is-filled': !!chosenMarkerId }" :disabled="locked" @click="pickerSheet = 'marker'">
          <small>在哪钓的</small>
          <strong>{{ chosenMarkerLabel }}</strong>
        </button>
        <button v-if="availableRigs.length" type="button" class="vctx-card" :class="{ 'is-filled': !!chosenRigId }" :disabled="locked" @click="pickerSheet = 'rig'">
          <small>用的钓组</small>
          <strong>{{ chosenRigLabel }}</strong>
        </button>
      </div>
      <p v-if="autoMatchedHint" class="ui-muted compact-hint">{{ autoMatchedHint }}</p>

      <!-- 4. 可选体长/重量/时间/备注：默认收起，不逼用户填表 -->
      <button type="button" class="vcomposer-more-toggle" :aria-expanded="showMoreDetails" @click="showMoreDetails = !showMoreDetails">
        <span>{{ showMoreDetails ? '收起体长、时间与备注' : '+ 补充体长、重量、时间或备注（可选）' }}</span>
        <AppIcon name="back" class="hig-chevron" :class="{ 'is-open': showMoreDetails }" />
      </button>

      <div v-if="showMoreDetails" class="vpicker-body">
        <div class="vcomposer-metrics">
          <label class="vcomposer-metric-box">
            <small>体长 (cm)</small>
            <input v-model="length" type="number" inputmode="decimal" min="0" step="any" placeholder="—" :disabled="locked" />
          </label>
          <label class="vcomposer-metric-box">
            <small>重量 (g)</small>
            <input v-model="weight" type="number" inputmode="decimal" min="0" step="any" placeholder="—" :disabled="locked" />
          </label>
        </div>
        <label class="vcomposer-metric-box">
          <small>中鱼时间</small>
          <input v-model="occurredAt" type="datetime-local" :disabled="locked" @input="timeTouched = true" />
        </label>
        <textarea v-model="note" class="ui-input hig-note-area" rows="2" placeholder="记一句当时的咬口、水层或手感…" :disabled="locked"></textarea>
      </div>

      <p v-if="error" class="ui-error" role="alert">{{ error }}</p>
      <GlassButton v-if="record" label="删除这条渔获" icon="delete" variant="secondary" danger :disabled="locked" @click="emit('delete', record.id)" />
    </div>

    <VisualPickerSheet
      :open="pickerSheet === 'marker'"
      title="在哪钓的"
      placeholder="搜索钓点或水域"
      :items="markerPickerItems"
      :model-value="chosenMarkerId || null"
      :recent-ids="rankedMarkers.slice(0, 4).map(m => m.id)"
      clear-label="不关联"
      @close="pickerSheet = null"
      @select="id => { chosenMarkerId = id ?? ''; markerTouched = true; autoMatchedHint = '' }"
    >
      <template #tools>
        <div class="ios-bar-strip" style="padding:2px 4px">
          <span class="ui-muted" style="font-size:12px">{{ showAllMarkers ? '已显示全部类型标点' : '默认仅列钓点与水域' }}</span>
          <button type="button" class="ios-bar-action" @click="showAllMarkers = !showAllMarkers">{{ showAllMarkers ? '仅看钓点' : '显示全部' }}</button>
        </div>
      </template>
    </VisualPickerSheet>

    <VisualPickerSheet
      :open="pickerSheet === 'rig'"
      title="用的哪个钓组"
      placeholder="搜索钓组或流派"
      :items="rigPickerItems"
      :model-value="chosenRigId || null"
      :recent-ids="rankedRigs.slice(0, 4).map(r => r.id)"
      clear-label="不选"
      @close="pickerSheet = null"
      @select="id => { chosenRigId = id ?? '' }"
    />

  </GlassPanel>
</template>
