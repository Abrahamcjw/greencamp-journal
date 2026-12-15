<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { chooseMain, normalizeRoles, removeDraft, preparePhoto, importPhoto, mediaError, type MediaDraft, type MediaMetadata } from '../ui/media.ts'
import GlassButton from './GlassButton.vue'
import PhotoImage from './PhotoImage.vue'
import PhotoViewer from './PhotoViewer.vue'
import MediaLibrarySheet from './MediaLibrarySheet.vue'
import type { MediaLibraryItem } from '../map/types.ts'
import AppIcon from './AppIcon.vue'

const props = withDefaults(defineProps<{
  modelValue: MediaDraft[]
  mode?: 'map' | 'equipment'
  max?: number
  disabled?: boolean
  inspectOriginal?: (file: File) => Promise<MediaMetadata>
}>(), { mode: 'equipment', max: 50, disabled: false })

const emit = defineEmits<{ 'update:modelValue': [MediaDraft[]]; busy: [boolean] }>()
const picker = ref<HTMLInputElement>(), camera = ref<HTMLInputElement>()
const busy = ref(false), error = ref(''), url = ref(''), showLink = ref(false), sheetOpen = ref(false), libraryOpen = ref(false)
const view = ref(false), index = ref(0), drag = ref(false)
const limit = computed(() => Math.max(1, Math.min(50, props.max)))
const locked = computed(() => props.disabled || busy.value)
const canAdd = computed(() => !locked.value && props.modelValue.length < limit.value)

let active = true, controller: AbortController | undefined
onBeforeUnmount(() => { active = false; controller?.abort(); if (busy.value) emit('busy', false) })

function update(items: MediaDraft[]) {
  emit('update:modelValue', props.mode === 'equipment' ? normalizeRoles(items) : items)
}

async function add(files: File[]) {
  if (locked.value || !files.length) return
  if (files.length + props.modelValue.length > limit.value) { error.value = '图片数量超过限制'; return }
  busy.value = true; emit('busy', true); error.value = ''
  try {
    const next: MediaDraft[] = []
    for (const file of files) next.push(await preparePhoto(file, props.inspectOriginal))
    if (active) {
      if (next.length + props.modelValue.length > limit.value) throw new Error('图片数量超过限制')
      update([...props.modelValue, ...next])
    }
  } catch (e) {
    if (active) error.value = mediaError(e)
  } finally {
    if (active) { busy.value = false; emit('busy', false) }
  }
}

function picked(event: Event) {
  const target = event.target as HTMLInputElement
  const files = Array.from(target.files ?? [])
  target.value = ''
  void add(files)
}
function dropped(event: DragEvent) {
  drag.value = false
  if (event.dataTransfer) void add(Array.from(event.dataTransfer.files))
}
function pasted(event: ClipboardEvent) {
  if (locked.value) return
  const files = Array.from(event.clipboardData?.files ?? []).filter(f => f.type.startsWith('image/'))
  if (files.length) { event.preventDefault(); void add(files) }
}
async function addLink() {
  if (locked.value || !url.value.trim()) return
  if (props.modelValue.length >= limit.value) { error.value = '图片数量超过限制'; return }
  busy.value = true; emit('busy', true); error.value = ''
  controller = new AbortController()
  try {
    const file = await importPhoto(url.value.trim(), controller.signal)
    const next = await preparePhoto(file, props.inspectOriginal)
    if (active) {
      if (props.modelValue.length >= limit.value) throw new Error('图片数量超过限制')
      update([...props.modelValue, next])
      url.value = ''; showLink.value = false
    }
  } catch (e) {
    if (active) error.value = mediaError(e) + '。可选择本地图片'
  } finally {
    controller = undefined
    if (active) { busy.value = false; emit('busy', false) }
  }
}

function openAddSheet() {
  if (!canAdd.value) return
  sheetOpen.value = true
}
function pickCamera() { sheetOpen.value = false; camera.value?.click() }
function pickAlbum() { sheetOpen.value = false; picker.value?.click() }
function pickLink() { sheetOpen.value = false; showLink.value = true }
function pickFromLibrary(chosen: MediaLibraryItem[]) {
  if (!chosen.length || locked.value) return
  const remaining = limit.value - props.modelValue.length
  if (remaining <= 0) return
  const existing = new Set(props.modelValue.map(p => p.media_id).filter(Boolean))
  const added: MediaDraft[] = []
  let hasMain = props.modelValue.some(p => p.role === 'main')
  for (const item of chosen) {
    if (added.length >= remaining) break
    if (existing.has(item.media_id)) continue
    const draft: MediaDraft = {
      key: 'lib:' + item.media_id + ':' + crypto.randomUUID().slice(0, 6),
      media_id: item.media_id,
      filename: item.filename,
      metadata: {
        filename: item.filename ?? undefined,
        width: item.width ?? undefined,
        height: item.height ?? undefined,
        time: item.time ?? undefined,
        lat: item.lat ?? undefined,
        lon: item.lon ?? undefined
      }
    }
    if (props.mode === 'equipment') {
      draft.role = hasMain ? 'angle' : 'main'
      hasMain = true
    }
    added.push(draft)
  }
  if (added.length) update([...props.modelValue, ...added])
}

function remove(key: string) { if (!locked.value) update(removeDraft(props.modelValue, key, props.mode === 'equipment')) }
function main(key: string) { if (!locked.value) update(chooseMain(props.modelValue, key)) }
</script>

<template>
  <section class="media-editor" aria-label="编辑图片" @paste="pasted">
    <input ref="picker" type="file" accept="image/*" :multiple="limit > 1" hidden :disabled="locked" @change="picked">
    <input v-if="mode === 'map'" ref="camera" type="file" accept="image/*" capture="environment" hidden :disabled="locked" @change="picked">

    <!-- 固定 88px 高度横滑照片轨：无论 0 张还是 20 张永不顶跑表单 -->
    <div
      class="photo-rail"
      :class="{ 'is-dragging': drag }"
      @dragover.prevent="drag = !locked"
      @dragleave="drag = false"
      @drop.prevent="dropped"
    >
      <article v-for="(photo, i) in modelValue" :key="photo.key" class="photo-rail-item">
        <button type="button" class="photo-rail-open" :aria-label="'查看照片 ' + (i + 1)" @click="index = i; view = true">
          <PhotoImage :photo="photo" :alt="photo.filename || '照片 ' + (i + 1)" fit="cover" variant="thumb" />
        </button>
        <button
          v-if="mode === 'equipment' && photo.role"
          type="button"
          class="photo-rail-role"
          :class="{ 'is-main': photo.role === 'main' }"
          :disabled="locked"
          @click.stop="photo.role !== 'main' && main(photo.key)"
        >
          {{ photo.role === 'main' ? '主图' : '设主图' }}
        </button>
        <button type="button" class="photo-rail-del" aria-label="移除照片" :disabled="locked" @click.stop="remove(photo.key)">
          <AppIcon name="close" />
        </button>
      </article>

      <button
        v-if="modelValue.length < limit"
        type="button"
        class="photo-rail-add"
        :disabled="!canAdd"
        @click="openAddSheet"
      >
        <AppIcon :name="busy ? 'album' : 'plus'" />
        <span>{{ busy ? '处理中' : modelValue.length ? `${modelValue.length}/${limit}` : '添加照片' }}</span>
      </button>
    </div>

    <div v-if="showLink && mode === 'equipment'" class="ui-row photo-link-row">
      <input v-model="url" class="ui-input" type="url" inputmode="url" aria-label="图片链接" placeholder="粘贴图片 https:// 链接" :disabled="locked" @keydown.enter.prevent="addLink">
      <GlassButton label="添加" variant="primary" :disabled="locked || !url.trim()" @click="addLink" />
      <GlassButton label="关闭链接" icon="close" @click="showLink = false" />
    </div>
    <p v-if="error" class="ui-error" role="alert">{{ error }}</p>

    <!-- iOS 原生底部动作表（替代顶部丑陋大按钮） -->
    <Transition name="gm-fade">
      <div v-if="sheetOpen" class="ios-as-backdrop" role="dialog" aria-modal="true" aria-label="添加照片" @click.self="sheetOpen = false">
        <div class="ios-as-wrap">
          <div class="ios-as-group">
            <button v-if="mode === 'map'" type="button" class="ios-as-btn" @click="pickCamera">
              <AppIcon name="camera" />
              <span>拍摄照片</span>
            </button>
            <button type="button" class="ios-as-btn" @click="pickAlbum">
              <AppIcon name="album" />
              <span>从相册选择</span>
            </button>
            <button type="button" class="ios-as-btn" @click="sheetOpen = false; libraryOpen = true">
              <AppIcon name="layers" />
              <span>从手账照片选</span>
            </button>
            <button v-if="mode === 'equipment'" type="button" class="ios-as-btn" @click="pickLink">
              <AppIcon name="link" />
              <span>通过图片链接添加</span>
            </button>
          </div>
          <button type="button" class="ios-as-cancel" @click="sheetOpen = false">取消</button>
        </div>
      </div>
    </Transition>

    <MediaLibrarySheet
      :open="libraryOpen"
      :multiple="limit > 1"
      :existing-ids="modelValue.map(p => p.media_id).filter((x): x is string => !!x)"
      @close="libraryOpen = false"
      @pick="pickFromLibrary"
    />

    <PhotoViewer :open="view" v-model:index="index" :photos="modelValue" :equipment="mode === 'equipment'" :editable="!locked" @close="view = false" @main="main" @remove="remove" />
  </section>
</template>
