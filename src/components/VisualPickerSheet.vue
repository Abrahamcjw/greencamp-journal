<script setup lang="ts">
import { vImageSrc } from '../ui/imageLoad.ts'
import { computed, ref, watch } from 'vue'
import type { EquipmentType } from '../../shared/equipment.ts'
import type { IconName } from '../ui/icons.ts'
import type { MediaDraft } from '../ui/media.ts'
import AppIcon from './AppIcon.vue'
import GlassButton from './GlassButton.vue'
import GlassSearch from './GlassSearch.vue'
import IosBottomSheet from './IosBottomSheet.vue'
import PhotoImage from './PhotoImage.vue'

export interface VisualPickerItem {
  id: string
  title: string
  subtitle?: string
  badge?: string
  photo?: MediaDraft
  imageUrl?: string
  equipmentType?: EquipmentType
  icon?: IconName
  iconColor?: string
  keywords?: string
}

const props = withDefaults(defineProps<{
  open: boolean
  title: string
  items: readonly VisualPickerItem[]
  modelValue?: string | null
  placeholder?: string
  clearLabel?: string
  recentIds?: readonly string[]
  cols?: 2 | 3
  emptyText?: string
}>(), {
  modelValue: null,
  placeholder: '搜索名称或关键词',
  cols: 2,
  emptyText: '暂无可选项'
})

const emit = defineEmits<{
  close: []
  select: [string | null]
}>()

const query = ref('')
watch(() => props.open, open => { if (open) query.value = '' })

const ordered = computed(() => {
  const q = query.value.trim().toLowerCase()
  const base = q
    ? props.items.filter(it =>
      it.title.toLowerCase().includes(q)
      || (it.subtitle ?? '').toLowerCase().includes(q)
      || (it.keywords ?? '').toLowerCase().includes(q)
    )
    : props.items
  if (q || !props.recentIds?.length) return base
  const rank = new Map(props.recentIds.map((id, i) => [id, i]))
  return [...base].sort((a, b) => (rank.get(a.id) ?? 999) - (rank.get(b.id) ?? 999))
})

function pick(id: string | null) {
  emit('select', id)
  emit('close')
}
</script>

<template>
  <IosBottomSheet :open="open" :label="title" :half-ratio="0.72" @close="emit('close')">
    <template #header>
      <h2>{{ title }}</h2>
      <div class="ui-row">
        <button v-if="clearLabel && modelValue" type="button" class="ios-bar-action" @click="pick(null)">{{ clearLabel }}</button>
        <GlassButton label="完成" icon="close" @click="emit('close')" />
      </div>
    </template>

    <template #tools>
      <GlassSearch v-model="query" :placeholder="placeholder" />
      <slot name="tools"></slot>
    </template>

    <div class="vpicker-body">
      <div v-if="ordered.length" class="vtile-grid" :class="{ 'is-cols-3': cols === 3 }">
        <button
          v-for="item in ordered"
          :key="item.id"
          type="button"
          class="vtile-card"
          :class="{ 'is-active': modelValue === item.id, 'is-compact': !item.photo && !item.imageUrl && !item.equipmentType }"
          @click="pick(item.id)"
        >
          <span v-if="item.photo || item.equipmentType" class="vtile-card-media">
            <PhotoImage :photo="item.photo" :equipment-type="item.equipmentType" fit="cover" variant="thumb" />
          </span>
          <span v-else-if="item.imageUrl" class="vtile-card-media is-plate">
            <img v-image-src="item.imageUrl" :alt="item.title" decoding="async" />
          </span>
          <span v-else-if="item.icon" class="vtile-card-icon" :style="{ background: item.iconColor || '#155D43' }">
            <AppIcon :name="item.icon" />
          </span>
          <span v-if="item.badge" class="vtile-card-badge">{{ item.badge }}</span>
          <span class="vtile-card-copy">
            <strong>{{ item.title }}</strong>
            <small v-if="item.subtitle">{{ item.subtitle }}</small>
          </span>
        </button>
      </div>
      <p v-else class="ui-muted eq-empty">{{ emptyText }}</p>
    </div>
  </IosBottomSheet>
</template>
