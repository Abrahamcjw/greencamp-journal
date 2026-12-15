<script setup lang="ts">
import { computed, ref } from 'vue'
import { equipmentStatuses, statusLabels, validDate, type EquipmentStatus } from '../../../shared/equipment.ts'
import { toDatetimeLocal } from '../../../shared/time.ts'
import { equipmentWrites } from '../../equipment/api.ts'
import type { Equipment } from '../../equipment/model.ts'
import { mediaError } from '../../ui/media.ts'
import CreationField from '../CreationField.vue'
import CreationDate from '../CreationDate.vue'
import EquipmentChoice from './EquipmentChoice.vue'
import EquipmentStep from './EquipmentStep.vue'

const props = defineProps<{ equipment: Equipment }>()
const emit = defineEmits<{ close: []; saved: [id: string] }>()
const write = equipmentWrites()
const statuses = equipmentStatuses.map(id => ({ id, label: statusLabels[id] }))
const choosing = ref(false), busy = ref(false), error = ref('')
const status = ref<EquipmentStatus>(props.equipment.status)
const date = ref(toDatetimeLocal().slice(0, 10)), notes = ref('')
const ready = computed(() => statuses.some(o => o.id === status.value) && validDate(date.value))

function confirm(id: string) {
  const choice = statuses.find(o => o.id === id)
  if (choice) status.value = choice.id
  choosing.value = false
}

async function save() {
  if (!ready.value || busy.value) return
  busy.value = true
  error.value = ''
  try {
    await write.status(props.equipment.id, status.value, date.value, notes.value.trim())
    emit('saved', props.equipment.id)
  } catch (e) {
    error.value = mediaError(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <EquipmentChoice v-if="choosing" title="当前状态" :options="statuses" :initial="status"
    @back="choosing = false" @confirm="confirm" />
  <EquipmentStep v-else title="记录状态变化" :busy="busy" :error="error" :disabled="!ready"
    :action="busy ? '正在保存…' : '保存'" @back="emit('close')" @confirm="save">
    <div class="hig-list">
      <CreationField label="当前状态" :value="statusLabels[status]" :disabled="busy" @click="choosing = true" />
      <CreationDate input-id="equipment-status-date" v-model="date" label="时间" :disabled="busy" />
    </div>
    <label class="gear-input">
      <span>备注</span>
      <span class="hig-list memory-content">
        <textarea v-model="notes" placeholder="选填" rows="4" :disabled="busy" />
      </span>
    </label>
  </EquipmentStep>
</template>
