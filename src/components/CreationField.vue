<script setup lang="ts">
import AppIcon from './AppIcon.vue'

defineProps<{ label: string; value: string; suggested?: boolean; disabled?: boolean }>()
</script>

<template>
  <button type="button" class="hig-row memory-field" :disabled="disabled">
    <strong>{{ label }}</strong>
    <span class="hig-row-tail">
      <span class="memory-field-value" :class="{ 'is-suggested': suggested }">{{ value }}</span>
      <AppIcon name="back" class="hig-chevron" />
    </span>
  </button>
</template>
