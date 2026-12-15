<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import GlassButton from './GlassButton.vue'
import GlassSearch from './GlassSearch.vue'

const props = withDefaults(defineProps<{
  open: boolean
  modelValue: string
  storageKey: string
  placeholder?: string
  emptyHint?: string
  closeLabel?: string
  ariaLabel?: string
  showAll?: boolean
}>(), {
  placeholder: '搜索',
  emptyHint: '输入关键词即可即时检索',
  closeLabel: '关闭搜索',
  ariaLabel: '搜索'
})

const emit = defineEmits<{
  'update:modelValue': [string]
  close: []
  confirm: [string]
}>()

const searchRef = ref<{ focus?: () => void }>()

function readRecent(key: string): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(saved)
      ? saved.filter((v): v is string => typeof v === 'string' && !!v.trim()).slice(0, 10)
      : []
  } catch {
    return []
  }
}

const recent = ref<string[]>(readRecent(props.storageKey))
watch(() => props.storageKey, key => { recent.value = readRecent(key) })

const term = computed(() => props.modelValue.trim())
const results = ref<HTMLElement>()
watch(term, () => { if (results.value) results.value.scrollTop = 0 })

watch(() => props.open, isOpen => {
  if (isOpen) {
    recent.value = readRecent(props.storageKey)
    void nextTick(() => searchRef.value?.focus?.())
  }
})

function remember(value = props.modelValue) {
  const q = value.trim()
  if (!q) return
  recent.value = [q, ...recent.value.filter(s => s.toLocaleLowerCase() !== q.toLocaleLowerCase())].slice(0, 10)
  try { localStorage.setItem(props.storageKey, JSON.stringify(recent.value)) } catch {}
}

function clearRecent() {
  recent.value = []
  try { localStorage.removeItem(props.storageKey) } catch {}
}

function applyRecent(q: string) {
  emit('update:modelValue', q)
}

function blurActive() {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
}

function onClose() {
  blurActive()
  emit('close')
}

function onConfirm() {
  const raw = props.modelValue.trim()
  if (!raw) return
  blurActive()
  remember(raw)
  emit('confirm', raw)
}

defineExpose({ remember, focus: () => searchRef.value?.focus?.() })
</script>

<template>
  <section
    v-if="open"
    class="overlay search-overlay"
    :aria-label="ariaLabel"
    @keydown.esc.stop="onClose"
  >
    <header class="searchtop">
      <GlassSearch
        ref="searchRef"
        :model-value="modelValue"
        :placeholder="placeholder"
        @update:model-value="emit('update:modelValue', $event)"
        @search="onConfirm"
      />
      <GlassButton :label="closeLabel" icon="close" @click="onClose" />
    </header>
    <div ref="results" class="overlay-list">
      <template v-if="!term && !showAll">
        <div class="hig-group-block">
          <div class="hig-filter-head">
            <span class="hig-caption">最近搜索</span>
            <button v-if="recent.length" type="button" class="hig-text-btn" @click="clearRecent">清除</button>
          </div>
          <div v-if="recent.length" class="hig-list">
            <button
              v-for="q in recent"
              :key="q"
              type="button"
              class="search-row is-compact"
              @click="applyRecent(q)"
            >
              <span class="search-badge is-group"><AppIcon name="search" /></span>
              <span class="search-copy"><strong>{{ q }}</strong></span>
              <AppIcon name="back" class="hig-chevron" />
            </button>
          </div>
          <p v-else class="ui-muted">{{ emptyHint }}</p>
        </div>
      </template>
      <template v-else>
        <slot :term="term" :remember="remember" :confirm="onConfirm" />
      </template>
    </div>
  </section>
</template>
