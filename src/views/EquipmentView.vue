<script setup lang="ts">
import { computed, nextTick, onActivated, onDeactivated, ref, watch } from 'vue'
import { listPageSize } from '../../shared/pagination.ts'
import { pageCount } from '../ui/navigation.ts'
import type { RigItem } from '../../shared/rigs.ts'
import { ApiError } from '../api/client.ts'
import { equipmentReads } from '../equipment/api.ts'
import type { TrailScope } from '../../shared/trails.ts'
import type { DetailTarget } from '../equipment/detail.ts'
import { anonymous, rigOptions, type LibraryFilters, type LibraryItem, type LibraryKind, type LibraryScope } from '../equipment/library.ts'
import type { Owner, EquipmentDetail as GearDetail, Equipment } from '../equipment/model.ts'
import { choiceLabel } from '../ui/catchFilters.ts'
import { mediaError } from '../ui/media.ts'
import SourceHeader from '../components/SourceHeader.vue'
import GlassButton from '../components/GlassButton.vue'
import SlidingTabs from '../components/SlidingTabs.vue'
import SearchOverlay from '../components/SearchOverlay.vue'
import EquipmentLibrary from '../components/equipment/EquipmentLibrary.vue'
import EquipmentDetail from '../components/equipment/EquipmentDetail.vue'
import EquipmentEditor from '../components/equipment/EquipmentEditor.vue'
import EquipmentFilters from '../components/equipment/EquipmentFilters.vue'
import EquipmentStatusEditor from '../components/equipment/EquipmentStatusEditor.vue'

const props = defineProps<{
  publicRead?: boolean
  pageTrayOpen?: boolean
  initialTab?: LibraryKind
  backLabel?: string
  openTarget?: DetailTarget
  scope?: LibraryScope
}>()
const emit = defineEmits<{
  paging: [state: {page: number; total: number}]; tray: [open: boolean]
  menu: []; expired: []; navBack: []; cancelCreate: []
  chromeHidden: [hidden: boolean]; subTabChange: [kind: LibraryKind]
  openTrails: [target: TrailScope]
}>()
const tabs = [{id:'equipment',label:'装备'}, {id:'rig',label:'清单'}] as const
const kind = ref<LibraryKind>(props.initialTab ?? 'equipment')
const pages = ref({equipment:1, rig:1})
const totals = ref({equipment:0, rig:0})
const filters = ref<Record<LibraryKind,LibraryFilters>>({ equipment:{}, rig:{} })
const visited = ref(new Set<LibraryKind>([kind.value]))
const name = computed(() => kind.value === 'equipment' ? '装备' : '清单')
const owners = ref<Owner[]>([])
const caption = computed(() => kind.value === 'equipment'
  ? choiceLabel(filters.value.equipment.owner_id, [...owners.value,anonymous], '角色')
  : choiceLabel(filters.value.rig.rig_type, rigOptions, '类型'))
const filterOpen = ref(false), searchOpen = ref(false), query = ref('')
const revision = ref(0), error = ref('')
const details = ref<DetailTarget[]>(props.openTarget ? [props.openTarget] : [])
const top = computed(() => details.value.at(-1))
const activeDetail = ref<InstanceType<typeof EquipmentDetail>>()
const editor = ref<{kind:LibraryKind; detail?:GearDetail; rig?:RigItem}>()
const status = ref<Equipment>()
const browsing = computed(() => !editor.value && !status.value && !top.value)
const hidden = computed(() => !browsing.value || searchOpen.value || filterOpen.value)
let active = true
function notify() {
  if (!active) return
  emit('chromeHidden', hidden.value)
  if (!props.openTarget) {
    emit('subTabChange', kind.value)
    emit('paging', {page: pages.value[kind.value], total: totals.value[kind.value]})
  }
}
watch([kind, hidden, () => pages.value[kind.value], () => totals.value[kind.value]], notify, {immediate:true})
function onTray(tab: LibraryKind, open: boolean) {
  if (active && !hidden.value && tab === kind.value) emit('tray', open)
}
watch(kind, () => { if (active) emit('tray', false) })
watch(kind, k => visited.value.add(k))
let ownerRequest = 0
async function readOwners() {
  const current = ++ownerRequest
  error.value = ''
  try {
    const result = await equipmentReads().owners()
    if (current === ownerRequest) owners.value = result
  } catch (e) {
    if (current !== ownerRequest) return
    if (e instanceof ApiError && e.status === 401) emit('expired')
    else error.value = mediaError(e)
  }
}
function ownerChanged(owner: Owner) {
  ownerRequest++
  owners.value = [owner, ...owners.value.filter(o => o.id !== owner.id)]
  revision.value++
}
function apply(value: LibraryFilters) {
  filters.value[kind.value] = value
  filterOpen.value = false
}
function setSubTab(tab:LibraryKind) { kind.value = tab }
function open(item:LibraryItem) {
  details.value.push({kind:'equipment_type' in item ? 'equipment' : 'rig', id:item.id})
}
function edit(item:GearDetail|RigItem) {
  if (!props.publicRead) editor.value = 'equipment' in item ? {kind:'equipment', detail:item} : {kind:'rig',rig:item}
}
function cancel() {
  const creating = editor.value && !editor.value.detail && !editor.value.rig
  editor.value = undefined
  if (creating) emit('cancelCreate')
}
function back() {
  if (details.value.length === 1 && props.openTarget) { emit('navBack'); return }
  activeDetail.value = undefined
  details.value.pop()
  if (details.value.length) void nextTick(() => activeDetail.value?.reload())
}
function removed() {
  revision.value++
  back()
}
function saved(id: string) {
  const creating = editor.value && !editor.value.detail && !editor.value.rig
  editor.value = undefined
  status.value = undefined
  revision.value++
  if (creating) {
    filters.value[kind.value] = {}
    details.value.push({kind:kind.value,id})
  } else void nextTick(() => activeDetail.value?.reload())
}
function reload() {
  revision.value++
  void readOwners()
  if (!editor.value && !status.value) void activeDetail.value?.reload()
}
void readOwners()
onActivated(() => {
  if (active) return
  active = true
  notify()
  reload()
})
onDeactivated(() => { active = false })
defineExpose({
  setSubTab, reload,
  setPage(value: number) {
    if (value >= 1 && value <= pageCount(totals.value[kind.value], listPageSize)) pages.value[kind.value] = value
  },
  onFabAction() {
    if (!props.publicRead) editor.value = {kind:kind.value}
  },
  toggleSearch() {
    if (!browsing.value || filterOpen.value) return
    query.value = ''
    searchOpen.value = !searchOpen.value
  }
})
</script>

<template>
  <section class="eq-shell">
    <div v-if="!openTarget" v-show="browsing" class="mod-main is-immersive" :inert="filterOpen || searchOpen">
      <header class="ui-header is-floating catch-head" :class="{ 'equipment-head': !scope }">
        <div class="scopehead header-side">
          <SourceHeader :back-label="backLabel" :total="totals[kind]" :title="scope?.name || name"
            :subtitle="scope ? scope.sourceName || name : caption" :aria-label="'筛选'+name"
            @back="emit('navBack')" @filter="filterOpen = true" />
        </div>
        <SlidingTabs v-if="!scope" v-model="kind" :options="tabs" label="装备与清单" glass-motion />
        <GlassButton label="菜单" icon="ellipsis" @click="emit('menu')" />
      </header>
      <template v-for="tab in tabs" :key="tab.id">
        <EquipmentLibrary v-if="visited.has(tab.id)" :kind="tab.id" mode="list"
          :page-tray-open="tab.id === kind && pageTrayOpen"
          v-model:page="pages[tab.id]" @tray="onTray(tab.id, $event)"
          :visible="tab.id === kind" :filters="filters[tab.id]" :scope="scope" :revision="revision"
          @count="totals[tab.id] = $event" @choose="open" @expired="emit('expired')">
          <p v-if="error" class="ui-error" role="alert">{{ error }} <button type="button" @click="readOwners">重试</button></p>
        </EquipmentLibrary>
      </template>
    </div>
    <EquipmentFilters v-if="filterOpen" :scope="scope" :kind="kind" :value="filters[kind]" :owners="owners" :public-read="publicRead"
      @back="filterOpen = false" @apply="apply" @owner="ownerChanged" />
    <SearchOverlay v-model="query" :open="searchOpen" :hidden="!browsing" show-all
      :storage-key="'greencamp-journal.'+kind+'.recent-searches'" :placeholder="'搜索'+name" :aria-label="'搜索'+name"
      :close-label="'返回'+name" @close="searchOpen = false">
      <template #default="{remember}">
        <EquipmentLibrary v-model="query" :kind="kind" mode="search" :scope="scope" :revision="revision"
          @choose="remember(query); open($event)" @expired="emit('expired')" />
      </template>
    </SearchOverlay>
    <EquipmentDetail v-for="(item,i) in details" :key="item.kind+':'+item.id"
      :ref="el => { if (el && i === details.length - 1) activeDetail = el as InstanceType<typeof EquipmentDetail> }"
      v-show="!editor && !status && i === details.length - 1" :target="item" :initial-owner="filters.equipment.owner_id?.[0]" :public-read="publicRead"
      @back="back" @edit="edit" @status="status = $event.equipment" @changed="revision++" @removed="removed"
      @open-equipment="details.push({kind:'equipment', id:$event})" @expired="emit('expired')"
      @open-trails="emit('openTrails',$event)" />
    <EquipmentEditor v-if="editor" v-bind="editor" :owners="owners" @owner-created="ownerChanged" @saved="saved" @close="cancel" />
    <EquipmentStatusEditor v-if="status" :equipment="status" @saved="saved" @close="status = undefined" />
  </section>
</template>
