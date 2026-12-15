<script setup lang="ts">
import type { IconName } from '../ui/icons.ts'
import AppIcon from './AppIcon.vue'

withDefaults(defineProps<{ label: string; icon?: IconName; variant?: 'circle'|'primary'|'secondary'|'action'; disabled?: boolean; pressed?: boolean; danger?: boolean }>(),{variant:'circle'})
</script>

<template>
  <button type="button" :class="['ui-button', 'ui-'+variant,{ 'ui-danger':danger }]" :disabled="disabled" :aria-label="label" :aria-pressed="pressed">
    <span v-if="variant==='action'" class="ui-action-glyph"><AppIcon v-if="icon" :name="icon" /></span>
    <AppIcon v-else-if="icon" :name="icon" />
    <span v-if="variant!=='circle'">{{ label }}</span>
  </button>
</template>
