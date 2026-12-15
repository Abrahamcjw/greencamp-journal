<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { CatchRecord } from '../../shared/catches.ts'
import AppIcon from '../components/AppIcon.vue'
import SearchOverlay from '../components/SearchOverlay.vue'
import CatchFilters from '../components/catches/CatchFilters.vue'
import SpeciesCard from '../components/catches/SpeciesCard.vue'
import { filterAtlas, type Filters } from '../ui/catchFilters.ts'
import { catchStats } from '../ui/catchDetails.ts'

const props = defineProps<{ catchesBySpecies: Map<string, CatchRecord[]>; loading: boolean }>()
const emit = defineEmits<{ open: [id: string]; count: [number]; overlay: [boolean] }>()
const query = ref('')
const searchOpen = ref(false), filterOpen = ref(false)
const filters = ref<Filters>({})
const unlocked = computed(() => new Set(props.catchesBySpecies.keys()))
const atlas = computed(() => filterAtlas(query.value, filters.value, unlocked.value))
const filtered = computed(() => atlas.value.items)
const pb = computed(() => new Map([...props.catchesBySpecies].map(([id, posts]) => [id, catchStats(posts).pb])))
watch(() => atlas.value.collected, value => emit('count', value), {immediate: true})
watch(() => searchOpen.value || filterOpen.value, value => emit('overlay', value))
defineExpose({
  toggleSearch() { searchOpen.value = !searchOpen.value },
  openFilter() { filterOpen.value = true }
})
</script>

<template>
  <section class="mod-shell is-embedded" aria-label="鱼种图鉴">
    <div class="ui-scroll mod-scroll is-tabbed-scroll" :inert="searchOpen || filterOpen">
      <p v-if="loading" class="ui-muted" role="status">正在读取图鉴…</p>
      <div v-else-if="filtered.length" class="atlas-grid">
        <SpeciesCard v-for="fish in filtered" :key="fish.id" :species="fish"
          :count="catchesBySpecies.get(fish.id)?.length" :pb="pb.get(fish.id)" @open="emit('open', fish.id)" />
      </div>
      <p v-else class="ui-muted">未找到匹配的鱼种</p>
    </div>

    <CatchFilters v-if="filterOpen" :value="filters" :query="query" :unlocked="unlocked" :owners="[]"
      @apply="filters = $event; filterOpen = false" @back="filterOpen = false" />
    <SearchOverlay
      v-model="query"
      :open="searchOpen"
      storage-key="greencamp-journal.species.recent-searches"
      placeholder="搜索鱼种名、俗称（如青稍、白条）或学名"
      empty-hint="输入鱼种中文名、俗称、科属或学名即可检索图鉴"
      close-label="返回图鉴"
      aria-label="搜索鱼种图鉴"
      @close="searchOpen = false"
      @confirm="searchOpen = false"
    >
      <template #default="{ remember, confirm }">
        <p v-if="loading" class="ui-muted" role="status">正在读取图鉴…</p>
        <div v-else class="hig-group-block">
          <div class="hig-filter-head">
            <span class="hig-caption">匹配鱼种（{{ filtered.length }}）</span>
            <button v-if="filtered.length" type="button" class="hig-text-btn" @click="confirm">在列表中查看</button>
          </div>
          <div v-if="filtered.length" class="hig-list">
            <button
              v-for="s in filtered.slice(0, 40)"
              :key="s.id"
              type="button"
              class="search-row"
              @click="remember(query); searchOpen = false; emit('open', s.id)"
            >
              <span class="search-badge is-group"><AppIcon name="fish" /></span>
              <span class="search-copy">
                <strong>{{ s.name }}</strong>
                <small>{{ [s.family, (catchesBySpecies.get(s.id)?.length ?? 0) > 0 ? `已解锁 · ${catchesBySpecies.get(s.id)!.length} 条` : '待解锁', s.aliases.slice(0, 2).join(' / ')].filter(Boolean).join(' · ') }}</small>
              </span>
              <AppIcon name="back" class="hig-chevron" />
            </button>
          </div>
          <p v-else class="ui-muted">未找到匹配的鱼种</p>
        </div>
      </template>
    </SearchOverlay>
  </section>
</template>
