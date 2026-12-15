<script setup lang="ts">
import { ref } from 'vue'
import { equipmentWrites } from '../../equipment/api.ts'
import type { Owner } from '../../equipment/model.ts'
import GlassButton from '../GlassButton.vue'

const props = defineProps<{ disabled?: boolean; cancellable?: boolean; owner?: Owner }>()
const emit = defineEmits<{ created: [owner: Owner]; cancel: []; busy: [value: boolean] }>()
const name = ref(props.owner?.name ?? ''), busy = ref(false), error = ref('')
const write = equipmentWrites()

function onEnter(event: KeyboardEvent) {
  if (event.isComposing) return
  event.preventDefault()
  void createOwner()
}

async function createOwner() {
  const value = name.value.trim()
  if (!value || busy.value || props.disabled) return
  busy.value = true
  emit('busy', true)
  error.value = ''
  try {
    const { id } = await write.owner(props.owner?.id, value)
    emit('created', { id, name: value })
  } catch (e) {
    error.value = e instanceof Error ? e.message : '保存角色失败，请重试'
  } finally {
    busy.value = false
    emit('busy', false)
  }
}
</script>

<template>
  <div class="ui-row">
    <div class="hig-list">
      <label class="hig-metric">
        <span>名称</span>
        <input v-model="name" maxlength="80" aria-label="角色名称" placeholder="输入角色名称"
          :disabled="disabled || busy" @keydown.enter="onEnter">
      </label>
    </div>
    <GlassButton :label="owner ? '保存' : '添加'" variant="primary" :disabled="disabled || busy || !name.trim()" @click="createOwner" />
    <GlassButton v-if="cancellable" label="取消" icon="close" :disabled="disabled || busy" @click="emit('cancel')" />
  </div>
  <p v-if="error" class="ui-error" role="alert">{{ error }}</p>
</template>
