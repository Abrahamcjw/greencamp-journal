<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { speciesFamilies } from '../../../shared/species.ts'
import type { CatchPage } from '../../../shared/catches.ts'
import type { UsageSource } from '../../equipment/detail.ts'
import { mapReads } from '../../map/api.ts'
import { catchParams, choiceDraft, choiceLabel, filterAtlas, rankedSpecies, type Choice, type Field, type Filters } from '../../ui/catchFilters.ts'
import { rangeLabel } from '../../ui/memoryLocation.ts'
import DateRangePicker from '../DateRangePicker.vue'
import GlassButton from '../GlassButton.vue'
import FilterChoices from '../FilterChoices.vue'
import FilterMenu from '../FilterMenu.vue'

const props = defineProps<{
  value: Filters
  query: string
  owners: Choice[]
  markerId?: string
  source?: UsageSource
  speciesId?: string
  unlocked?: ReadonlySet<string>
}>()
const emit = defineEmits<{ back: []; apply: [value: Filters] }>()
type Category = Field | 'time'
const names = {owner_id: '角色', preset_species_id: '鱼种', group_id: '地点分组', time: '日期范围', state: '解锁状态', family: '科属'}
const categories: Category[] = props.unlocked ? ['state', 'family'] : props.speciesId ? ['owner_id', 'group_id', 'time'] : ['owner_id', 'preset_species_id', 'group_id', 'time']
const draft = ref<Filters>({...props.value})
const pending = ref<Filters>({})
const page = ref<Category>()
const groups = ref<Choice[]>([])
const stats = ref<CatchPage>()
const error = ref('')
const retry = ref(0)
const choices = computed<Record<Field, Choice[]>>(() => ({
  owner_id: props.owners,
  group_id: [...groups.value, {id: 'ungrouped', name: '未分组'}, {id: 'unlinked', name: '未关联地点'}],
  preset_species_id: rankedSpecies(''),
  state: [{id: 'unlocked', name: '已解锁'}, {id: 'locked', name: '未解锁'}],
  family: speciesFamilies.map(name => ({id: name, name}))
}))
const options = computed(() => categories.map(id => ({
  id, label: names[id],
  value: id === 'time' ? rangeLabel(draft.value) : choiceLabel(draft.value[id], choices.value[id], names[id])
})))
const atlas = computed(() => props.unlocked && filterAtlas(props.query, draft.value, props.unlocked))
const total = computed(() => atlas.value?.items.length ?? stats.value?.total)
const counts = computed(() => {
  const id = page.value
  if (!id || id === 'time') return undefined
  return id === 'state' || id === 'family' ? atlas.value?.counts[id] : stats.value?.counts[id]
})
const criteria = computed(() => catchParams(props.speciesId ? {...draft.value, preset_species_id: [props.speciesId]} : draft.value, props.query, props.markerId, 1, 1,props.source))
let mapReady = false
watch([criteria, retry], ([params], _, cleanup) => {
  if (props.unlocked) return
  const controller = new AbortController()
  error.value = ''
  stats.value = undefined
  const timer = setTimeout(async () => {
    try {
      const [result, map] = await Promise.all([mapReads.catches(params, controller.signal), mapReady ? null : mapReads.map()])
      if (controller.signal.aborted) return
      stats.value = result
      if (map) {
        groups.value = map.groups
        mapReady = true
      }
    } catch (e) {
      if (!controller.signal.aborted) error.value = e instanceof Error ? e.message : '读取筛选条件失败'
    }
  }, 90)
  cleanup(() => { clearTimeout(timer); controller.abort() })
}, {immediate: true})
function openCategory(category: Category) {
  if (category !== 'time') pending.value = choiceDraft(draft.value, category)
  page.value = category
}
</script>

<template>
  <DateRangePicker marker-label="有渔获的日期" v-if="page === 'time'" :value="draft" :dates="stats?.dates ?? []" :error="error"
    @back="page = undefined" @apply="draft = { ...draft, from: $event.from, to: $event.to }; page = undefined" />
  <FilterChoices v-else-if="page" :title="names[page]" :choices="choices[page]"
    :model-value="pending[page] ?? []" @update:model-value="pending[page!] = $event"
    :counts="counts" :error="error" :match="page === 'preset_species_id' ? rankedSpecies : undefined"
    @back="page = undefined" @done="draft = pending; page = undefined" />
  <FilterMenu v-else :title="unlocked ? '筛选图鉴' : '筛选渔获'" :options="options" :disabled="total === undefined"
    :action="total === undefined ? '正在统计…' : '查看 ' + total + (unlocked ? ' 种鱼' : ' 条渔获')"
    @back="emit('back')" @reset="draft = {}" @open="openCategory" @apply="emit('apply', draft)">
    <div v-if="error" class="memory-location-choice" role="alert">
      <span class="ui-error">{{ error }}</span><GlassButton label="重试" variant="secondary" @click="retry++" />
    </div>
  </FilterMenu>
</template>
