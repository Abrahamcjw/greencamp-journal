<script setup lang="ts">
const props = defineProps<{
  open: boolean;
  title: string;
}>();

const emit = defineEmits<{
  (e: "close"): void;
}>();
</script>

<template>
  <!-- BDG-UI L3 Block: Apple HIG Liquid Glass Bottom Sheet (Vue 3) -->
  <!-- Source pattern: F1 Konsta UI Sheet + F3 Liquid Glass tokens -->
  <Teleport to="body">
  <div
    v-if="props.open"
    class="bdg-root fixed inset-0 z-50 flex items-end justify-center p-3"
    :style="{
      backgroundColor: 'color-mix(in srgb, var(--text-primary) 24%, transparent)',
    }"
    @click="emit('close')"
  >
    <div
      role="dialog"
      aria-modal="true"
      :aria-label="props.title"
      class="w-full max-w-lg p-5 bdg-liquid-glass-elevated bdg-ios-sheet-motion"
      :style="{
        borderRadius: 'var(--radius-glass-sheet)',
        color: 'var(--text-primary)',
      }"
      @click.stop
    >
      <div
        class="w-10 h-1 mx-auto mb-4"
        :style="{
          borderRadius: 'var(--radius-glass-pill)',
          backgroundColor: 'var(--border-strong)',
        }"
      />
      <div class="flex items-center justify-between mb-3">
        <h2 class="text-sm font-semibold tracking-tight">{{ props.title }}</h2>
        <button
          type="button"
          class="px-3 text-xs font-medium bdg-ios-pressable"
          :style="{
            minHeight: 'var(--touch-target-min)',
            borderRadius: 'var(--radius-glass-pill)',
            backgroundColor: 'var(--bg-subtle)',
            color: 'var(--text-secondary)',
          }"
          @click="emit('close')"
        >
          关闭
        </button>
      </div>
      <div>
        <slot />
      </div>
    </div>
  </div>
  </Teleport>
</template>

<style scoped>
[role=dialog]{max-height:88dvh;overflow-y:auto;overscroll-behavior:contain;font-family:var(--font-sans)}
h2{margin:0}
</style>
<style scoped src="../tokens/native-compat.css"></style>
