<script setup lang="ts">
import GlassButton from './GlassButton.vue'

defineProps<{
  backLabel?: string
  total: number | '—'
  title: string
  subtitle: string
  ariaLabel?: string
  disabled?: boolean
  onFilter?: () => void
}>()
const emit = defineEmits<{ back: [] }>()
</script>

<template>
  <GlassButton v-if="backLabel" :label="backLabel" icon="back" @click="emit('back')" />
  <component :is="onFilter ? 'button' : 'div'" class="summary ui-glass"
    :type="onFilter ? 'button' : undefined" :aria-label="ariaLabel" :disabled="disabled" @click="onFilter?.()">
    <strong>{{ total }}</strong>
    <span><b>{{ title }}</b><small>{{ subtitle }}</small></span>
  </component>
</template>
