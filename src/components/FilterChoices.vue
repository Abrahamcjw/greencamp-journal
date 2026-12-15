<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Choice } from '../ui/catchFilters.ts'
import GlassButton from './GlassButton.vue'
import GlassSearch from './GlassSearch.vue'

const props = defineProps<{
  title: string
  choices: Choice[]
  counts?: Record<string,number>
  single?: boolean
  hideCounts?: boolean
  searchable?: boolean
  error?: string
  match?: (query: string) => Choice[]
}>()
const pending = defineModel<string[]>({ required: true })
const emit = defineEmits<{ back: []; done: [] }>()
const query = ref('')
const results = computed(() => props.match ? props.match(query.value) :
  props.choices.filter(item => item.name.toLowerCase().includes(query.value.trim().toLowerCase())))
</script>

<template>
  <section class="memory-options" :aria-label="title">
    <div class="memory-options-body">
      <header class="memory-options-head">
        <GlassButton label="返回" icon="back" @click="emit('back')" />
        <h2>{{ title }}</h2>
        <GlassButton label="清除" variant="secondary" @click="pending = []" />
      </header>
      <GlassSearch v-if="searchable || choices.length > 6" v-model="query" :placeholder="'搜索' + title" />
      <div class="memory-options-scroll">
        <label v-for="opt in results" :key="opt.id" class="catch-choice">
          <input v-if="single" type="radio" :name="title" :value="opt.id" :checked="pending[0] === opt.id" @change="pending = [opt.id]" />
          <input v-else v-model="pending" type="checkbox" :value="opt.id" />
          <span>{{ opt.name }}</span><small v-if="!hideCounts">{{ counts ? counts[opt.id] ?? 0 : '…' }}</small>
        </label>
        <p v-if="!results.length" class="ui-muted">未找到匹配项</p>
        <p v-if="error" class="ui-error" role="alert">{{ error }}</p>
        <slot />
      </div>
      <GlassButton label="完成" variant="primary" @click="emit('done')" />
    </div>
  </section>
</template>
