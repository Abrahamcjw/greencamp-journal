<script setup lang="ts">
import { computed } from 'vue'
import type { CatchRecord } from '../../../shared/catches.ts'
import { catchCover, catchDay } from '../../ui/catchDetails.ts'
import AppIcon from '../AppIcon.vue'
import PhotoImage from '../PhotoImage.vue'

const props = defineProps<{ post: CatchRecord; byOwner?: boolean }>()
const emit = defineEmits<{ open: [] }>()
const cover = computed(() => catchCover(props.post))
const day = computed(() => catchDay(props.post))
</script>

<template>
  <button type="button" class="photo-tile catch-card" @click="emit('open')">
    <PhotoImage v-if="cover" :photo="cover" variant="thumb" />
    <span v-else class="photo-tile-empty"><AppIcon name="fish" /></span>
    <span v-if="day" class="atlas-badge">{{ day }}</span>
    <span class="photo-tile-scrim">
      <span class="catch-label">
        <strong class="atlas-cn">{{ byOwner ? post.owner_name || '佚名' : post.name }}</strong>
        <span v-if="post.marker_name" class="atlas-latin">{{ post.marker_name }}</span>
      </span>
      <span v-if="post.length_cm != null || post.weight_g != null" class="catch-values atlas-pb-txt">
        <span v-if="post.length_cm != null">{{ post.length_cm }} cm</span>
        <span v-if="post.weight_g != null">{{ post.weight_g }} g</span>
      </span>
    </span>
  </button>
</template>
