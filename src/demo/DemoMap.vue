<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import MapCanvas from '../components/map/MapCanvas.vue'
import RouteCard from './RouteCard.vue'
import {completedRoles,type State} from './model.ts'
import type {Marker} from '../map/types.ts'
import type {NearbyPlace} from '../../shared/coordinates.ts'
const props=defineProps<{state:State}>()
const emit=defineEmits<{route:[string];confirmArea:[string]} >()
const map=ref<InstanceType<typeof MapCanvas>>(),areaId=ref(''),routeId=ref(''),pointName=ref(''),ready=ref(false),status=ref('')
const area=computed(()=>props.state.areas.find(a=>a.id===areaId.value))
const route=computed(()=>props.state.routes.find(r=>r.id===routeId.value))
const areaRoutes=computed(()=>props.state.routes.filter(r=>r.area===areaId.value))
const markers=computed<Marker[]>(()=>{
  const defaults=props.state.areas.flatMap(a=>{
    const r=props.state.routes.find(r=>r.area===a.id);if(!r)return []
    const make=(id:string,name:string,kind:Marker['kind'],p:[number,number]):Marker=>({id,group_id:a.id,name,kind,lon:p[0],lat:p[1],color:'#258ad6',thumbnail_media_id:null,removed_at:null})
    return [make(a.id+'-parking','停车点（演示）','parking',r.track[0]),make(a.id+'-end','路线终点（演示）','pin',r.track[r.track.length-1])]
  })
  return [...defaults,...(route.value?.points??[]).map(p=>({id:p.id,group_id:routeId.value,name:p.name,kind:'mountain' as const,lon:p.lon,lat:p.lat,color:'#197553',thumbnail_media_id:null,removed_at:null}))]
})
const pois=computed<NearbyPlace[]>(()=>props.state.areas.map(a=>({id:a.id+'-poi',name:'公共设施（演示）',address:'演示 POI',lon:(a.bounds[0]+a.bounds[2])/2,lat:(a.bounds[1]+a.bounds[3])/2,distance_m:0,amenity:'toilet',type_label:'厕所',source:'amap'})))
function refresh(){if(!ready.value)return;map.value?.showAreas(props.state.areas);if(route.value)map.value?.showTrack(route.value.track);else map.value?.clearTrack()}
function fit(){const points=route.value?route.value.track:area.value?[[area.value.bounds[0],area.value.bounds[1]],[area.value.bounds[2],area.value.bounds[3]]]:props.state.areas.flatMap(a=>[[a.bounds[0],a.bounds[1]],[a.bounds[2],a.bounds[3]]]);map.value?.fitBoundsWithSheet(points.map(p=>({lon:p[0],lat:p[1]})),0,250)}
function chooseArea(id:string){areaId.value=id;routeId.value='';pointName.value='';refresh();fit()}
function chooseRoute(id:string){routeId.value=id;pointName.value='';refresh();fit()}
function exitRoute(){routeId.value='';pointName.value='';refresh();fit()}
watch(()=>props.state.areas,refresh,{deep:true})
</script>
<template>
<section class="demo-stack">
  <div class="demo-map-shell"><MapCanvas ref="map" :markers="markers" :nearby-results="pois" :picking="false" :detail="false" embedded @ready="ready=true;refresh();fit()" @status="status=$event" @select-area="chooseArea" @select="pointName=$event.name" @select-nearby="pointName=$event.name"/>
    <div class="demo-map-legend"><span>AOI 区域</span><span>POI 公共设施</span><span>交通标点</span><span v-if="route">路线专属标点</span></div></div>
  <small v-if="status">{{status}}。仍可用下方区域列表。</small>
  <div class="demo-card" v-if="pointName">{{pointName}} <button class="demo-link" @click="pointName=''">关闭</button></div>
  <div class="demo-card"><h3>兴趣区域</h3><div class="demo-chip-row"><button v-for="a in state.areas" :key="a.id" :class="['demo-chip',{selected:a.id===areaId,pending:a.pending}]" @click="chooseArea(a.id)">{{a.name}}{{a.pending?' · 待确认':''}}</button></div></div>
  <div class="demo-card" v-if="area"><div class="demo-row"><h3>{{area.name}}</h3><button v-if="area.pending" class="demo-link" @click="emit('confirmArea',area.id)">确认区域</button></div><small>{{areaRoutes.length}} 条路线 · 演示区域范围</small>
    <div v-if="route" class="demo-stack"><div class="demo-row"><b>已加载：{{route.name}}</b><button class="demo-link" @click="exitRoute">退出路线</button></div><div v-for="p in route.points" :key="p.id" class="demo-row">{{p.name}} <small>路线专属</small></div><button class="demo-primary" @click="emit('route',route.id)">打开路线详情</button></div>
    <div v-else class="demo-route-grid"><RouteCard v-for="r in areaRoutes" :key="r.id" :route="r" :count="completedRoles(state,r.id).length" @click="chooseRoute(r.id)"/></div>
  </div>
  <small>AOI、POI 和停车点为示例数据；地图底图沿用项目 MapCanvas。</small>
</section>
</template>