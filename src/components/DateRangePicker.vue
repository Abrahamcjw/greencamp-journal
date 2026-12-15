<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import SlidingTabs from './SlidingTabs.vue'
import { calendarLabel, presetDates, rangeDays, datePresets, isoDay, monthDays, validRange, type DateRange } from '../ui/memoryLocation.ts'
import GlassButton from './GlassButton.vue'
import AppIcon from './AppIcon.vue'

const props = defineProps<{ value: DateRange; dates: readonly string[]; error?: string; markerLabel: string }>()
const emit = defineEmits<{ back: []; apply: [range: DateRange]; month: [range: DateRange] }>()
const now = new Date()
const today = isoDay(now)
const presets = datePresets(now)
const modes = [{id:'quick', label:'快捷选择'}, {id:'custom', label:'自定义'}] as const
const range = ref<DateRange>({from: props.value.from, to: props.value.to})
const month = ref(new Date((props.value.from || today).slice(0, 7) + '-01T12:00:00'))
const calendar = computed(() => monthDays(month.value))
const marked = computed(() => new Set(props.dates))
const labels = ['一', '二', '三', '四', '五', '六', '日']
const fields = ['from', 'to'] as const
const initial = presets.findIndex(p => p.range.from === range.value.from && p.range.to === range.value.to)
const chosen = ref(Math.max(initial, 0))
const mode = ref<typeof modes[number]['id']>(initial < 0 ? 'custom' : 'quick')
const custom = computed(() => mode.value === 'custom')
const selection = computed(() => custom.value ? range.value : presets[chosen.value].range)
const valid = computed(() => (!custom.value || !!range.value.from) && validRange(selection.value, today))
const action = computed(() => custom.value && valid.value ? '应用 · ' + rangeDays(range.value) + ' 天' : '应用')
let first = ''
watch([custom, calendar], ([visible, {start, end}]) => {
  if (visible) emit('month', {from: start, to: end})
}, {immediate:true})
function shift(n: number) {
  month.value = new Date(month.value.getFullYear(), month.value.getMonth() + n, 1)
}
function selectPreset(i: number) {
  mode.value = 'quick'
  chosen.value = i
  range.value = {...presets[i].range}
  first = ''
  month.value = new Date((range.value.to || today).slice(0, 7) + '-01T12:00:00')
}
function selectDay(day: string) {
  if (day > today) return
  if (!first) {
    first = day
    range.value = {from: day, to: day}
  } else {
    range.value = first < day ? { from: first, to: day } : { from: day, to: first }
    first = ''
  }
}
function inputDate(field: 'from' | 'to', event: Event) {
  const day = (event.target as HTMLInputElement).value
  first = ''
  if (day && !range.value.from && !range.value.to) range.value = {from:day, to:day}
  else range.value[field] = day || undefined
  if (day && day <= today) month.value = new Date(day.slice(0, 7) + '-01T12:00:00')
}
function inRange(day: string) {
  return !!range.value.from && !!range.value.to && day >= range.value.from && day <= range.value.to
}
</script>

<template>
  <section class="memory-options" aria-label="日期范围">
    <div class="memory-options-body">
      <header class="memory-options-head">
        <GlassButton label="返回" icon="back" @click="emit('back')" />
        <h2>日期范围</h2>
        <GlassButton label="重置" variant="secondary" @click="selectPreset(0)" />
      </header>
      <SlidingTabs v-model="mode" :options="modes" label="日期选择方式" class="date-range-tabs" />
      <div :key="mode" class="memory-options-scroll">
        <div v-if="!custom" class="date-range-presets">
          <button v-for="(p, i) in presets" :key="p.label" type="button" :aria-pressed="chosen === i" @click="selectPreset(i)">
            <span>{{ p.label }}<AppIcon v-if="chosen === i" name="check" /></span>
            <small v-if="p.range.from">{{ presetDates(p.range) }}</small>
          </button>
        </div>
        <template v-else>
          <div class="date-range-fields">
            <label v-for="field in fields" :key="field">
              <small>{{ field === 'from' ? '开始日期' : '结束日期' }}</small>
              <span aria-hidden="true">{{ range[field] ? calendarLabel(range[field]) : '选择日期' }}</span>
              <input type="date" :value="range[field] || ''" :max="today" @input="inputDate(field, $event)" />
            </label>
          </div>
          <p v-if="!valid && (range.from || range.to)" role="alert" class="ui-error">请补全起止日期，开始日期应在结束日期之前或同日，且日期不得晚于今天。</p>
          <div class="date-range-calendar">
            <div class="date-range-month">
              <GlassButton label="上个月" icon="back" @click="shift(-1)" />
              <strong>{{ month.getFullYear() }} 年 {{ month.getMonth() + 1 }} 月</strong>
              <GlassButton label="下个月" icon="back" :disabled="calendar.end >= today" @click="shift(1)" />
            </div>
            <div class="date-range-grid">
              <span v-for="label in labels" :key="label">{{ label }}</span>
              <button v-for="(day, i) in calendar.days" type="button" :key="day"
                :style="i === 0 ? {gridColumnStart: calendar.offset + 1} : undefined"
                :class="{ 'in-range':inRange(day), 'is-start':day===range.from, 'is-end':day===range.to, 'has-record':marked.has(day) }"
                :aria-label="marked.has(day) ? day + '，' + markerLabel : day" :aria-pressed="inRange(day)" :disabled="day > today" @click="selectDay(day)">
                <span>{{ i + 1 }}</span>
              </button>
            </div>
            <p v-if="error" class="ui-error" role="alert">{{ error }}</p>
            <p v-else-if="calendar.days.some(day => marked.has(day))" class="date-range-key">{{ markerLabel }}</p>
          </div>
        </template>
      </div>
      <GlassButton :label="action" variant="primary" :disabled="!valid" @click="emit('apply', selection)" />
    </div>
  </section>
</template>
