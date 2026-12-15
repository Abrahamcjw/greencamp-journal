<script setup lang="ts">
import { markerDisplayColor } from '../../../shared/markers.ts'
import {computed,ref,watch,onBeforeUnmount,nextTick} from 'vue'
import {amapAppRoute,amapNavigation,type NearbyAmenity,type NearbyPlace} from '../../../shared/coordinates.ts'
import {formatRelativeTime} from '../../../shared/time.ts'
import {clampIndex} from '../../ui/navigation.ts'
import type {LibraryScope} from '../../equipment/library.ts'
import {markerPage,markerScope,markerTabs,type MapSource,type PreviewTab} from '../../map/preview.ts'
import {mediaError,type MediaDraft} from '../../ui/media.ts'
import {members,type MapData,type Marker,type MarkerKind} from '../../map/types.ts'
import {createMapWriter,mapWrites} from '../../map/api.ts'
import GlassButton from '../GlassButton.vue'
import AppIcon from '../AppIcon.vue'
import PhotoViewer from '../PhotoViewer.vue'
import MarkerHeading from './MarkerHeading.vue'
import MarkerPreview from './MarkerPreview.vue'
import NearbyAmenities from './NearbyAmenities.vue'

const props=defineProps<{data:MapData;groupId:string;marker:Marker;source?:MapSource;allowedIds?:Set<string>|null;readOnly?:boolean;page:number;detent:'peek'|'half'|'full';refresh:number;activeNearbyId?:string;reloadMap:()=>Promise<void>}>()
const emit=defineEmits<{close:[];'update:page':[number];'update:detent':['peek'|'half'|'full'];sheetDrag:[boolean];sheetFit:[number,number];viewerChange:[boolean];select:[Marker];edit:[Marker];remove:[Marker];associate:[];'nearby-preview':[NearbyPlace[]];'nearby-focus':[NearbyPlace];'nearby-collect':[{item:NearbyAmenity;kind:MarkerKind}];more:[PreviewTab['kind'],LibraryScope,string?]}>()
const error=ref(''),notice=ref(''),busy=ref(false)
const groupId=computed(()=>props.groupId)
const nearbyType=ref<NearbyPlace['amenity']|null>(null)
const nearbyOpen=computed(()=>!!nearbyType.value)
function returnToPlace(){
  nearbyType.value=null
}
watch(()=>[props.marker.id,props.groupId,props.page,props.readOnly],returnToPlace)
const tabs=computed(()=>markerTabs(props.marker.kind))
const pages=computed(()=>['地点',...tabs.value.map(tab=>tab.label)])
const scope=computed(()=>markerScope(props.marker,props.source))
const visited=computed(()=>props.marker.visited===true)
async function toggleVisited(){
  if(props.readOnly||busy.value)return
  busy.value=true;error.value=''
  try{
    const next=visited.value?0:1
    await mapWrites(createMapWriter()).patchMarker(props.marker.id,{visited:next})
    await props.reloadMap()
  }catch(e){error.value=mediaError(e)}finally{busy.value=false}
}
watch(()=>[props.marker.kind,props.page],()=>{
  const next=markerPage(props.marker.kind,props.page)
  if(next!==props.page)emit('update:page',next)
},{immediate:true})
const group=computed(()=>props.data.groups.find(g=>g.id===groupId.value))
const related=computed(()=>group.value?members(props.data,groupId.value).filter(m=>!props.allowedIds||props.allowedIds.has(m.id)):[])
const title=computed(()=>{
  if(nearbyType.value)return '周边'
  return props.page===0?(props.marker.name||group.value?.name||''):pages.value[props.page]
})
const subtitle=computed(()=>{
  if(nearbyOpen.value)return props.marker.name
  const parts=props.page===0?[group.value?.name,recordTime(group.value?.date)]:[props.marker.name,group.value?.name]
  return parts.filter(Boolean).join(' · ')
})
const sheet=ref<HTMLElement>()
const SHEET_PEEK=88
const SHEET_HALF=0.62
const dragHeight=ref<number|null>(null)
const snapDuration=ref(300)
function recordTime(value?:string|null){
  return formatRelativeTime(value)
}
const viewer=ref(false),photoIndex=ref(0),photoList=ref<MediaDraft[]>([])
let photoSnapshot:{page:number;scroll:number[]}|null=null
let noticeTimer:ReturnType<typeof setTimeout>|undefined
let swipe:{id:number;x:number;y:number;originX:number;lastX:number;lastTime:number;vx:number;horizontal:boolean}|null=null,skipClick=false
let grab:{id:number;y:number;lastY:number;lastTime:number;vy:number;height:number;state:'peek'|'half'|'full'}|null=null,skipGrabClick=false
const dragOffset=ref(0)
function showNotice(text:string){
  clearTimeout(noticeTimer)
  notice.value=text
  noticeTimer=setTimeout(()=>{notice.value=''},2600)
}
onBeforeUnmount(()=>{clearTimeout(noticeTimer);if(dragHeight.value!==null)emit('sheetDrag',false);if(photoSnapshot)emit('viewerChange',false)})
watch(()=>props.marker.id,()=>{
  error.value='';notice.value=''
  swipe=null;dragOffset.value=0;skipClick=false
  scrollNodes().forEach(node=>{node.scrollTop=0})
})
async function retryLocation(){
  error.value=''
  try{await props.reloadMap()}catch(e){error.value=mediaError(e)}
}
function navigate(){
  const agent=navigator.userAgent
  const platform=/iPhone|iPad|iPod/i.test(agent)?'ios':/Android/i.test(agent)?'android':null
  window.location.href=platform?amapAppRoute(props.marker,props.marker.name,platform):amapNavigation(props.marker,props.marker.name)
}
async function shareLocation(){
  const m=props.marker
  if(!m)return
  const title=m.name||'分享位置'
  const url=amapNavigation(m,title)
  const text=`${title}（${m.lat.toFixed(6)}, ${m.lon.toFixed(6)}）`
  if(typeof navigator!=='undefined'&&typeof navigator.share==='function'){
    try{await navigator.share({title,text,url});return}
    catch(e){if(e instanceof Error&&e.name==='AbortError')return}
  }
  const payload=`${text}\n${url}`
  try{
    await navigator.clipboard.writeText(payload)
    showNotice('已复制位置与导航链接，可粘贴分享给微信等应用')
  }catch{
    showNotice('当前环境不支持直接分享，请复制导航链接')
  }
}
function choosePage(n:number){emit('update:page',clampIndex(n,pages.value.length))}
function startSwipe(e:PointerEvent){
  skipClick=false
  if(nearbyOpen.value||!tabs.value.length||!e.isPrimary||e.button!==0||(e.target as HTMLElement).closest('a,input,textarea,select'))return
  const now=performance.now()
  swipe={id:e.pointerId,x:e.clientX,y:e.clientY,originX:e.clientX,lastX:e.clientX,lastTime:now,vx:0,horizontal:false}
}
function moveSwipe(e:PointerEvent){
  if(!swipe||swipe.id!==e.pointerId)return
  const dx=e.clientX-swipe.x,dy=e.clientY-swipe.y
  if(!swipe.horizontal){
    if(Math.abs(dy)>10&&Math.abs(dy)>Math.abs(dx)*1.15){swipe=null;return}
    if(Math.abs(dx)<8||Math.abs(dx)<Math.abs(dy)*1.05)return
    swipe.horizontal=true
    swipe.originX=e.clientX
    swipe.lastX=e.clientX
    swipe.lastTime=performance.now()
    try{(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)}catch{}
  }
  const now=performance.now(),dt=Math.max(1,now-swipe.lastTime)
  const instVx=(e.clientX-swipe.lastX)/dt
  swipe.vx=swipe.vx*0.55+instVx*0.45
  swipe.lastX=e.clientX
  swipe.lastTime=now
  const raw=e.clientX-swipe.originX
  dragOffset.value=(props.page===0&&raw>0||props.page===pages.value.length-1&&raw<0)?raw*.28:raw
}
function finishSwipe(viewportWidth:number){
  if(!swipe)return
  if(swipe.horizontal){
    skipClick=true
    const width=viewportWidth||window.innerWidth||375
    const threshold=Math.min(56,width*.16)
    const offset=dragOffset.value
    let step=0
    if(offset<=-threshold||(offset<=-16&&swipe.vx<=-0.25))step=1
    else if(offset>=threshold||(offset>=16&&swipe.vx>=0.25))step=-1
    if(step!==0)choosePage(props.page+step)
  }
  swipe=null;dragOffset.value=0
}
function endSwipe(e:PointerEvent){
  if(!swipe||swipe.id!==e.pointerId)return
  finishSwipe((e.currentTarget as HTMLElement).clientWidth)
}
function cancelSwipe(e:PointerEvent){
  if(!swipe||swipe.id!==e.pointerId)return
  finishSwipe((e.currentTarget as HTMLElement).clientWidth)
}
function suppressClick(e:MouseEvent){if(skipClick){e.preventDefault();e.stopPropagation();skipClick=false}}
function containerHeight(){return sheet.value?.parentElement?.clientHeight??0}
function detentHeight(state:'peek'|'half'|'full'){
  const h=containerHeight()
  return state==='full'?h:state==='peek'?SHEET_PEEK:h*SHEET_HALF
}
function grabDown(e:PointerEvent){
  if(!e.isPrimary||e.button!==0||!sheet.value||!containerHeight())return
  if(e.target instanceof Element&&e.target.closest('.sheet-title button'))return
  skipGrabClick=false
  const now=performance.now()
  grab={id:e.pointerId,y:e.clientY,lastY:e.clientY,lastTime:now,vy:0,height:sheet.value.getBoundingClientRect().height,state:props.detent}
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}
function grabMove(e:PointerEvent){
  if(grab?.id!==e.pointerId)return
  const dy=e.clientY-grab.y,height=containerHeight()
  if(!height||(dragHeight.value===null&&Math.abs(dy)<2))return
  const now=performance.now(),dt=Math.max(1,now-grab.lastTime)
  const instVy=(e.clientY-grab.lastY)/dt
  grab.vy=grab.vy*0.55+instVy*0.45
  grab.lastY=e.clientY;grab.lastTime=now
  if(dragHeight.value===null)emit('sheetDrag',true)
  dragHeight.value=Math.max(SHEET_PEEK,Math.min(height,grab.height-dy))
  if(dragHeight.value<=height*(SHEET_HALF+.08))emit('sheetFit',dragHeight.value,0)
}
function snapState(state:'peek'|'half'|'full',duration=300){
  snapDuration.value=duration
  emit('update:detent',state);dragHeight.value=null
  emit('sheetDrag',false);emit('sheetFit',detentHeight(state),duration)
}
function grabEnd(e:PointerEvent,cancelled=false){
  if(grab?.id!==e.pointerId)return
  const dy=e.clientY-grab.y,height=containerHeight()
  const finalH=dragHeight.value??grab.height
  const moved=dragHeight.value!==null
  const prev=grab.state,vy=grab.vy
  grab=null;skipGrabClick=cancelled||moved||Math.abs(dy)>18
  let next:'peek'|'half'|'full'=prev
  if(!cancelled&&moved){
    const halfH=height*SHEET_HALF
    const projectedH=Math.max(SHEET_PEEK,Math.min(height,finalH-vy*150))
    const stops:readonly ['peek'|'half'|'full',number][]=[['peek',SHEET_PEEK],['half',halfH],['full',height]]
    let best=stops[0],bestDist=Math.abs(projectedH-stops[0][1])
    for(const s of stops){
      const d=Math.abs(projectedH-s[1])
      if(d<bestDist){best=s;bestDist=d}
    }
    next=best[0]
  }
  const targetH=detentHeight(next)
  const dist=Math.abs(targetH-finalH)
  const speed=Math.max(0.55,Math.abs(vy))
  const dur=Math.round(Math.max(200,Math.min(440,dist/speed)))
  if(moved||next!==prev)snapState(next,dur)
}
function grabClick(e:MouseEvent){
  if(e.detail===0||!skipGrabClick){
    const cur=props.detent
    snapState(cur==='peek'?'half':cur==='half'?'full':'half',320)
  }
  skipGrabClick=false
}
function scrollNodes(){return Array.from(sheet.value?.querySelectorAll<HTMLElement>('.dh-scroll')??[])}
watch(nearbyOpen,()=>{const scroll=scrollNodes()[0];if(scroll)scroll.scrollTop=0})
function showPhotos(committed:MediaDraft[],index:number){
  if(viewer.value||busy.value||!committed.length)return
  photoSnapshot={page:props.page,scroll:scrollNodes().map(node=>node.scrollTop)}
  photoList.value=committed;photoIndex.value=clampIndex(index,photoList.value.length)
  emit('viewerChange',true);viewer.value=true
}
async function closePhotos(){
  if(!viewer.value||busy.value)return
  const snapshot=photoSnapshot
  viewer.value=false;photoList.value=[]
  if(snapshot){
    emit('update:page',snapshot.page)
    await nextTick()
    scrollNodes().forEach((node,i)=>{node.scrollTop=snapshot.scroll[i]??0})
  }
  photoSnapshot=null;emit('viewerChange',false)
}
</script>
<template>
  <section ref="sheet" class="map-detail" :class="{'is-full':detent==='full','is-peek':detent==='peek','is-dragging':dragHeight!==null,'is-viewing':viewer}" :inert="viewer" :aria-hidden="viewer" :style="{height:dragHeight===null?undefined:dragHeight+'px','--sheet-dur':snapDuration+'ms'}" aria-label="地点详情">
    <button type="button" class="sheet-grabber" :aria-label="detent==='full'?'缩小详情':'展开详情'" :aria-expanded="detent==='full'" @pointerdown="grabDown" @pointermove="grabMove" @pointerup="grabEnd($event)" @pointercancel="grabEnd($event,true)" @lostpointercapture.self="grabEnd($event,true)" @click="grabClick"><span></span></button>
    <header class="sheet-title" :class="{'is-section':nearbyOpen}" @pointerdown="grabDown" @pointermove="grabMove" @pointerup="grabEnd($event)" @pointercancel="grabEnd($event,true)" @lostpointercapture.self="grabEnd($event,true)">
      <GlassButton v-if="nearbyOpen" label="返回地点" icon="back" @click="returnToPlace" />
      <MarkerHeading :title="title" :color="nearbyOpen?undefined:markerDisplayColor(marker.color)" :subtitle="subtitle" />
      <div v-if="!nearbyOpen" class="sheet-title-actions">
        <GlassButton label="关闭详情" icon="close" @click="emit('close')" />
      </div>
    </header>
    <div class="map-detail-viewport" @pointerdown="startSwipe" @pointermove="moveSwipe" @pointerup="endSwipe" @pointercancel="cancelSwipe" @lostpointercapture.self="cancelSwipe" @click.capture="suppressClick">
      <div class="map-detail-track" :class="{'is-dragging':dragOffset!==0}" :style="{transform:`translate3d(calc(${-page*100}% + ${dragOffset}px),0,0)`}">
        <div class="dh-slide" :inert="page!==0" :aria-hidden="page!==0">
          <div class="dh-scroll dh-place-scroll" :class="{'is-home':!nearbyOpen}">
            <section v-if="!nearbyOpen&&(!readOnly||related.length)" aria-label="相关地点">
              <h3 class="dh-related-heading">相关地点 · {{related.length}} 处</h3>
              <div class="dh-related-grid">
                <button v-for="m in related" :key="m.id" class="dh-related" :class="{'is-active':m.id===marker.id}"
                  :aria-pressed="m.id===marker.id" type="button" @click="m.id!==marker.id&&emit('select',m)">
                  <span class="map-pin-preview" :style="{background:markerDisplayColor(m.color)}"><AppIcon :name="m.kind" /></span>
                  <span>{{m.name}}</span>
                </button>
                <button v-if="!readOnly" class="dh-related is-add" type="button" :disabled="busy" @click="emit('associate')">
                  <span class="map-pin-preview is-add"><AppIcon name="plus" /></span><span>新增关联</span>
                </button>
              </div>
            </section>
            <div v-if="!readOnly&&page===0" :class="{'dh-place-menu':!nearbyOpen}">
              <NearbyAmenities :key="marker.id" v-model="nearbyType"
                :marker="marker" :group-id="groupId" :has-group="!!group" :existing-markers="data.markers" :active-id="activeNearbyId"
                @preview="emit('nearby-preview',$event)" @focus="emit('nearby-focus',$event)" @collect="emit('nearby-collect',$event)" />
            </div>
          </div>
          <div v-if="!nearbyOpen" class="dh-icon-dock dh-place-actions">
            <GlassButton label="导航" icon="car" :disabled="!marker" @click="navigate" />
            <GlassButton v-if="!readOnly" label="编辑标注" icon="edit" :disabled="!marker" @click="marker&&emit('edit',marker)" />
            <GlassButton label="分享位置" icon="share" :disabled="!marker" @click="shareLocation" />
            <GlassButton v-if="!readOnly" label="关联标点" icon="link" :disabled="!marker||busy" @click="emit('associate')" />
            <GlassButton v-if="!readOnly" class="dh-visited" label="到访标记" :icon="visited?'check':'flag'"
              :pressed="visited" :disabled="busy" @click="toggleVisited" />
            <GlassButton v-if="!readOnly" label="删除标注" icon="delete" danger :disabled="!marker" @click="marker&&emit('remove',marker)" />
          </div>
        </div>

        <div v-for="(tab,i) in tabs" :key="marker.id+'-'+tab.kind" class="dh-slide"
          :inert="page!==i+1" :aria-hidden="page!==i+1">
          <MarkerPreview :tab="tab" :active="page===i+1" :scope="scope" :refresh="refresh"
            @view="showPhotos" @more="emit('more',tab.kind,scope,$event)" />
        </div>
      </div>
    </div>

    <p v-if="notice" class="ui-muted dh-notice" role="status">{{notice}}</p>
    <div v-if="error&&!viewer" class="ui-row dh-error"><p class="ui-error" role="alert">{{error}}</p><GlassButton label="重新读取" variant="secondary" :disabled="busy" @click="retryLocation" /></div>

    <!-- 极简 Apple HIG 圆点分页器 -->
    <nav v-if="tabs.length&&!nearbyOpen" class="page-dots-minimal" aria-label="详情分页">
      <button v-for="(p,i) in pages" :key="p" type="button" :aria-label="p" :aria-current="page===i?'page':undefined" @click="choosePage(i)">
        <span class="dot"></span>
        <span v-if="page===i" class="dot-label">{{p}}</span>
      </button>
    </nav>

  </section>

  <PhotoViewer :open="viewer" v-model:index="photoIndex" :photos="photoList" @close="closePhotos" />
</template>
