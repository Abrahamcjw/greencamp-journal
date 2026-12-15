<script setup lang="ts">
import {computed} from 'vue'
import {amapAppRoute,amapNavigation,distanceKm,formatDistance,type AmenityType,type NearbyAmenity} from '../../../shared/coordinates.ts'
import type {Marker} from '../../map/types.ts'
import type {IconName} from '../../ui/icons.ts'
import GlassButton from '../GlassButton.vue'
import AppIcon from '../AppIcon.vue'

const props=defineProps<{item:NearbyAmenity;originMarker:Marker;saved:boolean;busy:boolean}>()
const emit=defineEmits<{close:[];create:[{item:NearbyAmenity;linkToGroup:boolean}]}>()

const metaMap:Record<AmenityType,{icon:IconName;color:string;label:string}>={
  parking:{icon:'parking',color:'#258ad6',label:'停车场'},
  toilet:{icon:'toilet',color:'#14b8a6',label:'公共厕所'},
  store:{icon:'shop',color:'#197553',label:'便利店'},
}
const meta=computed(()=>metaMap[props.item.amenity])
const distText=computed(()=>props.item.distance_m>0?formatDistance(props.item.distance_m/1000):formatDistance(distanceKm(props.originMarker,props.item)))
const subtitle=computed(()=>[distText.value,props.item.address||props.item.type_label,props.item.tel].filter(Boolean).join(' · '))

function navigate(fromSpot:boolean){
  const agent=navigator.userAgent
  const platform=/iPhone|iPad|iPod/i.test(agent)?'ios':/Android/i.test(agent)?'android':null
  const from=fromSpot?{lat:props.originMarker.lat,lon:props.originMarker.lon,name:props.originMarker.name}:undefined
  const mode=(props.item.amenity==='toilet'||props.item.amenity==='store')&&props.item.distance_m>0&&props.item.distance_m<800?'walk':'car'
  window.location.href=platform?amapAppRoute(props.item,props.item.name,platform,from):amapNavigation(props.item,props.item.name,mode,from)
}
</script>
<template>
  <section class="place-detail-sheet ui-glass" aria-label="周边地点详情">
    <header class="place-detail-head">
      <span class="search-badge" :style="{background:meta.color}"><AppIcon :name="meta.icon" /></span>
      <div class="place-detail-copy">
        <h2>{{item.name}}</h2>
        <p v-if="subtitle" class="ui-muted">{{subtitle}}</p>
        <small class="ui-muted">{{item.lat.toFixed(5)}}, {{item.lon.toFixed(5)}}</small>
      </div>
      <GlassButton label="返回周边" icon="close" :disabled="busy" @click="emit('close')" />
    </header>
    <div class="place-detail-actions">
      <GlassButton label="从当前点导航" icon="compass" variant="secondary" @click="navigate(true)" />
      <GlassButton label="从我的位置导航" icon="car" variant="primary" @click="navigate(false)" />
    </div>
    <div class="place-detail-actions">
      <GlassButton :label="saved?'已标点':'直接标点'" :icon="saved?'check':'pin'" variant="secondary" :disabled="saved||busy" @click="emit('create',{item,linkToGroup:false})" />
      <GlassButton :label="saved?'已关联':'直接关联'" :icon="saved?'check':'link'" variant="secondary" :disabled="saved||busy" @click="emit('create',{item,linkToGroup:true})" />
    </div>
  </section>
</template>
