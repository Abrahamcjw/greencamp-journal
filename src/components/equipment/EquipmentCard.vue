<script setup lang="ts">
import { computed } from 'vue'
import { equipmentTitle, formatYuan, rigLabel, type LibraryItem } from '../../equipment/library.ts'
import { statusLabels, typeLabels } from '../../equipment/model.ts'
import AppIcon from '../AppIcon.vue'
import PhotoImage from '../PhotoImage.vue'

const props = withDefaults(defineProps<{ item: LibraryItem; selected?: boolean }>(), { selected: undefined })
const emit = defineEmits<{ open: [] }>()
const gear = computed(() => 'equipment_type' in props.item ? props.item : undefined)
const media = computed(() => 'cover_media_id' in props.item ? props.item.cover_media_id : props.item.main_media_id)
const title = computed(() => 'title' in props.item ? equipmentTitle(props.item) : props.item.name)
const subtitle = computed(() => {
  const item = props.item
  if ('equipment_type' in item) return [typeLabels[item.equipment_type], item.owner_name || '佚名'].join(' · ')
  return rigLabel(item.rig_type)
})
</script>

<template>
  <button type="button" class="photo-tile equipment-card" :aria-pressed="selected" @click="emit('open')">
    <PhotoImage v-if="gear || media" :photo="media ? {key:media,media_id:media} : undefined"
      :equipment-type="gear?.equipment_type" fit="cover" variant="thumb" :alt="title" />
    <span v-else class="photo-tile-empty"><AppIcon name="link" /></span>
    <span v-if="gear" class="eq-status-tag" :class="'is-' + gear.status">{{ statusLabels[gear.status] }}</span>
    <span class="photo-tile-scrim">
      <span class="photo-tile-head">
        <strong>{{ title }}</strong><small v-if="gear?.price_minor != null">{{ formatYuan(gear.price_minor) }}</small>
      </span>
      <span class="photo-tile-sub"><span>{{ subtitle }}</span></span>
    </span>
    <span v-if="selected !== undefined" class="creation-number" :class="{ 'is-selected': selected }">
      <AppIcon v-if="selected" name="check" />
    </span>
  </button>
</template>
