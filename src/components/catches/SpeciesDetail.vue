<script setup lang="ts">
import { vImageSrc } from '../../ui/imageLoad.ts'
import { computed } from 'vue'
import type { CatchRecord } from '../../../shared/catches.ts'
import { presetSpecies } from '../../../shared/species.ts'
import { catchCover, catchMarkers, catchStats, ownerInitial, unlockDate } from '../../ui/catchDetails.ts'
import AppIcon from '../AppIcon.vue'
import GlassButton from '../GlassButton.vue'
import PhotoImage from '../PhotoImage.vue'
import AssociatedMap from './AssociatedMap.vue'
import CatchCard from './CatchCard.vue'

const props = defineProps<{ speciesId: string; records: CatchRecord[] }>()
const emit = defineEmits<{
  back: []
  open: [id: string]
  openSpeciesMap: [target: { speciesId: string; markerId?: string }]
}>()
const species = computed(() => presetSpecies.find(item => item.id === props.speciesId))
const stats = computed(() => catchStats(props.records))
const first = computed(() => stats.value.first)
const markers = computed(() => catchMarkers(props.records))
function enter(markerId?: string) {
  emit('openSpeciesMap', { speciesId: props.speciesId, markerId })
}
</script>

<template>
  <section class="catch-detail" aria-label="图鉴详情" @keydown.esc.stop="emit('back')">
    <header class="memory-heading">
      <GlassButton icon="back" label="返回" @click="emit('back')" />
      <h1>图鉴详情</h1>
    </header>
    <div class="ui-scroll">
      <article v-if="species" class="atlas-detail memory-column">
        <div class="atlas-detail-plate"><img v-image-src="species.image" :alt="species.name" decoding="async"></div>
        <header class="atlas-detail-head">
          <h1>{{ species.name }}</h1>
          <em class="atlas-detail-latin">{{ species.latin }}</em>
          <p class="ui-muted">{{ species.family }} {{ species.familyLatin }}</p>
        </header>
        <div v-if="!stats.records.length" class="catch-locked">
          <AppIcon name="lock" />
          <p>该鱼种尚未解锁</p>
        </div>
        <template v-else>
          <div class="catch-owners">
            <article v-for="owner in stats.owners" :key="owner.id" class="catch-owner">
              <h3><span class="catch-avatar" aria-hidden="true">{{ ownerInitial(owner.name) }}</span>{{ owner.name }}</h3>
              <div><strong>{{ owner.count }}</strong> 条</div>
              <p v-if="owner.unlocked" class="ui-muted">解锁于 {{ owner.unlocked }}</p>
            </article>
          </div>
          <div v-if="stats.longest || stats.heaviest" class="catch-metrics">
            <div v-if="stats.longest">
              <h3>最长 PB</h3>
              <strong>{{ stats.longest.length_cm }}</strong> cm
              <p class="ui-muted">{{ stats.longest.owner_name || '佚名' }}</p>
            </div>
            <div v-if="stats.heaviest" class="catch-weight">
              <h3>最重 PB</h3>
              <strong>{{ stats.heaviest.weight_g }}</strong> g
              <p class="ui-muted">{{ stats.heaviest.owner_name || '佚名' }}</p>
            </div>
          </div>
          <section v-if="first" class="catch-unlock">
            <h2>首次解锁</h2>
            <button type="button" class="photo-tile" @click="emit('open', first.id)">
              <PhotoImage :photo="catchCover(first)" variant="thumb" />
              <span class="photo-tile-scrim">
                <span class="catch-label">
                  <strong class="atlas-cn">{{ first.owner_name || '佚名' }}</strong>
                  <span v-if="first.marker_name" class="atlas-latin">{{ first.marker_name }}</span>
                </span>
                <time>{{ unlockDate(first) }}</time>
              </span>
            </button>
          </section>
          <AssociatedMap v-if="markers.length" :markers="markers" @enter="enter" />
          <section class="catch-collection">
            <header><h2>收藏记录</h2><span class="ui-muted">{{ stats.records.length }} 条</span></header>
            <div class="photo-gallery cols-2">
              <CatchCard v-for="post in stats.records" :key="post.id" :post="post" by-owner @open="emit('open', post.id)" />
            </div>
          </section>
        </template>
      </article>
      <p v-else class="ui-muted">未找到对应鱼种</p>
    </div>
  </section>
</template>
