<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { equipmentReads } from '../../equipment/api.ts'
import { applyLibraryScope, libraryParams, anonymous, rigOptions, statuses, types, type LibraryKind, type LibraryFilters, type LibraryField, type LibraryPage, type LibraryScope } from '../../equipment/library.ts'
import type { Owner } from '../../equipment/model.ts'
import { choiceLabel } from '../../ui/catchFilters.ts'
import { mediaError } from '../../ui/media.ts'
import FilterMenu from '../FilterMenu.vue'
import FilterChoices from '../FilterChoices.vue'
import GlassButton from '../GlassButton.vue'
import GlassPanel from '../GlassPanel.vue'
import OwnerCreator from './OwnerCreator.vue'

const props = defineProps<{ kind: LibraryKind; value: LibraryFilters; owners: Owner[]; publicRead?: boolean; scope?: LibraryScope }>()
const emit = defineEmits<{ apply:[filters:LibraryFilters]; back:[]; owner:[owner:Owner] }>()
const draft = ref({...props.value}), pending = ref<string[]>([])
const field = ref<LibraryField>()
const data = ref<LibraryPage>(), failure = ref(''), retry = ref(0)
const manage = ref(false), edit = ref<{owner?:Owner}>(), busy = ref(false)
const gear = props.kind === 'equipment'
const fields: LibraryField[] = gear ? ['owner_id','equipment_type','status'] : ['rig_type']
const names = { owner_id:'角色', equipment_type:'装备分类', status:'装备状态', rig_type:'清单类型' }
const choices = computed(() => ({
  owner_id: [...props.owners, anonymous], equipment_type: types, status: statuses, rig_type: rigOptions
}))
const options = computed(() => fields.map(id => ({
  id, label:names[id], value:choiceLabel(draft.value[id],choices.value[id],names[id])
})))
const read = equipmentReads()
watch([draft, retry], (_, __, cleanup) => {
  const controller = new AbortController()
  data.value = undefined
  failure.value = ''
  const timer = setTimeout(async () => {
    try {
      const params=applyLibraryScope(libraryParams(draft.value,'',1),props.scope)
      if(import.meta.env.MODE==='demo' && gear)params.set('stock','1')
      const r = await read.browse(props.kind,params,controller.signal)
      if (!controller.signal.aborted) data.value = r
    } catch (e) {
      if (!controller.signal.aborted) failure.value = mediaError(e)
    }
  }, 90)
  cleanup(() => { clearTimeout(timer); controller.abort() })
}, {immediate:true})

function open(id: LibraryField) {
  pending.value = [...(draft.value[id] ?? [])]
  field.value = id
}
function done() {
  if (field.value) draft.value = {...draft.value, [field.value]:pending.value}
  field.value = undefined
}
</script>
<template>
  <GlassPanel v-if="edit" class="memory-options" :title="edit.owner ? '编辑角色' : '添加角色'" :busy="busy" @back="edit = undefined">
    <OwnerCreator :owner="edit.owner" @busy="busy = $event" @created="emit('owner',$event); edit = undefined; retry++" />
  </GlassPanel>
  <GlassPanel v-else-if="manage" class="memory-options" title="管理角色" @back="manage = false">
    <div class="ios-sheet-stack">
      <div class="hig-list">
        <button v-for="o in owners" :key="o.id" type="button" class="hig-row is-kv" @click="edit = {owner:o}">
          <strong>{{ o.name }}</strong><span class="hig-row-tail">{{ data?.counts.owner_id?.[o.id] ?? 0 }} 件</span>
        </button>
      </div>
      <GlassButton label="添加角色" icon="plus" variant="primary" @click="edit = {}" />
    </div>
  </GlassPanel>
  <FilterChoices v-else-if="field" v-model="pending" :title="names[field]" :choices="choices[field]"
    :counts="data?.counts[field]" :error="failure" @done="done" @back="field = undefined" />
  <FilterMenu v-else :title="gear ? '筛选装备' : '筛选清单'" :options="options" :disabled="!data"
    :manage-label="gear && !publicRead ? '管理角色' : undefined" @manage="manage = true"
    :action="data ? '查看 ' + data.total + (gear ? ' 件装备' : ' 个清单') : '正在统计…'"
    @open="open" @apply="emit('apply',draft)" @back="emit('back')" @reset="draft = {}">
    <div v-if="failure" class="memory-location-choice">
      <p role="alert" class="ui-error">{{ failure }}</p>
      <GlassButton variant="secondary" label="重试" @click="retry++" />
    </div>
  </FilterMenu>
</template>
