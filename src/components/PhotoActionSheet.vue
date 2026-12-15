<script setup lang="ts">
import type { IconName } from '../ui/icons.ts'
import AppIcon from './AppIcon.vue'
import IosBottomSheet from './IosBottomSheet.vue'

defineProps<{
  actions: { id: string; icon: IconName; label: string }[]
  deletion?: string
  withoutPhoto?: boolean
  label?: string
}>()
const emit = defineEmits<{ close: []; choose: [action: string] }>()

// 长按从照片开始，松手时浏览器可能把点击发给刚出现的遮罩或按钮。
let pressedInSheet = false
function filterClick(event: MouseEvent) {
  const pressed = pressedInSheet
  pressedInSheet = false
  // 键盘和辅助功能可以直接激活按钮。
  if (pressed || (event.detail === 0 && !('pointerType' in event && event.pointerType))) return
  event.preventDefault()
  event.stopImmediatePropagation()
}
</script>
<template>
  <IosBottomSheet :label="label || '照片操作'"
    @pointerdown.capture="pressedInSheet = true" @pointercancel.capture="pressedInSheet = false"
    @click.capture="filterClick"
    :compact-height="withoutPhoto ? 241 : actions.length ? 307 : 133" @close="emit('close')">
    <div v-if="actions.length" class="picture-choices">
      <button v-for="item in actions" :key="item.id" type="button" @click="emit('choose',item.id)">
        <AppIcon :name="item.icon" />{{ item.label }}
      </button>
    </div>
    <button v-if="!withoutPhoto" type="button" class="picture-action" @click="emit('choose','info')"><AppIcon name="text" />照片信息</button>
    <button v-if="deletion" type="button" class="picture-action is-destructive" @click="emit('choose','delete')">
      <AppIcon name="delete" />{{ deletion }}
    </button>
  </IosBottomSheet>
</template>
