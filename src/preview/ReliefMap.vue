<script lang="ts">
type Pin={index:number;kind:string;note:string;image?:string}
const temporaryPins=new Map<string,Pin[]>()
</script>
<script setup lang="ts">
import {routeMap,basemap,onlineImagery} from '../map/routeMap.ts'
import {inject,watch,onDeactivated,onMounted,onBeforeUnmount,ref,shallowRef} from 'vue'
import IosBottomSheet from '../components/IosBottomSheet.vue'
import GlassButton from '../components/GlassButton.vue'
import AppIcon from '../components/AppIcon.vue'
import '../ui/bdg/tokens/base.css'
import '../ui/bdg/tokens/theme.css'
import '../ui/bdg/accents/ios-spring.css'
import {get,set} from 'idb-keyval'
import type {TrackPoint} from '../../shared/trails.ts'
import type {PhotoState} from './terrainImagery.ts'
import {terrain} from './terrain.ts'
import TrailMap from '../components/TrailMap.vue'
const navigatorOnline=()=>navigator.onLine
const props=defineProps<{id:string;track:TrackPoint[];index:number}>()
const emit=defineEmits<{pick:[n:number]}>()
const projectMap=inject(routeMap,null)
const offline=ref(false),satellite=ref(true),factor=ref(1),fixed=ref<number>()
function focus(){
  if(fixed.value===props.index){reset();return}
  if(view.value?.focus(props.track[props.index]))fixed.value=props.index
}
function reset(flat=false){fixed.value=undefined;view.value?.reset(flat)}
function scale(v:number){factor.value=v;view.value?.exaggerate(v)}
const live=ref(location.protocol!=='file:'),photoState=ref<PhotoState>('local'),tilt=ref(35),zoom=ref(1)
function texture(show:boolean,remote=false){
  if(projectMap){
    basemap.value=show?'satellite':'street'
    if(show)onlineImagery.value=remote
  }
  satellite.value=show;live.value=remote
  view.value?.satellite(show,remote)
}
if(projectMap)watch([basemap,onlineImagery],([layer,online])=>{
  texture(layer==='satellite',online)
})
function angle(degrees:number){view.value?.angle(degrees)}
function cycleAngle(){angle(tilt.value<20?35:tilt.value<50?65:tilt.value<75?85:0)}
const panel=ref(''),temporary=ref(false),busy=ref(false)
const sheets=['地图设置','路线标点','添加标点','标点详情']
const [layers,list,edit,detail]=sheets
function close(){panel.value='';image.value=note.value=''}
const host=ref<HTMLElement>(),view=shallowRef<ReturnType<typeof terrain>>()
const frame=ref(0),status=ref(''),gps=ref<TrackPoint>(),interval=ref(50),large=ref(false)
const signs:Record<string,string>={
  山顶:'M2 20L10 5L14 12L17 8L22 20ZM7 11L10 13L12 10',
  营地:'M3 20L14 3M21 20L10 3M2 20H22M9 20L12 14L15 20',
  水源:'M12 2Q5 11 5 15A7 7 0 1 0 19 15Q19 11 12 2ZM9 15Q9 17 11 18',
  险段:'M12 3L22 21H2ZM12 9V14M12 17V18',
  岔路:'M12 21V13L5 6M5 11V6H10M12 14L20 4M15 4H20V9',
  观景:'M3 7H8L10 4H14L16 7H21V20H3ZM16 13A4 4 0 1 0 8 13A4 4 0 1 0 16 13',
  休息:'M4 14H20V17H4ZM6 17V21M18 17V21M5 5H19V10H5ZM7 10V14M17 10V14'
}
const icons=Object.keys(signs)
let down=[0,0]
function pick(e:PointerEvent){
  if(e.button!==0||!host.value||!view.value||Math.hypot(e.clientX-down[0],e.clientY-down[1])>6)return
  const rect=host.value.getBoundingClientRect()
  let best=24,idx=-1
  props.track.forEach((p,i)=>{
    const s=view.value!.project(p)
    if(!s?.left||!s.top)return
    const dist=Math.hypot(parseFloat(s.left)*rect.width/100+rect.left-e.clientX,parseFloat(s.top)*rect.height/100+rect.top-e.clientY)
    if(dist<best){best=dist;idx=i}
  })
  if(idx>=0)emit('pick',idx)
}

const pins=ref<Pin[]>([]),active=ref<Pin>(),kind=ref(icons[0]),note=ref(''),image=ref(''),ready=ref(false)
const key='route-pins:'+props.id
onMounted(async()=>{
  try{if('serviceWorker' in navigator)void navigator.serviceWorker.ready.then(()=>offline.value=true).catch(()=>{})}catch{}
  try{view.value=terrain(host.value!,props.track,(v,m)=>{tilt.value=v;zoom.value=Math.round(m*10)/10;frame.value++},state=>photoState.value=state,()=>{fixed.value=undefined})
    if(!view.value)status.value='超出离线地形范围，显示平面轨迹'
  }catch{status.value='当前设备无法加载 3D，显示平面轨迹'}
  if(projectMap)texture(basemap.value==='satellite',onlineImagery.value)
  try{pins.value=((await get<Pin[]>(key))??[]).filter(p=>!!props.track[p.index])}
  catch{temporary.value=true;pins.value=temporaryPins.get(key)??[]}
  ready.value=true
})
onDeactivated(close)
onBeforeUnmount(()=>view.value?.dispose())
function project(p:TrackPoint){
  void frame.value
  return view.value?.project(p)
}
function endpoints(){
  const last=props.track.length-1
  const start=project(props.track[0]),end=project(props.track[last])
  if(host.value&&start?.left&&end?.left){
    const dx=(parseFloat(start.left)-parseFloat(end.left))*host.value.clientWidth/100
    const dy=(parseFloat(start.top!)-parseFloat(end.top!))*host.value.clientHeight/100
    if(Math.hypot(dx,dy)<25)return [0]
  }
  return [0,last]
}
function locate(){
  if(!navigator.geolocation){status.value='请在 HTTPS 或本机浏览器中开启定位';return}
  status.value='正在获取位置…'
  navigator.geolocation.getCurrentPosition(({coords:c})=>{
    const p:TrackPoint=[c.longitude,c.latitude]
    if(view.value?.locate(p)){fixed.value=undefined;gps.value=p;status.value='蓝点为当前位置 · 精度约 '+Math.round(c.accuracy)+' 米'}
    else{gps.value=undefined;status.value='当前位置在离线地形范围外'}
  },e=>status.value=e.code===1?'未允许定位，请检查浏览器权限':'暂时无法定位，请在开阔处重试',{enableHighAccuracy:true,timeout:15000})
}
function photo(e:Event){
  const file=(e.target as HTMLInputElement).files?.[0]
  if(!file)return
  if(!file.type.startsWith('image/')||file.size>12*1024*1024){photoError.value='请选择 12 MB 以内的照片';return}
  photoError.value='';busy.value=true
  const r=new FileReader()
  r.onload=()=>image.value=String(r.result)
  r.onerror=()=>photoError.value='照片读取失败'
  r.onloadend=()=>busy.value=false
  r.readAsDataURL(file)
}
const photoError=ref('')
async function save(){
  if(busy.value)return
  busy.value=true
  const pin={kind:kind.value,note:note.value.trim(),image:image.value,index:props.index}
  try{
    if(!temporary.value)await set(key,[...JSON.parse(JSON.stringify(pins.value)),pin])
    pins.value.push(pin)
    if(temporary.value)temporaryPins.set(key,pins.value)
    close();select(pin)
  }catch{
    temporary.value=true
    photoError.value='无法写入本机，可选择仅本次保留。'
  }finally{busy.value=false}
}
function select(p:Pin){emit('pick',p.index);active.value=p;panel.value=detail}
function add(){
  if(projectMap){
    if(!projectMap.readOnly.value)projectMap.create({trailId:props.id,point:props.track[props.index]})
    return
  }
  photoError.value='';panel.value=edit}
function contour(m:number){interval.value=m;view.value?.contours(m)}
</script>
<template>
  <section class="relief" @keydown.esc="close">
    <div class="stage" :class="{large}" v-show="view">
      <div ref="host" class="surface" @pointerdown="down=[$event.clientX,$event.clientY]" @pointerup="pick"></div>
      <template v-if="view">
        <span v-for="i in endpoints()" :key="i" class="flag" :style="project(track[i])">{{i?'终':endpoints().length===1?'起终':'起'}}</span>
        <button v-for="m in projectMap?.markers.value" :key="m.id" class="flag pin"
          :style="{...project([m.lon!,m.lat!]),color:m.color}" :aria-label="m.name"
          @click="projectMap?.open(m)"><AppIcon name="pin"/></button>
        <button v-for="(p,i) in pins" :key="'pin'+i" class="flag pin" :style="project(track[p.index])" :aria-label="p.kind" @click="select(p)"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path :d="signs[p.kind.split(' ').at(-1)!]"/></svg></button>
        <span class="dot" :style="project(track[index])"></span>
        <span v-if="gps" class="dot gps" :style="project(gps)"></span>
      </template>
    </div>
    <TrailMap v-if="!view&&status" :track="track" :highlighted="index" :detail="navigatorOnline()"/>
    <div class="frame-actions" v-if="view">
      <button class="ui-button ui-secondary ui-glass" @click="panel=layers" aria-label="地形夸张倍数">{{factor}}×</button>
      <button class="ui-button ui-secondary ui-glass" @click="focus" :aria-pressed="fixed===index">{{fixed===index?'已锁定':'围绕此点'}}</button>
    </div>
    <div class="tools ui-glass" v-if="view">
      <button aria-label="地图设置" title="地图设置" @click="panel=layers"><AppIcon name="layers"/></button>
      <button class="tilt" aria-label="切换倾角" title="切换倾角" @click="cycleAngle">{{tilt}}°</button>
      <button aria-label="复位" title="复位" @click="reset()"><AppIcon name="compass"/></button>
      <button aria-label="定位" title="定位" @click="locate"><AppIcon name="loc"/></button>
    </div>
    <button v-if="!projectMap?.readOnly.value" class="add ui-button ui-secondary ui-glass" aria-label="添加标点" :disabled="!ready" @click="add">
      <AppIcon name="plus"/>标点
    </button>
    <button v-if="pins.length" class="saved bdg-liquid-glass-elevated" @click="panel=list">{{projectMap?'旧标点':'已标'}} {{pins.length}}</button>
    <button v-if="view" class="expand ui-glass" :aria-label="large?'收起地图':'放大地图'" @click="large=!large">
      <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" stroke-width="2" fill="none"><path :d="large?'M9 3V9H3M15 21V15H21':'M3 10V3H10M21 14V21H14'"/></svg>
    </button>
    <span v-if="view" class="zoom-readout">缩放 {{zoom}}×</span>
    <a v-if="satellite&&live&&(photoState==='online'||photoState==='loading')" href="https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9" target="_blank" rel="noopener" class="credit">© Esri · Maxar · Earthstar Geographics</a>
    <button class="message bdg-liquid-glass-elevated" v-if="status" role="status" @click="status=''">{{status}}</button>
    <Teleport to=".ui-screen">
    <IosBottomSheet v-if="panel" :half-ratio=".82" :label="panel" @close="close">
      <template #header><h2>{{panel}}</h2><GlassButton label="关闭" icon="close" @click="close"/></template>
      <div class="drawer" v-if="panel===layers">
        <b>地图图层</b>
        <div class="choices"><button :aria-pressed="satellite&&live" @click="texture(true,true)">在线高清</button><button :aria-pressed="satellite&&!live" @click="texture(true)">离线卫星</button><button :aria-pressed="!satellite" @click="texture(false)">分层设色</button></div>
        <small v-if="satellite&&live">{{photoState==='online'?'已加载在线影像，放大后自动更新':photoState==='loading'?'正在加载高清影像':'在线影像不可用，已显示离线卫星图'}}</small>
        <b>地图缩放 · {{zoom}}×</b>
        <input class="tilt-range" type="range" aria-label="地图缩放" min="0.8" max="30" step="0.1" :value="zoom" @input="view?.zoomTo(Number(($event.target as HTMLInputElement).value))">
        <b>地形夸张倍数</b>
        <div class="choices"><button v-for="v in [1,1.5,2,3]" :key="v" :aria-pressed="factor===v" @click="scale(v)">{{v}}×</button></div>
        <b>倾角 · {{tilt}}°</b>
        <input class="tilt-range" type="range" aria-label="倾角" min="0" max="87" step="1" :value="tilt" @input="angle(Number(($event.target as HTMLInputElement).value))">
        <div class="choices"><button v-for="v in [0,35,65,85]" :key="v" :aria-pressed="tilt===v" @click="angle(v);close()">{{v===0?'俯视':v+'°'}}</button></div>
        <b>等高线</b>
        <div class="choices"><button v-for="m in [0,20,50,100]" :key="m" :aria-pressed="interval===m" @click="contour(m)">{{m?m+' 米':'不显示'}}</button></div>
        <small>{{offline?'已缓存离线地图':'尚未确认离线缓存'}} · {{projectMap?'与项目地图共用标点':temporary?'标点仅本次保留':'标点保存到本机'}}</small>
        <section class="instructions"><h3>地形来源与使用说明</h3>鼠标左键单击选点，左键拖动平移，右键拖动旋转或调整倾角，滚轮缩放。平移后围绕新中心旋转。触屏单指旋转，双指缩放。右侧角度键可快速切换视角。默认围绕全线中心旋转，点「围绕此点」锁定当前选点，点指南针复位。点选路线或滑动曲线，再添加标点。Copernicus GLO-30 地表模型，约 30 米数据，10 米插值网格，离线卫星影像约 10 米（Contains modified Copernicus Sentinel data 2025），仅作预览。联网高清影像由 Esri World Imagery 提供，实际清晰度随地区而异，不写入离线包。曲线采用轨迹记录。<br>produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.</section>
      </div>
      <div class="drawer" v-else-if="panel===list">
        <button v-for="(p,i) in pins" :key="i" @click="select(p)">{{p.kind}} {{p.note}}</button>
      </div>
      <div class="drawer" v-else-if="panel===edit">
        <small>当前选点 · {{track[index].map(x=>x.toFixed(5)).join('，')}}</small>
        <div class="choices"><button v-for="k in icons" :key="k" :aria-pressed="kind===k" @click="kind=k">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path :d="signs[k]"/></svg>{{k}}</button></div>
        <textarea v-model="note" placeholder="沿途见闻（可选）"></textarea>
        <label><AppIcon name="camera"/>{{image?'更换照片':'添加照片'}}<input type="file" accept="image/*" @change="photo"></label>
        <img v-if="image" :src="image" alt="待保存照片">
        <small v-if="photoError||temporary">{{photoError||'浏览器限制本机存储，刷新后标点会消失。'}}</small>
        <button class="save" :disabled="busy" @click="save">{{temporary?'仅本次保留':'保存到此路线'}}</button>
      </div>
      <div class="drawer" v-else-if="active">
        <b>{{active.kind}}</b><img v-if="active.image" :src="active.image" alt="标点照片"><p v-if="active.note">{{active.note}}</p>
        <small v-if="temporary">仅本次保留</small>
      </div>
    </IosBottomSheet>
    </Teleport>
  </section>
</template>
<style scoped>
.relief{position:relative;isolation:isolate}
.stage{position:relative;height:clamp(300px,calc(100dvh - 530px),640px);overflow:hidden;background:var(--bg-subtle);border-radius:var(--radius-glass-card)}
.large{height:76dvh}.surface{position:absolute;inset:0}
.frame-actions{position:absolute;top:14px;left:12px;display:flex;gap:6px}.frame-actions button{border-radius:var(--radius-glass-pill);padding-inline:12px;min-width:44px;min-height:44px;font-size:13px;font-weight:600;color:var(--text-primary)}.frame-actions button[aria-pressed=true]{color:var(--lg-accent)}
.tools,.add,.expand,.message,.saved{position:absolute;border-radius:var(--radius-glass-pill);color:var(--text-primary)}
.tools{top:14px;right:12px;overflow:hidden}
.tools button,.expand,.add,.saved,.drawer button,.drawer label{min-height:var(--touch-target-min);display:flex;align-items:center;justify-content:center;gap:6px;font-size:14px;font-weight:600}
.tools button,.expand{width:44px}
.zoom-readout{left:10px;pointer-events:none;font-variant-numeric:tabular-nums}
.credit{right:10px}
.zoom-readout,.credit{position:absolute;bottom:0;padding:1px 5px;font-size:10px;line-height:12px;background:var(--glass-bg-elevated);color:var(--text-primary);text-decoration:none}
.tools .tilt{font-size:13px;font-variant-numeric:tabular-nums}
.tilt-range{width:100%;min-height:32px;accent-color:var(--lg-accent)}
.tools button+button{border-top:1px solid var(--border-subtle)}
.tools :deep(svg),.add :deep(svg),.drawer :deep(.ui-icon){width:19px;height:19px}
.add,.saved,.expand{bottom:19px}
.add,.saved{padding:0 14px;left:12px}
.saved{left:108px}.expand{right:12px}
.message{left:12px;top:68px;max-width:calc(100% - 86px);padding:12px;font-size:13px}
.flag,.dot{position:absolute;transform:translate(-50%,-50%);background:var(--trail-bright);color:var(--trail-ink);border:2px solid var(--trail-ink);border-radius:var(--radius-glass-pill);font-size:12px;padding:3px;pointer-events:none}
.pin{display:flex;pointer-events:auto;background:var(--bg-surface);color:var(--accent);box-shadow:var(--shadow-popover);transform:translate(-50%,-100%)}
.dot{border-color:white;background:var(--status-negative-text);width:16px;height:16px;box-shadow:0 0 0 5px var(--glass-specular-edge)}.gps{background:var(--trail-forest)}
.drawer{display:grid;gap:14px;overflow-wrap:anywhere}
.drawer small,.instructions{font-size:13px;color:var(--text-secondary);line-height:1.65}
summary{cursor:pointer}
.choices{display:flex;flex-wrap:wrap;gap:6px}
.drawer button,.drawer label{flex:auto;padding:0 12px;background:var(--bg-subtle);border-radius:var(--radius-glass-pill)}
.drawer label{position:relative;cursor:pointer}.drawer label input{position:absolute;opacity:0;width:100%;inset:0}
.drawer button[aria-pressed=true],.drawer .save{background:var(--trail-bright);color:var(--trail-ink)}
textarea,img{width:100%;min-width:0;border-radius:var(--radius-lg)}textarea{padding:12px;font:inherit;border:1px solid var(--border-default);background:var(--bg-surface);color:inherit}
p{white-space:pre-wrap}
</style>
