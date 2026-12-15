<script setup lang="ts">
import {computed,ref,watch,nextTick,onBeforeUnmount} from 'vue'
import type {MediaDraft} from '../ui/media.ts'
import {mediaRoles} from '../ui/media.ts'
import {clampIndex} from '../ui/navigation.ts'
import {computeRubberBandScale} from '../ui/pinchZoom.ts'
import PhotoImage from './PhotoImage.vue'
import PhotoThumbnails from './PhotoThumbnails.vue'
import GlassButton from './GlassButton.vue'
import ConfirmDialog from './ConfirmDialog.vue'
import AppIcon from './AppIcon.vue'

const MIN_ZOOM=1,MAX_ZOOM=4,DBL_ZOOM=2.5
const props=withDefaults(defineProps<{open:boolean;photos:readonly MediaDraft[];index?:number;editable?:boolean;equipment?:boolean;record?:boolean;coverKey?:string;actionError?:string;busy?:boolean}>(),{index:0,editable:false,equipment:false,record:false,busy:false})
const emit=defineEmits<{close:[];'update:index':[number];remove:[string];main:[string]}>()
const anchor=ref<HTMLElement>(),root=ref<HTMLElement>(),stage=ref<HTMLElement>()
const target=computed(()=>anchor.value?.closest<HTMLElement>('.map-shell,.ui-screen')??null)
const menu=ref(false),confirming=ref(false),toast=ref(''),removingKey=ref('')
const currentIndex=computed(()=>clampIndex(props.index,props.photos.length))
const current=computed(()=>props.photos[currentIndex.value])
const slots=computed(()=>[-1,0,1].map(offset=>({offset,index:currentIndex.value+offset,photo:props.photos[currentIndex.value+offset]})))
const caption=computed(()=>[props.equipment&&current.value?.role?mediaRoles[current.value.role]:'',current.value?.caption].filter(Boolean).join(' · '))
const offset=ref(0),settling=ref(false),dragging=ref(false),pinching=ref(false)
const zoomScale=ref(1),panX=ref(0),panY=ref(0)
const isZoomed=computed(()=>zoomScale.value>1.01)

const activePointers=new Map<number,{x:number;y:number}>()
let gesture:{id:number;x:number;y:number;time:number;width:number;height:number;panX:number;panY:number;panning:boolean}|null=null
let pinchState:{dist:number;midX:number;midY:number;scale:number;panX:number;panY:number;cx:number;cy:number;width:number;height:number}|null=null
let step=0,settleTimer:ReturnType<typeof setTimeout>|undefined,toastTimer:ReturnType<typeof setTimeout>|undefined
let previousFocus:HTMLElement|null=null
let lastTapTime=0,lastTapX=0,lastTapY=0

function clamp(v:number,lo:number,hi:number){return Math.max(lo,Math.min(hi,v))}
function clampPanFor(s:number,x:number,y:number,w:number,h:number){
  if(s<=1.005)return {x:0,y:0}
  const maxX=w*(s-1)/2,maxY=h*(s-1)/2
  return {x:clamp(x,-maxX,maxX),y:clamp(y,-maxY,maxY)}
}
function clearToast(){clearTimeout(toastTimer);toastTimer=undefined;toast.value=''}
function resetZoom(){zoomScale.value=1;panX.value=0;panY.value=0;pinching.value=false;pinchState=null}
function resetMotion(){clearTimeout(settleTimer);settleTimer=undefined;activePointers.clear();gesture=null;pinchState=null;step=0;offset.value=0;settling.value=false;dragging.value=false;pinching.value=false}
function resetControls(){resetMotion();resetZoom();clearToast();menu.value=false;confirming.value=false}
function close(){if(!props.busy){resetControls();emit('close')}}
function focusViewer(){void nextTick(()=>{if(props.open)root.value?.focus({preventScroll:true})})}
function hideMenu(){menu.value=false;focusViewer()}
function cancelRemove(){confirming.value=false;focusViewer()}
watch(()=>props.open,async open=>{
  if(open){
    previousFocus=document.activeElement instanceof HTMLElement?document.activeElement:null
    resetControls();await nextTick()
    if(!props.open)return
    root.value?.focus({preventScroll:true})
  }else{
    resetControls();const node=previousFocus;previousFocus=null
    await nextTick();if(!props.open&&node?.isConnected)node.focus({preventScroll:true})
  }
},{immediate:true})
watch(()=>[props.open,props.photos.length,props.busy] as const,([open,count,busy])=>{
  if(open&&!count&&!busy)close()
  else if(count&&props.index!==currentIndex.value)emit('update:index',currentIndex.value)
},{immediate:true})
watch([currentIndex,()=>current.value?.key],resetControls)
onBeforeUnmount(()=>{resetMotion();clearToast()})
function move(i:number){
  if(props.busy||!props.photos.length)return
  resetControls();emit('update:index',clampIndex(i,props.photos.length))
}
function keydown(e:KeyboardEvent){
  if(confirming.value)return
  if(e.key==='Escape'){e.preventDefault();if(menu.value)hideMenu();else close();return}
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();move(currentIndex.value+(e.key==='ArrowLeft'?-1:1));return}
  if(e.key!=='Tab')return
  const buttons=Array.from(root.value?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')??[])
  const first=buttons[0],last=buttons[buttons.length-1],active=document.activeElement as HTMLButtonElement
  if(!first){e.preventDefault();root.value?.focus();return}
  if(e.shiftKey&&(active===first||!buttons.includes(active))){e.preventDefault();last.focus()}
  else if(!e.shiftKey&&(active===last||!buttons.includes(active))){e.preventDefault();first.focus()}
}
function startPinch(node:HTMLElement){
  const pts=[...activePointers.values()]
  if(pts.length<2)return
  const [a,b]=pts
  const dist=Math.hypot(a.x-b.x,a.y-b.y)
  if(dist<8)return
  const rect=node.getBoundingClientRect()
  gesture=null
  dragging.value=false
  offset.value=0
  pinching.value=true
  pinchState={
    dist,
    midX:(a.x+b.x)/2,
    midY:(a.y+b.y)/2,
    scale:zoomScale.value,
    panX:panX.value,
    panY:panY.value,
    cx:rect.left+rect.width/2,
    cy:rect.top+rect.height/2,
    width:rect.width,
    height:rect.height
  }
}
function pointerDown(e:PointerEvent){
  if(e.pointerType==='mouse'&&e.button!==0)return
  if(settling.value||props.busy||confirming.value)return
  const node=e.currentTarget as HTMLElement
  if(!node.clientWidth)return
  activePointers.set(e.pointerId,{x:e.clientX,y:e.clientY})
  try{node.setPointerCapture(e.pointerId)}catch{}
  menu.value=false;clearToast();root.value?.focus({preventScroll:true})

  if(activePointers.size===2){
    startPinch(node)
    return
  }
  if(activePointers.size===1){
    gesture={id:e.pointerId,x:e.clientX,y:e.clientY,time:e.timeStamp,width:node.clientWidth,height:node.clientHeight,panX:panX.value,panY:panY.value,panning:zoomScale.value>1.01}
    dragging.value=true
  }
}
function pointerMove(e:PointerEvent){
  if(!activePointers.has(e.pointerId))return
  activePointers.set(e.pointerId,{x:e.clientX,y:e.clientY})

  if(pinching.value&&pinchState&&activePointers.size>=2){
    const pts=[...activePointers.values()]
    const [a,b]=pts
    const curDist=Math.hypot(a.x-b.x,a.y-b.y)
    const curMidX=(a.x+b.x)/2,curMidY=(a.y+b.y)/2
    const rawScale=pinchState.scale*(curDist/pinchState.dist)
    const nextScale=computeRubberBandScale(rawScale,MIN_ZOOM,MAX_ZOOM)
    const ratio=nextScale/pinchState.scale
    zoomScale.value=nextScale
    panX.value=pinchState.panX*ratio+(curMidX-pinchState.midX)+(pinchState.midX-pinchState.cx)*(1-ratio)
    panY.value=pinchState.panY*ratio+(curMidY-pinchState.midY)+(pinchState.midY-pinchState.cy)*(1-ratio)
    return
  }

  if(!gesture||gesture.id!==e.pointerId)return
  const dx=e.clientX-gesture.x,dy=e.clientY-gesture.y
  if(gesture.panning){
    const clamped=clampPanFor(zoomScale.value,gesture.panX+dx,gesture.panY+dy,gesture.width,gesture.height)
    panX.value=clamped.x
    panY.value=clamped.y
    return
  }
  const edge=dx>0&&currentIndex.value===0||dx<0&&currentIndex.value===props.photos.length-1
  const travel=edge?dx*.26:dx
  offset.value=Math.max(-gesture.width,Math.min(gesture.width,travel))
}
function finishMotion(){
  if(!settling.value)return
  const next=clampIndex(currentIndex.value+step,props.photos.length)
  const changed=step!==0&&next!==currentIndex.value
  resetMotion()
  if(changed){resetZoom();emit('update:index',next)}
}
function settle(next:number,width:number){
  gesture=null;dragging.value=false;step=next
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches||next===0&&offset.value===0){
    settling.value=true;finishMotion();return
  }
  settling.value=true;offset.value=-next*width
  settleTimer=setTimeout(finishMotion,260)
}
function settlePinchBounds(node:HTMLElement){
  const w=node.clientWidth||1,h=node.clientHeight||1
  pinching.value=false
  pinchState=null
  if(zoomScale.value<1.04){
    zoomScale.value=1;panX.value=0;panY.value=0
    return
  }
  // Native iOS behavior: stay at the exact scale where fingers stopped (clamped to [1, MAX_ZOOM])
  const clampedScale=clamp(zoomScale.value,MIN_ZOOM,MAX_ZOOM)
  zoomScale.value=clampedScale
  const clamped=clampPanFor(clampedScale,panX.value,panY.value,w,h)
  panX.value=clamped.x
  panY.value=clamped.y
}
function pointerUp(e:PointerEvent){
  const node=e.currentTarget as HTMLElement
  activePointers.delete(e.pointerId)

  if(pinching.value){
    if(activePointers.size<2){
      settlePinchBounds(node)
      // If one finger remains while zoomed in, hand off smoothly to 1-finger pan
      if(activePointers.size===1&&zoomScale.value>1.01){
        const [[remId,remPt]]=[...activePointers.entries()]
        gesture={id:remId,x:remPt.x,y:remPt.y,time:e.timeStamp,width:node.clientWidth,height:node.clientHeight,panX:panX.value,panY:panY.value,panning:true}
        dragging.value=true
      }
    }
    return
  }

  const from=gesture
  if(!from||from.id!==e.pointerId)return
  const dx=e.clientX-from.x,dy=e.clientY-from.y
  const moved=Math.hypot(dx,dy)

  // Touch double-tap zoom (since touch-action:none suppresses native dblclick on iOS Safari)
  if(e.pointerType==='touch'&&moved<12&&e.timeStamp-from.time<280){
    const now=e.timeStamp
    if(now-lastTapTime<320&&Math.hypot(e.clientX-lastTapX,e.clientY-lastTapY)<36){
      lastTapTime=0
      gesture=null;dragging.value=false;offset.value=0
      zoomAtPoint(e.clientX,e.clientY)
      return
    }
    lastTapTime=now;lastTapX=e.clientX;lastTapY=e.clientY
  }

  if(from.panning){gesture=null;dragging.value=false;return}
  const fast=Math.abs(dx)>=16&&Math.abs(dx)/Math.max(1,e.timeStamp-from.time)>=.55
  const threshold=Math.min(80,from.width*.23)
  const direction=Math.abs(dx)>Math.abs(dy)*1.2&&(Math.abs(dx)>=threshold||fast)?(dx<0?1:-1):0
  const allowed=direction!==0&&currentIndex.value+direction>=0&&currentIndex.value+direction<props.photos.length
  settle(allowed?direction:0,from.width)
}
function pointerCancel(e:PointerEvent){
  const node=e.currentTarget as HTMLElement
  activePointers.delete(e.pointerId)
  if(pinching.value){
    if(activePointers.size<2)settlePinchBounds(node)
    return
  }
  if(gesture?.id===e.pointerId){
    if(gesture.panning){gesture=null;dragging.value=false}
    else settle(0,gesture.width)
  }
}
function onWheel(e:WheelEvent){
  if(!e.ctrlKey&&!isZoomed.value)return
  if(!e.ctrlKey)return
  e.preventDefault()
  const node=stage.value
  if(!node)return
  const rect=node.getBoundingClientRect()
  const cx=rect.left+rect.width/2,cy=rect.top+rect.height/2
  const prev=zoomScale.value
  const next=clamp(prev*Math.exp(-e.deltaY*0.008),MIN_ZOOM,MAX_ZOOM)
  if(next<=1.01){
    zoomScale.value=1;panX.value=0;panY.value=0
    return
  }
  const ratio=next/prev
  const rawX=panX.value*ratio+(e.clientX-cx)*(1-ratio)
  const rawY=panY.value*ratio+(e.clientY-cy)*(1-ratio)
  const clamped=clampPanFor(next,rawX,rawY,rect.width,rect.height)
  zoomScale.value=next;panX.value=clamped.x;panY.value=clamped.y
}
function zoomAtPoint(clientX?:number,clientY?:number){
  if(zoomScale.value>1.04){
    zoomScale.value=1;panX.value=0;panY.value=0
    return
  }
  const node=stage.value
  if(node&&clientX!==undefined&&clientY!==undefined){
    const rect=node.getBoundingClientRect()
    const cx=rect.left+rect.width/2,cy=rect.top+rect.height/2
    const targetPanX=(cx-clientX)*(DBL_ZOOM-1)
    const targetPanY=(cy-clientY)*(DBL_ZOOM-1)
    const clamped=clampPanFor(DBL_ZOOM,targetPanX,targetPanY,rect.width,rect.height)
    zoomScale.value=DBL_ZOOM;panX.value=clamped.x;panY.value=clamped.y
  }else{
    zoomScale.value=DBL_ZOOM;panX.value=0;panY.value=0
  }
}
function onDblClick(e:MouseEvent){zoomAtPoint(e.clientX,e.clientY)}
function transitionEnd(e:TransitionEvent){if(e.target===e.currentTarget&&e.propertyName==='transform')finishMotion()}
function showInfo(){
  const photo=current.value
  if(!photo)return
  const meta=photo.metadata
  clearToast();hideMenu()
  toast.value=[photo.filename||'照片',meta?.time,meta?.width&&meta?.height?`${meta.width} × ${meta.height}`:'',meta?.lat!==undefined&&meta?.lon!==undefined?`WGS-84 ${meta.lat}, ${meta.lon}`:''].filter(Boolean).join(' · ')
  toastTimer=setTimeout(clearToast,5000)
}
function toggleZoom(){zoomAtPoint();hideMenu()}
function remove(){
  const targetKey=current.value?.key
  confirming.value=false;menu.value=false
  if(!targetKey||!props.editable||props.busy)return
  removingKey.value=targetKey
  setTimeout(()=>{
    if(removingKey.value===targetKey)removingKey.value=''
    emit('remove',targetKey)
    focusViewer()
  },160)
}
</script>
<template>
  <span ref="anchor" hidden></span>
  <Teleport v-if="open&&target" :to="target">
    <div ref="root" class="dh-viewer" role="dialog" aria-modal="true" aria-label="照片查看器" tabindex="-1" @keydown="keydown" @click.self="close">
      <section class="dh-viewcard" :inert="confirming">
        <header class="photo-viewtop">
          <GlassButton label="关闭照片查看器" icon="close" :disabled="busy" @click="close" />
          <GlassButton v-if="current" label="照片操作" icon="ellipsis" :pressed="menu" :disabled="busy||settling||dragging||pinching" @click="menu=!menu" />
        </header>
        <div ref="stage" class="photo-stage" @dblclick="onDblClick" @wheel="onWheel" @pointerdown="pointerDown" @pointermove="pointerMove" @pointerup="pointerUp" @pointercancel="pointerCancel" @lostpointercapture="pointerCancel">
          <button v-if="photos.length>1&&currentIndex>0&&!isZoomed" type="button" class="photo-nav is-prev" aria-label="上一张" :disabled="busy||settling" @pointerdown.stop @click.stop="move(currentIndex-1)"><AppIcon name="back" /></button>
          <button v-if="photos.length>1&&currentIndex<photos.length-1&&!isZoomed" type="button" class="photo-nav is-next" aria-label="下一张" :disabled="busy||settling" @pointerdown.stop @click.stop="move(currentIndex+1)"><AppIcon name="back" /></button>
          <div class="photo-track" :class="{'is-settling':settling}" :style="{transform:offset===0?'translate3d(-100%, 0, 0)':`translate3d(calc(-100% + ${offset}px), 0, 0)`}" @transitionend="transitionEnd">
            <div v-for="slot in slots" :key="slot.photo?'photo:'+slot.photo.key:'empty:'+slot.offset" class="photo-slide" :class="{'is-zoomed':(isZoomed||pinching)&&slot.offset===0,'is-panning':(pinching||(isZoomed&&dragging))&&slot.offset===0,'is-removing':!!slot.photo&&removingKey===slot.photo.key}" :style="slot.offset===0&&(zoomScale!==1||panX!==0||panY!==0)?{'--zoom-scale':String(zoomScale),'--pan-x':panX+'px','--pan-y':panY+'px'}:undefined" :aria-hidden="slot.offset!==0">
              <PhotoImage v-if="slot.photo" :variant="slot.offset === 0 ? 'full' : 'thumb'" :photo="slot.photo" :alt="slot.photo.caption||slot.photo.filename||'照片 '+(slot.index+1)" fit="contain" />
            </div>
          </div>
        </div>
        <div class="photo-viewbottom">
          <p v-if="record&&actionError" class="photo-viewcaption ui-error" role="alert">{{actionError}}</p>
          <p v-if="caption" class="photo-viewcaption">{{caption}}</p>
          <PhotoThumbnails v-if="photos.length>1" :photos="photos" :index="currentIndex"
            :disabled="busy||settling||dragging||pinching" @select="move" />
        </div>
        <div v-if="menu&&current" class="photo-viewmenu popover">
          <button type="button" @click="showInfo">照片信息</button>
          <button type="button" @click="toggleZoom">{{isZoomed?'还原':'放大'}}</button>
          <button v-if="record&&editable&&current.key!==coverKey" type="button" @click="emit('main',current.key);hideMenu()">设为分组封面</button>
          <button v-if="editable&&equipment&&current.role!=='main'" type="button" @click="emit('main',current.key);hideMenu()">设为主图</button>
          <button v-if="editable" type="button" class="ui-danger" @click="confirming=true;menu=false">删除照片</button>
        </div>
        <p v-if="toast" class="toast photo-info-toast" role="status">{{toast}}</p>
      </section>
      <ConfirmDialog v-if="confirming" title="删除照片" :message="record?'移除此照片与本次出行的关联。':'移除当前照片？'" :busy="busy" @cancel="cancelRemove" @confirm="remove" />
    </div>
  </Teleport>
</template>
