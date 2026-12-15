<script setup lang="ts">
import { markerDisplayColor } from '../../../shared/markers.ts'
import {computed,nextTick,onBeforeUnmount,ref,watch} from 'vue'
import {distanceKm,formatDistance,parseCoordinate,type Coordinate,type PlaceCategory,type PlaceResult} from '../../../shared/coordinates.ts'
import {markerKinds,markerPhoto,members,scoreMarkerQuery,type MapData,type Marker} from '../../map/types.ts'
import {mapReads} from '../../map/api.ts'
import {mediaError} from '../../ui/media.ts'
import type {IconName} from '../../ui/icons.ts'
import GlassSearch from '../GlassSearch.vue'
import GlassButton from '../GlassButton.vue'
import AppIcon from '../AppIcon.vue'
import PhotoImage from '../PhotoImage.vue'

const SHEET_COLLAPSED=0.34
const props=defineProps<{data:MapData;center?:Coordinate|null;origin?:Coordinate|null;picker?:'location'|'filter';disabled?:boolean}>()
const active=defineModel<boolean>('active',{default:true})
const emit=defineEmits<{back:[];select:[Marker];'select-group':[string];coordinate:[Coordinate];place:[PlaceResult];preview:[{places:PlaceResult[];markers:Marker[];sheetHeight:number}]}>()
const storageKey='greencamp-journal.map.recent-searches'
const panel=ref<HTMLElement>()
const query=ref('')
const places=ref<PlaceResult[]>([])
const placeLoading=ref(false)
const placeError=ref('')
const collapsed=ref(false)
const dragHeight=ref<number|null>(null)
defineExpose({ showingMap: computed(()=>collapsed.value || dragHeight.value!==null) })
let timer:ReturnType<typeof setTimeout>|undefined
let controller:AbortController|undefined
let searchSeq=0
let fetchedTerm=''
const placeCache=new Map<string,PlaceResult[]>()
function placeCacheKey(q:string){
  const c=props.center
  const grid=c?`${(Math.round(c.lat*5)/5).toFixed(1)},${(Math.round(c.lon*5)/5).toFixed(1)}`:''
  return q.toLocaleLowerCase()+'@'+grid
}
let grab:{id:number;y:number;height:number;collapsed:boolean}|null=null,skipGrabClick=false
const categoryIcons:Record<PlaceCategory,IconName>={water:'waves',park:'mountain',parking:'parking',camp:'camp',pin:'pin'}
const refPoint=computed(()=>props.origin??props.center??null)
function readRecent():string[]{
  try{const saved:unknown=JSON.parse(localStorage.getItem(storageKey)??'[]');return Array.isArray(saved)?saved.filter((v):v is string=>typeof v==='string'&&!!v.trim()).slice(0,10):[]}
  catch{return []}
}
const recent=ref(readRecent())
const term=computed(()=>query.value.trim().toLocaleLowerCase())
const savedOnly=computed(()=>props.picker==='filter')
const coordinate=computed(()=>savedOnly.value?null:parseCoordinate(query.value))
const groups=computed(()=>term.value?props.data.groups.filter(g=>g.name.toLocaleLowerCase().includes(term.value)):[])
const matches=computed(()=>{
  if(!term.value)return []
  const linked=new Set(groups.value.flatMap(g=>members(props.data,g.id).map(m=>m.id)))
  return props.data.markers
    .map(m=>{
      const s=scoreMarkerQuery(m,props.data.groups.find(g=>g.id===m.group_id)?.name,query.value)
      return {m,score:s||(linked.has(m.id)?50:0)}
    })
    .filter(item=>item.score>0)
    .sort((a,b)=>b.score-a.score)
    .map(item=>item.m)
})
function containerHeight(){return panel.value?.parentElement?.clientHeight??window.innerHeight}
function emitPreview(){
  const h=collapsed.value?Math.round(containerHeight()*SHEET_COLLAPSED):0
  emit('preview',{places:collapsed.value?places.value:[],markers:collapsed.value?matches.value:[],sheetHeight:h})
}
function placeSubtitle(p:PlaceResult){
  const parts:string[]=[]
  if(refPoint.value){
    const d=formatDistance(distanceKm(refPoint.value,p))
    if(d)parts.push(d)
  }
  if(p.address)parts.push(p.address)
  else parts.push(`${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}`)
  return parts.join(' · ')
}
function markerSubtitle(m:Marker){
  const parts:string[]=[]
  if(refPoint.value){
    const d=formatDistance(distanceKm(refPoint.value,m))
    if(d)parts.push(d)
  }
  const groupName=props.data.groups.find(g=>g.id===m.group_id)?.name
  parts.push(groupName?`${markerKinds[m.kind].label} · ${groupName}`:`已保存标点 · ${markerKinds[m.kind].label}`)
  return parts.join(' · ')
}
function cancelPlaceSearch(){
  clearTimeout(timer);timer=undefined
  controller?.abort();controller=undefined
}
async function runPlaceSearch(q:string){
  cancelPlaceSearch()
  const key=placeCacheKey(q)
  const cached=placeCache.get(key)
  if(cached){
    places.value=cached;fetchedTerm=q;placeLoading.value=false;placeError.value=''
    if(collapsed.value)emitPreview()
    return
  }
  const seq=++searchSeq
  controller=new AbortController()
  placeLoading.value=true;placeError.value=''
  try{
    const list=await mapReads.geocode(q,props.center,controller.signal)
    if(list.length){
      if(placeCache.size>60)placeCache.clear()
      placeCache.set(key,list)
    }
    if(seq===searchSeq){places.value=list;fetchedTerm=q;if(collapsed.value)emitPreview()}
  }catch(e){
    if(e instanceof Error&&e.name==='AbortError')return
    if(seq===searchSeq){places.value=[];placeError.value=mediaError(e)}
  }finally{
    if(seq===searchSeq)placeLoading.value=false
  }
}
watch(()=>query.value.trim(),raw=>{
  cancelPlaceSearch()
  searchSeq++
  if(!raw||savedOnly.value||parseCoordinate(raw)){
    places.value=[];fetchedTerm='';placeLoading.value=false;placeError.value=''
    if(!raw&&collapsed.value){collapsed.value=false;emitPreview()}
    return
  }
  const cached=placeCache.get(placeCacheKey(raw))
  if(cached){
    places.value=cached;fetchedTerm=raw;placeLoading.value=false;placeError.value=''
    if(collapsed.value)emitPreview()
    return
  }
  placeLoading.value=true;placeError.value=''
  timer=setTimeout(()=>{void runPlaceSearch(raw)},120)
})
function closeSearch(){
  if(props.picker)active.value=false
  else emit('back')
}
function resetSearch(){
  cancelPlaceSearch()
  searchSeq++
  query.value='';places.value=[];fetchedTerm='';placeLoading.value=false;placeError.value=''
  grab=null;dragHeight.value=null;collapsed.value=false;skipGrabClick=false
  emit('preview',{places:[],markers:[],sheetHeight:0})
}
watch(active,open=>{
  if(!open){
    panel.value?.querySelector('input')?.blur()
    resetSearch()
  }
})
onBeforeUnmount(resetSearch)
async function confirmSearch(){
  const raw=query.value.trim()
  if(!raw)return
  if(document.activeElement instanceof HTMLElement)document.activeElement.blur()
  remember(raw)
  if(coordinate.value){chooseCoordinate();return}
  collapsed.value=true
  if(!savedOnly.value&&(fetchedTerm!==raw||placeLoading.value))await runPlaceSearch(raw)
  else {await nextTick();emitPreview()}
}
function expandSheet(){
  active.value=true
  if(!collapsed.value)return
  collapsed.value=false;dragHeight.value=null
  emitPreview()
}
function snapSheet(nextCollapsed:boolean){
  if(nextCollapsed)panel.value?.querySelector('input')?.blur()
  collapsed.value=nextCollapsed;dragHeight.value=null
  void nextTick(emitPreview)
}
function grabDown(e:PointerEvent){
  if(!e.isPrimary||e.button!==0||!panel.value||!containerHeight())return
  if(e.currentTarget instanceof HTMLElement && e.currentTarget.matches('header') &&
    e.target instanceof Element && e.target.closest('button,input,form'))return
  skipGrabClick=false
  grab={id:e.pointerId,y:e.clientY,height:panel.value.getBoundingClientRect().height,collapsed:collapsed.value}
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}
function grabMove(e:PointerEvent){
  if(grab?.id!==e.pointerId)return
  const dy=e.clientY-grab.y,height=containerHeight()
  if(!height||(dragHeight.value===null&&Math.abs(dy)<4))return
  dragHeight.value=Math.max(height*SHEET_COLLAPSED,Math.min(height,grab.height-dy))
}
function grabEnd(e:PointerEvent,cancelled=false){
  if(grab?.id!==e.pointerId)return
  const dy=e.clientY-grab.y
  const nextCollapsed=!cancelled&&Math.abs(dy)>24?dy>0:grab.collapsed
  const moved=dragHeight.value!==null
  grab=null;skipGrabClick=cancelled||moved||Math.abs(dy)>24
  if(moved||nextCollapsed!==collapsed.value)snapSheet(nextCollapsed)
}
function grabClick(e:MouseEvent){if(e.detail===0||!skipGrabClick)snapSheet(!collapsed.value);skipGrabClick=false}
function remember(value=query.value){
  const q=value.trim();if(!q)return
  recent.value=[q,...recent.value.filter(s=>s.toLocaleLowerCase()!==q.toLocaleLowerCase())].slice(0,10)
  try{localStorage.setItem(storageKey,JSON.stringify(recent.value))}catch{}
}
function clearRecent(){recent.value=[];try{localStorage.removeItem(storageKey)}catch{}}
function chooseMarker(m:Marker){remember();emit('select',m)}
function chooseGroup(id:string){remember();emit('select-group',id)}
function chooseCoordinate(){if(coordinate.value){remember();emit('coordinate',coordinate.value)}}
function choosePlace(p:PlaceResult){remember(p.name);emit('place',p)}
</script>
<template>
  <section ref="panel" class="overlay search-overlay" :class="{'is-picker':picker,'is-inline':!active,'is-sheet':collapsed,'is-dragging':dragHeight!==null}" :style="{height:dragHeight===null?undefined:dragHeight+'px'}" aria-label="搜索位置" @keydown.esc.stop.prevent="active && closeSearch()">
    <button v-if="term||collapsed" type="button" class="search-grabber" :aria-label="collapsed?'展开搜索结果':'收起搜索栏查看地图'" :aria-expanded="!collapsed" @pointerdown="grabDown" @pointermove="grabMove" @pointerup="grabEnd($event)" @pointercancel="grabEnd($event,true)" @lostpointercapture.self="grabEnd($event,true)" @click="grabClick"><span></span></button>
    <header class="searchtop" :class="{'memory-location-search':picker}" @pointerdown="term&&grabDown($event)" @pointermove="grabMove" @pointerup="grabEnd($event)" @pointercancel="grabEnd($event,true)" @lostpointercapture.self="grabEnd($event,true)">
      <slot v-if="!active" name="back" />
      <GlassSearch v-model="query" :disabled="disabled" :placeholder="savedOnly?'搜索已有标点':picker?'搜索标点或地点':'搜索地点、地标或已保存位置'" @search="confirmSearch" @focus="expandSheet" />
      <GlassButton v-if="active" label="返回地图" icon="close" @click="closeSearch" />
      <slot v-else name="actions" />
    </header>
    <div class="overlay-list" :inert="!active">
      <template v-if="!term">
        <div class="hig-group-block">
          <div class="hig-filter-head">
            <span class="hig-caption">最近搜索</span>
            <button v-if="recent.length" type="button" class="hig-text-btn" @click="clearRecent">清除</button>
          </div>
          <div v-if="recent.length" class="hig-list">
            <button v-for="q in recent" :key="q" type="button" class="search-row is-compact" @click="query=q">
              <span class="search-badge is-group"><AppIcon name="search" /></span>
              <span class="search-copy"><strong>{{q}}</strong></span>
              <AppIcon name="back" class="hig-chevron" />
            </button>
          </div>
          <p v-else class="ui-muted">{{savedOnly?'输入已有标点名称或分组':'输入城市、水库、公园或坐标即可搜索并落点'}}</p>
        </div>
      </template>
      <template v-else>
        <div v-if="coordinate" class="hig-group-block">
          <span class="hig-caption">坐标直达</span>
          <div class="hig-list">
            <button type="button" class="search-row" @click="chooseCoordinate">
              <span class="search-badge is-pin"><AppIcon name="pin" /></span>
              <span class="search-copy"><strong>使用该坐标新建标注</strong><small>{{coordinate.lat.toFixed(6)}}, {{coordinate.lon.toFixed(6)}}</small></span>
              <AppIcon name="back" class="hig-chevron" />
            </button>
          </div>
        </div>

        <div v-if="!picker && groups.length || matches.length" class="hig-group-block">
          <span class="hig-caption">已保存位置</span>
          <div class="hig-list">
            <button v-for="g in picker ? [] : groups" :key="'group:'+g.id" type="button" class="search-row" @click="chooseGroup(g.id)">
              <span class="search-badge is-group"><AppIcon name="album" /></span>
              <span class="search-copy"><strong>{{g.name}}</strong><small>分组 · {{members(data,g.id).length}} 个位置 · {{g.date.slice(0,10)}}</small></span>
              <AppIcon name="back" class="hig-chevron" />
            </button>
            <button v-for="m in matches" :key="m.id" type="button" class="search-row" @click="chooseMarker(m)">
              <span v-if="m.thumbnail_media_id" class="search-badge is-photo"><PhotoImage :photo="markerPhoto(m)" variant="thumb" fit="contain" /></span>
              <span v-else class="search-badge" :style="{background:markerDisplayColor(m.color)}"><AppIcon :name="m.kind" /></span>
              <span class="search-copy"><strong>{{m.name}}</strong><small>{{markerSubtitle(m)}}</small></span>
              <AppIcon name="back" class="hig-chevron" />
            </button>
          </div>
        </div>

        <p v-if="savedOnly && !matches.length" class="ui-muted">未找到匹配的标点</p>
        <div v-if="!savedOnly && !coordinate" class="hig-group-block">
          <div class="hig-filter-head">
            <span class="hig-caption">地图地点</span>
            <button v-if="!collapsed&&(places.length||matches.length)" type="button" class="hig-text-btn" @click="confirmSearch">在地图查看</button>
          </div>
          <div v-if="placeLoading" class="hig-list" aria-busy="true" aria-label="正在搜索地图地点">
            <div v-for="n in 3" :key="n" class="search-row is-skeleton">
              <span class="search-skel-dot"></span>
              <span class="search-copy"><span class="search-skel-line is-title"></span><span class="search-skel-line is-sub"></span></span>
            </div>
          </div>
          <p v-else-if="placeError" class="ui-error" role="alert">{{placeError}}</p>
          <div v-else-if="places.length" class="hig-list">
            <button v-for="p in places" :key="p.id" type="button" class="search-row" @click="choosePlace(p)">
              <span class="search-badge" :class="'is-'+(p.category||'pin')"><AppIcon :name="categoryIcons[p.category||'pin']" /></span>
              <span class="search-copy"><strong>{{p.name}}</strong><small>{{placeSubtitle(p)}}</small></span>
              <AppIcon name="back" class="hig-chevron" />
            </button>
          </div>
          <p v-else class="ui-muted">未找到匹配的地图地点</p>
        </div>
      </template>
    </div>
  </section>
</template>
