<script setup lang="ts">
import GlassButton from '../GlassButton.vue'

defineProps<{ title: string; action?: string; disabled?: boolean; busy?: boolean; error?: string }>()
const emit = defineEmits<{ back: []; confirm: [] }>()
</script>

<template>
  <section class="creation-screen" role="dialog" aria-modal="true" :aria-label="title"
    @keydown.esc.stop="!busy && emit('back')">
    <header class="creation-header">
      <GlassButton label="返回" icon="back" :disabled="busy" @click="emit('back')" />
      <slot name="title"><h2>{{ title }}</h2></slot>
    </header>
    <slot name="body">
      <div class="creation-scroll memory-edit"><slot /></div>
    </slot>
    <footer class="creation-footer">
      <p v-if="error" class="ui-error" role="alert">{{ error }}</p>
      <div class="creation-actions">
        <slot name="footer" />
        <GlassButton variant="primary" :label="action || '确认'" :disabled="disabled || busy" @click="emit('confirm')" />
      </div>
    </footer>
  </section>
</template>
