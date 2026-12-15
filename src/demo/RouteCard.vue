<script setup lang="ts">
import TrailMap from '../components/TrailMap.vue'
import type {Route} from './model.ts'
defineProps<{route:Route;count:number}>()
const images=import.meta.glob<string>('../assets/trails/*.webp',{eager:true,import:'default'})
</script>
<template>
<button class="demo-route-card" type="button">
  <div class="demo-cover"><TrailMap :track="route.track" :thumbnail="images['../assets/trails/'+route.id+'.webp']"/><span class="demo-tag">{{count?count+' 人完成':'未解锁'}}</span></div>
  <div class="demo-card-body"><strong>{{route.name}}</strong><small>{{route.location}} · {{route.source}}</small><small>{{route.distance.toFixed(2)}} 公里 · 爬升 {{route.ascent??'—'}} 米 · {{route.difficulty?route.difficulty+' 级':'未分级'}}</small></div>
</button>
</template>