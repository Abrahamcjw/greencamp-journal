<script setup lang="ts">
import {ref} from 'vue'
import {validCoordinate,type Coordinate} from '../../../shared/coordinates.ts'
import type {MediaDraft} from '../../ui/media.ts'
import GlassButton from '../GlassButton.vue'
import PhotoImage from '../PhotoImage.vue'

const props=defineProps<{queue:MediaDraft[];busy:boolean;error:string}>()
const emit=defineEmits<{close:[];files:[File[],'album'|'camera'];captureStart:[];choose:[MediaDraft,Coordinate|null]}>()
const picker=ref<HTMLInputElement>(),camera=ref<HTMLInputElement>()
function gps(photo:MediaDraft):Coordinate|null{
  const {lat,lon}=photo.metadata??{}
  const p=typeof lat==='number'&&typeof lon==='number'?{lat,lon}:null
  return p&&validCoordinate(p)?p:null
}
function picked(event:Event,source:'album'|'camera'){
  const input=event.target as HTMLInputElement,files=Array.from(input.files??[])
  input.value='';if(files.length&&!props.busy)emit('files',files,source)
}
function capture(){emit('captureStart');camera.value?.click()}
</script>
<template>
  <section class="photo-import-sheet ui-glass" aria-label="照片定位">
    <header class="photo-import-head"><div><h2>照片定位</h2><p class="ui-muted">{{queue.length}} 张待定位照片</p></div><GlassButton label="关闭照片定位" icon="close" :disabled="busy" @click="emit('close')" /></header>
    <div class="photo-queue">
      <p v-if="!queue.length&&!busy" class="ui-muted">选择照片或拍摄照片</p>
      <div v-for="photo in queue" :key="photo.key" class="photo-queue-row">
        <span class="photo-queue-thumb"><PhotoImage variant="thumb" :photo="photo" :alt="photo.filename||'待定位照片'" /></span>
        <span class="photo-queue-info"><strong>{{photo.filename||'照片'}}</strong><small>{{gps(photo)?'已读取 GPS':'无有效 GPS'}}</small><small>{{photo.metadata?.time||'拍摄时间未读取'}}</small></span>
        <GlassButton :label="gps(photo)?'创建':'选点'" variant="secondary" :disabled="busy" @click="emit('choose',photo,gps(photo))" />
      </div>
    </div>
    <p v-if="busy" class="ui-muted" role="status">正在读取照片</p>
    <p v-if="error" class="ui-error" role="alert">{{error}}</p>
    <input ref="picker" type="file" accept="image/*" multiple hidden :disabled="busy" @change="picked($event,'album')">
    <input ref="camera" type="file" accept="image/*" capture="environment" hidden :disabled="busy" @change="picked($event,'camera')">
    <div class="photo-import-actions"><GlassButton label="选择照片" icon="album" variant="primary" :disabled="busy" @click="picker?.click()" /><GlassButton label="拍摄上传" icon="camera" variant="secondary" :disabled="busy" @click="capture" /></div>
  </section>
</template>
