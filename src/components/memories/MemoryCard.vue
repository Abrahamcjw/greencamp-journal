<script setup lang="ts">
import { experiment, glass } from '../../ui/glassExperiment'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import type { MemoryPost } from '../../../shared/memory-posts.ts'
import { memoryPhotos } from '../../ui/memoryFeed.ts'
import PhotoCarousel from '../PhotoCarousel.vue'
import AppIcon from '../AppIcon.vue'

const props = defineProps<{ post: MemoryPost; disableView?: boolean; busy: boolean; publicRead?: boolean }>()
const emit = defineEmits<{ trail:[id:string]; like: []; actions: [index: number]; view: [index: number] }>()
const photos = computed(() => memoryPhotos(props.post))
const index = ref(0)
const location = computed(() => {
  const photo = props.post.photos[index.value]
  return photo?.marker_name || (photo?.lat != null && photo.lon != null ? '拍摄位置' : '地点未设置')
})
const expanded = ref(false), more = ref(false)
const text = ref<HTMLElement>(), line = ref<HTMLElement>()
const bodyId = useId()
const firstLine = computed(() => props.post.body.split(/\r?\n/, 1)[0])
function measure() {
  if (!line.value || !text.value?.clientWidth || expanded.value) return
  // Test the full row width, including the space currently occupied by “更多”.
  more.value = firstLine.value.length !== props.post.body.length || line.value.scrollWidth > text.value.clientWidth
}
let openedAt = 0
async function toggleBody(event: MouseEvent) {
  const row = text.value
  if (!row) return
  const scroller = row.closest<HTMLElement>('.memory-scroll')
  const top = () => row.getBoundingClientRect().top - (scroller?.getBoundingClientRect().top ?? 0)
  const before = top()
  if (!expanded.value) openedAt = before
  expanded.value = !expanded.value
  await nextTick()
  if (!row.isConnected) return
  if (!expanded.value) measure()
  if (scroller) {
    // Keep a visible first line still. After reading far down, return it to its opening position.
    const inset = parseFloat(getComputedStyle(scroller).paddingTop)
    const target = !expanded.value && before < inset
      ? Math.max(inset, Math.min(openedAt, scroller.clientHeight - row.offsetHeight))
      : before
    const shift = top() - target
    if (Math.abs(shift) >= 1) scroller.scrollTop += shift
  }
  if (event.detail === 0) row.querySelector('button')?.focus({ preventScroll: true })
}
let observer: ResizeObserver | undefined
onMounted(() => {
  observer = new ResizeObserver(measure)
  if (line.value) observer.observe(line.value)
})
watch(() => props.post.body, () => { expanded.value = false; void nextTick(measure) })
onBeforeUnmount(() => observer?.disconnect())
</script>
<template>
  <article class="memory-post" :data-id="post.id">
    <h2 :class="{ 'ui-muted': location === '地点未设置' }">{{ location }}</h2>
    <PhotoCarousel :fan="glass === 'fan' && photos.length > 1" v-model:index="index" progressive :photos="photos" :disable-view="disableView" @view="emit('view', $event)" @actions="emit('actions', $event)" />
    <div class="memory-info" :style="experiment ? undefined : {display:'contents'}">
      <button v-for="trail in post.trails" :key="trail.id" type="button" class="memory-trail" @click="emit('trail',trail.id)"><AppIcon name="hike"/>{{trail.name}}</button>
      <div class="memory-caption">
        <button type="button" class="memory-like" :aria-pressed="post.liked" :disabled="busy || publicRead"
          :aria-label="post.liked ? '取消喜欢' : '喜欢'" @click="emit('like')">
          <AppIcon name="thumbup" />{{ post.like_count }}
        </button>
        <div v-show="post.body" ref="text" class="memory-text" :class="{ expanded }">
          <p ref="line">
            <button v-if="expanded" type="button" class="memory-collapse" aria-expanded="true"
              aria-label="收起正文" :aria-describedby="bodyId" @click="toggleBody">
              <span :id="bodyId">{{ post.body }}</span>
            </button>
            <template v-else>{{ firstLine }}</template>
          </p>
          <button v-if="!expanded && more" type="button" aria-expanded="false" @click="toggleBody">… 更多</button>
        </div>
        <time class="ui-muted" :datetime="post.date || undefined">{{ post.date || '日期未设置' }}</time>
      </div>
    </div>
  </article>
</template>
