<script setup lang="ts">
import { vImageSrc } from '../ui/imageLoad.ts'
import type { EquipmentType } from '../../shared/equipment.ts'
import type { MediaDraft } from '../ui/media.ts'
import PhotoImage from './PhotoImage.vue'

withDefaults(defineProps<{ title:string; subtitle?:string; photo?:MediaDraft; fallbackImage?:string; equipmentType?:EquipmentType; selected?:boolean; fit?:'cover'|'contain' }>(), { fit: 'contain' })
</script>

<template>
  <button type="button" class="ui-card" :aria-pressed="selected">
    <span class="ui-card-media" :class="{ 'is-atlas-fallback': !photo && !!fallbackImage }">
      <img v-if="!photo && fallbackImage" v-image-src="fallbackImage" :alt="title" class="atlas-card-fallback" width="720" height="450" decoding="async" />
      <PhotoImage v-else :photo="photo" :equipment-type="equipmentType" :alt="title" :fit="fit" variant="thumb" />
    </span>
    <span class="ui-card-copy"><strong>{{ title }}</strong><small v-if="subtitle">{{ subtitle }}</small></span>
  </button>
</template>
