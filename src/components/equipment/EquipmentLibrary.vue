<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import type { EquipmentType } from '../../../shared/equipment.ts'
import { ApiError } from '../../api/client.ts'
import { equipmentReads } from '../../equipment/api.ts'
import { applyLibraryScope, libraryParams, type LibraryItem, type LibraryKind, type LibraryFilters, type LibraryScope } from '../../equipment/library.ts'
import { mediaError } from '../../ui/media.ts'
import { pageCount, pageScroll } from '../../ui/navigation.ts'
import EquipmentCard from './EquipmentCard.vue'
import GlassButton from '../GlassButton.vue'
import GlassSearch from '../GlassSearch.vue'
import { listPageSize } from '../../../shared/pagination.ts'

const props = withDefaults(defineProps<{
  kind: LibraryKind
  visible?: boolean
  pageTrayOpen?: boolean
  mode?: 'list' | 'search' | 'picker'
  category?: EquipmentType
  selected?: string[]
  filters?: LibraryFilters
  scope?: LibraryScope
  revision?: number
  initial?: LibraryItem[]
}>(), { mode: 'picker', visible: true })
const query = defineModel<string>({ default: '' })
const emit = defineEmits<{ choose: [item: LibraryItem]; count: [value: number]; tray: [open: boolean]; expired: [] }>()
const read = equipmentReads()
const list = computed(() => props.mode === 'list')
const name = computed(() => props.kind === 'rig' ? '清单' : '装备')
const criteria = computed(() => props.category ? {equipment_type: [props.category]} : props.filters ?? {})
const items = ref<LibraryItem[]>([])
const total = ref(0), displayedPage = ref(1)
const page = defineModel<number>('page', {default: 1})
const scroll = ref<HTMLElement>(), more = ref<HTMLElement>()
const pageScrolls = pageScroll(scroll, () => props.pageTrayOpen, open => emit('tray', open))
const suggestions = ref<string[]>([])
const loading = ref(false), failure = ref(''), retry = ref(0)
let request: AbortController | undefined
const search = computed(() => query.value.trim())
watch([search, criteria, () => props.kind, () => props.scope], () => {
  page.value = 1
  items.value = []
  pageScrolls.toTop()
})
watch([page, search, criteria, retry, () => props.kind, () => props.revision, () => props.initial, () => props.scope], (_, __, clean) => {
  request?.abort()
  failure.value = ''
  suggestions.value = []
  if (!search.value && props.initial) {
    loading.value = false
    items.value = props.initial
    total.value = items.value.length
    return
  }
  loading.value = true
  const timer = setTimeout(() => void fetchItems(false), search.value ? 140 : 0)
  clean(() => clearTimeout(timer))
}, { immediate: true })

async function fetchItems(append: boolean) {
  if (append && (loading.value || items.value.length >= total.value)) return
  const controller = request = new AbortController()
  loading.value = true
  failure.value = ''
  const limit = list.value ? listPageSize : 48
  const offset = list.value ? (page.value - 1) * limit : append ? items.value.length : 0
  try {
    const params = applyLibraryScope(libraryParams(criteria.value, search.value, limit, offset), props.scope)
    if(import.meta.env.MODE==='demo' && props.kind==='equipment' && props.mode!=='picker')params.set('stock','1')
    const result = await read.browse(props.kind, params, controller.signal)
    if (controller.signal.aborted) return
    // Returning from another module must not discard later pages of a search.
    if (!list.value && !append) {
      const retained = Math.min(items.value.length, result.total)
      while (result.items.length < retained) {
        params.set('offset', String(result.items.length))
        const next = await read.browse(props.kind, params, controller.signal)
        if (controller.signal.aborted) return
        if (!next.items.length) break
        result.items.push(...next.items)
      }
    }
    total.value = result.total
    emit('count', result.total)
    if (list.value && page.value > pageCount(result.total, limit)) {
      page.value = pageCount(result.total, limit)
      return
    }
    if (!append) suggestions.value = (result.suggestions ?? []).filter(s => s !== search.value)
    if (append && !result.items.length && result.total > offset) throw new Error('列表读取不完整，请重试')
    items.value = append ? [...items.value, ...result.items] : result.items
    if (list.value && displayedPage.value !== page.value) {
      displayedPage.value = page.value
      await nextTick()
      if (!controller.signal.aborted) pageScrolls.toTop()
    }
  } catch (e) {
    if (controller.signal.aborted) return
    if (e instanceof ApiError && e.status === 401) emit('expired')
    failure.value = mediaError(e)
  } finally {
    if (!controller.signal.aborted) loading.value = false
  }
}
watch(more, (node, _, clean) => {
  if (!node || typeof IntersectionObserver === 'undefined') return
  const observer = new IntersectionObserver(entries => {
    if (entries.some(e => e.isIntersecting)) void fetchItems(true)
  }, { root: props.mode === 'search' ? node.closest('.overlay-list') : scroll.value, rootMargin: '200px' })
  observer.observe(node)
  clean(() => observer.disconnect())
}, {flush: 'post'})
onBeforeUnmount(() => request?.abort())

function choose(item: LibraryItem) {
  if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur()
  emit('choose', item)
}
</script>

<template>
  <div v-if="mode === 'picker'" class="creation-source catch-choice-search">
    <GlassSearch v-model="query" :placeholder="'搜索' + name" />
  </div>
  <div v-show="visible" ref="scroll" @scroll.passive="list && visible && pageScrolls.track()"
    :style="list ? pageScrolls.style : undefined"
    :class="list ? 'ui-scroll mod-scroll is-tabbed-scroll page-list' : mode === 'picker' ? 'creation-scroll' : 'equipment-results'">
    <slot />
    <div v-if="search && suggestions.length" class="equipment-suggestions">
      <button v-for="word in suggestions" :key="word" type="button" class="ios-bar-action" @click="query = word">{{ word }}</button>
    </div>
    <Transition :css="list" name="catch-page">
      <div v-if="items.length" :key="displayedPage" class="photo-gallery cols-2 creation-grid" :aria-busy="loading">
        <EquipmentCard v-for="item in items" :key="item.id" :item="item" :selected="selected?.includes(item.id)" @open="choose(item)" />
      </div>
    </Transition>
    <div v-if="failure" class="creation-more">
      <p class="ui-error" role="alert">{{ failure }}</p>
      <GlassButton variant="secondary" label="重试" @click="retry++" />
    </div>
    <p v-else-if="loading" class="creation-more ui-muted" role="status">正在读取…</p>
    <p v-else-if="!items.length" class="creation-more ui-muted">{{ search ? '未找到匹配的' : '暂无' }}{{ name }}</p>
    <div v-else-if="!list && items.length < total" ref="more" class="creation-more">
      <GlassButton variant="secondary" label="查看更多" @click="fetchItems(true)" />
    </div>
    <slot name="after" />
  </div>
</template>
