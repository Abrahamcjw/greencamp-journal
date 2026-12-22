<script setup lang="ts">
import {computed,onBeforeUnmount,ref,watch} from 'vue'
import {distanceKm,formatDistance,type NearbyPlace,type NearbyAmenity} from '../../../shared/coordinates.ts'
import type {Marker,MarkerKind} from '../../map/types.ts'
import {mapReads} from '../../map/api.ts'
import {mediaError} from '../../ui/media.ts'
import type {IconName} from '../../ui/icons.ts'
import AppIcon from '../AppIcon.vue'

interface AmenityMeta {
  type: NearbyPlace['amenity']
  label: string
  shortLabel: string
  icon: IconName
  color: string
  markerKind: MarkerKind
  defaultRadius: number
}

const AMENITIES: readonly AmenityMeta[] = [
  {type:'parking',label:'停车场',shortLabel:'停车',icon:'parking',color:'#258ad6',markerKind:'parking',defaultRadius:3000},
  {type:'toilet',label:'公共厕所',shortLabel:'公厕',icon:'toilet',color:'#14b8a6',markerKind:'toilet',defaultRadius:3000},
  {type:'store',label:'便利店',shortLabel:'便利店',icon:'shop',color:'#2C5601',markerKind:'shop',defaultRadius:3000},
  {type:'camera',label:'拍摄位置',shortLabel:'拍照',icon:'camera',color:'#142800',markerKind:'camera',defaultRadius:3000},
]

const RADII = [1000, 3000, 5000, 10000] as const

const props=defineProps<{
  marker:Marker
  groupId:string
  hasGroup:boolean
  existingMarkers:Marker[]
  activeId?:string
}>()

const emit=defineEmits<{
  preview:[NearbyPlace[]]
  focus:[NearbyPlace]
  collect:[{item:NearbyAmenity;kind:MarkerKind}]
}>()

const activeType=defineModel<NearbyPlace['amenity']|null>({required:true})
const radius=ref<number>(3000)
const items=ref<NearbyPlace[]>([])
const loading=ref(false)
const error=ref('')

const nearbyCache=new Map<string,NearbyAmenity[]>()
let controller:AbortController|undefined
let seq=0

const activeMeta=computed(()=>AMENITIES.find(a=>a.type===activeType.value)??null)

function cacheKey(type:NearbyPlace['amenity'],r:number){
  return `${props.marker.id}:${type}:${r}`
}

function cancel(){
  controller?.abort()
  controller=undefined
}

function reset(){
  cancel()
  seq++
  items.value=[]
  loading.value=false
  error.value=''
  emit('preview',[])
}

async function fetchNearby(type:NearbyPlace['amenity'],nextRadius:number){
  cancel()
  const currentSeq=++seq
  items.value=[]
  emit('preview',[])
  const key=cacheKey(type,nextRadius)
  const cached=nearbyCache.get(key)
  if(cached){
    items.value=cached
    loading.value=false
    error.value=''
    emit('preview',cached)
    return
  }
  controller=new AbortController()
  loading.value=true
  error.value=''
  try{
    if(type==='camera'){
      const result=await mapReads.photoPlaces(props.marker.id,nextRadius,controller.signal)
      if(currentSeq!==seq)return
      items.value=result.items.map(point=>({...point,amenity:'camera' as const,
        id:'photo:'+point.lat+','+point.lon,name:'拍摄位置'}))
      emit('preview',items.value)
      return
    }
    const res=await mapReads.nearby({lat:props.marker.lat,lon:props.marker.lon},type,nextRadius,controller.signal)
    if(currentSeq!==seq)return
    if(nearbyCache.size>60)nearbyCache.clear()
    nearbyCache.set(key,res.items)
    items.value=res.items
    emit('preview',res.items)
  }catch(e){
    if(e instanceof Error&&e.name==='AbortError')return
    if(currentSeq!==seq)return
    items.value=[]
    error.value=mediaError(e)
    emit('preview',[])
  }finally{
    if(currentSeq===seq)loading.value=false
  }
}

watch(activeMeta,meta=>{
  if(!meta){reset();return}
  radius.value=meta.defaultRadius
  void fetchNearby(meta.type,meta.defaultRadius)
})

function chooseRadius(r:number){
  if(!activeType.value||radius.value===r)return
  radius.value=r
  void fetchNearby(activeType.value,r)
}

function retry(){
  if(activeType.value)void fetchNearby(activeType.value,radius.value)
}

function isSaved(item:NearbyAmenity):boolean{
  return props.existingMarkers.some(m=>distanceKm(m,item)<0.03&&m.name.trim()===item.name.trim())
}

function formatItemDistance(item:NearbyPlace):string{
  if(item.distance_m>0)return formatDistance(item.distance_m/1000)
  return formatDistance(distanceKm(props.marker,item))
}

onBeforeUnmount(reset)
</script>
<template>
  <section class="dh-nearby" :class="{'is-open':activeType}" aria-label="周边">
    <span v-if="!activeType" class="nearby-label">周边</span>
    <div class="nearby-chips" role="group" aria-label="周边分类">
      <button
        v-for="m in AMENITIES"
        :key="m.type"
        type="button"
        class="nearby-chip"
        :class="{'is-active':activeType===m.type}"
        :aria-pressed="activeType===m.type"
        @click="activeType=m.type"
      >
        <span class="nearby-chip-dot" :style="{background:m.color}"><AppIcon :name="m.icon" /></span>
        <span>{{m.shortLabel}}</span>
      </button>
    </div>

    <template v-if="activeType">
      <div class="nearby-toolbar">
        <span class="ui-muted nearby-radius-label">范围</span>
        <div class="nearby-radii" role="group" aria-label="搜索半径">
          <button
            v-for="r in RADII"
            :key="r"
            type="button"
            class="nearby-radius-btn"
            :class="{'is-active':radius===r}"
            :aria-pressed="radius===r"
            @click="chooseRadius(r)"
          ><span>{{r/1000}} km</span></button>
        </div>
      </div>

      <div v-if="loading" class="hig-list nearby-list" aria-busy="true" aria-label="正在搜索周边">
        <div v-for="n in 3" :key="n" class="search-row is-skeleton">
          <span class="search-skel-dot"></span>
          <span class="search-copy"><span class="search-skel-line is-title"></span><span class="search-skel-line is-sub"></span></span>
        </div>
      </div>

      <div v-else-if="error" class="nearby-feedback">
        <p class="ui-error" role="alert">{{error}}</p>
        <button type="button" class="hig-text-btn" @click="retry">重试</button>
      </div>

      <div v-else-if="items.length" class="hig-list nearby-list">
        <button
          v-for="item in items"
          :key="item.id"
          type="button"
          class="nearby-row"
          :class="{'is-active':activeId===item.id}"
          @click="emit('focus',item)"
        >
          <span class="search-badge nearby-badge" :style="{background:activeMeta?.color||'#258ad6'}">
            <AppIcon :name="activeMeta?.icon||'pin'" />
          </span>
          <template v-if="item.amenity==='camera'">
            <strong class="nearby-photo-distance">距此 {{formatItemDistance(item)}}</strong>
            <span class="ui-muted">{{item.photos}} 张</span>
          </template>
          <span v-else class="search-copy">
            <strong>{{item.name}}</strong>
            <small>{{[formatItemDistance(item),item.address||item.type_label].filter(Boolean).join(' · ')}}</small>
          </span>
          <AppIcon v-if="item.amenity!=='camera' && isSaved(item)"  name="check" class="nearby-saved-mark" />
          <AppIcon v-else name="back" class="hig-chevron" />
        </button>
      </div>

      <p v-else class="dh-empty-inline">附近 {{radius>=1000?(radius/1000)+' km':radius+' m'}} 内暂未找到{{activeMeta?.label}}，可调大搜索范围试试</p>
    </template>
  </section>
</template>
