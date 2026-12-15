<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from './AppIcon.vue'

defineProps<{ inputId: string; label: string; disabled?: boolean }>()
const date = defineModel<string>({ required: true })
const dateText = computed(() => {
  if (!date.value) return '未设置'
  const [year, month, day] = date.value.split('-')
  return year + '年' + Number(month) + '月' + Number(day) + '日'
})

function openDate(event: MouseEvent) {
  const input = event.currentTarget as HTMLInputElement
  if (!input.showPicker) return
  try {
    input.showPicker()
    event.preventDefault()
  } catch {
    // Safari can require its own default tap action.
  }
}
</script>

<template>
  <label class="hig-row memory-field" :for="inputId">
    <strong>{{ label }}</strong>
    <span class="hig-row-tail" aria-hidden="true">
      <span class="memory-field-value">{{ dateText }}</span>
      <AppIcon name="back" class="hig-chevron" />
    </span>
    <input :id="inputId" type="date" :disabled="disabled" :value="date"
      @click="openDate" @keydown.delete.prevent="date = ''"
      @change="date = ($event.target as HTMLInputElement).value">
  </label>
</template>
