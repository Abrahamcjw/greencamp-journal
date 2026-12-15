<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { mapReads } from '../map/api.ts'
import { fromLibrary } from '../ui/memoryComposer.ts'
import { inspectSelection, mediaError, previewPhoto, selectionIndex, type MediaDraft } from '../ui/media.ts'
import AppIcon from './AppIcon.vue'
import ConfirmDialog from './ConfirmDialog.vue'
import GlassButton from './GlassButton.vue'
import PhotoImage from './PhotoImage.vue'

const props = defineProps<{
  title: string
  existingPhotos?: readonly MediaDraft[]
  allowEmpty?: boolean
  initialPhotos?: readonly MediaDraft[]
  busy?: boolean
  error?: string
}>()
const emit = defineEmits<{ back: []; next: [photos: MediaDraft[]] }>()
const album = ref<HTMLInputElement>()
const camera = ref<HTMLInputElement>()
// A creation step can return here with its selection still editable.
const initial = props.initialPhotos ?? []
const recent = ref<MediaDraft[]>(initial.filter(photo => photo.file || photo.local))
const library = ref<MediaDraft[]>([])
const picked = ref<MediaDraft[]>([...initial])
const source = ref<'recent' | 'library'>('recent')
const showingMenu = ref(false)
const confirming = ref(false)
const loading = ref(false)
const processing = ref('')
const error = ref('')
const more = ref(true)
let offset = 0
let disposed = false
const selection = computed(() => new Map(picked.value.map((p, index) => [p.key, index + 1])))
const existing = computed(() => props.existingPhotos ?? [])
const blocked = computed(() => new Set(existing.value.flatMap(p => p.media_id ? [p.media_id] : [])))
const skipped = ref(0)
let noticeTimer: ReturnType<typeof setTimeout> | undefined
function showSkipped(count: number) {
  clearTimeout(noticeTimer)
  skipped.value = count
  if (count) noticeTimer = setTimeout(() => { skipped.value = 0 }, 2600)
}
const locked = computed(() => !!processing.value || props.busy)
const choices = [{ id: 'recent', label: '最近项目' }, { id: 'library', label: '媒体库' }] as const

async function loadLibrary() {
  if (loading.value || !more.value) return
  loading.value = true
  error.value = ''
  try {
    const page = await mapReads.mediaLibrary(48, offset)
    if (disposed) return
    const loaded = new Set(library.value.map(item => item.media_id))
    library.value.push(...page.items.filter(item => !loaded.has(item.media_id)).map(fromLibrary))
    more.value = page.has_more && page.next_offset > offset
    offset = page.next_offset
  } catch (e) {
    if (source.value === 'library') error.value = mediaError(e)
  } finally {
    loading.value = false
  }
}

function changeSource(next: typeof source.value) {
  source.value = next
  showingMenu.value = false
  error.value = ''
  if (next === 'library' && !library.value.length) void loadLibrary()
}

async function selectFiles(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files || [])
  input.value = ''
  if (locked.value || !files.length) return
  error.value = ''
  showSkipped(0)
  let duplicates = 0
  const added: MediaDraft[] = []
  const selected = selectionIndex([...existing.value, ...picked.value])
  const previous = selectionIndex(recent.value.filter(photo => !selection.value.has(photo.key)))
  for (const [i, file] of files.entries()) {
    if (disposed) return
    processing.value = '读取图片 ' + (i + 1) + '/' + files.length
    try {
      const original = await inspectSelection(file)
      if (disposed) return
      if (await selected.duplicate(original)) {
        duplicates++
        continue
      }
      if (disposed) return
      const draft = await previewPhoto(file, original)
      if (disposed) return
      added.push(draft)
      selected.add(draft)
      // Reimporting a deselected photo replaces its old tile in Recent.
      const prior = previous.find(original)
      const index = prior ? recent.value.indexOf(prior) : -1
      if (index < 0) recent.value.push(draft)
      else recent.value[index] = draft
      picked.value.push(draft)
    } catch (e) {
      error.value = file.name + ' · ' + mediaError(e)
    }
  }
  processing.value = ''
  if (disposed) return
  showSkipped(duplicates)
  for (const photo of added) void photo.local?.prepare()
}

function unpick(key: string) {
  showSkipped(0)
  picked.value = picked.value.filter(p => p.key !== key)
}
async function toggle(photo: MediaDraft) {
  if (locked.value) return
  if (selection.value.has(photo.key)) return unpick(photo.key)
  showSkipped(0)
  error.value = ''
  processing.value = '正在核对图片…'
  try {
    const selected = selectionIndex([...existing.value, ...picked.value])
    const duplicate = await selected.duplicate(photo)
    if (disposed) return
    if (duplicate) showSkipped(1)
    else {
      picked.value.push(photo)
      void photo.local?.prepare()
    }
  } catch (e) {
    error.value = mediaError(e)
  } finally {
    processing.value = ''
  }
}
function back() {
  if (showingMenu.value) showingMenu.value = false
  else if (picked.value.length) confirming.value = true
  else emit('back')
}
onBeforeUnmount(() => { disposed = true; clearTimeout(noticeTimer) })
</script>

<template>
  <section class="creation-screen" role="dialog" aria-modal="true" :aria-label="title" @keydown.esc.stop="!locked && back()">
    <header class="creation-header">
      <GlassButton label="返回" icon="back" :disabled="locked" @click="back" />
      <h2>{{ title }}</h2>
    </header>
    <div class="creation-source">
      <button type="button" class="creation-source-button" :disabled="locked"
        :aria-expanded="showingMenu" @click="showingMenu = !showingMenu">
        {{ source === 'recent' ? '最近项目' : '媒体库' }}<AppIcon name="back" />
      </button>
      <span v-if="skipped" class="ui-muted" role="status">已跳过 {{ skipped }} 张重复图片</span>
      <template v-if="showingMenu">
        <button type="button" class="creation-dismiss" aria-label="收起图片来源" @click="showingMenu = false"></button>
        <div class="creation-menu">
          <button v-for="opt in choices" :key="opt.id" type="button" :aria-pressed="opt.id === source" @click="changeSource(opt.id)">
            {{ opt.label }}<AppIcon v-if="opt.id === source" name="check" />
          </button>
        </div>
      </template>
    </div>
    <input ref="album" hidden type="file" accept="image/*" multiple @change="selectFiles">
    <input ref="camera" hidden type="file" accept="image/*" capture="environment" @change="selectFiles">
    <div v-for="choice in choices" v-show="source === choice.id" :key="choice.id" class="creation-scroll" :inert="showingMenu">
      <div class="photo-gallery cols-3 creation-grid">
        <template v-if="choice.id === 'recent'">
          <button type="button" class="creation-access is-camera" :disabled="locked" @click="camera?.click()"><AppIcon name="camera" />拍照</button>
          <button type="button" class="creation-access" :disabled="locked" @click="album?.click()"><AppIcon name="album" />从相册选择</button>
        </template>
        <button v-for="photo in choice.id === 'recent' ? recent : library" :key="photo.key"
          class="photo-tile" type="button" :disabled="locked || !!photo.media_id && blocked.has(photo.media_id)"
          :aria-pressed="selection.has(photo.key)" :aria-label="photo.filename || '图片'" @click="toggle(photo)">
          <PhotoImage :photo="photo" variant="thumb" />
          <span class="creation-number" :class="{ 'is-selected': selection.has(photo.key) }">
            <AppIcon v-if="photo.media_id && blocked.has(photo.media_id)" name="check" />
            <template v-else>{{ selection.get(photo.key) }}</template>
          </span>
        </button>
      </div>
      <template v-if="choice.id === 'library'">
        <button v-if="more" type="button" class="creation-more" :disabled="loading || locked" @click="loadLibrary">{{ loading ? '正在读取…' : '加载更多' }}</button>
        <p v-else-if="!library.length" class="ui-muted creation-more">媒体库暂无图片</p>
      </template>
    </div>
    <footer class="creation-footer">
      <p v-if="error || props.error" class="ui-error" role="alert">{{ error || props.error }}</p>
      <p v-if="processing" class="ui-muted" role="status">{{ processing }}</p>
      <div class="creation-actions">
        <GlassButton :disabled="locked || (!allowEmpty && !picked.length)" variant="primary" :label="busy ? '正在读取地点…' : '下一步'" @click="emit('next', picked)" />
      </div>
    </footer>
    <ConfirmDialog v-if="confirming" title="放弃本次选图？" message="返回后将清除本次选择。" @cancel="confirming = false" @confirm="emit('back')" />
  </section>
</template>
