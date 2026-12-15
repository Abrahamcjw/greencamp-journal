<script setup lang="ts">
defineProps<{ label: string; unit?: string; numeric?: boolean; maxlength?: number; disabled?: boolean }>()
const model = defineModel<string>({ required: true })
</script>

<template>
  <label class="hig-row gear-parameter">
    <strong>{{ label }}</strong>
    <span class="gear-box">
      <input v-model="model" :inputmode="numeric ? 'decimal' : undefined" :maxlength="maxlength"
        placeholder="选填" :aria-label="label" :disabled="disabled">
      <small v-if="unit">{{ unit }}</small>
    </span>
  </label>
</template>
