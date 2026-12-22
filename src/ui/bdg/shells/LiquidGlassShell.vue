<script setup lang="ts">
export interface GlassTabItem {
  id: string;
  label: string;
  badge?: string;
}

const props = defineProps<{
  title: string;
  subtitle?: string;
  tabs: GlassTabItem[];
  activeTabId: string;
}>();

const emit = defineEmits<{
  (e: "select-tab", id: string): void;
}>();
</script>

<template>
  <!-- BDG-UI L2 Shell: Apple HIG Liquid Glass App Shell (Vue 3) -->
  <!-- Source pattern: F1 Konsta UI iOS HIG geometry + F3 pure CSS/SVG Liquid Glass -->
  <div
    class="min-h-screen flex flex-col relative"
    :style="{
      backgroundColor: 'var(--bg-canvas)',
      color: 'var(--text-primary)',
      fontFamily: 'var(--font-sans)',
    }"
  >
    <svg class="sr-only" aria-hidden="true" width="0" height="0">
      <defs>
        <filter id="bdg-liquid-refract">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.012"
            numOctaves="2"
            result="noise"
          />
          <feDisplacementMap in="SourceGraphic" in2="noise" scale="3" />
        </filter>
      </defs>
    </svg>

    <header
      class="sticky top-0 z-30 px-4 py-3 flex items-center justify-between bdg-liquid-glass"
      :style="{
        borderTop: 'none',
        borderLeft: 'none',
        borderRight: 'none',
      }"
    >
      <div class="min-w-0">
        <h1 class="text-base font-semibold tracking-tight truncate">{{ props.title }}</h1>
        <p
          v-if="props.subtitle"
          class="text-xs truncate"
          :style="{ color: 'var(--text-secondary)' }"
        >
          {{ props.subtitle }}
        </p>
      </div>
      <div class="shrink-0 ml-3">
        <slot name="trailing-action" />
      </div>
    </header>

    <main class="flex-1 px-4 pt-4 pb-28 max-w-2xl w-full mx-auto">
      <slot />
    </main>

    <nav
      aria-label="切换路线"
      class="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 px-2 py-1.5 flex items-center gap-1 bdg-liquid-glass-elevated"
      :style="{
        borderRadius: 'var(--radius-glass-pill)',
        maxWidth: 'calc(100vw - 24px)',
      }"
    >
      <button
        v-for="tab in props.tabs"
        :key="tab.id"
        type="button"
        class="px-4 text-xs font-medium flex items-center justify-center gap-1.5 bdg-ios-pressable"
        :aria-current="tab.id === props.activeTabId ? 'page' : undefined"
        :style="{
          minHeight: 'var(--touch-target-min)',
          borderRadius: 'var(--radius-glass-pill)',
          backgroundColor:
            tab.id === props.activeTabId ? 'var(--accent-subtle)' : 'transparent',
          color:
            tab.id === props.activeTabId ? 'var(--accent-solid)' : 'var(--text-secondary)',
        }"
        @click="emit('select-tab', tab.id)"
      >
        <span>{{ tab.label }}</span>
        <span
          v-if="tab.badge"
          class="text-[11px] px-1.5 py-0.5 tabular-nums"
          :style="{
            borderRadius: 'var(--radius-glass-pill)',
            backgroundColor: 'var(--accent-solid)',
            color: 'var(--accent-text)',
          }"
        >
          {{ tab.badge }}
        </span>
      </button>
    </nav>
  </div>
</template>

<style scoped>
nav{left:50%;transform:translateX(-50%);bottom:max(16px,env(safe-area-inset-bottom));white-space:nowrap}
nav button{padding-inline:clamp(8px,3vw,18px)}
header{padding-top:max(12px,env(safe-area-inset-top))}
h1,p{margin:0}
h1{font-size:20px}
p{margin-top:3px}
</style>
<style scoped src="../tokens/native-compat.css"></style>
