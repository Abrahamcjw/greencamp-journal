<script setup lang="ts">
import GlassButton from './GlassButton.vue'
withDefaults(defineProps<{ title:string; back?:boolean; done?:string; busy?:boolean }>(),{back:true,busy:false})
const emit=defineEmits<{ back:[]; done:[] }>()
</script>

<template>
  <section class="ui-panel" :aria-label="title">
    <header class="ui-panel-header">
      <GlassButton v-if="back" label="返回" icon="back" :disabled="busy" @click="emit('back')" />
      <span v-else></span>
      <h2>{{ title }}</h2>
      <GlassButton v-if="done" :label="done" variant="primary" :disabled="busy" @click="emit('done')" />
      <span v-else></span>
    </header>
    <div class="ui-panel-body"><slot /></div>
    <footer v-if="$slots.footer" class="ui-panel-footer"><slot name="footer" /></footer>
  </section>
</template>
