<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import type { CatchRecord } from '../../../shared/catches.ts'
import { presetSpecies } from '../../../shared/species.ts'
import { api } from '../../api/client.ts'
import type { Owner } from '../../equipment/model.ts'
import { createMapWriter } from '../../map/api.ts'
import type { MapData, Marker } from '../../map/types.ts'
import {
  applySelection, catchDraft, catchError, defaultOwner, draftTime, saveCatch,
  type CatchOwners, type CatchSelection, type CatchStep
} from '../../ui/catchComposer.ts'
import { catchTime } from '../../ui/catchDetails.ts'
import { mediaError, type MediaDraft } from '../../ui/media.ts'
import ConfirmDialog from '../ConfirmDialog.vue'
import CreationEditor from '../CreationEditor.vue'
import CreationPhotoPicker from '../CreationPhotoPicker.vue'
import GlassButton from '../GlassButton.vue'
import MemoryLocationPicker from '../memories/MemoryLocationPicker.vue'
import CatchChoicePicker from './CatchChoicePicker.vue'

const props = defineProps<{ post?: CatchRecord }>()
const emit = defineEmits<{ close: []; saved: [id: string]; ownerCreated: [owner: Owner] }>()
const title = computed(() => props.post ? '编辑渔获' : '新建渔获')
const draft = ref(catchDraft(props.post))
const initial = JSON.stringify(draft.value)
const stage = ref<CatchStep | 'photos' | 'add' | 'edit' | 'marker'>(props.post ? 'edit' : 'photos')
const primary = ref(false)
const busy = ref(false), confirmLeave = ref(false), error = ref('')
const snapshot = shallowRef<MapData | null>(null)
const owners = ref<CatchOwners['items']>([])
const loading = ref(false), ownerError = ref('')
const request = new AbortController()
const write = createMapWriter()
const scroll = ref(0)

const species = computed(() => presetSpecies.find(s => s.id === draft.value.speciesId))
const owner = computed(() => owners.value.find(o => o.id === draft.value.ownerId))
const needsFirstOwner = computed(() => !loading.value && !ownerError.value && !owners.value.length)
const ownerName = computed(() => {
  if (owner.value) return owner.value.name
  if (loading.value) return '正在读取…'
  if (props.post && !props.post.owner_id && !draft.value.ownerId) return '佚名'
  return needsFirstOwner.value ? '添加角色' : '请选择'
})
const links = computed(() => {
  const { equipmentIds, rigIds } = draft.value
  return [equipmentIds.length && equipmentIds.length + ' 件装备', rigIds.length && rigIds.length + ' 个钓组']
    .filter(Boolean).join(' · ') || '未选择'
})
const choices = computed(() => [
  { label: '鱼种', value: species.value?.name || '请选择预设鱼种', select: () => open('species') },
  { label: '角色', value: ownerName.value, suggested: needsFirstOwner.value && !props.post, disabled: loading.value || !!ownerError.value, select: () => open('owner') },
  { label: '装备及钓组', value: links.value, select: () => open('links') }
])
const metrics = [
  { key: 'length', label: '体长', unit: 'cm' },
  { key: 'weight', label: '重量', unit: 'g' }
] as const
const date = computed(() => {
  const range = draftTime(draft.value, props.post)
  return catchTime(range.occurred_at, range.ended_at)
})
const problem = computed(() => catchError(draft.value, owners.value, props.post))
const ready = computed(() => !busy.value && !loading.value && !ownerError.value && !problem.value)
async function loadOwners() {
  if (loading.value) return
  loading.value = true
  ownerError.value = ''
  try {
    const data = await api.request<CatchOwners>('/equipment/owners', { signal: request.signal })
    if (request.signal.aborted) return
    owners.value = data.items
    if (!draft.value.ownerId) draft.value.ownerId = defaultOwner(data, props.post)
  } catch (e) {
    if (!request.signal.aborted) ownerError.value = mediaError(e)
  } finally { loading.value = false }
}
onMounted(loadOwners)
onBeforeUnmount(() => request.abort())

function open(step: CatchStep, firstPass = false) {
  error.value = ''
  primary.value = firstPass
  stage.value = step
}
function acceptPhotos(photos: MediaDraft[]) {
  if (!photos.length) return
  error.value = ''
  if (stage.value === 'add') {
    draft.value.photos.push(...photos)
    stage.value = 'edit'
  } else {
    draft.value.photos = [...photos]
    open('species', true)
  }
}
function addOwner(owner: Owner) {
  owners.value.push(owner)
  emit('ownerCreated', owner)
}
function finishChoice(selection: CatchSelection, confirmed: boolean) {
  const step = stage.value
  if (step !== 'species' && step !== 'owner' && step !== 'links') return
  if (primary.value || confirmed) applySelection(draft.value, step, selection)
  if (!primary.value) stage.value = 'edit'
  else if (step === 'species') stage.value = confirmed ? 'links' : 'photos'
  else stage.value = confirmed ? 'edit' : 'species'
}
function setMarker(marker: Marker | null) {
  draft.value.marker = marker ? { id: marker.id, name: marker.name } : null
  stage.value = 'edit'
}
function back() {
  if (busy.value) return
  if (!props.post) {
    if (draft.value.photos.length) open('links', true)
    else stage.value = 'photos'
  } else if (JSON.stringify(draft.value) !== initial) confirmLeave.value = true
  else emit('close')
}
async function save() {
  if (!ready.value) return
  busy.value = true
  error.value = ''
  try {
    const result = await saveCatch(draft.value, owners.value, props.post, write)
    emit('saved', result.id)
  } catch (e) {
    error.value = mediaError(e)
  } finally { busy.value = false }
}
</script>

<template>
  <CreationPhotoPicker v-if="stage === 'photos' || stage === 'add'" :title="title"
    :initial-photos="stage === 'photos' ? draft.photos : undefined"
    :existing-photos="stage === 'add' ? draft.photos : undefined"
    @next="acceptPhotos" @back="stage === 'add' ? stage = 'edit' : emit('close')" />
  <CatchChoicePicker v-else-if="stage === 'species' || stage === 'links' || stage === 'owner'"
    :key="stage" :step="stage" :initial="draft" :primary="primary" :owners="owners" :post="post"
    @owner-created="addOwner" @back="finishChoice($event, false)" @confirm="finishChoice($event, true)" />
  <MemoryLocationPicker v-else-if="stage === 'marker'" catch-only
    :marker-id="draft.marker?.id" :photos="draft.photos" :snapshot="snapshot"
    @updated="snapshot = $event" @back="stage = 'edit'" @confirm="setMarker" />
  <CreationEditor v-else v-model="draft.note" v-model:photos="draft.photos" v-model:scroll="scroll"
    :title="title" :busy="busy" :error="error || ownerError" text-label="备注" placeholder="添加备注…"
    :choices="choices" :marker="draft.marker" @back="back" @marker="stage = 'marker'"
    @add="stage = 'add'" @remove="key => draft.photos = draft.photos.filter(p => p.key !== key)">
    <template #date>
      <div v-if="date.date" class="hig-row is-static catch-dates">
        <strong>日期及时间</strong>
        <time>{{ date.date }}<small v-if="date.time">{{ date.time }}</small></time>
      </div>
    </template>
    <template #extra>
      <div class="hig-list hig-metric-pair">
        <label v-for="field in metrics" :key="field.key" class="hig-metric">
          <span>{{ field.label }}</span>
          <input v-model="draft[field.key]" inputmode="decimal" :disabled="busy" placeholder="选填" :aria-label="field.label">
          <small>{{ field.unit }}</small>
        </label>
      </div>
    </template>
    <template #status>
      <p v-if="problem && !loading" class="ui-muted" role="status">{{ needsFirstOwner && !post && draft.photos.length && species ? '请添加角色' : problem }}</p>
    </template>
    <template #actions>
      <GlassButton v-if="ownerError" label="重新读取角色" variant="secondary" @click="loadOwners" />
      <GlassButton :disabled="!ready" variant="primary" :label="busy ? '正在保存…' : '保存'" @click="save" />
    </template>
    <template #dialog>
      <ConfirmDialog v-if="confirmLeave" title="放弃修改？" message="退出后将清除本次未保存的修改。"
        @cancel="confirmLeave = false" @confirm="emit('close')" />
    </template>
  </CreationEditor>
</template>
