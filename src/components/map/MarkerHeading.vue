<script setup lang="ts">
defineProps<{ title: string; subtitle?: string; color?: string }>()
</script>

<template>
  <div class="dh-title-wrap">
    <span v-if="color" class="dh-title-dot" :style="{ background: color }"></span>
    <div class="dh-title-copy">
      <h2>{{ title }}</h2>
      <p v-if="subtitle" class="ui-muted">{{ subtitle }}</p>
    </div>
  </div>
</template>
