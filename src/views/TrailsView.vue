<script setup lang="ts">
import { routeMap, type RoutePoint } from '../map/routeMap.ts'
import { provide, computed, nextTick, onActivated, onDeactivated, onUnmounted, ref, watch } from 'vue'
import { linkKinds, linkLabels, trailQuery, trailUrl, type LinkKind, type Trail, type TrailLink, type TrailScope } from '../../shared/trails.ts'
import type { MemoryPost } from '../../shared/memory-posts.ts'
import type { DetailTarget } from '../equipment/detail.ts'
import { api, ApiError } from '../api/client.ts'
import { toDatetimeLocal, validDate } from '../../shared/time.ts'
import { uploadPhotos } from '../map/api.ts'
import { mediaError, type MediaDraft } from '../ui/media.ts'
import GlassButton from '../components/GlassButton.vue'
import GlassSearch from '../components/GlassSearch.vue'
import AppIcon from '../components/AppIcon.vue'
import TrailMap from '../components/TrailMap.vue'
import TrailProfile from '../components/TrailProfile.vue'
import MediaEditor from '../components/MediaEditor.vue'
import MemoryCard from '../components/memories/MemoryCard.vue'
import PhotoImage from '../components/PhotoImage.vue'
import PhotoViewer from '../components/PhotoViewer.vue'
import { memoryPhotos } from '../ui/memoryFeed.ts'

const satelliteImages=import.meta.glob<string>('../assets/trails/*.webp',{eager:true,import:'default'})
function thumbnail(id:string){return satelliteImages['../assets/trails/'+id+'.webp']}

import ImportSheet from '../preview/ImportSheet.vue'
import {grade,journeys,participants,owners} from '../preview/state.ts'
const demo=import.meta.env.MODE==='demo'
const importing=ref(false)
const props=defineProps<{create?:number;source?:TrailScope; publicRead:boolean; backLabel?:string}>()
const emit=defineEmits<{
  routePoint:[RoutePoint]; started:[];outing:[id:string]
  menu:[]; expired:[]; navBack:[]; chromeHidden:[hidden:boolean]
  openMarker:[{markerId:string;groupId:string;page:number}];openEquipment:[target:DetailTarget]
}>()
const query=ref(''), searching=ref(false), search=ref<InstanceType<typeof GlassSearch>>()
const trails=ref<Trail[]>([]), loading=ref(false), error=ref(''), busy=ref(false)
const selected=ref(props.source?.trailId??'')
const detail=computed(()=>trails.value.find(t=>t.id===selected.value))
provide(routeMap,{
  markers:computed(()=>detail.value?.markers.filter(m=>!m.removed&&m.lon!=null&&m.lat!=null)??[]),
  readOnly:computed(()=>props.publicRead),
  create:point=>emit('routePoint',point),
  open:m=>emit('openMarker',{markerId:m.id,groupId:m.group_id??'',page:0})
})
const draft=ref<Trail>(), picker=ref<LinkKind>()
const photos=ref<MediaDraft[]>([]), preparing=ref(false)
const routePhotos=computed(()=>detail.value?.media_ids.map(id=>({key:id,media_id:id}))??[])
const memory=ref<MemoryPost>(), photoIndex=ref(0), viewing=ref(false)
const choiceQuery=ref(''), choices=ref<TrailLink[]>([]), more=ref(false), pending=ref(false)
const hidden=computed(()=>!!(draft.value||selected.value||searching.value))
const title=computed(()=>picker.value?'选择'+linkLabels[picker.value]:draft.value?'编辑徒步记录':memory.value?'回忆':selected.value?'路线详情':'徒步图鉴')
const canSave=computed(()=>!preparing.value && (draft.value?.unlocked_on===null||validDate(draft.value?.unlocked_on)))
watch(()=>props.create,n=>{
  if(n){selected.value='';draft.value=undefined;memory.value=undefined;picker.value=undefined;importing.value=true;emit('started')}
},{immediate:true})
async function added(id:string){
  importing.value=false
  query.value=''
  searching.value=false
  draft.value=undefined
  selected.value=id
  await reload()
}
function metrics(t:Trail){
  return [demo?grade(t):'',t.distance_km!==null?t.distance_km+' 公里':'',t.ascent_m!==null?'累计爬升 '+t.ascent_m+' 米':''].filter(Boolean).join(' · ')
}
let read:AbortController|undefined, options:AbortController|undefined
let active=true
watch(hidden,value=>{if(active)emit('chromeHidden',value)},{immediate:true})
function fail(e:unknown){
  if(e instanceof ApiError&&e.status===401)emit('expired')
  else error.value=mediaError(e)
}
async function reload(){
  read?.abort()
  const ctrl=read=new AbortController()
  loading.value=true
  error.value=''
  try{
    const result=await api.request<{items:Trail[]}>(trailQuery(props.source,query.value),{signal:ctrl.signal})
    if(!ctrl.signal.aborted) trails.value=result.items
  }catch(e){if(!ctrl.signal.aborted)fail(e)}
  finally{if(!ctrl.signal.aborted)loading.value=false}
}
onActivated(()=>{if(demo)void owners().catch(fail);active=true;emit('chromeHidden',hidden.value);void reload()})
onDeactivated(()=>{active=false;read?.abort();options?.abort()})
onUnmounted(()=>{read?.abort();options?.abort()})
watch(query,(_,__,cleanup)=>{
  if(selected.value)return
  read?.abort()
  const timer=setTimeout(reload,160)
  cleanup(()=>clearTimeout(timer))
})
async function loadOptions(append=false){
  const kind=picker.value
  if(!kind)return
  options?.abort()
  const ctrl=options=new AbortController()
  pending.value=true
  error.value=''
  const params=new URLSearchParams({kind,q:choiceQuery.value,offset:String(append?choices.value.length:0)})
  try{
    const result=await api.request<{items:TrailLink[];more:boolean}>('/trails/options?'+params,{signal:ctrl.signal})
    if(ctrl.signal.aborted)return
    choices.value=append?[...choices.value,...result.items]:result.items
    more.value=result.more
  }catch(e){if(!ctrl.signal.aborted)fail(e)}
  finally{if(!ctrl.signal.aborted)pending.value=false}
}
watch([picker,choiceQuery],(_,__,cleanup)=>{
  options?.abort()
  choices.value=[]
  more.value=false
  if(!picker.value)return
  pending.value=true
  const timer=setTimeout(()=>void loadOptions(),choiceQuery.value?160:0)
  cleanup(()=>clearTimeout(timer))
})
function toggle(item:TrailLink){
  if(!draft.value||!picker.value)return
  const list=draft.value[picker.value]
  const i=list.findIndex(x=>x.id===item.id)
  if(i<0)list.push(item)
  else list.splice(i,1)
}
function edit(original:Trail,unlock=false){
  if(props.publicRead)return
  error.value=''
  photos.value=[...routePhotos.value]
  draft.value={...original, markers:[...original.markers],posts:[...original.posts],
    equipment:[...original.equipment],lists:[...original.lists],
    unlocked_on:unlock?toDatetimeLocal().slice(0,10):original.unlocked_on}
}
function back(){
  if(busy.value)return
  error.value=''
  if(picker.value){picker.value=undefined;choiceQuery.value='';return}
  if(draft.value){draft.value=undefined;photos.value=[];return}
  if(memory.value){memory.value=undefined;return}
  if(selected.value&&!props.source?.trailId){selected.value='';void reload();return}
  if(searching.value){searching.value=false;query.value='';return}
  emit('navBack')
}
async function save(){
  const d=draft.value
  if(!d||busy.value||!canSave.value)return
  busy.value=true
  error.value=''
  try{
    const media_ids=await uploadPhotos(photos.value,next=>{photos.value=next})
    const body={notes:d.notes.trim(),revision:d.revision,media_ids,unlocked_on:d.unlocked_on,hikers:d.hikers.trim(),
      ...Object.fromEntries(linkKinds.map(k=>[k,d[k].map(item=>item.id)]))}
    const result=await api.request<{revision:number}>('/trails/'+d.id,{method:'PATCH',body})
    const saved={...d,media_ids,notes:body.notes,revision:result.revision,hikers:d.unlocked_on?body.hikers:''}
    trails.value=trails.value.map(t=>t.id===d.id?saved:t)
    draft.value=undefined
    photos.value=[]
  }catch(e){fail(e)}finally{busy.value=false}
}
async function follow(kind:LinkKind,item:TrailLink){
  if(item.removed||busy.value)return
  if(kind==='markers'&&item.group_id)emit('openMarker',{markerId:item.id,groupId:item.group_id,page:0})
  if(kind==='equipment'||kind==='lists')emit('openEquipment',{kind:kind==='lists'?'rig':'equipment',id:item.id})
  if(kind==='posts'){
    busy.value=true
    try{memory.value={...await api.request<MemoryPost>('/records/posts/'+encodeURIComponent(item.id)),trails:[]}}
    catch(e){fail(e)}finally{busy.value=false}
  }
}
function toggleSearch(){
  searching.value=!searching.value
  if(searching.value)void nextTick(()=>search.value?.focus())
  else query.value=''
}
defineExpose({toggleSearch,reload})
</script>

<template>
  <section class="trail-page">
    <header>
      <GlassButton v-if="hidden||backLabel" :label="hidden?'返回':backLabel!" icon="back" :disabled="busy" @click="back"/>
      <div class="title"><h1>{{title}}</h1><small v-if="!hidden&&source?.name">{{source.name}}</small></div>
      <GlassButton v-if="demo&&!hidden&&!source" icon="plus" label="新建路线" @click="importing=true"/>
      <GlassButton v-if="picker" label="完成" variant="secondary" @click="back"/>
      <GlassButton v-else-if="draft" :label="busy?'保存中…':'保存'" variant="primary" :disabled="busy||!canSave" @click="save"/>
      <GlassButton v-else-if="detail&&!memory&&!publicRead" label="编辑徒步记录" icon="edit" @click="edit(detail)"/>
      <GlassButton v-if="!hidden||(detail&&!draft&&!memory)" icon="ellipsis" label="菜单" @click="emit('menu')"/>
    </header>
    <GlassSearch v-if="picker" v-model="choiceQuery" :placeholder="'搜索'+linkLabels[picker]"/>
    <GlassSearch v-else-if="searching&&!selected&&!draft" ref="search" v-model="query" placeholder="搜索路线、位置、标点或备注"/>
    <p v-if="error" class="ui-error" role="alert">{{error}}
      <button v-if="!draft||picker" @click="picker?loadOptions():reload()">重试</button></p>
    <div v-if="picker&&draft" class="ui-scroll trail-body" key="options">
      <div class="hig-list">
        <button v-for="item in choices" :key="item.id" class="hig-row link-row" :aria-pressed="draft[picker].some(x=>x.id===item.id)" @click="toggle(item)">
          <span class="thumb" v-if="item.cover"><PhotoImage :photo="{key:item.cover,media_id:item.cover}" variant="thumb"/></span>
          <span>{{item.name}}</span><AppIcon v-if="draft[picker].some(x=>x.id===item.id)" name="check"/>
        </button>
      </div>
      <p v-if="pending" class="ui-muted">正在读取…</p>
      <p v-else-if="!choices.length&&!error" class="ui-muted">暂无匹配的{{linkLabels[picker]}}</p>
      <GlassButton v-else-if="more" variant="secondary" label="加载更多" @click="loadOptions(true)"/>
    </div>
    <div v-else-if="draft" class="ui-scroll trail-body" key="editor">
      <fieldset :disabled="busy">
        <h2>{{draft.name}}</h2>
        <label class="unlock-switch">已解锁
          <input type="checkbox" role="switch" :checked="draft.unlocked_on!==null"
            @change="draft.unlocked_on=draft.unlocked_on===null?detail?.unlocked_on||toDatetimeLocal().slice(0,10):null">
        </label>
        <template v-if="draft.unlocked_on!==null">
          <label>首次解锁日期<input v-model="draft.unlocked_on" type="date" required></label>
          <label>同行人<input v-model="draft.hikers" placeholder="选填"></label>
        </template>
        <section><h3>照片</h3><MediaEditor v-model="photos" mode="map" :disabled="busy" @busy="preparing=$event"/></section>
        <label>备注<textarea v-model="draft.notes" rows="3" placeholder="选填"></textarea></label>
      </fieldset>
      <div class="hig-list">
        <section v-for="k in linkKinds" :key="k">
          <button class="hig-row link-row" :disabled="busy||preparing" @click="picker=k"><span>{{linkLabels[k]}}</span><small>{{draft[k].length||'添加'}}</small><AppIcon name="plus"/></button>
          <div class="picked" v-if="draft[k].length">
            <button v-for="(item,i) in draft[k]" :key="item.id" :disabled="busy" :aria-label="'移除'+item.name" @click="draft[k].splice(i,1)">{{item.name}} ×</button>
          </div>
        </section>
      </div>
    </div>
    <div v-else-if="memory" class="ui-scroll trail-body" key="memory">
      <MemoryCard :post="memory" :busy="false" public-read @view="photoIndex=$event;viewing=true"/>
      <PhotoViewer v-if="viewing" v-model:index="photoIndex" :photos="memoryPhotos(memory)" open @close="viewing=false"/>
    </div>
    <div v-else-if="detail" class="ui-scroll trail-body" key="detail">
      <TrailProfile v-if="detail.track&&detail.distance_km"
        :key="detail.id" :track="detail.track" :route-id="detail.id" :speed="detail.speed" :heart="detail.heart" :elevations="detail.elevations??[]" :distance="detail.distance_km" :ascent="detail.ascent_m">
        <div class="heading">
          <h2>{{detail.name}}</h2>
          <small v-if="detail.location">{{detail.location}}</small>
        </div>
      </TrailProfile>
      <template v-else>
        <TrailMap v-if="detail.track" :track="detail.track" detail/>
        <div class="heading">
          <h2>{{detail.name}}</h2>
          <small v-if="detail.location">{{detail.location}}</small>
          <span v-if="metrics(detail)">{{metrics(detail)}}</span>
        </div>
      </template>
      <a v-if="!detail.track&&trailUrl(detail.url)" class="trail-go" :href="trailUrl(detail.url)" target="_blank" rel="noopener noreferrer"><AppIcon name="hike"/>在两步路查看轨迹</a>
      <section v-if="demo" class="hig-list">
        <div class="hig-row" style="justify-content:space-between"><b>{{grade(detail) || '未分级'}}</b><GlassButton label="发起出行" variant="secondary" @click="emit('outing',detail.id)"/></div>
        <div class="hig-row" v-for="o in journeys.filter(x=>x.routes.includes(detail!.id))" :key="o.id">{{o.name}} · {{o.date||'日期待定'}} · {{o.completed[detail.id]?.length||0}} 人完成</div>
      </section>
      <section class="unlock-panel">
        <AppIcon :name="detail.unlocked_on||participants(detail.id)?'check':'lock'"/>
        <div class="info">
          <strong>{{detail.unlocked_on||participants(detail.id)?'已解锁':'未解锁'}}</strong>
          <small v-if="participants(detail.id)">出行完成人　{{participants(detail.id)}}</small>
          <small v-if="detail.unlocked_on">首次解锁于 {{detail.unlocked_on}}</small>
          <small v-if="detail.hikers">同行人　{{detail.hikers}}</small>
        </div>
        <GlassButton v-if="!publicRead&&!detail.unlocked_on&&!participants(detail.id)" label="解锁路线" variant="primary" @click="edit(detail,true)"/>
      </section>
      <section v-if="routePhotos.length||!publicRead">
        <h3>照片</h3>
        <div class="photo-list">
          <button v-for="(photo,i) in routePhotos" :key="photo.key" :aria-label="'查看照片 '+(i+1)" @click="photoIndex=i;viewing=true">
            <PhotoImage :photo="photo" variant="thumb"/>
          </button>
          <button v-if="!publicRead" aria-label="添加照片" @click="edit(detail)"><AppIcon name="plus"/></button>
        </div>
        <PhotoViewer v-if="viewing" v-model:index="photoIndex" :photos="routePhotos" open @close="viewing=false"/>
      </section>
      <p v-if="detail.notes" class="note">{{detail.notes}}</p>
      <template v-for="k in linkKinds" :key="k">
        <section v-if="detail[k].length">
          <h3>{{linkLabels[k]}}</h3>
          <div class="hig-list">
            <button v-for="item in detail[k]" :key="item.id" class="hig-row link-row" :disabled="!!item.removed||busy" @click="follow(k,item)">
              <span v-if="item.cover" class="thumb"><PhotoImage :photo="{key:item.cover,media_id:item.cover}" variant="thumb"/></span>
              <span>{{item.name}}</span><small v-if="item.removed">已删除</small><AppIcon v-else name="back" class="hig-chevron"/>
            </button>
          </div>
        </section>
      </template>
    </div>
    <div v-else-if="selected" class="ui-muted">{{loading?'正在读取…':'路线不存在'}}</div>
    <div v-show="!hidden||searching&&!selected&&!draft" class="ui-scroll trail-body">
      <button v-for="t in trails" :key="t.id" class="trail-row" @click="selected=t.id">
        <TrailMap v-if="t.track" :track="t.track" :thumbnail="thumbnail(t.id)"/>
        <span v-else class="legacy"><AppIcon name="hike"/></span>
        <span class="badge" :class="{unlocked:t.unlocked_on||participants(t.id)}">
          <AppIcon :name="t.unlocked_on||participants(t.id)?'check':'lock'"/>{{t.unlocked_on||participants(t.id)?'已解锁':'未解锁'}}
        </span>
        <span class="info">
          <strong>{{t.name}}</strong>
          <small v-if="t.location||t.markers.length">{{t.location||t.markers.map(m=>m.name).join(' · ')}}</small>
          <small v-if="metrics(t)">{{metrics(t)}}</small>
        </span>
      </button>
      <p v-if="trails.some(t=>t.track&&thumbnail(t.id))" class="imagery-credit" lang="en">Contains modified Copernicus Sentinel data 2025</p>
      <div v-if="!trails.length&&!error" class="empty">
        <AppIcon name="hike"/>
        <h2>{{loading?'正在读取…':query?'没有匹配的路线':source?'暂无关联路线':'暂无预设路线'}}</h2>
      </div>
    </div>
    <ImportSheet v-if="importing" @close="importing=false" @saved="added"/>
  </section>
</template>

<style scoped>
.trail-page{height:100%;display:flex;flex-direction:column;gap:14px;width:min(100%,740px);margin:auto;padding:calc(env(safe-area-inset-top) + 14px) 16px 0;color:var(--fg);box-sizing:border-box}
header,.link-row,.unlock-panel,.trail-go{display:flex;align-items:center;gap:12px}
.title,.info,.link-row span:not(.thumb){min-width:0;flex:1;overflow-wrap:anywhere}
h1,h2,h3,p{margin:0;overflow-wrap:anywhere}
h1{font-size:23px}h2{font-size:24px}h3{margin:0 0 8px 4px;font-size:16px}
small,.ui-muted{color:var(--muted);font-size:14px}
.trail-body{flex:1;min-height:0;overflow:auto;padding:4px 0 calc(120px + env(safe-area-inset-bottom));display:flex;flex-direction:column;gap:16px}
.trail-body>*{flex-shrink:0}
.trail-row,.link-row{width:100%;border:0;color:inherit;font:inherit;text-align:left;background:transparent}
.trail-row{position:relative;display:block;padding:0;overflow:hidden;border-radius:22px;background:var(--glass-card);box-shadow:var(--glass-rim)}
.trail-row:active{transform:scale(.985)}
.trail-row .info{display:block;padding:14px 16px 16px}
.trail-row strong{font-size:18px}
.imagery-credit{font-size:11px;text-align:center;color:var(--muted)}
.badge{position:absolute;top:10px;right:10px;display:flex;gap:4px;align-items:center;font-size:12px;font-weight:600;padding:6px 10px;border-radius:24px;color:#49584e;background:#fffffff0}
.badge svg{width:13px;height:13px}
.badge.unlocked{background:var(--trail-bright);color:var(--trail-ink)}
.legacy{display:block;padding:16px 16px 0;color:var(--accent)}
.heading{display:grid;gap:7px}
.unlock-panel{padding:16px;border-radius:20px;background:var(--glass-card);box-shadow:var(--glass-rim)}
.unlock-panel>svg{color:var(--accent)}
.unlock-switch{display:flex;align-items:center;justify-content:space-between}
.unlock-switch input{width:23px;height:23px;accent-color:var(--accent)}
.photo-list{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}
.photo-list button{position:relative;display:grid;place-items:center;aspect-ratio:1;border-radius:14px;overflow:hidden;background:var(--lg-accent-soft);color:var(--accent)}
.info>*{display:block;overflow-wrap:anywhere}
.info small{margin-top:5px}
.thumb{display:grid;place-items:center;width:54px;height:54px;overflow:hidden;border-radius:14px;position:relative;flex:none}
.picked button{background:var(--lg-accent-soft);color:var(--accent)}
.link-row{min-height:52px;padding:12px 16px}
.link-row[aria-pressed=true]{color:var(--accent)}
.link-row:disabled{opacity:.6}
.picked{display:flex;gap:6px;flex-wrap:wrap;padding:0 14px 12px}
.picked button{padding:8px 12px;border:0;border-radius:16px;overflow-wrap:anywhere}
fieldset,label{display:grid;gap:10px;border:0;margin:0;padding:0;min-width:0}
fieldset{gap:18px}
label{font-weight:600}
input:not([type=checkbox]),textarea{color:inherit;box-sizing:border-box;width:100%;min-width:0;border-radius:16px;border:1px solid var(--thin);padding:14px;background:var(--input-bg);font:400 16px/1.4 var(--lg-font)}
.trail-go{justify-content:center;color:var(--trail-ink);background:var(--trail-bright);border-radius:18px;padding:15px;text-decoration:none;font-weight:600}
.note{white-space:pre-wrap;line-height:1.65}
.empty{display:grid;justify-items:center;gap:16px;margin:auto;color:var(--muted)}
.empty h2{font-size:17px;font-weight:500}
.empty svg{width:48px;height:48px;color:var(--accent)}
</style>
