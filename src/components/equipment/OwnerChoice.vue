<script setup lang="ts">
import { computed, ref } from 'vue'
import { anonymous } from '../../equipment/library.ts'
import type { Owner } from '../../equipment/model.ts'
import EquipmentChoice from './EquipmentChoice.vue'
import OwnerCreator from './OwnerCreator.vue'

const props = defineProps<{ owners: readonly Owner[]; initial?: string | null; allowAnonymous?: boolean }>()
const emit = defineEmits<{ back: []; confirm: [id: string]; created: [owner: Owner] }>()
const adding = ref(!props.owners.length)
const busy = ref(false)
const selected = ref(props.initial ?? (props.allowAnonymous ? '' : undefined))
const options = computed(() => {
  const items = props.owners.map(owner => ({ id: owner.id, label: owner.name }))
  if (props.allowAnonymous) items.push({ id: '', label: anonymous.name })
  return items
})

function created(owner: Owner) {
  emit('created', owner)
  selected.value = owner.id
  adding.value = false
}
</script>

<template>
  <EquipmentChoice title="选择角色" :options="options" :initial="selected" owners :busy="busy"
    @back="emit('back')" @confirm="emit('confirm', $event)">
    <OwnerCreator v-if="adding" cancellable @created="created" @busy="busy = $event" @cancel="adding = false" />
    <button v-else type="button" class="ios-bar-action" @click="adding = true">添加角色</button>
  </EquipmentChoice>
</template>
