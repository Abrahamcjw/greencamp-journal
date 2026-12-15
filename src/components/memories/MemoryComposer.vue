<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import type { MemoryPost } from '../../../shared/memory-posts.ts'
import type { MapData, Marker } from '../../map/types.ts'
import { mapReads } from '../../map/api.ts'
import { mediaError, type MediaDraft } from '../../ui/media.ts'
import { appendPhotos, editMemory, photoPlaces, refreshDate, publishMemory, type DraftPhoto, type MemoryDraft } from '../../ui/memoryComposer.ts'
import { photoLocations } from '../../ui/memoryLocation.ts'
import CreationDate from '../CreationDate.vue'
import GlassButton from '../GlassButton.vue'
import ConfirmDialog from '../ConfirmDialog.vue'
import CreationEditor from '../CreationEditor.vue'
import CreationPhotoPicker from '../CreationPhotoPicker.vue'
import MemoryLocationPicker from './MemoryLocationPicker.vue'
import MemoryPlaces from './MemoryPlaces.vue'

const props = defineProps<{ post: MemoryPost | null; resume?: MemoryDraft }>()
const emit = defineEmits<{ close: []; saved: []; publish: [draft: MemoryDraft]; updated: [map: MapData] }>()
const draft = ref<MemoryDraft>(props.post ? editMemory(props.post) : props.resume ??
  {key: crypto.randomUUID(), photos: [], date: null, body: ''})
const stage = ref<'pick' | 'edit' | 'places'>(props.post || props.resume ? 'edit' : 'pick')
const supplement = ref(false)
const confirm = ref(false)
const snapshot = shallowRef<MapData | null>(null)
const busy = ref(false), error = ref(''), scroll = ref(0)
const locked = computed(() => busy.value || !!draft.value.pendingKey)
const title = props.post ? '编辑回忆' : '新建回忆'
const initialEdit = JSON.stringify(draft.value)
const places = computed(() => photoPlaces(draft.value.photos).filter(item => item.key !== 'unset'))
const summary = computed(() => {
  const names = places.value.map(place => place.name)
  if (!names.length) return '未设置'
  const label = [...new Set(names)].slice(0,2).join('、')
  return names.length > 2 ? label + '等 ' + names.length + ' 个地点' :
    names.length === 2 && names[0] === names[1] ? label + ' · 2 处' : label
})

// Keep changes local until the user confirms the entire location page.
const pendingPhotos = ref<DraftPhoto[]>([])
const selected = ref<DraftPhoto[]>([])
const selectedMarker = computed(() => {
  const first = selected.value[0]?.marker?.id
  return first && selected.value.every(p => p.marker?.id === first) ? first : null
})
function updateMap(map: MapData) {
  error.value = ''
  snapshot.value = map
  emit('updated',map)
}
async function loadMap() {
  if (snapshot.value) return
  try { updateMap(await mapReads.map()) }
  catch { error.value = '未能读取标点，已保留照片的拍摄位置。进入地点页可重试。' }
}
async function openPlaces() {
  if (locked.value || !draft.value.photos.length) return
  error.value = ''
  pendingPhotos.value = draft.value.photos.map(photo => ({...photo}))
  stage.value = 'places'
  await loadMap()
}
function assign(marker: Marker | null) {
  for (const photo of selected.value) photo.marker = marker ? {id:marker.id,name:marker.name} : null
  selected.value = []
}
function closePlaces(save: boolean) {
  if (save) draft.value.photos = pendingPhotos.value
  pendingPhotos.value = []
  stage.value = 'edit'
}
function back() {
  if (busy.value) return
  if (props.resume || JSON.stringify(draft.value) !== initialEdit) confirm.value = true
  else emit('close')
}
async function addPhotos(photos: MediaDraft[]) {
  if (busy.value || !photos.length) return
  busy.value = true
  error.value = ''
  try {
    if (photoLocations(photos).length) await loadMap()
    appendPhotos(draft.value, photos, snapshot.value?.markers ?? [])
    if (props.post) draft.value.coverKey ??= draft.value.photos[0].key
    stage.value = 'edit'
  } catch (err) { error.value = mediaError(err) }
  finally { busy.value = false }
}
function removePhoto(key: string) {
  const d = draft.value
  d.photos = d.photos.filter(photo => photo.key !== key)
  if (d.coverKey === key) d.coverKey = d.photos[0]?.key
  refreshDate(d)
}
function setDate(date: string) {
  draft.value.date = date || null
  draft.value.dateEdited = true
}
async function save() {
  if (busy.value || !draft.value.photos.length) return
  busy.value = true
  error.value = ''
  try {
    await publishMemory(draft.value)
    emit('saved')
  } catch (err) { error.value = mediaError(err) }
  finally { busy.value = false }
}
</script>

<template>
  <CreationPhotoPicker v-if="stage === 'pick'" :title="title" :existing-photos="draft.photos"
    :busy="busy" :error="error" @next="addPhotos"
    @back="supplement ? stage = 'edit' : emit('close')" />
  <template v-else-if="stage === 'places'">
    <MemoryPlaces v-show="!selected.length" :photos="pendingPhotos" :snapshot="snapshot" :error="error"
      @choose="selected = $event" @back="closePlaces(false)" @confirm="closePlaces(true)" @retry="loadMap" />
    <MemoryLocationPicker v-if="selected.length" :marker-id="selectedMarker" :photos="selected" :snapshot="snapshot"
      @updated="updateMap" @back="selected = []" @confirm="assign" />
  </template>
  <CreationEditor v-else v-model="draft.body" v-model:photos="draft.photos" v-model:scroll="scroll"
    :title="title" :busy="busy" :locked="locked" :error="error" text-label="正文" placeholder="写下这次的回忆…"
    marker-label="地点" :marker="{name:summary}" :cover-key="draft.coverKey"
    @back="back" @marker="openPlaces" @add="supplement = true; stage = 'pick'; error = ''"
    @remove="removePhoto" @cover="draft.coverKey = $event">
    <template #date>
      <CreationDate input-id="memory-date" label="日期" :disabled="locked"
        :model-value="draft.date || ''" @update:model-value="setDate" />
    </template>
    <template #extra>
      <p v-if="!draft.photos.length" class="ui-muted memory-fuzzy-note">请至少添加一张图片。</p>
      <p v-else-if="!draft.date || !places.length" class="ui-muted memory-fuzzy-note">缺少日期或所有图片均无地点时，回忆会归入「模糊的记忆」。</p>
    </template>
    <template #actions>
      <GlassButton v-if="post" variant="primary" :disabled="busy || !draft.photos.length"
        :label="busy ? '保存中…' : draft.pendingKey ? '重新保存' : '保存'" @click="save" />
      <GlassButton v-else variant="primary" label="发布" :disabled="busy || !draft.photos.length" @click="emit('publish', draft)" />
    </template>
    <template #dialog>
      <ConfirmDialog v-if="confirm" title="放弃未保存的修改？" message="退出后将清除本次未保存的内容。"
        @cancel="confirm = false" @confirm="emit('close')" />
    </template>
  </CreationEditor>
</template>
