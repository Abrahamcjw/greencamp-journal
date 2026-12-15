<script setup lang="ts">
import { markerDisplayColor } from '../../shared/markers.ts'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { parseTimestamp, timeSeed } from '../../shared/time.ts'
import { ApiError } from '../api/client.ts'
import { mapReads, mapWrites, uploadPhotos } from '../map/api.ts'
import type { MapData, Marker, TimelineItem, TimelineResponse } from '../map/types.ts'
import { mediaError, type MediaDraft } from '../ui/media.ts'
import { isFishingMarkerKind, loadLastCatchContext, rankMarkersForPicker, saveLastCatchContext } from '../ui/memory.ts'
import { usePinchGridZoom } from '../ui/pinchZoom.ts'
import { inspectOriginal } from '../map/exif.ts'
import AppIcon from '../components/AppIcon.vue'
import GlassButton from '../components/GlassButton.vue'
import GlassPanel from '../components/GlassPanel.vue'
import GlassSearch from '../components/GlassSearch.vue'
import PageBar, { type PageSize } from '../components/PageBar.vue'
import PhotoImage from '../components/PhotoImage.vue'
import PhotoViewer from '../components/PhotoViewer.vue'
import MediaEditor from '../components/MediaEditor.vue'
import VisualPickerSheet, { type VisualPickerItem } from '../components/VisualPickerSheet.vue'
import CatchEditor from '../components/map/CatchEditor.vue'
import IosBottomSheet from '../components/IosBottomSheet.vue'

const emit = defineEmits<{
  menu: []
  openMarker: [{ markerId: string; groupId: string; page: number }]
  openRigs: []
  openEquipment: [{ kind: 'rig' | 'loadout' | 'equipment'; id: string }]
  chromeHidden: [boolean]
  expired: []
}>()
const props = defineProps<{ publicRead?: boolean }>()

type FilterKind = 'all' | 'record' | 'catch' | 'rig' | 'marker'

interface MemoryCard {
  key: string
  dateKey: string
  occurredAt: string
  title: string
  dateText: string
  excerpt: string
  photos: string[]
  catchSummary: string[]
  rigNames: string[]
  rigs: { id: string; name: string; rig_type: string }[]
  spots: { id: string; name: string; color: string; kind: Marker['kind']; groupId: string }[]
  primaryMarkerId: string | null
  primaryGroupId: string
  items: TimelineItem[]
}

const timeline = ref<TimelineResponse>({ items: [], counts: { all: 0, record: 0, catch: 0, rig: 0, marker: 0 } })
const mapData = ref<MapData>({ groups: [], markers: [], group_location_links: [] })
const filter = ref<FilterKind>('all')
const activeGroupId = ref<string>('all')
const activeSpotId = ref<string>('all')
const selectedDay = ref<string>('') // YYYY-MM-DD or ''
const pageNum = ref(1), pageSize = ref<PageSize>(16)
const noteSpotPickerOpen = ref(false)
const calYear = ref(new Date().getFullYear())
const calMonth = ref(new Date().getMonth()) // 0-11
const query = ref(''), markerQuery = ref('')
const searchOpen = ref(false), calSheetOpen = ref(false), quickSheetOpen = ref(false)
const loading = ref(false), busy = ref(false), mediaBusy = ref(false), error = ref('')
const mode = ref<'list' | 'memory' | 'pick-marker' | 'note-editor' | 'catch-editor'>('list')
const viewTab = ref<'collections' | 'library'>('collections')
const collapsed = ref<Record<string, boolean>>({})
const storyHostRef = ref<HTMLElement | null>(null)
const {
  cols: storyCols,
  gridStyle: storyGridStyle,
  gridClasses: storyGridClasses,
  cycleCols: cycleStoryGridCols,
  onTouchStart: onStoryTouchStart,
  onTouchMove: onStoryTouchMove,
  onTouchEnd: onStoryTouchEnd,
  onTouchCancel: onStoryTouchCancel,
  onWheel: onStoryWheel
} = usePinchGridZoom<1 | 2 | 3>({ levels: [1, 2, 3], initial: 1 })
function cycleStoryCols() { cycleStoryGridCols(storyHostRef.value) }
watch(() => mode.value !== 'list' || calSheetOpen.value || quickSheetOpen.value || noteSpotPickerOpen.value, hidden => emit('chromeHidden', hidden), { immediate: true })
watch([selectedDay, activeGroupId, activeSpotId, filter, query], () => { pageNum.value = 1 })
function toggleSection(k: string) { collapsed.value[k] = !collapsed.value[k] }
const activeMemory = ref<MemoryCard | null>(null)
const viewerOpen = ref(false), viewerIndex = ref(0)
const viewerPhotos = computed<MediaDraft[]>(() => (activeMemory.value?.photos ?? []).map(id => ({ key: id, media_id: id })))
function openViewer(i: number) { viewerIndex.value = i; viewerOpen.value = true }
const addIntent = ref<'record' | 'catch'>('record')
const targetMarker = ref<Marker | null>(null)
const draftNotes = ref('')
const draftPhotos = ref<MediaDraft[]>([])
const write = mapWrites()

const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
function pad2(n: number) { return String(n).padStart(2, '0') }
function dayKeyOf(ts?: string | null): string {
  const d = parseTimestamp(ts)
  return d ? `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}` : ''
}
function memoryDateLabel(ts?: string | null): string {
  const d = parseTimestamp(ts)
  if (!d) return ''
  const now = new Date()
  const dk = dayKeyOf(ts)
  if (dk === todayKey) return `今天 · ${weekdays[d.getDay()]}`
  const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  if (dk === `${yest.getFullYear()}-${pad2(yest.getMonth() + 1)}-${pad2(yest.getDate())}`) return `昨天 · ${weekdays[d.getDay()]}`
  if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日 · ${weekdays[d.getDay()]}`
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`
}
const todayKey = dayKeyOf(new Date().toISOString())

async function reload() {
  loading.value = true; error.value = ''
  try {
    const [res, map] = await Promise.all([mapReads.timeline(), mapReads.map()])
    timeline.value = res
    mapData.value = map
    if (res.items.length) {
      const ym = `${calYear.value}-${pad2(calMonth.value + 1)}`
      const hasCurrentMonth = res.items.some(i => dayKeyOf(i.occurred_at).startsWith(ym))
      if (!hasCurrentMonth) {
        const latest = parseTimestamp(res.items[0].occurred_at)
        if (latest) {
          calYear.value = latest.getFullYear()
          calMonth.value = latest.getMonth()
        }
      }
    }
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) emit('expired')
    error.value = mediaError(e)
  } finally {
    loading.value = false
  }
}
onMounted(reload)

// Calendar activity index: YYYY-MM-DD -> Set of types
const dayDots = computed(() => {
  const map = new Map<string, Set<TimelineItem['type']>>()
  for (const item of timeline.value.items) {
    if (activeGroupId.value !== 'all' && item.group_id !== activeGroupId.value) continue
    const dk = dayKeyOf(item.occurred_at)
    if (!dk) continue
    let s = map.get(dk)
    if (!s) { s = new Set(); map.set(dk, s) }
    s.add(item.type)
  }
  return map
})

const calendarCells = computed(() => {
  const firstDay = new Date(calYear.value, calMonth.value, 1).getDay()
  const daysInMonth = new Date(calYear.value, calMonth.value + 1, 0).getDate()
  const cells: { key: string; day: number | null; dots: TimelineItem['type'][] }[] = []
  for (let i = 0; i < firstDay; i++) cells.push({ key: `pad-${i}`, day: null, dots: [] })
  for (let d = 1; d <= daysInMonth; d++) {
    const dk = `${calYear.value}-${pad2(calMonth.value + 1)}-${pad2(d)}`
    const types = dayDots.value.get(dk)
    const ordered: TimelineItem['type'][] = []
    if (types?.has('catch')) ordered.push('catch')
    if (types?.has('record')) ordered.push('record')
    if (types?.has('rig')) ordered.push('rig')
    if (types?.has('marker')) ordered.push('marker')
    cells.push({ key: dk, day: d, dots: ordered })
  }
  return cells
})

const monthSummary = computed(() => {
  const prefix = `${calYear.value}-${pad2(calMonth.value + 1)}`
  const activeDays = new Set<string>()
  let catches = 0, records = 0
  for (const item of timeline.value.items) {
    const dk = dayKeyOf(item.occurred_at)
    if (!dk.startsWith(prefix)) continue
    activeDays.add(dk)
    if (item.type === 'catch') catches++
    else if (item.type === 'record') records++
  }
  return { days: activeDays.size, catches, records }
})

function shiftMonth(delta: number) {
  let m = calMonth.value + delta
  let y = calYear.value
  if (m < 0) { m = 11; y-- }
  else if (m > 11) { m = 0; y++ }
  calYear.value = y
  calMonth.value = m
}
function toggleDay(dk: string) {
  selectedDay.value = selectedDay.value === dk ? '' : dk
  calSheetOpen.value = false
  viewTab.value = 'library'
}
function toggleSearch() {
  searchOpen.value = !searchOpen.value
  if (!searchOpen.value) query.value = ''
  else void nextTick(() => document.querySelector<HTMLInputElement>('.records-inline-search input')?.focus())
}
function onFabAction() {
  if (props.publicRead) return
  quickSheetOpen.value = true
}
function quickStartCatch() {
  quickSheetOpen.value = false
  targetMarker.value = null
  mode.value = 'catch-editor'
}
function quickStartNote() {
  quickSheetOpen.value = false
  startDirectNote()
}
function startDirectNote() {
  const ranked = rankMarkersForPicker(mapData.value.markers, loadLastCatchContext().markerId)
  targetMarker.value = ranked[0] ?? null
  draftNotes.value = ''
  draftPhotos.value = []
  mode.value = 'note-editor'
  if (targetMarker.value) {
    void mapReads.record(targetMarker.value.id).then(rec => { draftNotes.value = rec.notes || '' }).catch(() => {})
  }
}
function openFilter() { calSheetOpen.value = true }
function quickOpenCombos() {
  quickSheetOpen.value = false
  emit('openRigs')
}
const hasActiveFilter = computed(() => !!(selectedDay.value || activeGroupId.value !== 'all' || activeSpotId.value !== 'all' || filter.value !== 'all' || query.value.trim()))
defineExpose({ onFabAction, toggleSearch, openFilter, startNote: startDirectNote, startCatch: quickStartCatch, reload })

const filtered = computed(() => {
  const q = query.value.trim().toLowerCase()
  return timeline.value.items.filter(item => {
    if (filter.value !== 'all' && item.type !== filter.value) return false
    if (activeGroupId.value !== 'all' && item.group_id !== activeGroupId.value) return false
    if (activeSpotId.value !== 'all' && item.marker_id !== activeSpotId.value) return false
    if (selectedDay.value && dayKeyOf(item.occurred_at) !== selectedDay.value) return false
    if (!q) return true
    return item.title.toLowerCase().includes(q)
      || item.subtitle.toLowerCase().includes(q)
      || (item.marker_name || '').toLowerCase().includes(q)
      || (item.group_name || '').toLowerCase().includes(q)
  })
})

// Aggregate daily memories (Apple Journal style): group by day + group (or day for ungrouped)
const memories = computed<MemoryCard[]>(() => {
  const buckets = new Map<string, TimelineItem[]>()
  for (const item of filtered.value) {
    const dk = dayKeyOf(item.occurred_at) || 'earlier'
    const gk = item.group_name ? `${dk}::${item.group_id}` : `${dk}::solo`
    const arr = buckets.get(gk)
    if (arr) arr.push(item)
    else buckets.set(gk, [item])
  }

  const cards: MemoryCard[] = []
  for (const [key, list] of buckets.entries()) {
    const photoSet = new Set<string>()
    const catchCounts = new Map<string, number>()
    const rigMap = new Map<string, { id: string; name: string; rig_type: string }>()
    const spotMap = new Map<string, { id: string; name: string; color: string; kind: Marker['kind']; groupId: string }>()
    const notes: string[] = []
    let groupName = ''
    let primaryMarkerId: string | null = null
    let primaryGroupId = list[0]?.group_id ?? ''

    // Prefer catches & records photos first so hero photos are real fishing photos
    for (const item of list) {
      if (item.type === 'catch' || item.type === 'record') {
        for (const mid of item.media_ids) photoSet.add(mid)
      }
      if (!groupName && item.group_name) groupName = item.group_name
      if (item.marker_id && item.marker_name && !spotMap.has(item.marker_id)) {
        spotMap.set(item.marker_id, {
          id: item.marker_id,
          name: item.marker_name,
          color: markerDisplayColor(item.marker_color || '#155D43'),
          kind: item.marker_kind || 'pin',
          groupId: item.group_id
        })
      }
      if (!primaryMarkerId && item.marker_id) primaryMarkerId = item.marker_id
      if (item.type === 'catch') {
        const sp = item.title || '渔获'
        catchCounts.set(sp, (catchCounts.get(sp) ?? 0) + 1)
      } else if (item.type === 'rig') {
        rigMap.set(item.rig_id || item.title, { id: item.rig_id || '', name: item.title, rig_type: '' })
      } else if (item.type === 'record' && item.subtitle && !/^\d+\s*张现场照片$/.test(item.subtitle)) {
        if (!notes.includes(item.subtitle)) notes.push(item.subtitle)
      }
      for (const r of item.rigs ?? []) {
        if (!rigMap.has(r.id)) rigMap.set(r.id, r)
      }
    }
    // Fallback to marker thumbnails if no catch/record photos
    if (!photoSet.size) {
      for (const item of list) {
        for (const mid of item.media_ids) photoSet.add(mid)
      }
    }

    const spots = [...spotMap.values()]
    const title = groupName
      || (spots.length === 1 ? spots[0].name : spots.length > 1 ? `${spots[0].name} 等 ${spots.length} 处` : list[0]?.title || '出钓回忆')
    const catchSummary = [...catchCounts.entries()].map(([name, n]) => (n > 1 ? `${name} ×${n}` : name))
    const latestTs = list[0]?.occurred_at ?? ''
    const seedLabel = timeSeed(latestTs)?.label || memoryDateLabel(latestTs)
    const rigs = [...rigMap.values()]

    cards.push({
      key,
      dateKey: dayKeyOf(latestTs),
      occurredAt: latestTs,
      title,
      dateText: seedLabel,
      excerpt: notes.join('\n'),
      photos: [...photoSet],
      catchSummary,
      rigNames: rigs.map(r => r.name),
      rigs,
      spots,
      primaryMarkerId,
      primaryGroupId,
      items: list
    })
  }

  return cards.sort((a, b) => (b.occurredAt || '').localeCompare(a.occurredAt || ''))
})

const photoMemories = computed(() => memories.value.filter(c => c.photos.length > 0))
const noteMemories = computed(() => memories.value.filter(c => c.photos.length === 0))

const speciesCollections = computed(() => {
  const map = new Map<string, { name: string; count: number; photo: string | null }>()
  for (const item of timeline.value.items) {
    if (item.type !== 'catch') continue
    const name = (item.title || '未命名渔获').trim()
    const existing = map.get(name)
    if (existing) {
      existing.count++
      if (!existing.photo && item.media_ids[0]) existing.photo = item.media_ids[0]
    } else {
      map.set(name, { name, count: 1, photo: item.media_ids[0] ?? null })
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count)
})

const groupCollections = computed(() => {
  return mapData.value.groups.map(g => {
    const coverItem = timeline.value.items.find(i => i.group_id === g.id && i.media_ids.length > 0)
    return {
      id: g.id,
      name: g.name,
      count: g.marker_count,
      photo: coverItem?.media_ids[0] ?? null
    }
  })
})

function openSpeciesCollection(name: string) {
  query.value = name
  filter.value = 'catch'
  viewTab.value = 'library'
}
function openGroupCollection(groupId: string) {
  activeGroupId.value = groupId
  viewTab.value = 'library'
}

const placeAlbums = computed(() => {
  return rankMarkersForPicker(mapData.value.markers.filter(m => isFishingMarkerKind(m.kind) && m.visited !== false))
    .slice(0, 10)
    .map(m => ({
      id: m.id,
      name: m.name,
      photo: m.thumbnail_media_id ?? null,
      subtitle: [m.visit_count ? `去过 ${m.visit_count} 次` : '', m.catch_count ? `${m.catch_count} 尾` : ''].filter(Boolean).join(' · ') || '去过'
    }))
})
function openPlaceAlbum(spotId: string) {
  activeSpotId.value = spotId
  viewTab.value = 'library'
}
const noteSpotPickerItems = computed<VisualPickerItem[]>(() => rankMarkersForPicker(mapData.value.markers).map(m => ({
  id: m.id,
  title: m.name,
  subtitle: m.catch_count ? `出过 ${m.catch_count} 尾` : m.visited === false ? '还没去过' : undefined,
  photo: m.thumbnail_media_id ? { key: m.thumbnail_media_id, media_id: m.thumbnail_media_id } : undefined,
  icon: m.kind,
  iconColor: markerDisplayColor(m.color)
})))
const pagedMemories = computed(() => memories.value.slice((pageNum.value - 1) * pageSize.value, pageNum.value * pageSize.value))
const pagedPhotoMemories = computed(() => pagedMemories.value.filter(c => c.photos.length > 0))
const pagedNoteMemories = computed(() => pagedMemories.value.filter(c => c.photos.length === 0))

const scopeSubtitle = computed(() => {
  const parts: string[] = []
  if (selectedDay.value) parts.push(selectedDay.value.slice(5))
  if (activeGroupId.value !== 'all') {
    const g = mapData.value.groups.find(x => x.id === activeGroupId.value)
    if (g) parts.push(g.name)
  }
  if (filter.value !== 'all') parts.push(typeLabel(filter.value))
  return parts.length ? parts.join(' · ') : '日历与全部回忆'
})

const pickableMarkers = computed(() => {
  const q = markerQuery.value.trim().toLowerCase()
  return mapData.value.markers.filter(m => !q || m.name.toLowerCase().includes(q))
})

const filterTabs: { id: FilterKind; label: string }[] = [
  { id: 'all', label: '回忆' },
  { id: 'record', label: '随笔' },
  { id: 'catch', label: '渔获' },
  { id: 'rig', label: '钓组' },
  { id: 'marker', label: '标点' }
]

function typeLabel(t: FilterKind) {
  return filterTabs.find(x => x.id === t)?.label ?? '回忆'
}

function openMemory(card: MemoryCard) {
  activeMemory.value = card
  mode.value = 'memory'
}

function openItem(item: TimelineItem) {
  if (item.type === 'rig' && !item.marker_id) { emit('openRigs'); return }
  if (!item.marker_id) return
  const page = item.type === 'catch' ? 2 : item.type === 'record' ? 1 : item.type === 'rig' ? 4 : 0
  emit('openMarker', { markerId: item.marker_id, groupId: item.group_id, page })
}

function startAdd(intent: 'record' | 'catch') {
  addIntent.value = intent
  markerQuery.value = ''
  targetMarker.value = null
  draftNotes.value = ''
  draftPhotos.value = []
  mode.value = 'pick-marker'
}

async function chooseMarker(m: Marker) {
  targetMarker.value = m
  if (addIntent.value === 'catch') {
    mode.value = 'catch-editor'
    return
  }
  draftNotes.value = ''
  draftPhotos.value = []
  mode.value = 'note-editor'
  try {
    const rec = await mapReads.record(m.id)
    draftNotes.value = rec.notes || ''
  } catch {}
}

async function saveRecord() {
  if (!targetMarker.value || busy.value || mediaBusy.value) return
  busy.value = true; error.value = ''
  try {
    const mid = targetMarker.value.id
    if (draftPhotos.value.length) {
      const ids = await uploadPhotos(draftPhotos.value, next => { draftPhotos.value = next })
      if (ids.length) await write.addPhotos(mid, ids)
    }
    await write.notes(mid, draftNotes.value)
    saveLastCatchContext({ markerId: mid })
    mode.value = 'list'
    targetMarker.value = null
    await reload()
  } catch (e) {
    error.value = mediaError(e)
  } finally {
    busy.value = false
  }
}

async function onCatchSaved() {
  mode.value = 'list'
  targetMarker.value = null
  await reload()
}
</script>

<template>
  <section class="mod-shell" :aria-busy="loading || busy">
    <div v-if="mode === 'list'" class="mod-main is-immersive">
      <header class="ui-header is-floating is-centered-seg">
        <div class="header-side">
          <button type="button" class="ui-circle ui-glass cal-trigger-btn" :class="{ 'has-dot': hasActiveFilter }" aria-label="日历与筛选" @click="calSheetOpen = true">
            <AppIcon name="album" />
          </button>
        </div>
        <div class="top-seg ui-glass" role="tablist" aria-label="回忆视图">
          <button type="button" role="tab" class="top-seg-btn" :class="{ 'is-active': viewTab === 'collections' }" :aria-selected="viewTab === 'collections'" @click="viewTab = 'collections'; selectedDay = ''; activeGroupId = 'all'; activeSpotId = 'all'; filter = 'all'; query = ''">
            精选集
          </button>
          <button type="button" role="tab" class="top-seg-btn" :class="{ 'is-active': viewTab === 'library' }" :aria-selected="viewTab === 'library'" @click="viewTab = 'library'">
            回忆
          </button>
        </div>
        <div class="header-side is-end">
          <GlassButton label="菜单" icon="ellipsis" @click="emit('menu')" />
        </div>
      </header>

      <div class="ui-scroll mod-scroll is-tabbed-scroll">
        <p v-if="error" class="ui-error" role="alert">{{ error }}</p>

        <div v-if="searchOpen" class="records-inline-search">
          <GlassSearch v-model="query" placeholder="搜索回忆、鱼种、标点或随笔" />
        </div>

        <div v-if="hasActiveFilter || viewTab === 'library'" class="ios-bar-strip">
          <span v-if="hasActiveFilter" class="eq-glance-stat">
            已筛选：{{ [selectedDay ? selectedDay.slice(5) : '', activeSpotId !== 'all' ? (mapData.markers.find(m => m.id === activeSpotId)?.name || '钓点') : '', filter !== 'all' ? typeLabel(filter) : '', activeGroupId !== 'all' ? (mapData.groups.find(g => g.id === activeGroupId)?.name || '分组') : '', query.trim() ? `“${query.trim()}”` : ''].filter(Boolean).join(' · ') }}
          </span>
          <span v-else class="eq-glance-stat">共 {{ memories.length }} 篇回忆</span>
          <div class="eq-glance-controls">
            <button v-if="hasActiveFilter" type="button" class="ios-bar-action" @click="selectedDay = ''; activeGroupId = 'all'; activeSpotId = 'all'; filter = 'all'; query = ''">清除</button>
            <button v-if="memories.length" type="button" class="ios-bar-action" @click="cycleStoryCols">{{ storyCols }}列视图</button>
          </div>
        </div>

        <!-- 非线性回忆精选集：以「去过的地方」和「出钓故事」为主角，首屏有界不爆炸 -->
        <template v-if="viewTab === 'collections' && !hasActiveFilter">
          <section v-if="photoMemories.length" class="col-section">
            <header class="col-head">
              <button type="button" class="col-head-title" @click="viewTab = 'library'">
                <h2>出钓故事</h2>
                <AppIcon name="back" class="col-head-chev" />
              </button>
              <button type="button" class="col-collapse-btn" :class="{ 'is-collapsed': collapsed.memories }" aria-label="展开或收起" @click="toggleSection('memories')">
                <AppIcon name="back" />
              </button>
            </header>
            <div v-if="!collapsed.memories" class="col-rail is-large">
              <article v-for="card in photoMemories.slice(0, 12)" :key="card.key" class="col-card is-memory" @click="openMemory(card)">
                <PhotoImage :photo="{ key: card.photos[0], media_id: card.photos[0] }" fit="cover" variant="thumb" />
                <span v-if="card.photos.length > 1" class="story-count">{{ card.photos.length }} 张</span>
                <div class="col-scrim">
                  <strong>{{ card.title }}</strong>
                  <small>{{ card.dateText }}</small>
                </div>
              </article>
            </div>
          </section>

          <section v-if="placeAlbums.length" class="col-section">
            <header class="col-head">
              <button type="button" class="col-head-title" @click="viewTab = 'library'">
                <h2>去过的地方</h2>
                <AppIcon name="back" class="col-head-chev" />
              </button>
              <button type="button" class="col-collapse-btn" :class="{ 'is-collapsed': collapsed.places }" aria-label="展开或收起" @click="toggleSection('places')">
                <AppIcon name="back" />
              </button>
            </header>
            <div v-if="!collapsed.places" class="col-rail is-compact">
              <button v-for="p in placeAlbums" :key="p.id" type="button" class="col-card is-tile" @click="openPlaceAlbum(p.id)">
                <PhotoImage v-if="p.photo" :photo="{ key: p.photo, media_id: p.photo }" fit="cover" variant="thumb" />
                <span v-else class="col-tile-placeholder"><AppIcon name="fish" /></span>
                <div class="col-scrim is-compact">
                  <strong>{{ p.name }}</strong>
                  <small>{{ p.subtitle }}</small>
                </div>
              </button>
            </div>
          </section>

          <section v-if="speciesCollections.length" class="col-section">
            <header class="col-head">
              <button type="button" class="col-head-title" @click="filter = 'catch'; viewTab = 'library'">
                <h2>渔获精选</h2>
                <AppIcon name="back" class="col-head-chev" />
              </button>
              <button type="button" class="col-collapse-btn" :class="{ 'is-collapsed': collapsed.species }" aria-label="展开或收起" @click="toggleSection('species')">
                <AppIcon name="back" />
              </button>
            </header>
            <div v-if="!collapsed.species" class="col-rail is-compact">
              <button v-for="sp in speciesCollections" :key="sp.name" type="button" class="col-card is-tile" @click="openSpeciesCollection(sp.name)">
                <PhotoImage v-if="sp.photo" :photo="{ key: sp.photo, media_id: sp.photo }" fit="cover" variant="thumb" />
                <span v-else class="col-tile-placeholder"><AppIcon name="fish" /></span>
                <div class="col-scrim is-compact">
                  <strong>{{ sp.name }}</strong>
                  <small>{{ sp.count }} 尾</small>
                </div>
              </button>
            </div>
          </section>

          <section v-if="groupCollections.length" class="col-section">
            <header class="col-head">
              <button type="button" class="col-head-title" @click="calSheetOpen = true">
                <h2>分组相册</h2>
                <AppIcon name="back" class="col-head-chev" />
              </button>
              <button type="button" class="col-collapse-btn" :class="{ 'is-collapsed': collapsed.groups }" aria-label="展开或收起" @click="toggleSection('groups')">
                <AppIcon name="back" />
              </button>
            </header>
            <div v-if="!collapsed.groups" class="col-rail is-compact">
              <button v-for="g in groupCollections" :key="g.id" type="button" class="col-card is-tile" @click="openGroupCollection(g.id)">
                <PhotoImage v-if="g.photo" :photo="{ key: g.photo, media_id: g.photo }" fit="cover" variant="thumb" />
                <span v-else class="col-tile-placeholder"><AppIcon name="album" /></span>
                <div class="col-scrim is-compact">
                  <strong>{{ g.name }}</strong>
                  <small>{{ g.count }} 处</small>
                </div>
              </button>
            </div>
          </section>

          <section v-if="noteMemories.length" class="col-section">
            <header class="col-head">
              <button type="button" class="col-head-title" @click="viewTab = 'library'">
                <h2>手记与足迹</h2>
                <AppIcon name="back" class="col-head-chev" />
              </button>
              <button type="button" class="col-collapse-btn" :class="{ 'is-collapsed': collapsed.notes }" aria-label="展开或收起" @click="toggleSection('notes')">
                <AppIcon name="back" />
              </button>
            </header>
            <div v-if="!collapsed.notes" class="col-rail is-notes">
              <article v-for="card in noteMemories" :key="card.key" class="col-note-tile" @click="openMemory(card)">
                <span class="story-book-date">{{ card.dateText }}</span>
                <strong>{{ card.title }}</strong>
                <p v-if="card.excerpt">{{ card.excerpt }}</p>
              </article>
            </div>
          </section>

          <p v-if="!photoMemories.length && !noteMemories.length && !speciesCollections.length" class="ui-muted eq-empty">{{ loading ? '正在整理精选集…' : '还没有出钓回忆，点右下角 + 记一笔' }}</p>
        </template>

        <!-- 非线性完整回忆画册（不拉月份分割线，卡片角落轻留时间种子 + 16/32/48 分页） -->
        <div
          v-else-if="memories.length"
          ref="storyHostRef"
          class="pinch-zoom-stage"
          :class="storyGridClasses"
          :style="storyGridStyle"
          @touchstart="onStoryTouchStart"
          @touchmove="onStoryTouchMove"
          @touchend="onStoryTouchEnd"
          @touchcancel="onStoryTouchCancel"
          @wheel="onStoryWheel"
        >
          <section v-if="pagedPhotoMemories.length" class="editorial-block">
            <div class="story-grid" :class="'cols-' + storyCols">
              <article v-for="card in pagedPhotoMemories" :key="card.key" class="story-card has-photo" @click="openMemory(card)">
                <div class="story-hero">
                  <PhotoImage :photo="{ key: card.photos[0], media_id: card.photos[0] }" fit="cover" variant="thumb" />
                  <span v-if="card.photos.length > 1 && storyCols <= 2" class="story-count">{{ card.photos.length }} 张</span>
                  <div class="story-scrim">
                    <span v-if="storyCols <= 2" class="story-kicker">{{ card.dateText }}</span>
                    <h4 class="story-title">{{ card.title }}</h4>
                    <p v-if="storyCols === 1 && (card.catchSummary.length || card.excerpt || card.rigNames.length)" class="story-sub">
                      {{ [...card.catchSummary, ...card.rigNames, card.excerpt].filter(Boolean).join(' · ') }}
                    </p>
                  </div>
                </div>
              </article>
            </div>
          </section>

          <section v-if="pagedNoteMemories.length" class="editorial-block">
            <h2 class="editorial-kicker">手记与足迹</h2>
            <div class="story-grid" :class="'cols-' + storyCols">
              <article v-for="card in pagedNoteMemories" :key="card.key" class="story-card is-book" @click="openMemory(card)">
                <div class="story-book-page">
                  <div class="story-book-top">
                    <span class="story-book-date">{{ card.dateText }}</span>
                    <span v-if="card.spots.length && storyCols <= 2" class="mem-spot-dots">
                      <i v-for="s in card.spots.slice(0, 4)" :key="s.id" class="mod-spot-dot" :style="{ background: markerDisplayColor(s.color) }"></i>
                    </span>
                  </div>
                  <h4 class="story-book-title">{{ card.title }}</h4>
                  <p v-if="card.excerpt && storyCols <= 2" class="story-book-quote">{{ card.excerpt }}</p>
                  <p v-else-if="storyCols <= 2 && (card.catchSummary.length || card.rigNames.length || card.spots.length > 1)" class="story-book-meta">
                    {{ [...card.catchSummary, ...card.rigNames, card.spots.length > 1 ? `途经 ${card.spots.length} 处标点` : ''].filter(Boolean).join(' · ') }}
                  </p>
                </div>
              </article>
            </div>
          </section>
          <PageBar :total="memories.length" :page="pageNum" :page-size="pageSize" @update:page="pageNum = $event" @update:page-size="pageSize = $event" />
        </div>
        <p v-else class="ui-muted eq-empty">{{ loading ? '正在翻阅回忆…' : selectedDay ? '这一天还没有留下回忆' : '还没有出钓回忆，去地图打个点或点右下角 + 记一笔吧' }}</p>
      </div>

      <!-- 可上拉全屏、下滑关闭的日历与筛选浮窗 -->
      <IosBottomSheet :open="calSheetOpen" label="日历与筛选" :half-ratio="0.72" @close="calSheetOpen = false">
        <template #header>
          <h2>{{ calYear }}年{{ calMonth + 1 }}月</h2>
          <div class="ui-row">
            <button type="button" class="ios-cal-today" @click="calYear = new Date().getFullYear(); calMonth = new Date().getMonth(); selectedDay = ''">今天</button>
            <button type="button" class="cal-nav-btn" aria-label="上个月" @click="shiftMonth(-1)"><AppIcon name="back" /></button>
            <button type="button" class="cal-nav-btn is-next" aria-label="下个月" @click="shiftMonth(1)"><AppIcon name="back" /></button>
            <GlassButton label="完成" icon="close" @click="calSheetOpen = false" />
          </div>
        </template>

        <section class="ios-cal" aria-label="钓鱼日历">
          <div class="ios-cal-weekdays" aria-hidden="true">
            <span>日</span><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span>
          </div>
          <div class="ios-cal-grid">
            <template v-for="cell in calendarCells" :key="cell.key">
              <span v-if="cell.day === null" class="ios-cal-cell is-pad"></span>
              <button
                v-else
                type="button"
                class="ios-cal-cell"
                :class="{ 'is-today': cell.key === todayKey, 'is-selected': cell.key === selectedDay }"
                @click="toggleDay(cell.key)"
              >
                <span class="ios-cal-num">{{ cell.day }}</span>
                <span v-if="cell.dots.length" class="cal-dots">
                  <i v-for="t in cell.dots.slice(0, 3)" :key="t" class="cal-dot" :class="'is-' + t"></i>
                </span>
              </button>
            </template>
          </div>
          <p class="ios-cal-summary">本月活跃 {{ monthSummary.days }} 天 · 渔获 {{ monthSummary.catches }} 尾 · 随笔 {{ monthSummary.records }}</p>
        </section>

        <div class="vpicker-body">
          <div class="vtile-grid">
            <button
              v-for="tab in filterTabs"
              :key="tab.id"
              type="button"
              class="vtile-card is-compact"
              :class="{ 'is-active': filter === tab.id }"
              @click="filter = tab.id; viewTab = 'library'; calSheetOpen = false"
            >
              <span class="vtile-card-badge">{{ timeline.counts[tab.id] }}</span>
              <span class="vtile-card-copy">
                <strong>{{ tab.label }}</strong>
                <small>{{ filter === tab.id ? '当前显示' : '点击筛选' }}</small>
              </span>
            </button>
          </div>

          <div v-if="mapData.groups.length" class="vtile-grid">
            <button
              type="button"
              class="vtile-card is-compact"
              :class="{ 'is-active': activeGroupId === 'all' }"
              @click="activeGroupId = 'all'; viewTab = 'library'; calSheetOpen = false"
            >
              <span class="vtile-card-copy"><strong>全部分组</strong><small>不限水域</small></span>
            </button>
            <button
              v-for="g in mapData.groups"
              :key="g.id"
              type="button"
              class="vtile-card is-compact"
              :class="{ 'is-active': activeGroupId === g.id }"
              @click="activeGroupId = g.id; viewTab = 'library'; calSheetOpen = false"
            >
              <span class="vtile-card-badge">{{ g.marker_count }} 处</span>
              <span class="vtile-card-copy"><strong>{{ g.name }}</strong><small>点击查看</small></span>
            </button>
          </div>

          <button v-if="hasActiveFilter" type="button" class="ios-sheet-cta" @click="selectedDay = ''; activeGroupId = 'all'; activeSpotId = 'all'; filter = 'all'; query = ''; calSheetOpen = false">重置全部筛选</button>
        </div>
      </IosBottomSheet>

      <!-- iOS 原生底部快捷动作表（替代全屏「记一笔」跳板页） -->
      <Transition name="gm-fade">
        <div v-if="quickSheetOpen" class="ios-as-backdrop" role="dialog" aria-modal="true" aria-label="记一笔" @click.self="quickSheetOpen = false">
          <div class="ios-as-wrap">
            <div class="ios-as-group">
              <button type="button" class="ios-as-btn" @click="quickStartCatch">
                <AppIcon name="fish" />
                <span>记一尾渔获（无需先选标点）</span>
              </button>
              <button type="button" class="ios-as-btn" @click="quickStartNote">
                <AppIcon name="album" />
                <span>写标点随笔 / 传现场照片</span>
              </button>
              <button type="button" class="ios-as-btn" @click="quickOpenCombos">
                <AppIcon name="link" />
                <span>配置组合（钓组 / 竿轮配 / 套装）</span>
              </button>
            </div>
            <button type="button" class="ios-as-cancel" @click="quickSheetOpen = false">取消</button>
          </div>
        </div>
      </Transition>
    </div>

    <!-- 回忆详情页：Apple Journal / Books 沉浸式章节排版 -->
    <GlassPanel v-else-if="mode === 'memory' && activeMemory" :title="activeMemory.dateText" @back="mode = 'list'">
      <div class="journal-chapter">
        <div v-if="activeMemory.photos.length" class="journal-photos" :class="activeMemory.photos.length === 1 ? 'is-single' : ''">
          <button v-for="(pid, idx) in activeMemory.photos" :key="pid" type="button" class="journal-photo-item" @click="openViewer(idx)">
            <PhotoImage :photo="{ key: pid, media_id: pid }" variant="thumb" fit="cover" />
          </button>
        </div>

        <header class="journal-head">
          <h1 class="journal-title">{{ activeMemory.title }}</h1>
          <p v-if="activeMemory.excerpt" class="journal-prose">{{ activeMemory.excerpt }}</p>
        </header>

        <section v-if="activeMemory.items.some(i => i.type === 'catch')" class="journal-section">
          <h3 class="vfilter-title">当天渔获</h3>
          <div class="journal-catch-strip">
            <article v-for="c in activeMemory.items.filter(i => i.type === 'catch')" :key="c.id" class="journal-catch-card" @click="openItem(c)">
              <PhotoImage v-if="c.media_ids[0]" :photo="{ key: c.media_ids[0], media_id: c.media_ids[0] }" fit="cover" variant="thumb" />
              <span v-else class="photo-tile-empty"><AppIcon name="fish" /></span>
              <div class="photo-tile-scrim">
                <strong>{{ c.title }}</strong>
                <small v-if="c.subtitle">{{ c.subtitle }}</small>
              </div>
            </article>
          </div>
        </section>

        <section v-if="activeMemory.rigs.length" class="journal-section">
          <h3 class="vfilter-title">使用钓组</h3>
          <div class="spot-pin-grid">
            <button v-for="r in activeMemory.rigs" :key="r.id || r.name" type="button" class="spot-pin-card" @click="r.id ? emit('openEquipment', { kind: 'rig', id: r.id }) : emit('openRigs')">
              <span class="map-pin-preview" style="background:#155D43"><AppIcon name="link" /></span>
              <span>{{ r.name }}</span>
            </button>
          </div>
        </section>

        <section v-if="activeMemory.spots.length" class="journal-section">
          <h3 class="vfilter-title">去过的地方</h3>
          <div class="spot-pin-grid">
            <button v-for="s in activeMemory.spots" :key="s.id" type="button" class="spot-pin-card" @click="emit('openMarker', { markerId: s.id, groupId: s.groupId, page: 0 })">
              <span class="map-pin-preview" :style="{ background: markerDisplayColor(s.color) }"><AppIcon :name="s.kind" /></span>
              <span>{{ s.name }}</span>
            </button>
          </div>
        </section>
      </div>
      <PhotoViewer :open="viewerOpen" :photos="viewerPhotos" :index="viewerIndex" @update:index="viewerIndex = $event" @close="viewerOpen = false" />
    </GlassPanel>

    <GlassPanel v-else-if="mode === 'pick-marker'" title="选择随笔标点" @back="mode = 'list'">
      <div class="compact-editor-stack">
        <GlassSearch v-model="markerQuery" placeholder="搜索已标记的钓点" />
        <div v-if="pickableMarkers.length" class="hig-list">
          <button v-for="m in pickableMarkers" :key="m.id" type="button" class="hig-row is-kv is-clickable" @click="chooseMarker(m)">
            <span class="gm-setting-lead">
              <span class="map-pin-preview" :style="{ background: markerDisplayColor(m.color) }"><AppIcon :name="m.kind" /></span>
              <strong>{{ m.name }}</strong>
            </span>
            <AppIcon name="back" class="hig-chevron" />
          </button>
        </div>
        <p v-else class="ui-muted eq-empty">暂无可选标点，请先在地图创建标点</p>
      </div>
    </GlassPanel>

    <GlassPanel v-else-if="mode === 'note-editor'" :title="targetMarker ? targetMarker.name : '写随笔'" :busy="busy || mediaBusy" :done="targetMarker ? '保存' : undefined" @back="mode = 'list'; targetMarker = null" @done="saveRecord">
      <div class="vcomposer-hero">
        <MediaEditor v-model="draftPhotos" mode="map" :inspect-original="inspectOriginal" :disabled="busy" @busy="mediaBusy = $event" />
        <button type="button" class="vctx-card" :class="{ 'is-filled': !!targetMarker }" :disabled="busy" @click="noteSpotPickerOpen = true">
          <small>回忆地点</small>
          <strong>{{ targetMarker?.name || '点此选择标点' }}</strong>
        </button>
        <textarea v-model="draftNotes" class="ui-input hig-note-area" rows="4" placeholder="记一句今天的水情、天气或手感…" :disabled="busy"></textarea>
        <p v-if="error" class="ui-error" role="alert">{{ error }}</p>
      </div>
      <VisualPickerSheet
        :open="noteSpotPickerOpen"
        title="选择随笔地点"
        placeholder="搜索标点"
        :items="noteSpotPickerItems"
        :model-value="targetMarker?.id ?? null"
        @close="noteSpotPickerOpen = false"
        @select="id => { const hit = mapData.markers.find(m => m.id === id) ?? null; if (hit) void chooseMarker(hit) }"
      />
    </GlassPanel>

    <!-- 1 步直达无标点渔获编辑器 -->
    <CatchEditor
      v-else-if="mode === 'catch-editor'"
      :marker-id="targetMarker?.id ?? null"
      :markers="mapData.markers"
      @back="mode = 'list'; targetMarker = null"
      @saved="onCatchSaved"
    />
  </section>
</template>
