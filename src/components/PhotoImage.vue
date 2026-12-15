<script setup lang="ts">
import { acquirePhoto } from '../ui/photo-source.ts'
import { vImageSrc } from '../ui/imageLoad.ts'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { EquipmentType } from '../../shared/equipment.ts'
import type { MediaDraft } from '../ui/media.ts'
import AppIcon from './AppIcon.vue'
import EquipmentGlyph from './EquipmentGlyph.vue'

const props = withDefaults(defineProps<{ photo?: MediaDraft; alt?: string; fit?: 'cover'|'contain'; variant?: 'thumb'|'full'; progressive?: boolean; equipmentType?: EquipmentType }>(),{alt:'',fit:'cover',variant:'full'})
const url = ref('')
const failed = ref(false)
let initialized = false
let prevFile: File | undefined
let prevSrc: string | undefined
let prevMediaId: string | undefined
let prevVariant: 'thumb'|'full' = 'full'
let revokeLocal = () => {}
let retried = false
let retryTimer: ReturnType<typeof setTimeout> | undefined

function clearRetry() {
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = undefined }
}
function mediaUrl(id: string, variant: 'thumb'|'full', retry = false) {
  const qs = variant === 'thumb' ? (retry ? '?v=thumb&r=1' : '?v=thumb') : (retry ? '?r=1' : '')
  return '/media/' + encodeURIComponent(id) + qs
}

const preview = computed(() => {
  const photo = props.photo
  return import.meta.env.MODE !== 'demo' && props.progressive && props.variant === 'full' && photo?.media_id && !photo.src && !localFile() && !url.value.includes('?r=')
    ? mediaUrl(photo.media_id, 'thumb') : undefined
})

function localFile() {
  const photo = props.photo
  if (props.variant === 'thumb' && photo?.thumbFile) return photo.thumbFile
  return photo?.file ?? photo?.local?.file
}
watch(()=>[localFile(),props.photo?.src,props.photo?.media_id,props.variant] as const,([file,src,mediaId,variant])=>{
  if(initialized && file===prevFile && src===prevSrc && mediaId===prevMediaId && variant===prevVariant) return
  initialized=true
  prevFile=file;prevSrc=src;prevMediaId=mediaId;prevVariant=variant
  clearRetry();revokeLocal();revokeLocal=()=>{}
  url.value='';failed.value=false;retried=false
  if(file){const local=URL.createObjectURL(file);url.value=local;revokeLocal=()=>URL.revokeObjectURL(local)}
  else if(src) url.value=src
  else if(mediaId && import.meta.env.MODE==='demo'){
    const image=acquirePhoto(mediaId)
    revokeLocal=image.release
    image.ready.then(src=>{if(revokeLocal===image.release)url.value=src}).catch(()=>{if(revokeLocal===image.release)failed.value=true})
  }
  else if(mediaId) url.value=mediaUrl(mediaId,variant)
},{immediate:true})

function onError() {
  if (!retried && prevMediaId) {
    retried = true
    const id = prevMediaId
    const variant = prevVariant
    url.value = ''
    retryTimer = setTimeout(() => {
      if (prevMediaId === id) url.value = mediaUrl(id, variant, true)
    }, 350)
    return
  }
  failed.value = true
}

onBeforeUnmount(()=>{clearRetry();revokeLocal()})
</script>

<template>
  <span class="photo-image" :class="'fit-'+fit">
    <img v-if="url && !failed" v-image-src="{ src: url, preview }" :alt="alt" decoding="async" draggable="false" @error="onError">
    <span v-else class="photo-placeholder" :role="alt?'img':undefined" :aria-label="alt || undefined">
      <EquipmentGlyph v-if="equipmentType" :type="equipmentType" />
      <AppIcon v-else name="album" />
    </span>
  </span>
</template>
