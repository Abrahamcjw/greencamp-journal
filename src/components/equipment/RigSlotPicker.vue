<script setup lang="ts">
import { computed, ref, watchEffect } from 'vue'
import { rigMultiple, rigSlotLabels, rigSlotTypes, type RigComponent, type RigSlot } from '../../../shared/rigs.ts'
import type { LibraryItem } from '../../equipment/library.ts'
import { selectEquipment } from '../../equipment/edit.ts'
import EquipmentLibrary from './EquipmentLibrary.vue'
import EquipmentStep from './EquipmentStep.vue'
import SlidingTabs from '../SlidingTabs.vue'
import GlassButton from '../GlassButton.vue'

const props = defineProps<{ field: RigSlot; type: string; initial: RigComponent[] }>()
const emit = defineEmits<{ back: []; confirm: [items: RigComponent[]] }>()
const multiple = rigMultiple(props.type, props.field)
const title = rigSlotLabels[props.field]
const tabs = [{ id: 'equipment', label: '装备库' }, { id: 'manual', label: '手动填写' }] as const
const tab = ref<'equipment' | 'manual'>(props.initial[0]?.manual_text ? 'manual' : 'equipment')
const items = ref<RigComponent[]>(props.initial.map(item => ({ ...item })))
const manual = computed(() => items.value.filter(item => !item.equipment_id))
const selected = computed(() => items.value.flatMap(p => p.equipment_id ? [p.equipment_id] : []))
const removed = computed(() => items.value.filter(p => p.removed_at))
const query = ref('')
watchEffect(() => {
  if (tab.value === 'manual' && !manual.value.length) addManual()
})

function choose(item: LibraryItem) {
  if ('equipment_type' in item) selectEquipment(items.value, props.field, multiple, item)
}

function addManual() {
  items.value.push({ slot: props.field, manual_text: '' })
}

function updateManual(item: RigComponent, value: string) {
  item.manual_text = value
  if (!multiple && value.trim()) items.value = [item]
}

function remove(item: RigComponent) {
  items.value.splice(items.value.indexOf(item), 1)
}

function confirm() {
  const selection = items.value.filter(p => p.equipment_id || p.manual_text?.trim())
  emit('confirm', selection)
}
</script>

<template>
  <EquipmentStep :title="title" @back="emit('back')" @confirm="confirm">
    <template #title>
      <SlidingTabs v-model="tab" :options="tabs" :label="title" />
    </template>
    <template #body>
      <EquipmentLibrary v-if="tab === 'equipment'" v-model="query" kind="equipment" :category="rigSlotTypes[field]"
        :selected="selected" @choose="choose">
        <div v-for="item in removed" :key="item.equipment_id ?? ''" class="ui-row">
          <span class="ui-muted">{{ item.title }}（已删除）</span>
          <GlassButton icon="close" label="移除关联" @click="remove(item)" />
        </div>
      </EquipmentLibrary>
      <div v-else class="creation-scroll memory-edit">
        <strong>{{ title }}</strong>
        <div v-for="(item, i) in manual" :key="i" class="ui-row">
          <input :value="item.manual_text" class="gear-box" :aria-label="title" placeholder="填写物品名称"
            @input="updateManual(item, ($event.target as HTMLInputElement).value)">
          <GlassButton icon="close" label="移除物品" @click="remove(item)" />
        </div>
        <button v-if="multiple && manual.length" type="button" class="ios-bar-action" @click="addManual()">添加物品</button>
      </div>
    </template>
    <template #footer>
      <button v-if="selected.length || manual.some(item => item.manual_text)" type="button" class="ios-bar-action"
        @click="items = []">清空选择</button>
    </template>
  </EquipmentStep>
</template>
