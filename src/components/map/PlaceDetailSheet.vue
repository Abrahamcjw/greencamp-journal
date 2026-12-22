<script setup lang="ts">
import {computed} from 'vue'
import {amapAppRoute,amapNavigation,distanceKm,formatDistance,type Coordinate,type PlaceCategory,type PlaceResult} from '../../../shared/coordinates.ts'
import type {IconName} from '../../ui/icons.ts'
import GlassButton from '../GlassButton.vue'
import AppIcon from '../AppIcon.vue'

const props=defineProps<{place:PlaceResult;origin?:Coordinate|null}>()
const emit=defineEmits<{close:[];collect:[PlaceResult]}>()
const categoryMeta:Record<PlaceCategory,{icon:IconName;color:string}>={
  water:{icon:'waves',color:'#0ea5e9'},
  park:{icon:'mountain',color:'#429443'},
  parking:{icon:'parking',color:'#258ad6'},
  camp:{icon:'camp',color:'#b78b63'},
  pin:{icon:'pin',color:'#ef4444'},
}
const meta=computed(()=>categoryMeta[props.place.category??'pin'])
const distanceText=computed(()=>props.origin?formatDistance(distanceKm(props.origin,props.place)):'')
function navigate(){
  const agent=navigator.userAgent
  const platform=/iPhone|iPad|iPod/i.test(agent)?'ios':/Android/i.test(agent)?'android':null
  window.location.href=platform?amapAppRoute(props.place,props.place.name,platform):amapNavigation(props.place,props.place.name)
}
</script>
<template>
  <section class="place-detail-sheet ui-glass" aria-label="地点详情">
    <header class="place-detail-head">
      <span class="search-badge" :style="{background:meta.color}"><AppIcon :name="meta.icon" /></span>
      <div class="place-detail-copy">
        <h2>{{place.name}}</h2>
        <p v-if="place.address||distanceText" class="ui-muted">{{[distanceText,place.address].filter(Boolean).join(' · ')}}</p>
        <small class="ui-muted">{{place.lat.toFixed(5)}}, {{place.lon.toFixed(5)}}</small>
      </div>
      <GlassButton label="关闭" icon="close" @click="emit('close')" />
    </header>
    <div class="place-detail-actions">
      <GlassButton label="导航" icon="car" variant="primary" @click="navigate" />
      <GlassButton label="收藏标点" icon="plus" variant="secondary" @click="emit('collect',place)" />
    </div>
  </section>
</template>
