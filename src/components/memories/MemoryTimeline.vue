<script setup lang="ts">
import { computed, nextTick, onActivated, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { MemoryPost, MemoryPostPage } from '../../../shared/memory-posts.ts'
import { api, ApiError } from '../../api/client.ts'
import { memoryBoard, memoryPageQuery, photoHeightRatio, type FeedMode } from '../../ui/memoryFeed.ts'
import { mediaError } from '../../ui/media.ts'
import MemoryCard from './MemoryCard.vue'
import GlassButton from '../GlassButton.vue'
import GlassSearch from '../GlassSearch.vue'
import PhotoImage from '../PhotoImage.vue'
import AppIcon from '../AppIcon.vue'

const props = defineProps<{ mode: FeedMode; board?: boolean; disableView?: boolean; filters?: string; publicRead?: boolean; busy: boolean }>()
const emit = defineEmits<{
  count: [total: number]; boardDetail: [open: boolean]; expired: []; back: []; dismissTray: []
  trail:[id:string]; actions: [post: MemoryPost, index: number]; view: [post: MemoryPost, index: number]; like: [post: MemoryPost]
}>()
const loading = ref(false), error = ref(''), more = ref(false), query = ref(''), detail = ref(false)
const rows = ref<MemoryPost[]>([])
const grid = computed(() => (props.mode === 'search' || props.board) && !detail.value)
const measured = ref<Record<string, number>>({})
const layout = computed(() => memoryBoard(rows.value, measured.value))
function measure(event: Event, photo: MemoryPost['photos'][number]) {
  const img = event.target
  if (!photoHeightRatio(photo) && img instanceof HTMLImageElement && img.naturalWidth) {
    measured.value[photo.id] = img.naturalHeight / img.naturalWidth
  }
}
watch(detail, open => { if (props.board) emit('boardDetail', open) })
const scroller = ref<HTMLElement>(), results = ref<HTMLElement>(), search = ref<HTMLElement>()
const title = computed(() => props.mode === 'place' ? '拍摄位置' : detail.value ? '回忆' : '搜索回忆')
const empty = computed(() => {
  if (props.mode === 'place') return '这里暂无回忆'
  if (props.filters?.includes('scope=fuzzy')) return '没有符合筛选条件的模糊记忆'
  if (props.filters?.includes('scope=regular')) return '没有符合筛选条件的普通回忆'
  if (props.mode === 'search') return query.value ? '没有匹配的回忆' : '暂无回忆'
  if (props.filters?.includes('marker_id=') || /(?:from|to)=/.test(props.filters ?? '')) return '没有符合筛选条件的回忆'
  return '还没有回忆'
})
let offset = 0, readingPosition = 0, gridPosition = 0, request: AbortController | undefined, debounce: ReturnType<typeof setTimeout>
function fail(e: unknown) {
  if (e instanceof ApiError && e.status === 401) emit('expired')
  else error.value = mediaError(e)
}
async function load(reset = false, preserve = false) {
  if (!reset && (loading.value || !more.value)) return
  request?.abort()
  const controller = new AbortController()
  request = controller
  loading.value = true
  error.value = ''
  const previousLength = rows.value.length
  if (reset && !preserve) {
    rows.value = []
    offset = 0
    readingPosition = gridPosition = 0
    more.value = false
    if (results.value) results.value.scrollTop = 0
    if (scroller.value) scroller.value.scrollTop = 0
  }
  try {
    let start = reset ? 0 : offset
    const fresh: MemoryPost[] = []
    let page: MemoryPostPage
    do {
      const path = memoryPageQuery(props.mode, props.filters ?? '', query.value, start)
      page = await api.request<MemoryPostPage>(path, { signal: controller.signal })
      if (controller.signal.aborted) return
      if (props.mode === 'place') {
        const query = new URLSearchParams(props.filters)
        const lat = Number(query.get('photo_lat')), lon = Number(query.get('photo_lon'))
        for (const post of page.items) {
          const photos = post.photos.filter(photo => !photo.marker_id && photo.lat === lat && photo.lon === lon)
          if (photos.length) fresh.push({...post,photos})
        }
      } else fresh.push(...page.items)
      start = page.next_offset
    } while (preserve && page.has_more && start < previousLength && page.items.length)
    rows.value = reset ? fresh : [...rows.value, ...fresh.filter(p => !rows.value.some(row => row.id === p.id))]
    offset = start
    more.value = page.has_more
    emit('count', page.total)
    if (!rows.value.length) detail.value = false
  } catch (e) {
    if (!controller.signal.aborted) fail(e)
  } finally {
    if (!controller.signal.aborted) loading.value = false
  }
}
function dismissTray(e: TouchEvent) {
  if (!(e.target instanceof Element && e.target.closest('.picture-window'))) emit('dismissTray')
}
function onScroll(e: Event) {
  const el = e.currentTarget as HTMLElement
  if (!el.clientHeight) return
  if (el === scroller.value) readingPosition = el.scrollTop
  if (el === results.value) gridPosition = el.scrollTop
  if (el.scrollTop + el.clientHeight > el.scrollHeight - 460 && !error.value) void load()
}
async function select(id: string) {
  gridPosition = results.value?.scrollTop ?? 0
  detail.value = true
  await nextTick()
  const target = scroller.value?.querySelector<HTMLElement>('[data-id="' + CSS.escape(id) + '"]')
  if (target && scroller.value) scroller.value.scrollTop = target.offsetTop
}
async function back() {
  if (!detail.value) return emit('back')
  detail.value = false
  await nextTick()
  if (results.value) results.value.scrollTop = gridPosition
}
function update(post: MemoryPost) {
  const index = rows.value.findIndex(item => item.id === post.id)
  if (index >= 0) rows.value[index] = post
}
watch(() => props.filters, () => load(true))
watch(() => props.board, () => {
  if (results.value) results.value.scrollTop = gridPosition
  if (scroller.value) scroller.value.scrollTop = readingPosition
}, { flush: 'post' })
watch(query, () => {
  request?.abort()
  clearTimeout(debounce)
  loading.value = true
  rows.value = []
  error.value = ''
  debounce = setTimeout(() => load(true), 180)
})
onMounted(() => {
  void load(true)
  search.value?.querySelector('input')?.focus({ preventScroll: true })
})
// A cached screen loses its scroll offset when detached from the visible document.
onActivated(() => {
  if (scroller.value) scroller.value.scrollTop = readingPosition
  if (results.value && grid.value) results.value.scrollTop = gridPosition
})
onBeforeUnmount(() => { request?.abort(); clearTimeout(debounce) })
defineExpose({ reload: (preserve = true) => load(true, preserve), update })
</script>
<template>
  <section class="memory-stream">
    <header v-if="mode === 'search' && grid" ref="search" class="memory-heading searchtop" :aria-label="title">
      <GlassButton label="返回" icon="back" @click="emit('back')" />
      <GlassSearch v-model="query" placeholder="搜索标点、回忆正文或分组" />
    </header>
    <header v-else-if="mode !== 'home' || detail" class="memory-heading">
      <GlassButton label="返回" icon="back" @click="back" />
      <h1>{{ title }}</h1>
    </header>
    <div v-if="mode === 'search' || board" v-show="grid" ref="results" class="ui-scroll memory-grid-scroll"
      :class="{ 'memory-scroll is-home': board }" @scroll.passive="onScroll"
      @touchmove.passive="board && dismissTray($event)" @wheel.passive="board && emit('dismissTray')">
      <div v-if="board" class="memory-board">
        <div class="memory-board-tiles" :style="{ paddingBottom: layout.height }">
          <button v-for="{ post, photo, style } in layout.tiles" :key="post.id" type="button" class="photo-tile"
            :style="style" :data-id="post.id" :aria-label="[photo.marker_name, post.date, post.body].filter(Boolean).join(' ') || '查看回忆'"
            @load.capture="measure($event, photo)" @click="select(post.id)">
            <PhotoImage :photo="{ key: photo.id, media_id: photo.id }" variant="thumb" fit="contain" />
          </button>
        </div>
      </div>
      <div v-else class="photo-gallery">
        <button v-for="post in rows" :key="post.id" type="button" class="photo-tile"
          :aria-label="[post.photos.find(photo => photo.id === post.cover_media_id)?.marker_name, post.date, post.body].filter(Boolean).join(' ')" @click="select(post.id)">
          <PhotoImage :photo="{ key: post.cover_media_id, media_id: post.cover_media_id }" variant="thumb" />
        </button>
      </div>
      <button v-if="more && !error && !loading" type="button" class="memory-more" @click="load()">加载更多</button>
    </div>
    <div v-if="!grid" ref="scroller" class="ui-scroll memory-scroll" :class="{ 'is-home': mode === 'home' && !detail, 'is-result': detail }"
      @scroll.passive="onScroll" @touchmove.passive="dismissTray" @wheel.passive="emit('dismissTray')">
      <div class="memory-column">
        <MemoryCard v-for="post in rows" :key="post.id" :post="post" :disable-view="disableView" :public-read="publicRead" :busy="busy"
          @trail="emit('trail',$event)" @view="emit('view', post, $event)" @actions="emit('actions', post, $event)" @like="emit('like', post)" />
        <button v-if="more && !error && !loading" type="button" class="memory-more" @click="load()">加载更多</button>
      </div>
    </div>
    <div v-if="!rows.length && !loading && !error" class="memory-empty">
      <AppIcon :name="mode === 'search' ? 'search' : 'album'" />
      <strong>{{ empty }}</strong>
      <span v-if="mode === 'home' && !publicRead && empty === '还没有回忆'">再次轻点底部「回忆」，选择「新建」</span>
    </div>
    <p v-if="loading" class="memory-progress ui-muted" role="status">正在读取回忆…</p>
    <div v-if="error" class="memory-progress ui-error" role="alert">
      {{ error }} <button type="button" @click="load(true, true)">重试</button>
    </div>
  </section>
</template>
