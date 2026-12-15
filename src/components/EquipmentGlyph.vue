<script setup lang="ts">
import type { EquipmentType } from '../../shared/equipment.ts'
import { equipmentGlyphs } from '../ui/icons.ts'

defineProps<{ type: EquipmentType }>()
</script>

<template>
  <svg class="ui-equipment-glyph" aria-hidden="true" viewBox="0 0 120 120" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
    <!-- Geometry is a static, approved prototype constant, never user input. -->
    <g v-html="equipmentGlyphs[type]" />
  </svg>
</template>
