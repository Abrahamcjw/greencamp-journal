<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { api } from '../../api/client.ts'
import type { MapData } from '../../map/types.ts'
import { memoryScopes, memoryFilterParams, memoryFilterSummary, type DateRange, type MemoryFilterValue, type MemorySourceMarker } from '../../ui/memoryLocation.ts'
import FilterChoices from '../FilterChoices.vue'
import FilterMenu from '../FilterMenu.vue'
import GlassButton from '../GlassButton.vue'
import DateRangePicker from '../DateRangePicker.vue'
import MemoryLocationPicker from './MemoryLocationPicker.vue'

const props = defineProps<{ value: MemoryFilterValue; snapshot?: MapData | null; sourceMarker?: MemorySourceMarker | null }>()
const emit = defineEmits<{ back: []; apply: [value: MemoryFilterValue, snapshot?: MapData | null] }>()
const draft = ref<MemoryFilterValue>({...props.value})
const page = ref<'root' | 'time' | 'location' | 'scope'>('root')
const scopeChoices = Object.entries(memoryScopes).map(([id, name]) => ({id, name}))
const pendingScope = ref<string[]>([])
function open(id: typeof page.value) {
  if (id === 'scope') pendingScope.value = [draft.value.scope ?? 'all']
  page.value = id
}
function applyScope() {
  const key = pendingScope.value[0]
  draft.value.scope = key === 'regular' || key === 'fuzzy' ? key : 'all'
  page.value = 'root'
}
const preview = ref<MemoryFilterValue>()
const map = ref(props.snapshot)
watch(() => props.snapshot, next => { if (next) map.value = next })
const summary = computed(() => memoryFilterSummary(draft.value, map.value?.markers ?? []))
const options = computed(() => [
  ...props.sourceMarker ? [] : [{ id: 'scope' as const, label: '回忆类型', value: memoryScopes[draft.value.scope ?? 'all'] }],
  { id: 'time' as const, label: '时间', value: summary.value.time },
  ...props.sourceMarker ? [] : [{ id: 'location' as const, label: '地点', value: draft.value.markerIds ? summary.value.title : '不限地点' }]
])
const total = ref<number>()
const dates = ref<string[]>([])
const error = ref(''), monthError = ref('')
const retry = ref(0), month = ref<DateRange>()
const countQuery = computed(() => {
  const criteria = page.value === 'location' && preview.value ? {...draft.value, ...preview.value} : draft.value
  return memoryFilterParams(criteria, props.sourceMarker?.id).toString()
})
const calendarQuery = computed(() => {
  if (page.value !== 'time' || !month.value) return null
  return memoryFilterParams({...draft.value, ...month.value}, props.sourceMarker?.id).toString()
})
function stats(query: string, signal: AbortSignal) {
  return api.request<{ dates: string[]; total: number }>('/records/posts?calendar=1' + (query ? '&' + query : ''), {signal})
}
watch([countQuery, retry], ([q], _, cleanup) => {
  const controller = new AbortController()
  total.value = undefined
  error.value = ''
  const timer = setTimeout(async () => {
    try {
      const result = await stats(q, controller.signal)
      if (!controller.signal.aborted) total.value = result.total
    } catch (e) {
      if (!controller.signal.aborted) error.value = e instanceof Error ? e.message : '读取回忆数量失败'
    }
  }, 90)
  cleanup(() => { clearTimeout(timer); controller.abort() })
}, {immediate:true})
watch(calendarQuery, async (q, _, cleanup) => {
  dates.value = []
  monthError.value = ''
  if (q === null) return
  const controller = new AbortController()
  cleanup(() => controller.abort())
  try {
    const result = await stats(q, controller.signal)
    if (!controller.signal.aborted) dates.value = result.dates
  } catch (e) {
    if (!controller.signal.aborted) monthError.value = e instanceof Error ? e.message : '读取回忆日期失败'
  }
})
function applyTime(value: DateRange) {
  draft.value = {...draft.value, from: value.from, to: value.to}
  page.value = 'root'
}
function closeLocation(value?: MemoryFilterValue) {
  if (value) draft.value = {...draft.value, mode: value.mode, markerIds: value.markerIds, areaView: value.areaView}
  preview.value = undefined
  page.value = 'root'
}
</script>

<template>
  <FilterChoices v-if="page === 'scope'" v-model="pendingScope" single hide-counts title="回忆类型"
    :choices="scopeChoices" @back="page = 'root'" @done="applyScope" />
  <DateRangePicker marker-label="有回忆的日期" v-else-if="page === 'time'" :value="draft" :dates="dates" :error="monthError"
    @back="page = 'root'" @month="month = $event" @apply="applyTime" />
  <MemoryLocationPicker v-else-if="page === 'location'" :filter="draft" :snapshot="map" :total="total"
    @updated="map = $event" @back="closeLocation()" @preview="preview = $event" @apply="closeLocation" />
  <FilterMenu v-else title="筛选回忆" :options="options" :disabled="total === undefined"
    :action="total === undefined ? '正在统计…' : '查看 ' + total + ' 篇回忆'"
    @back="emit('back')" @reset="draft = {}" @open="open" @apply="emit('apply', draft, map)">
    <p v-if="sourceMarker" class="memory-location-caption">{{ sourceMarker.name }}</p>
    <div v-if="error" class="memory-location-choice" role="alert">
      <span class="ui-error">{{ error }}</span>
      <GlassButton label="重试" variant="secondary" @click="retry++" />
    </div>
  </FilterMenu>
</template>
