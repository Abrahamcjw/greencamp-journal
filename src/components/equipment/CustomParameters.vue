<script setup lang="ts">
import type { EquipmentDraft } from '../../equipment/model.ts'
import GlassButton from '../GlassButton.vue'

defineProps<{ disabled?: boolean }>()
const items = defineModel<EquipmentDraft['custom_parameters']>({ required: true })
</script>

<template>
  <div class="gear-custom">
    <div v-for="(item, i) in items" :key="i" class="ui-row">
      <input v-model="item.label" type="text" class="gear-box" aria-label="参数名称" placeholder="名称" :disabled="disabled">
      <input v-model="item.value" type="text" class="gear-box" aria-label="参数值" placeholder="值" :disabled="disabled">
      <GlassButton label="删除参数" icon="close" :disabled="disabled" @click="items.splice(i, 1)" />
    </div>
    <button type="button" class="ios-bar-action" :disabled="disabled" @click="items.push({label:'',value:''})">添加自定义参数</button>
  </div>
</template>
