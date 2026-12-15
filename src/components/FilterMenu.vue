<script setup lang="ts" generic="T extends string">
import GlassButton from './GlassButton.vue'
import AppIcon from './AppIcon.vue'

defineProps<{
  title: string
  options: { id: T; label: string; value: string }[]
  action: string
  manageLabel?: string
  disabled?: boolean
}>()
const emit = defineEmits<{ open: [id: T]; manage: []; back: []; reset: []; apply: [] }>()
</script>

<template>
  <section class="memory-options" :aria-label="title">
    <div class="memory-options-body">
      <header class="memory-options-head">
        <GlassButton label="返回" icon="back" @click="emit('back')" />
        <h2>{{ title }}</h2>
        <GlassButton label="重置" variant="secondary" @click="emit('reset')" />
      </header>
      <div class="memory-options-scroll">
        <button v-for="opt in options" :key="opt.id" type="button" class="memory-filter-row" @click="emit('open', opt.id)">
          <span>{{ opt.label }}<small>{{ opt.value }}</small></span><AppIcon name="back" />
        </button>
        <button v-if="manageLabel" type="button" class="memory-filter-row" @click="emit('manage')">
          <span>{{ manageLabel }}</span><AppIcon name="back" />
        </button>
        <slot />
      </div>
      <GlassButton :label="action" variant="primary" :disabled="disabled" @click="emit('apply')" />
    </div>
  </section>
</template>
