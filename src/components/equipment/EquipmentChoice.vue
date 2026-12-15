<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ownerInitial } from '../../ui/catchDetails.ts'
import EquipmentStep from './EquipmentStep.vue'
import AppIcon from '../AppIcon.vue'

const props = defineProps<{
  title: string
  options: readonly { id: string; label: string }[]
  initial?: string
  primary?: boolean
  busy?: boolean
  owners?: boolean
}>()
const emit = defineEmits<{ back: [id?: string]; confirm: [id: string] }>()
const selected = ref(props.initial)
const available = computed(() => props.options.some(o => o.id === selected.value))
watch(() => props.initial, value => { selected.value = value })
</script>

<template>
  <EquipmentStep :title="title" :busy="busy" :disabled="!available" :action="primary ? '下一步' : '确认'"
    @back="emit('back', selected)" @confirm="selected !== undefined && emit('confirm', selected)">
    <div class="hig-list">
      <button v-for="item in options" :key="item.id" type="button" class="hig-row catch-owner-choice"
        :disabled="busy" :aria-pressed="selected === item.id" @click="selected = item.id">
        <span v-if="owners" class="catch-avatar" aria-hidden="true">{{ ownerInitial(item.label) }}</span>
        <strong>{{ item.label }}</strong>
        <span class="creation-number" :class="{ 'is-selected': selected === item.id }">
          <AppIcon v-if="selected === item.id" name="check" />
        </span>
      </button>
    </div>
    <slot />
  </EquipmentStep>
</template>
