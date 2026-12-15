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
const stock=computed(()=>gear.value?.stock??[])
const specs=computed(()=>[...new Set(stock.value.map(s=>s.spec))])
const holders=computed(()=>[...new Set(stock.value.map(s=>s.name))])
const total=computed(()=>stock.value.reduce((sum,s)=>sum+s.qty,0))
const multi=computed(()=>stock.value.length>1||specs.value[0]&&specs.value[0]!=='标准款')
const subtitle = computed(() => {
  const item = props.item
  if ('equipment_type' in item) return [typeLabels[item.equipment_type], item.owner_name || '佚名'].join(' · ')
  return rigLabel(item.rig_type)
})
</script>

<template>
  <button type="button" class="photo-tile equipment-card" :class="{inventory:stock.length>0}" :aria-pressed="selected" @click="emit('open')">
    <PhotoImage v-if="gear || media" :photo="media ? {key:media,media_id:media} : undefined"
      :equipment-type="gear?.equipment_type" fit="cover" variant="thumb" :alt="title" />
    <span v-else class="photo-tile-empty"><AppIcon name="link" /></span>
    <span v-if="gear" class="eq-status-tag" :class="'is-' + gear.status">{{ statusLabels[gear.status] }}</span>
    <span v-if="gear&&multi" class="photo-tile-scrim stock-summary">
      <strong>{{[gear.model,gear.title].filter(Boolean).join(' ')}}</strong>
      <span class="spec-names"><span v-for="v in specs" :key="v">{{v}}</span><b>{{total}} 件</b></span>
      <span class="holder-names"><span v-for="name in holders" :key="name">{{name}}</span></span>
    </span>
    <span v-else class="photo-tile-scrim">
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
<style scoped>
.inventory.equipment-card{display:grid;grid-template-columns:minmax(0,1fr);align-self:stretch;aspect-ratio:auto}
.inventory::before{content:'';grid-area:1/1;width:100%;aspect-ratio:3/3.6}
.inventory :deep(.photo-image){position:absolute;inset:0}
.inventory .photo-tile-scrim{position:relative;grid-area:1/1;align-self:end;margin-top:72px;padding:32px 10px 10px;overflow-wrap:anywhere}
.inventory .photo-tile-head strong,.inventory .photo-tile-sub>span{white-space:normal}
.inventory .photo-tile-head{flex-wrap:wrap;gap:2px 6px}
.inventory .stock-summary{font-size:12px;line-height:1.45;background:linear-gradient(transparent,rgba(9,22,23,.86) 60%)}
.stock-summary strong{font-size:15px;text-wrap:balance}
.holder-names,.spec-names{display:flex;flex-wrap:wrap;column-gap:7px;font-size:11.5px}
.spec-names b{margin-left:auto}
.inventory:has(.stock-summary) :deep(.photo-placeholder){padding-bottom:30%}
@media(max-width:360px){
  .stock-summary strong,.inventory .photo-tile-head strong{font-size:13px}
  .holder-names,.spec-names{font-size:11px;column-gap:5px}
  .inventory .photo-tile-scrim{padding-inline:8px}
  .inventory:has(.stock-summary) :deep(.photo-placeholder){padding-bottom:50%}
}
</style>
