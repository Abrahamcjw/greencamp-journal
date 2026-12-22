<script setup lang="ts">
import { computed, ref, useId, defineAsyncComponent } from 'vue'
import { distanceKm } from '../../shared/coordinates.ts'
import type { TrackPoint } from '../../shared/trails.ts'
import SlidingTabs from './SlidingTabs.vue'
import TrailMap from './TrailMap.vue'

const ReliefMap=defineAsyncComponent(()=>import('../preview/ReliefMap.vue'))
const props=defineProps<{
  routeId?:string; speed?:(number|null)[]; heart?:(number|null)[]; track:TrackPoint[]; elevations:number[]; distance:number; ascent:number|null
}>()
const gradient=useId()
const selected=ref<number>()
const options=computed(()=>[
  {name:'高程',values:props.elevations,unit:'米'},
  {name:'速度',values:props.speed??[],unit:'km/h'},
  {name:'心率',values:props.heart??[],unit:'次/分'}
].filter(o=>o.values.length===props.track.length&&o.values.some(Number.isFinite)))
const metric=ref(0)
const tabs=computed(()=>options.value.map((o,i)=>({label:o.name,id:String(i)})))
const activeMetric=computed({get:()=>String(metric.value),set:(v:string)=>{selected.value=index.value;metric.value=Number(v)}})
const current=computed(()=>options.value[metric.value])
const plot=computed(()=>{
  const heights=current.value?.values??props.track.map(()=>null)
  const valid=heights.filter((v):v is number=>v!==null)
  const low=Math.min(...valid),high=Math.max(...valid)
  const km=[0]
  for(let i=1;i<props.track.length;i++){
    const [lon,lat]=props.track[i-1], [nextLon,nextLat]=props.track[i]
    km.push(km[i-1]+distanceKm({lon,lat},{lon:nextLon,lat:nextLat}))
  }
  // The exported total and the sum of horizontal point distances differ.
  // Use the latter for relative positions along the published distance axis.
  const length=km[km.length-1]
  const points=heights.map((height,i)=>{
    const fraction=length>0?km[i]/length:i/(heights.length-1)
    return {x:fraction*320,y:90-((height??low)-low)/Math.max(high-low,1)*80,height,km:fraction*props.distance}
  })
  const line=points.map((p,i)=>p.height===null?'':(points[i-1]?.height!=null?'L':'M')+p.x.toFixed(2)+','+p.y.toFixed(2)).join(' ')
  return {points,line,low,high,peak:Math.max(0,heights.indexOf(high))}
})
const index=computed(()=>selected.value??plot.value.peak)
const point=computed(()=>plot.value.points[index.value])
const reading=computed(()=>point.value.height===null?'无记录':point.value.height.toFixed(current.value?.name==='速度'?1:0)+' '+current.value?.unit)
function pick(e:PointerEvent){
  const element=e.currentTarget as HTMLElement
  if(e.type==='pointerdown'){
    if(!e.isPrimary||e.button!==0)return
    element.setPointerCapture(e.pointerId)
  }else if(!element.hasPointerCapture(e.pointerId))return
  const rect=element.getBoundingClientRect()
  const x=320*(e.clientX-rect.left)/rect.width
  const points=plot.value.points
  let left=0,right=points.length-1
  while(left+1<right){
    const mid=(left+right)>>1
    if(points[mid].x<x)left=mid
    else right=mid
  }
  selected.value=Math.abs(points[left].x-x)<Math.abs(points[right].x-x)?left:right
}
</script>

<template>
  <ReliefMap v-if="routeId" :id="routeId" :track="track" :index="index" @pick="selected=$event"/>
  <TrailMap v-else :track="track" :highlighted="index" detail/>
  <slot/>
  <section class="profile">
    <div class="stats">
      <div><strong>{{distance.toFixed(2)}}</strong> 公里<small>总里程</small></div>
      <div v-if="ascent!==null"><strong>{{ascent}}</strong> 米<small>累计爬升</small></div>
      <div v-if="elevations.length"><strong>{{Math.round(Math.max(...elevations))}}</strong> 米<small>最高海拔</small></div>
    </div>
    <div class="label">
      <SlidingTabs v-if="options.length>1" v-model="activeMetric" :options="tabs" label="路线指标" glass-motion/>
      <b v-else>{{current?.name||'里程'}}</b>
      <span>{{point.km.toFixed(2)}} 公里 · {{reading}}</span>
    </div>
    <div class="plot" role="slider" tabindex="0" :aria-label="'沿途'+(current?.name||'里程')"
      :aria-valuemin="0" :aria-valuemax="track.length-1" :aria-valuenow="index"
      :aria-valuetext="'约 '+point.km.toFixed(2)+' 公里，'+reading"
      @keydown.left.prevent="selected=Math.max(0,index-1)" @keydown.right.prevent="selected=Math.min(track.length-1,index+1)"
      @keydown.home.prevent="selected=0" @keydown.end.prevent="selected=track.length-1"
      @pointerdown="pick" @pointermove="pick">
      <svg viewBox="0 0 320 100" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient :id="gradient" x1="0" y1="0" x2="0" y2="1">
            <stop stop-color="currentColor" stop-opacity=".36"/>
            <stop offset="1" stop-color="currentColor" stop-opacity=".035"/>
          </linearGradient>
        </defs>
        <path d="M0 10H320M0 50H320M0 90H320" stroke="currentColor" stroke-opacity=".2" stroke-dasharray="3 4"/>
        <path v-if="current&&current.values.every(Number.isFinite)" :d="plot.line+'L320,100L0,100Z'" :fill="'url(#'+gradient+')'"/>
        <path :d="plot.line" stroke="currentColor" stroke-width="2" stroke-linejoin="round" fill="none"/>
        <path :d="'M'+point.x+' 0V100'" stroke="currentColor" stroke-dasharray="3 2"/>
      </svg>
      <span class="cursor" :style="{left:point.x/3.2+'%',top:point.y+'%'}"></span>
    </div>
    <div class="axis"><span>0</span><span>{{(distance/2).toFixed(2)}}</span><span>{{distance.toFixed(2)}} 公里</span></div>
  </section>
</template>

<style scoped>
.profile{padding:17px 16px 13px;background:var(--glass-card);box-shadow:var(--glass-rim);border-radius:22px;font-variant-numeric:tabular-nums}
.stats,.label,.axis{display:flex;align-items:center;justify-content:space-between}
.stats{font-size:12px;gap:4px;padding-bottom:15px;border-bottom:1px solid var(--thin)}
.stats>div{flex:1;text-align:center;white-space:nowrap}
strong{font-size:clamp(17px,5.3vw,23px)}
small{display:block;color:var(--muted);font-size:13px;margin-top:4px}
.label{flex-wrap:wrap;gap:8px;margin:14px 0 6px;font-size:15px}
.label span{font-size:14px;font-weight:600;color:var(--accent)}
.label .sliding-tabs{width:fit-content;max-width:100%}
@media(max-width:410px){.label .sliding-tabs{width:100%}.stats strong{font-size:18px}}

@media(max-width:330px){.stats strong{display:block}.profile{padding-inline:8px}}
.plot{position:relative;height:clamp(80px,11dvh,128px);touch-action:pan-y;cursor:crosshair;color:var(--accent);user-select:none}
svg{display:block;width:100%;height:100%}
.cursor{position:absolute;width:13px;height:13px;border-radius:50%;background:var(--accent);border:2px solid var(--glass-solid);box-shadow:0 0 0 4px var(--lg-accent-soft);transform:translate(-50%,-50%);pointer-events:none}
.axis{color:var(--muted);font-size:12px;margin-top:5px}
.axis span{flex:1}
.axis span:nth-child(2){text-align:center}
.axis span:last-child{text-align:right}
</style>
