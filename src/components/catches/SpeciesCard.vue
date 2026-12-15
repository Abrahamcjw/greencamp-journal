<script setup lang="ts">
import { vImageSrc } from '../../ui/imageLoad.ts'
import type { PresetSpecies } from '../../../shared/species.ts'
import AppIcon from '../AppIcon.vue'

withDefaults(defineProps<{ species: PresetSpecies; count?: number; pb?: string; selected?: boolean }>(), {
  selected: undefined, count: 0
})
const emit = defineEmits<{ open: [] }>()
</script>

<template>
  <button type="button" class="atlas-card" :class="{ 'is-locked': selected === undefined && !count }"
    :aria-pressed="selected" @click="emit('open')">
    <span class="atlas-plate">
      <img v-image-src="species.image" alt="" width="720" height="450" decoding="async" />
      <span v-if="selected !== undefined" class="creation-number" :class="{ 'is-selected': selected }">
        <AppIcon v-if="selected" name="check" />
      </span>
      <span v-else-if="count" class="atlas-badge">{{ count }} 条</span>
      <span v-else class="atlas-lock" aria-label="未解锁"><AppIcon name="lock" /></span>
    </span>
    <span class="atlas-copy">
      <span class="atlas-copy-top">
        <strong class="atlas-cn">{{ species.name }}</strong>
        <small v-if="pb" class="atlas-pb-txt">{{ pb }}</small>
      </span>
      <em class="atlas-latin">{{ species.latin }}</em>
    </span>
  </button>
</template>
