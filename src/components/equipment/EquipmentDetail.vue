<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { trailQuery, type Trail, type TrailScope } from '../../../shared/trails.ts'
import type { RigItem } from '../../../shared/rigs.ts'
import { api, ApiError } from '../../api/client.ts'
import { equipmentReads, equipmentWrites } from '../../equipment/api.ts'
import {
  photoActions, rigRows,
  type DetailRow, type DetailTarget, type UsageSource
} from '../../equipment/detail.ts'
import { equipmentTitle, formatYuan, rigLabel } from '../../equipment/library.ts'
import {
  eventLabels, parameterRows, photoDraft, statusLabels, typeLabels, type EquipmentDetail
} from '../../equipment/model.ts'
import { mapReads, mapWrites } from '../../map/api.ts'
import { chooseMain } from '../../ui/media.ts'
import { memoryPhotos } from '../../ui/memoryFeed.ts'
import AppIcon from '../AppIcon.vue'
import ConfirmDialog from '../ConfirmDialog.vue'
import GlassButton from '../GlassButton.vue'
import PhotoActionSheet from '../PhotoActionSheet.vue'
import PhotoCarousel from '../PhotoCarousel.vue'
import PhotoInfoSheet from '../PhotoInfoSheet.vue'
import PhotoViewer from '../PhotoViewer.vue'
import SlidingTabs from '../SlidingTabs.vue'

import StockPanel from '../../preview/StockPanel.vue'
import EquipmentGlyph from '../EquipmentGlyph.vue'
const demo=import.meta.env.MODE==='demo'
const props = defineProps<{initialOwner?:string;target: DetailTarget; publicRead?: boolean}>()
const emit = defineEmits<{
  back: []; changed: []; removed: []; expired: []
  edit: [item: EquipmentDetail | RigItem]
  status: [item: EquipmentDetail]
  openEquipment: [id: string]
  openTrails: [source: TrailScope]
}>()
const item = shallowRef<EquipmentDetail | RigItem>()
const detail = computed(() => item.value && 'equipment' in item.value ? item.value : undefined)
const gear = computed(() => detail.value?.equipment)
const rig = computed(() => item.value && 'rig_type' in item.value ? item.value : undefined)
const kind = computed(() => props.target.kind === 'rig' ? '装备清单' : '装备')
const title = computed(() => gear.value ? equipmentTitle(gear.value) : rig.value?.name ?? '')
const subtitle = computed(() => {
  const e = gear.value
  if (e) return [[e.brand, e.model].filter(Boolean).join(' '), typeLabels[e.equipment_type]].filter(Boolean).join(' · ')
  return rigLabel(rig.value?.rig_type ?? '')
})
const removed = computed(() => !!(gear.value?.removed_at || rig.value?.removed_at))
const readOnly = computed(() => removed.value || !!props.publicRead)
const purchase = computed(() => {
  const url = gear.value?.purchase_url
  if (!url) return
  try {
    if (['http:', 'https:'].includes(new URL(url).protocol)) return url
  } catch { return }
})
const rows = computed<DetailRow[]>(() => gear.value ? parameterRows(gear.value) : rig.value ? rigRows(rig.value) : [])
const tabs = computed(() => [
  {id: 'overview', label: '概览'},
  {id: 'specs', label: gear.value ? '技术规格' : '组成配置'},
  ...(gear.value ? [{id: 'events', label: '状态记录'}] : []),
  {id: 'usage', label: '使用记录'}
])
const tab = ref('overview')
const modal = ref<'view' | 'info' | 'actions' | 'delete' | null>(null)
const busy = ref(false), error = ref(''), loadError = ref('')
const index = ref(0)
const photos = computed(() => detail.value ? detail.value.media.map(photoDraft) : rig.value ? memoryPhotos(rig.value) : [])
const photo = computed(() => {
  if (rig.value) return rig.value.photos[index.value]
  const p = detail.value?.media[index.value]
  if (!p) return
  return {
    id: p.media_id, filename: p.filename ?? null, time: p.time ?? null, width: p.width ?? null,
    height: p.height ?? null, lat: p.lat ?? null, lon: p.lon ?? null
  }
})
const actions = computed(() => photoActions(props.target.kind, !!photos.value.length, readOnly.value))
const reads = equipmentReads(), write = equipmentWrites(), rigWrite = mapWrites()
const records = shallowRef<Trail[]>([])
const usageError = ref(''), loadingUsage = ref(false)
let version = 0
let request: AbortController | undefined
function failed(e: unknown) {
  if (e instanceof ApiError && e.status === 401) emit('expired')
  return e instanceof Error ? e.message : '操作失败，请重试'
}
async function loadUsage() {
  request?.abort()
  const controller = request = new AbortController()
  loadingUsage.value = true
  usageError.value = ''
  try {
    const result = (await api.request<{items:Trail[]}>(trailQuery(source()),{signal:controller.signal})).items
    if (!controller.signal.aborted) records.value = result
  } catch (e) {
    if (!controller.signal.aborted) usageError.value = failed(e)
  } finally {
    if (!controller.signal.aborted) loadingUsage.value = false
  }
}
watch(tab, active => {
  if (active === 'usage') void loadUsage()
  else request?.abort()
})
async function reload() {
  const {kind, id} = props.target
  const current = ++version
  loadError.value = ''
  try {
    const result = kind === 'rig' ? await mapReads.rig(id) : await reads.detail(id)
    if (version !== current) return
    const selected = photo.value?.id
    item.value = result
    const remaining = photos.value.findIndex(p => p.media_id === selected)
    const cover = photos.value.findIndex(p => rig.value ? p.media_id === rig.value.cover_media_id : p.role === 'main')
    index.value = remaining >= 0 ? remaining : Math.max(0, cover)
    if (tab.value === 'usage') await loadUsage()
  } catch (e) {
    if (version === current) loadError.value = failed(e)
  }
}
watch([() => props.target.kind, () => props.target.id], () => {
  request?.abort()
  item.value = undefined
  records.value = []
  tab.value = 'overview'
  modal.value = null
  index.value = 0
  error.value = ''
  void reload()
}, {immediate: true})
onBeforeUnmount(() => { version++; request?.abort() })
defineExpose({reload})

function source(): UsageSource {
  const {kind, id} = props.target
  return {name: title.value, ...(kind === 'equipment' ? {equipmentId: id} : {rigId: id})}
}
function close() {
  if (busy.value) return
  modal.value = null
  error.value = ''
}
function back() {
  if (busy.value) return
  if (modal.value) close()
  else emit('back')
}
function choose(action: string) {
  if (!item.value || busy.value) return
  close()
  if (action === 'info') modal.value = 'info'
  if (readOnly.value) return
  if (action === 'edit') emit('edit', item.value)
  if (action === 'status' && detail.value) emit('status', detail.value)
  if (action === 'cover') void update(false)
  if (action === 'delete') modal.value = 'delete'
}
async function update(remove: boolean) {
  if (!item.value || busy.value || readOnly.value) return
  const {id, kind} = props.target
  busy.value = true
  error.value = ''
  try {
    if (remove) {
      if (kind === 'rig') await rigWrite.deleteRig(id)
      else await write.remove(id)
      modal.value = null
      emit('removed')
    } else if (photo.value) {
      if (kind === 'rig') await rigWrite.saveRig(id, {cover_media_id: photo.value.id})
      else await write.media(id, chooseMain(photos.value, photos.value[index.value].key))
      await reload()
      emit('changed')
    }
  } catch (e) { error.value = failed(e) }
  finally { busy.value = false }
}
</script>

<template>
  <section class="catch-detail gear-detail" :aria-label="kind + '详情'" @keydown.esc.stop="back">
    <header class="memory-heading" :inert="!!modal">
      <GlassButton label="返回" icon="back" :disabled="busy" @click="back" />
      <h1>{{ kind }}详情</h1>
    </header>
    <div class="ui-scroll" :inert="!!modal || busy">
      <p v-if="loadError" class="ui-error" role="alert">{{ loadError }} <button type="button" @click="reload">重试</button></p>
      <p v-else-if="!item" class="ui-muted">正在读取…</p>
      <article v-if="item" class="atlas-detail memory-column">
        <PhotoCarousel v-if="photos.length || !readOnly" v-model:index="index" :photos="photos" thumbnails
          @view="photos.length ? (modal = 'view') : choose('edit')" @actions="modal = 'actions'">
          <template #empty>
            <EquipmentGlyph v-if="demo&&gear" :type="gear.equipment_type" style="width:82px;height:82px"/>
            <AppIcon v-else name="album" />
            <strong>编辑补图</strong>
            <span class="ui-muted">长按管理{{ kind }}</span>
          </template>
        </PhotoCarousel>
        <div v-else class="ui-empty-box"><AppIcon name="album" />暂无照片</div>
        <header class="atlas-detail-head">
          <h1>{{ title }}</h1>
          <p class="ui-muted">{{ subtitle }}<template v-if="removed"> · 已删除</template></p>
          <strong v-if="!demo && gear && gear.price_minor != null" class="gear-price">{{ formatYuan(gear.price_minor) }}</strong>
        </header>
        <StockPanel v-if="demo&&gear" :id="gear.id" :initial-owner="initialOwner" v-model="tab" :read-only="readOnly" @changed="emit('changed');reload()"/>
        <SlidingTabs v-else v-model="tab" :options="tabs" :label="kind + '内容'" />
        <section v-if="tab === 'overview'" class="gear-properties">
          <template v-if="detail && gear">
            <div v-if="!demo" class="hig-row is-kv"><span>角色</span><strong>{{ detail.owner?.name || '佚名' }}</strong></div>
            <div class="hig-row is-kv"><span>状态</span><strong>{{ statusLabels[gear.status] }}</strong></div>
            <div v-if="gear.purchased_at" class="hig-row is-kv"><span>购入日期</span><strong>{{ gear.purchased_at }}</strong></div>
            <a v-if="purchase" class="hig-row is-kv is-link" :href="purchase" target="_blank" rel="noopener noreferrer">
              <span>购买渠道</span><strong>{{ purchase }}</strong>
            </a>
          </template>
          <div v-if="gear?.notes || rig?.notes" class="gear-description">
            <h2 class="ui-muted">描述</h2>
            <p class="catch-note">{{ gear?.notes || rig?.notes }}</p>
          </div>
          <p v-else-if="rig" class="ui-muted">暂无描述</p>
        </section>
        <section v-if="tab === 'specs'||(demo&&gear&&tab==='overview'&&rows.length)" class="gear-properties">
          <b v-if="demo&&gear">技术规格</b>
          <p v-if="!rows.length" class="ui-muted">{{ gear ? '暂无技术规格' : '暂无组成配置' }}</p>
          <template v-for="(row, i) in rows" :key="i">
            <button v-if="row.equipmentId" type="button" class="hig-row is-kv is-clickable" @click="emit('openEquipment', row.equipmentId)">
              <span>{{ row.label }}</span>
              <strong class="ui-row">{{ row.value }}<AppIcon name="back" class="hig-chevron" /></strong>
            </button>
            <div v-else class="hig-row is-kv"><span>{{ row.label }}</span><strong>{{ row.value }}</strong></div>
          </template>
        </section>
        <section v-if="detail&&(tab==='events'||(demo&&tab==='overview'&&detail.events.length))" class="ui-stack">
          <b v-if="demo">状态记录</b>
          <p v-if="!detail.events.length" class="ui-muted">暂无状态记录</p>
          <div v-for="event in detail.events" :key="event.id" class="gear-event">
            <div class="eq-between">
              <strong>{{ eventLabels[event.event_type] }}</strong>
              <time v-if="event.occurred_at" class="ui-muted">{{ event.occurred_at }}</time>
            </div>
            <p v-if="event.notes" class="catch-note">{{ event.notes }}</p>
          </div>
        </section>
        <section v-if="tab === 'usage'" class="ui-stack" :aria-busy="loadingUsage">
          <p v-if="usageError" class="ui-error" role="alert">{{ usageError }} <button type="button" @click="loadUsage">重试</button></p>
          <p v-else-if="!records.length" class="ui-muted">{{ loadingUsage ? '正在读取…' : '暂无关联路线' }}</p>
          <div v-else class="hig-list">
            <button v-for="route in records" :key="route.id" class="hig-row is-clickable" @click="emit('openTrails',{...source(),trailId:route.id})">
              <AppIcon name="hike" /> {{route.name}}
            </button>
          </div>
        </section>
      </article>
    </div>
    <PhotoViewer v-if="modal === 'view'" v-model:index="index" :photos="photos" open @close="close" />
    <PhotoActionSheet v-if="modal === 'actions'" :actions="actions" :deletion="readOnly ? undefined : '删除' + kind"
      :without-photo="!photos.length" :label="!photos.length ? kind + '操作' : undefined" @close="close" @choose="choose" />
    <PhotoInfoSheet v-if="modal === 'info' && photo" :photo="photo" :index="index" @close="close" />
    <ConfirmDialog v-if="modal === 'delete'" :title="'删除' + kind" :message="'删除「' + title + '」？已关联的路线会保留。'"
      :busy="busy" :error="error" @cancel="close" @confirm="update(true)" />
    <button v-if="error && !modal" type="button" class="map-toast ui-glass" @click="error = ''">{{ error }}</button>
  </section>
</template>
