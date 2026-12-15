<script setup lang="ts">
import { markerDisplayColor } from '../../../shared/markers.ts'
import { computed, ref, watch } from 'vue'
import type { CatchRecord, CatchRig } from '../../../shared/catches.ts'
import { markerKinds } from '../../../shared/markers.ts'
import { api, ApiError } from '../../api/client.ts'
import { catchMarker, catchTime, photoClock } from '../../ui/catchDetails.ts'
import { mediaError } from '../../ui/media.ts'
import { memoryPhotos } from '../../ui/memoryFeed.ts'
import type { IconName } from '../../ui/icons.ts'
import AppIcon from '../AppIcon.vue'
import ConfirmDialog from '../ConfirmDialog.vue'
import GlassButton from '../GlassButton.vue'
import IosBottomSheet from '../IosBottomSheet.vue'
import PhotoActionSheet from '../PhotoActionSheet.vue'
import PhotoCarousel from '../PhotoCarousel.vue'
import PhotoImage from '../PhotoImage.vue'
import PhotoInfoSheet from '../PhotoInfoSheet.vue'
import PhotoViewer from '../PhotoViewer.vue'
import MarkerHeading from '../map/MarkerHeading.vue'
import AssociatedMap from './AssociatedMap.vue'

const props = defineProps<{ post: CatchRecord; publicRead?: boolean }>()
const emit = defineEmits<{
  back: []
  edit: []
  removed: []
  species: [id: string]
  changed: [id: string]
  openMarker: [target: { markerId: string; groupId: string; page: number }]
  openEquipment: [target: { kind: 'rig' | 'equipment'; id: string }]
}>()
const photos = computed(() => memoryPhotos(props.post))
const index = ref(0)
const photo = computed(() => props.post.photos[index.value])
const clock = computed(() => photoClock(props.post, index.value))
const time = computed(() => catchTime(props.post.occurred_at, props.post.ended_at))
const marker = computed(() => catchMarker(props.post))
const selectedRig = ref<string>()
const rig = computed(() => props.post.rigs.find(item => item.id === selectedRig.value))
const modal = ref<'view' | 'actions' | 'info' | 'delete' | 'marker' | 'rig' | null>(null)
const busy = ref(false)
const error = ref('')
let retry: { key: string; target: string } | undefined

const actions = computed(() => {
  const items: { id: string; icon: IconName; label: string }[] = []
  if (!props.publicRead) {
    items.push({ id: 'edit', icon: 'edit', label: photos.value.length ? '编辑' : '编辑补图' })
    if (photos.value.length) items.push({ id: 'cover', icon: 'album', label: '设为封面' })
  }
  if (props.post.preset_species_id) items.push({ id: 'species', icon: 'book', label: '查看图鉴' })
  return items
})
function rigImage(item: CatchRig) {
  return item.cover_media_id ? { key: item.cover_media_id, media_id: item.cover_media_id } : undefined
}
function close() {
  if (busy.value) return
  error.value = ''
  modal.value = null
}
function back() {
  if (busy.value) return
  if (modal.value) close()
  else emit('back')
}
function choose(id: string) {
  close()
  if (id === 'edit') emit('edit')
  else if (id === 'cover') void update(false)
  else if (id === 'species' && props.post.preset_species_id) emit('species', props.post.preset_species_id)
  else if (id === 'info' || id === 'delete') modal.value = id
}
async function update(remove: boolean) {
  if (busy.value || props.publicRead || (!remove && !photo.value)) return
  const postId = props.post.id
  const cover = photo.value?.id
  const target = remove ? 'delete' : 'cover:' + cover
  const key = retry?.target === target ? retry.key : crypto.randomUUID()
  busy.value = true
  error.value = ''
  try {
    await api.request('/catches/' + encodeURIComponent(postId), {
      requestKey: key, method: remove ? 'DELETE' : 'PATCH',
      body: remove ? undefined : { cover_media_id: cover }
    })
    retry = undefined
    modal.value = null
    if (remove) emit('removed')
    else emit('changed', postId)
  } catch (e) {
    retry = e instanceof ApiError && e.status >= 400 && e.status < 500 ? undefined : { key, target }
    error.value = mediaError(e)
  } finally {
    busy.value = false
  }
}
function enter() {
  close()
  if (selectedRig.value) emit('openEquipment', { kind: 'rig', id: selectedRig.value })
  else if (marker.value) emit('openMarker', { markerId: marker.value.id, groupId: marker.value.group_id, page: 2 })
}
watch(() => props.post.id, () => {
  index.value = 0
  retry = undefined
  close()
})
</script>

<template>
  <section class="catch-detail" aria-label="渔获详情" @keydown.esc.stop="back">
    <header class="memory-heading scopehead" :inert="!!modal">
      <GlassButton icon="back" label="返回" :disabled="busy" @click="back" />
      <div class="summary ui-glass">
        <span><b>渔获详情</b><small>{{ post.owner_name || '佚名' }}</small></span>
      </div>
    </header>
    <div class="ui-scroll memory-scroll" :inert="!!modal">
      <div class="memory-column">
        <div v-if="photos.length || !publicRead" class="catch-reel" :class="{ 'catch-copy': !photos.length }" :inert="busy">
          <PhotoCarousel v-model:index="index" :photos="photos" @view="photos.length ? (modal = 'view') : choose('edit')"
            @actions="!busy && (modal = 'actions')">
            <template #empty>
              <AppIcon name="album" />
              <strong>编辑补图</strong>
              <span class="ui-muted">长按管理这条渔获</span>
            </template>
          </PhotoCarousel>
          <time v-if="clock" class="catch-clock" :datetime="photo.time || undefined">{{ clock }}</time>
        </div>
        <div class="catch-copy">
          <div v-if="marker || post.rigs.length" class="catch-links">
            <button v-if="marker" type="button" @click="selectedRig = undefined; modal = 'marker'">
              <AssociatedMap :markers="[marker]" preview />
              <span><b>{{ marker.name }}</b><AppIcon name="back" class="hig-chevron" /></span>
            </button>
            <button v-for="item in post.rigs" :key="item.id" type="button" @click="selectedRig = item.id; modal = 'rig'">
              <PhotoImage v-if="item.cover_media_id" :photo="rigImage(item)" fit="contain" variant="thumb" />
              <span v-else class="catch-rig-empty"><AppIcon name="tackle" /></span>
              <span><b>{{ item.name }}</b><AppIcon name="back" class="hig-chevron" /></span>
            </button>
          </div>
          <div class="catch-title">
            <h1>{{ post.name }}</h1>
            <p v-if="time.date">{{ time.date }}</p>
            <p v-if="time.time">{{ time.time }}</p>
          </div>
          <p v-if="post.note" class="catch-note">{{ post.note }}</p>
          <div v-if="post.length_cm != null || post.weight_g != null" class="catch-metrics">
            <div v-if="post.length_cm != null"><strong>{{ post.length_cm }}</strong> cm</div>
            <div v-if="post.weight_g != null" class="catch-weight"><strong>{{ post.weight_g }}</strong> g</div>
          </div>
        </div>
      </div>
    </div>
    <PhotoViewer v-if="modal === 'view'" v-model:index="index" :photos="photos" open @close="close" />
    <PhotoActionSheet v-if="modal === 'actions'" :actions="actions" :deletion="publicRead ? undefined : '删除渔获'"
      :without-photo="!photos.length" :label="!photos.length ? '渔获操作' : undefined"
      @close="close" @choose="choose" />
    <PhotoInfoSheet v-if="modal === 'info' && photo" :photo="photo" :index="index" @close="close" />
    <IosBottomSheet v-if="modal === 'marker' || modal === 'rig'" :label="rig?.name || marker?.name" @close="close">
      <template #header>
        <MarkerHeading v-if="rig" class="catch-link-title" :title="rig.name" />
        <MarkerHeading v-else-if="marker" class="catch-link-title" :title="marker.name" :color="markerDisplayColor(marker.color)"
          :subtitle="[post.group_name, markerKinds[marker.kind].label].filter(Boolean).join(' · ')" />
        <GlassButton label="关闭简介" icon="close" @click="close" />
      </template>
      <template v-if="rig">
        <PhotoImage v-if="rig.cover_media_id" class="catch-rig-photo" :photo="rigImage(rig)" fit="contain" :alt="rig.name" />
        <p v-if="rig.notes" class="catch-note">{{ rig.notes }}</p>
      </template>
      <AssociatedMap v-else-if="marker" :markers="[marker]" preview />
      <GlassButton :label="rig ? '查看详情' : '进入地图'" variant="primary" @click="enter" />
    </IosBottomSheet>
    <ConfirmDialog v-if="modal === 'delete'" title="删除渔获" :message="'删除「' + post.name + '」？关联的标点与出钓记录不受影响。'"
      :busy="busy" :error="error" @cancel="close" @confirm="update(true)" />
    <button v-if="error && !modal" type="button" class="map-toast ui-glass" @click="error = ''">{{ error }}</button>
  </section>
</template>
