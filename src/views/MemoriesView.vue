<script setup lang="ts">
import { computed, defineAsyncComponent, onActivated, onDeactivated, ref, watch } from 'vue'
import type { MemoryDraft } from '../ui/memoryComposer.ts'
import type { MemoryPublisher } from '../ui/memoryPublisher.ts'
import type { MemoryPost } from '../../shared/memory-posts.ts'
import { ApiError } from '../api/client.ts'
import { createMapWriter } from '../map/api.ts'
import type { MapData } from '../map/types.ts'
import { mediaError } from '../ui/media.ts'
import { memoryFilterParams, memoryFilterSummary, type MemoryFilterValue, type MemorySourceMarker } from '../ui/memoryLocation.ts'
import { memoryPhotos, type CreationType } from '../ui/memoryFeed.ts'
import type { IconName } from '../ui/icons.ts'
import AppIcon from '../components/AppIcon.vue'
import GlassButton from '../components/GlassButton.vue'
import SourceHeader from '../components/SourceHeader.vue'
import IosBottomSheet from '../components/IosBottomSheet.vue'
import PhotoActionSheet from '../components/PhotoActionSheet.vue'
import PhotoInfoSheet from '../components/PhotoInfoSheet.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import PhotoImage from '../components/PhotoImage.vue'
import MemoryTimeline from '../components/memories/MemoryTimeline.vue'

const MemoryComposer = defineAsyncComponent(() => import('../components/memories/MemoryComposer.vue'))
const MemoryFilters = defineAsyncComponent(() => import('../components/memories/MemoryFilters.vue'))
const PhotoViewer = defineAsyncComponent(() => import('../components/PhotoViewer.vue'))
const props = defineProps<{ publisher: MemoryPublisher; sourcePost?:string; backLabel?:string; publicRead?: boolean; sourceMarker?: MemorySourceMarker | null }>()
const emit = defineEmits<{
  openTrails:[target:{trailId:string}]; back: []; menu: []; expired: []; chromeHidden: [value: boolean]; dismissTray: []
  createOther: [type: Exclude<CreationType, 'memory'>]
}>()
const types: { type: CreationType; title: string; icon: IconName }[] = [
  { type: 'memory', title: '普通回忆', icon: 'album' },
  { type: 'equipment', title: '单件装备', icon: 'backpack' },
  { type: 'rig', title: '装备清单', icon: 'link' }
]
const demo=import.meta.env.MODE==='demo'
if(demo){
  types.splice(1,0,{type:'route',title:'路线',icon:'hike'})
  types.push({type:'outing',title:'出行',icon:'car'})
  types[0].title='回忆'
  types[2].title='装备'
  types[3].title='清单'
}
const home = ref<InstanceType<typeof MemoryTimeline>>(), secondary = ref<InstanceType<typeof MemoryTimeline>>()
const sortLabels = { created: '按创建时间', asc: '最早', desc: '最迟' }
const order = ref<keyof typeof sortLabels>('desc')
const board = ref(false)
const boardDetail = ref(false)
const page = ref<'search' | null>(null)
const modal = ref<'sort' | 'types' | 'composer' | 'filters' | 'photo' | 'menu' | 'info' | 'delete' | null>(null)
const editing = ref<MemoryPost | null>(null)
const resume = ref<MemoryDraft>()
const progress = props.publisher.progress
const failure = computed(() => props.publisher.state.failed[0])
const preview = computed(() => progress.value
  ? props.publisher.state.pending[0]?.photos[0]
  : failure.value?.draft.photos[0])
const focus = ref<MemoryPost | null>(null), photoIndex = ref(0)
const currentPhoto = computed(() => focus.value?.photos[photoIndex.value])
const viewerPhotos = computed(() => focus.value ? memoryPhotos(focus.value) : [])
const busy = ref(false), error = ref(''), total = ref(0)
const write = createMapWriter()
const filters = ref<MemoryFilterValue>({})
const snapshot = ref<MapData | null>(null)
const summary = computed(() => memoryFilterSummary(
  filters.value, props.sourceMarker ? [props.sourceMarker] : snapshot.value?.markers ?? [], props.sourceMarker?.id
))
const conditions = computed(() => {
  if(props.sourcePost)return new URLSearchParams({post_id:props.sourcePost}).toString()
  const params = memoryFilterParams(filters.value, props.sourceMarker?.id)
  params.set('order', order.value)
  if (!props.sourceMarker) params.set('offset_minutes', String(-new Date().getTimezoneOffset()))
  return params.toString()
})
let active = true
function notify() {
  if (!active) return
  emit('chromeHidden', !!props.sourcePost || boardDetail.value || !!page.value || !!modal.value)
}
watch([page, modal, boardDetail], notify, { immediate: true })
onDeactivated(() => { active = false })
onActivated(() => {
  if (active) return
  active = true
  notify()
  // Edits in another cached feed can change the current list or its count.
  void home.value?.reload()
  void secondary.value?.reload()
})

watch(() => props.publisher.state.revision, () => {
  if (!active) return
  void home.value?.reload()
  void secondary.value?.reload()
})

function publish(draft: MemoryDraft) {
  if (props.publicRead || editing.value || modal.value !== 'composer') return
  resume.value = undefined
  modal.value = null
  page.value = null
  emit('dismissTray')
  props.publisher.enqueue(draft)
}
function revise() {
  if (!failure.value || props.publicRead) return
  resume.value = props.publisher.takeFailed(failure.value)
  editing.value = null
  modal.value = 'composer'
}
function closeComposer() {
  modal.value = editing.value || resume.value ? null : 'types'
  resume.value = undefined
}
function choose(type: CreationType) {
  if (type === 'memory') {
    editing.value = null
    modal.value = 'composer'
  } else {
    modal.value = null
    emit('createOther', type)
  }
}
function apply(value: MemoryFilterValue, map?: MapData | null) {
  filters.value = value
  if (map) snapshot.value = map
  modal.value = null
}
function selectPhoto(post: MemoryPost, index: number, action: 'menu' | 'photo') {
  if (busy.value) return
  error.value = ''
  focus.value = post
  photoIndex.value = index
  modal.value = action
}
function fail(e: unknown) {
  if (e instanceof ApiError && e.status === 401) emit('expired')
  else error.value = mediaError(e)
}
async function save(post: MemoryPost, change: { liked: boolean } | { cover_media_id: string } | null) {
  if (busy.value || props.publicRead) return
  busy.value = true
  error.value = ''
  try {
    await write('/records/posts/' + encodeURIComponent(post.id), change ? 'PATCH' : 'DELETE', change ?? undefined)
    if (change) {
      const updated = { ...post, ...change, like_count: 'liked' in change ? Number(change.liked) : post.like_count }
      home.value?.update(updated)
      secondary.value?.update(updated)
    } else {
      if (props.sourcePost) emit('back')
      else await Promise.all([home.value?.reload(), secondary.value?.reload()])
    }
    if (modal.value === 'delete') modal.value = null
  } catch (e) { fail(e) } finally { busy.value = false }
}
function action(id: string) {
  const post = focus.value
  if (!post) return
  if (id === 'info' || id === 'delete') modal.value = id
  else if (id === 'edit') { editing.value = post; modal.value = 'composer' }
  else if (id === 'cover' && currentPhoto.value) {
    modal.value = null
    if (post.cover_media_id !== currentPhoto.value.id) void save(post, { cover_media_id: currentPhoto.value.id })
  }
}
async function saved() {
  const preserve = !!editing.value
  editing.value = null
  modal.value = null
  await Promise.all([home.value?.reload(preserve), secondary.value?.reload()])
}
const feedEvents = {
  trail:(trailId:string)=>emit('openTrails',{trailId}),
  expired: () => emit('expired'),
  like: (post: MemoryPost) => save(post, { liked: !post.liked }),
  view: (post: MemoryPost, index: number) => selectPhoto(post, index, 'photo'),
  actions: (post: MemoryPost, index: number) => selectPhoto(post, index, 'menu')
}
defineExpose({
  toggleSearch: () => { page.value = 'search' },
  create: () => { if (!props.publicRead) modal.value = 'types' },
  board,
  sortLabel: computed(() => sortLabels[order.value]),
  toggleLayout: () => { board.value = !board.value },
  sort: () => { modal.value = 'sort' }
})
</script>

<template>
  <section class="memory-screen">
    <div class="memory-main" v-show="!page" :inert="!!modal">
      <header v-show="!boardDetail" class="memory-toolbar">
        <div class="scopehead">
          <GlassButton v-if="sourcePost" icon="back" :label="backLabel || '返回回忆'" @click="emit('back')" />
          <SourceHeader v-else :back-label="sourceMarker ? '返回地图' : undefined" :total="total"
            :title="summary.title" :subtitle="demo && summary.time==='全部时间'?'本机试用':summary.time" aria-label="筛选回忆"
            @back="emit('back')" @filter="modal = 'filters'" />
        </div>
        <GlassButton v-if="demo&&!sourcePost&&!sourceMarker" style="margin-left:auto" label="新建" icon="plus" @click="modal='types'"/>
        <GlassButton v-if="!sourcePost" label="菜单" icon="ellipsis" @click="emit('menu')" />
      </header>
      <div v-if="!boardDetail && !sourceMarker && !publicRead && (progress || failure)" class="memory-publish ui-glass">
        <PhotoImage v-if="preview" :photo="preview" variant="thumb" />
        <div v-if="progress" role="status">
          <span>正在发布…</span>
          <small v-if="progress.uploaded < progress.photos">上传图片 {{ progress.uploaded + 1 }} / {{ progress.photos }}</small>
          <progress aria-label="发布进度" :value="progress.uploaded || undefined" :max="progress.photos + 1" />
        </div>
        <template v-else-if="failure">
          <div role="alert">发布失败<small>{{ failure.message }}</small></div>
          <button v-if="!failure.draft.pendingKey" type="button" @click="revise">修改</button>
          <button type="button" @click="publisher.retry(failure)">重试</button>
        </template>
      </div>
      <MemoryTimeline ref="home" mode="home" :board="board" :disable-view="!sourceMarker && !sourcePost" :filters="conditions" :public-read="publicRead" :busy="busy"
        v-on="feedEvents" @board-detail="boardDetail = $event" @count="total = $event" @dismiss-tray="emit('dismissTray')" />
    </div>
    <MemoryTimeline v-if="page" ref="secondary" :mode="page" :public-read="publicRead" :busy="busy"
      :inert="!!modal" v-on="feedEvents" @back="page = null" />
    <IosBottomSheet v-if="modal === 'sort'" label="排序" :compact-height="270" @close="modal = null">
      <template #header><h2 class="memory-type-title">排序</h2></template>
      <div class="hig-list memory-sort">
        <button v-for="(label, key) in sortLabels" :key="key" type="button" class="hig-row is-kv"
          :aria-pressed="order === key" @click="order = key; modal = null">
          {{ label }}<AppIcon v-if="order === key" name="check" />
        </button>
      </div>
    </IosBottomSheet>
    <IosBottomSheet v-if="modal === 'types'" label="新建" :compact-height="227" @close="modal = null">
      <template #header><h2 class="memory-type-title">新建</h2></template>
      <div class="picture-choices memory-types">
        <button v-for="item in types" :key="item.type" type="button" @click="choose(item.type)">
          <AppIcon :name="item.icon" />{{ item.title }}
        </button>
      </div>
    </IosBottomSheet>
    <MemoryComposer v-if="modal === 'composer'" :post="editing" :resume="resume" @updated="snapshot = $event"
      @close="closeComposer" @publish="publish" @saved="saved" />
    <MemoryFilters v-if="modal === 'filters'" :value="filters" :snapshot="snapshot" :source-marker="sourceMarker"
      @back="modal = null" @apply="apply" />
    <PhotoViewer v-if="modal === 'photo'" v-model:index="photoIndex" :photos="viewerPhotos" open @close="modal = null" />
    <PhotoActionSheet v-if="modal === 'menu'"
      :actions="publicRead ? [] : [{ id: 'edit', icon: 'edit', label: '编辑' }, { id: 'cover', icon: 'album', label: '设为封面' }]"
      :deletion="publicRead ? undefined : '删除回忆'" @choose="action" @close="modal = null" />
    <PhotoInfoSheet v-if="modal === 'info' && currentPhoto" :photo="currentPhoto" :index="photoIndex" @close="modal = null" />
    <ConfirmDialog v-if="modal === 'delete' && focus" title="删除回忆" message="删除整篇回忆？其他内容使用的照片会保留。"
      :busy="busy" :error="error" @cancel="modal = null; error = ''" @confirm="save(focus, null)" />
    <button v-if="error && !modal" type="button" class="map-toast ui-glass" @click="error = ''">{{ error }}</button>
  </section>
</template>
