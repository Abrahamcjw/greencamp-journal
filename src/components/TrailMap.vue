<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { TrackPoint } from '../../shared/trails.ts'
import { vImageSrc } from '../ui/imageLoad.ts'
import MapCanvas from './map/MapCanvas.vue'

const props=defineProps<{track:TrackPoint[]; detail?:boolean; highlighted?:number; thumbnail?:string}>()
const imageReady=ref(false)
watch(()=>props.thumbnail,()=>{imageReady.value=false})
const cursor=computed(()=>{
  const point=props.highlighted===undefined?undefined:props.track[props.highlighted]
  return point?{lon:point[0],lat:point[1]}:null
})
const canvas=ref<InstanceType<typeof MapCanvas>>()
const ready=ref(false), expanded=ref(false), status=ref('')

// The 2:1 satellite crops share this Mercator viewport and its 10-unit vertical offset.
const preview=computed(()=>{
  let west=Infinity,east=-Infinity,north=Infinity,south=-Infinity
  const points=props.track.map(([lon,lat])=>{
    const x=lon*Math.PI/180,y=-Math.asinh(Math.tan(lat*Math.PI/180))
    west=Math.min(west,x);east=Math.max(east,x)
    north=Math.min(north,y);south=Math.max(south,y)
    return {x,y}
  })
  const scale=Math.min(312/Math.max(east-west,1e-10),126/Math.max(south-north,1e-10))
  const coords=points.map(({x,y})=>[
    (180+(x-(west+east)/2)*scale).toFixed(2),(100+(y-(north+south)/2)*scale).toFixed(2)
  ])
  return {line:coords.join(' '),coords,start:coords[0],end:coords[coords.length-1]}
})
function fit(){
  canvas.value?.fitBoundsWithSheet(props.track.map(([lon,lat])=>({lon,lat})),0,0)
}
function draw(){
  canvas.value?.showTrack(props.track)
  ready.value=true
}
watch(()=>props.track,()=>{fit();if(ready.value)draw()})
async function toggle(){
  expanded.value=!expanded.value
  await nextTick()
  fit()
}
</script>

<template>
  <div class="track" :class="{expanded,'has-image':imageReady}" @keydown.esc.stop="expanded && toggle()">
    <img v-if="thumbnail&&!detail" :key="thumbnail" v-image-src="thumbnail" alt="" width="960" height="480"
      decoding="async" draggable="false" @load="imageReady=true" @error="imageReady=false">
    <MapCanvas v-if="detail" ref="canvas" :markers="[]" :picking="false" :detail="false" :location="cursor" embedded
      :class="{waiting:!ready}" @camera-ready="fit" @ready="draw" @status="status=$event"/>
    <svg v-if="!ready" viewBox="0 0 360 180" aria-label="轨迹图" role="img">
      <g stroke-linecap="round" stroke-linejoin="round" fill="none">
        <polyline :points="preview.line" stroke="white" stroke-width="8"/>
        <polyline :points="preview.line" stroke="#147458" stroke-width="4"/>
      </g>
      <circle :cx="preview.start[0]" :cy="preview.start[1]" r="5.5" fill="#14805b" stroke="white" stroke-width="2"/>
      <circle :cx="preview.end[0]" :cy="preview.end[1]" r="5.5" fill="#db6635" stroke="white" stroke-width="2"/>
      <circle v-if="highlighted!==undefined&&cursor" :cx="preview.coords[highlighted][0]" :cy="preview.coords[highlighted][1]" r="6" fill="#1574d4" stroke="white" stroke-width="2"/>
    </svg>
    <button v-if="detail" type="button" class="ui-glass associated-map-entry" @click="toggle">{{expanded?'收起地图':'放大地图'}}</button>
    <span v-if="status&&!ready" class="associated-map-status">底图暂时无法显示</span>
  </div>
</template>

<style scoped>
.track{position:relative;overflow:hidden;width:100%;aspect-ratio:2/1;background-color:#e8f1ea;background-image:linear-gradient(#64957817 1px,transparent 1px),linear-gradient(90deg,#64957817 1px,transparent 1px);background-size:24px 24px;background-position:center}
.track:has(.map-canvas){border-radius:22px;height:clamp(235px,35dvh,380px);aspect-ratio:auto}
.track.expanded{height:72dvh}
.track img,.track svg,.map-canvas{position:absolute;inset:0;width:100%;height:100%}
.track img{opacity:0;filter:brightness(1.22);pointer-events:none}
.has-image img{opacity:1}
.has-image polyline:first-child{stroke:#092c23;stroke-opacity:.78;stroke-width:7}
.has-image polyline:last-child{stroke:#63ffc5;stroke-width:3.6}
.waiting{opacity:0;pointer-events:none}
.track :deep(.map-location){background:#1574d4;box-shadow:0 0 0 6px #1574d42a;pointer-events:none}
.associated-map-entry{background:var(--glass-solid)}
</style>
