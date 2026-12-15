<script setup lang="ts">
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, ref, watch } from 'vue'
import { catchPageSize, type SpeciesMapScope, type CatchRecord } from '../../shared/catches.ts'
import { presetSpecies } from '../../shared/species.ts'
import { ApiError } from '../api/client.ts'
import { pageCount, pageScroll } from '../ui/navigation.ts'
import { allCatchRecords, usageScope, type DetailTarget, type UsageSource } from '../equipment/detail.ts'
import { equipmentReads } from '../equipment/api.ts'
import { mapReads } from '../map/api.ts'
import { catchParams, catchSearchLocation, choiceLabel, type Choice, type Filters } from '../ui/catchFilters.ts'
import { catchCover as photoOf, catchTime } from '../ui/catchDetails.ts'
import AppIcon from '../components/AppIcon.vue'
import SourceHeader from '../components/SourceHeader.vue'
import GlassButton from '../components/GlassButton.vue'
import PhotoImage from '../components/PhotoImage.vue'
import SearchOverlay from '../components/SearchOverlay.vue'
import SlidingTabs from '../components/SlidingTabs.vue'
import CatchCard from '../components/catches/CatchCard.vue'
import CatchComposer from '../components/catches/CatchComposer.vue'
import CatchDetail from '../components/catches/CatchDetail.vue'
import CatchFilters from '../components/catches/CatchFilters.vue'
import SpeciesDetail from '../components/catches/SpeciesDetail.vue'
import SpeciesView from './SpeciesView.vue'

type Tab = 'catches' | 'species'
type Detail = { type: 'post'; post: CatchRecord } | { type: 'species'; id: string }
const props = defineProps<{
  initialTab?: Tab
  pageTrayOpen?: boolean
  publicRead?: boolean
  backLabel?: string
  source?: UsageSource
}>()
const emit = defineEmits<{
  navBack: []; menu: []; expired: []; cancelCreate: []
  chromeHidden: [hidden: boolean]; tray: [open: boolean]; subTabChange: [tab: Tab]
  paging: [state: { page: number; total: number }]
  openMarker: [target: { markerId: string; groupId: string; page: number }]
  openSpeciesMap: [target: SpeciesMapScope]
  openEquipment: [target: DetailTarget]
}>()
const tabs = [{id: 'catches', label: '渔获'}, {id: 'species', label: '图鉴'}] as const
const subTab = ref<Tab>(props.source ? 'catches' : props.initialTab ?? 'catches')
const speciesRef = ref<InstanceType<typeof SpeciesView>>()
const scroll = ref<HTMLElement>()
const query = ref(''), searchOpen = ref(false), filterOpen = ref(false), atlasOverlay = ref(false)
const filters = ref<Filters>({})
const owners = ref<Choice[]>([])
const ownerLabel = computed(() => presetSpecies.find(item => item.id === props.source?.speciesId)?.name ?? choiceLabel(filters.value.owner_id, owners.value, '角色'))
const filtered = ref<CatchRecord[]>([])
const page = ref(1), total = ref(0), displayedPage = ref(1)
const pages = computed(() => pageCount(total.value, catchPageSize))
const error = ref(''), loading = ref(false), version = ref(0)
const details = ref<Detail[]>([])
const composer = ref<{ post?: CatchRecord }>()
const hidden = computed(() => !!composer.value || !!details.value.length || searchOpen.value || filterOpen.value || atlasOverlay.value)
const collected = ref(0)
const catchesBySpecies = ref(new Map<string, CatchRecord[]>())
const atlasReady = ref(false)
const atlasBusy = ref(false), atlasError = ref('')
const needAtlas = computed(() => subTab.value === 'species' || details.value.some(item => item.type === 'species'))
let active = true
function notify() {
  if (!active) return
  emit('subTabChange', subTab.value)
  emit('chromeHidden', hidden.value)
  emit('paging', {page: page.value, total: total.value})
}
watch([subTab, hidden, page, total], notify, {immediate: true})
watch(subTab, () => emit('tray', false))
function failed(e: unknown) {
  if (e instanceof ApiError && e.status === 401) emit('expired')
  return e instanceof Error ? e.message : '读取渔获失败'
}
async function readOwners() {
  try { owners.value = [...await equipmentReads().owners(), {id: 'unassigned', name: '佚名'}] }
  catch (e) { error.value = failed(e) }
}
void readOwners()
onActivated(() => {
  if (active) return
  active = true
  notify()
  const detail = details.value.at(-1)
  if (detail?.type === 'post') void saved(detail.post.id)
  else reload()
})
onDeactivated(() => { active = false })
onBeforeUnmount(() => { active = false })

let initialCatch = props.source?.catchId
function closeDetail() {
  if (props.source?.catchId && details.value.length === 1) emit('navBack')
  else details.value.pop()
}
const pageScrolls = pageScroll(scroll, () => props.pageTrayOpen, open => emit('tray', open))
function toTop() { pageScrolls.toTop() }
function onScroll() {
  if (!active || hidden.value || subTab.value !== 'catches') return
  pageScrolls.track()
}
watch([query, filters], () => { page.value = 1; toTop() })
watch([page, query, filters, version], (_, __, cleanup) => {
  const controller = new AbortController()
  loading.value = true
  error.value = ''
  const target = page.value
  const timer = setTimeout(async () => {
    try {
      const params = catchParams(filters.value, query.value, props.source?.markerId, target, catchPageSize, props.source)
      const result = await mapReads.catches(params, controller.signal)
      if (controller.signal.aborted) return
      total.value = result.total
      if (target > pages.value) { page.value = pages.value; return }
      filtered.value = result.items
      if (initialCatch) {
        const post = result.items.find(item => item.id === initialCatch)
        if (post) openDetail(post)
        initialCatch = undefined
      }
      if (displayedPage.value !== target) {
        displayedPage.value = target
        await nextTick()
        toTop()
      }
    } catch (e) {
      if (!controller.signal.aborted) { error.value = failed(e); page.value = displayedPage.value }
    } finally {
      if (!controller.signal.aborted) loading.value = false
    }
  }, searchOpen.value ? 150 : 0)
  cleanup(() => { clearTimeout(timer); controller.abort() })
}, {immediate: true})

// A collection covers the full history, independent of the current filters and page.
watch([needAtlas, version], async ([needed], _, cleanup) => {
  if (!needed) return
  const controller = new AbortController()
  cleanup(() => controller.abort())
  atlasBusy.value = true
  atlasError.value = ''
  const bySpecies = new Map<string, CatchRecord[]>()
  try {
    const params = catchParams({}, '', undefined, 1, 200)
    const records = await allCatchRecords(params,controller.signal)
    if (controller.signal.aborted) return
    for (const post of records) {
      const id = post.preset_species_id
      if (!id) continue
      if (!bySpecies.has(id)) bySpecies.set(id, [])
      bySpecies.get(id)!.push(post)
    }
    catchesBySpecies.value = bySpecies
    atlasReady.value = true
  } catch (e) {
    if (!controller.signal.aborted) atlasError.value = failed(e)
  } finally {
    if (!controller.signal.aborted) atlasBusy.value = false
  }
}, {immediate: true})

function metricsOf(c: CatchRecord) {
  const parts: string[] = []
  if (c.length_cm !== null) parts.push(`${c.length_cm}cm`)
  if (c.weight_g !== null) parts.push(`${c.weight_g >= 1000 ? (c.weight_g / 1000).toFixed(2) + 'kg' : c.weight_g + 'g'}`)
  return parts.join(' · ')
}
function show(detail: Detail) {
  const at = details.value.findIndex(item => detail.type === 'post'
    ? item.type === 'post' && item.post.id === detail.post.id
    : item.type === 'species' && item.id === detail.id)
  if (at < 0) details.value.push(detail)
  else details.value.splice(at + 1)
}
function openDetail(post: CatchRecord) { show({type: 'post', post}) }
function openRecord(id: string) {
  const current = details.value.at(-1)
  if (current?.type !== 'species') return
  const post = catchesBySpecies.value.get(current.id)?.find(item => item.id === id)
  if (post) openDetail(post)
}
function openSpecies(id: string) { show({type: 'species', id}) }
function openMap({speciesId, markerId}: {speciesId: string; markerId?: string}) {
  const scope = usageScope(catchesBySpecies.value.get(speciesId) ?? [])
  const species = presetSpecies.find(item => item.id === speciesId)
  if (scope.ids.length && species) emit('openSpeciesMap', {speciesId, markerId, name: species.name, ...scope})
}
function reload() { version.value++; void readOwners() }
async function saved(id: string) {
  const creating = composer.value && !composer.value.post
  composer.value = undefined
  if (creating) { page.value = 1; toTop() }
  reload()
  const detail = details.value.find(item => item.type === 'post' && item.post.id === id)
  if (detail?.type === 'post') {
    try { detail.post = await mapReads.catchPost(id) }
    catch (e) { error.value = failed(e); details.value = [] }
  }
}
function closeComposer() {
  const creating = !composer.value?.post
  composer.value = undefined
  if (creating) emit('cancelCreate')
}
function toggleSearch() {
  if (subTab.value === 'species') speciesRef.value?.toggleSearch()
  else searchOpen.value = !searchOpen.value
}
function openFilter() {
  if (subTab.value === 'species') speciesRef.value?.openFilter()
  else filterOpen.value = true
}
defineExpose({
  toggleSearch, reload,
  setSubTab(tab: Tab) { subTab.value = tab },
  setPage(value: number) { if (value >= 1 && value <= pages.value) page.value = value },
  onFabAction() {
    if (props.publicRead) return
    details.value = []
    composer.value = {}
  }
})
</script>

<template>
  <section class="mod-shell catch-shell">
    <div v-show="!composer && !details.length" class="mod-main is-immersive" :inert="searchOpen || filterOpen">
      <header v-show="!atlasOverlay" class="ui-header is-floating catch-head">
        <div class="scopehead header-side">
          <SourceHeader :back-label="backLabel" :aria-label="subTab === 'species' ? '筛选图鉴' : '筛选渔获'"
            :disabled="subTab === 'species' && !atlasReady"
            :total="subTab === 'species' ? (atlasReady ? collected : '—') : total"
            :title="subTab === 'species' ? '已解锁' : source?.name ?? '渔获'"
            :subtitle="subTab === 'species' ? '共 ' + presetSpecies.length + ' 种' : source?.sourceName || ownerLabel"
            @back="emit('navBack')" @filter="openFilter" />
        </div>
        <SlidingTabs v-if="!source" v-model="subTab" :options="tabs" label="渔获与图鉴" glass-motion />
        <GlassButton label="菜单" icon="ellipsis" @click="emit('menu')" />
      </header>
      <div v-show="subTab === 'catches'" ref="scroll" class="ui-scroll mod-scroll is-tabbed-scroll page-list"
        :style="pageScrolls.style" @scroll.passive="onScroll">
        <p v-if="error" class="ui-error" role="alert">{{ error }} <button type="button" @click="reload">重试</button></p>
        <p v-else-if="!loading && !filtered.length" class="ui-muted">暂无匹配的渔获</p>
        <Transition name="catch-page">
          <div :key="displayedPage" class="photo-gallery cols-2" :aria-busy="loading">
            <CatchCard v-for="post in filtered" :key="post.id" :post="post" @open="openDetail(post)" />
          </div>
        </Transition>
      </div>
      <div v-if="subTab === 'species' && atlasError" class="ui-scroll is-tabbed-scroll ui-error" role="alert">
        {{ atlasError }} <button type="button" @click="reload">重试</button>
      </div>
      <SpeciesView v-show="subTab === 'species' && !atlasError" ref="speciesRef" :catches-by-species="catchesBySpecies" :loading="!atlasReady"
        @open="openSpecies" @count="collected = $event" @overlay="atlasOverlay = $event" />
    </div>
    <CatchFilters v-if="filterOpen" :value="filters" :query="query" :owners="owners" :marker-id="source?.markerId" :source="source" :species-id="source?.speciesId"
      @apply="filters = $event; filterOpen = false" @back="filterOpen = false" />
    <SearchOverlay
      v-model="query"
      :open="searchOpen"
      storage-key="greencamp-journal.catches.recent-searches"
      placeholder="搜索鱼种、标点、钓组、搭配或备注"
      empty-hint="输入鱼种名、标点、钓组或备注即可检索渔获"
      close-label="返回渔获"
      aria-label="搜索渔获"
      @close="searchOpen = false"
      @confirm="searchOpen = false"
    >
      <template #default="{ remember, confirm }">
        <div class="hig-group-block">
          <div class="hig-filter-head">
            <span class="hig-caption">匹配渔获（{{ total }}）</span>
            <button v-if="filtered.length" type="button" class="hig-text-btn" @click="confirm">在列表中查看</button>
          </div>
          <p v-if="loading" class="ui-muted">搜索中…</p>
          <p v-else-if="error" class="ui-error" role="alert">{{ error }}</p>
          <div v-else-if="filtered.length" class="hig-list">
            <button
              v-for="c in filtered"
              :key="c.id"
              type="button"
              class="search-row"
              @click="remember(query); searchOpen = false; openDetail(c)"
            >
              <span v-if="photoOf(c)" class="search-badge is-photo">
                <PhotoImage :photo="photoOf(c)" fit="cover" variant="thumb" />
              </span>
              <span v-else class="search-badge is-group"><AppIcon name="fish" /></span>
              <span class="search-copy">
                <strong>{{ c.name || '未命名渔获' }}</strong>
                <small>{{ [metricsOf(c), catchSearchLocation(c), catchTime(c.occurred_at, c.ended_at).date].filter(Boolean).join(' · ') }}</small>
              </span>
              <AppIcon name="back" class="hig-chevron" />
            </button>
          </div>
          <p v-else class="ui-muted">未找到匹配的渔获记录</p>
        </div>
      </template>
    </SearchOverlay>
    <template v-for="(item, index) in details" :key="index">
      <CatchDetail v-if="item.type === 'post'" v-show="!composer && index === details.length - 1"
        :post="item.post" :public-read="publicRead" @back="closeDetail" @edit="composer = {post: item.post}"
        @removed="closeDetail(); reload()" @species="openSpecies" @changed="saved"
        @open-marker="emit('openMarker', $event)" @open-equipment="emit('openEquipment', $event)" />
      <SpeciesDetail v-else-if="!atlasError && (!atlasBusy || catchesBySpecies.has(item.id))"
        v-show="!composer && index === details.length - 1" :species-id="item.id" :records="catchesBySpecies.get(item.id) ?? []"
        @back="details.pop()" @open="openRecord" @open-species-map="openMap" />
      <section v-else-if="index === details.length - 1" class="ui-scroll is-tabbed-scroll">
        <GlassButton label="返回" icon="back" @click="details.pop()" /> {{ atlasError || '正在读取图鉴…' }}
        <button v-if="atlasError" type="button" @click="reload">重试</button>
      </section>
    </template>
    <CatchComposer v-if="composer" :post="composer.post" @owner-created="owners.unshift($event)" @close="closeComposer" @saved="saved" />
  </section>
</template>
