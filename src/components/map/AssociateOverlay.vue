<script setup lang="ts">
import type {Coordinate,PlaceResult} from '../../../shared/coordinates.ts'
import {markerKinds,type MapData,type Marker,type MarkerKind} from '../../map/types.ts'
import MapSearch from './MapSearch.vue'
import GlassButton from '../GlassButton.vue'
import AppIcon from '../AppIcon.vue'

defineProps<{data:MapData;target:string;chosen:Marker[];owned:Marker[];center?:Coordinate|null;busy:boolean;error:string}>()
const emit=defineEmits<{
  back:[];save:[];select:[Marker,boolean];create:[Coordinate|PlaceResult|null]
  preview:[{places:PlaceResult[];markers:Marker[];sheetHeight:number}]
}>()
const active=defineModel<boolean>('active',{required:true})
const kind=defineModel<MarkerKind|'all'>('kind',{required:true})
</script>
<template>
  <MapSearch v-model:active="active" picker="location" :data="data" :center="center" :disabled="busy"
    @select="emit('select',$event,true)" @place="emit('create',$event)" @coordinate="emit('create',$event)" @preview="emit('preview',$event)">
    <template #back><GlassButton label="返回" icon="back" :disabled="busy" @click="emit('back')" /></template>
  </MapSearch>
  <section v-if="!active" class="bottom map-pick ui-glass map-associate" aria-label="关联位置">
    <div class="memory-location-choice">
      <strong>关联到「{{target}}」</strong>
      <select v-model="kind" aria-label="标点类型" class="hig-select" :disabled="busy">
        <option value="all">全部类型</option>
        <option v-for="(item,key) in markerKinds" :key="key" :value="key">{{item.label}}</option>
      </select>
    </div>
    <div v-if="chosen.length||owned.length" class="memory-location-row">
      <button v-for="m in chosen" :key="m.id" type="button" aria-pressed="true" :aria-label="'取消关联 '+m.name" :disabled="busy" @click="emit('select',m,false)">
        <AppIcon :name="m.kind" />{{m.name}}<AppIcon name="close" />
      </button>
      <button v-for="m in owned" :key="m.id" type="button" disabled><AppIcon :name="m.kind" />{{m.name}} · 本组</button>
    </div>
    <p v-else class="ui-muted">点地图上的标点，可多选。再次点按可取消。</p>
    <p v-if="error" class="ui-error" role="alert">{{error}}</p>
    <div class="ui-row">
      <GlassButton label="在地图上新建" variant="secondary" :disabled="busy" @click="emit('create',null)" />
      <GlassButton label="完成" variant="primary" :disabled="busy" @click="emit('save')" />
    </div>
  </section>
</template>
