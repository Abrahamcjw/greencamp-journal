<script setup lang="ts">
import type { LibraryKind, LibraryScope } from '../equipment/library.ts'
import { markerPage, refreshMapSource, type PreviewTab } from '../map/preview.ts'
import type { UsageSource, usageScope } from '../equipment/detail.ts'
import type { SpeciesMapScope } from '../../shared/catches.ts'
type BrowseMap = SpeciesMapScope | (UsageSource & ReturnType<typeof usageScope>)
import {basemap,onlineImagery,type RoutePoint} from '../map/routeMap.ts'
import {computed,nextTick,onActivated,onMounted,onBeforeUnmount,onDeactivated,ref,watch} from 'vue'
import MemoryTimeline from '../components/memories/MemoryTimeline.vue'
import PhotoViewer from '../components/PhotoViewer.vue'
import { memoryPhotos } from '../ui/memoryFeed.ts'
import {distanceKm,validCoordinate,type Coordinate,type NearbyPlace,type NearbyAmenity,type PlaceResult} from '../../shared/coordinates.ts'
import {filterMarkers,matchingMarkers,type MapFilters,members,markerKinds,type MapData,type Marker,type MarkerDraft,type MarkerKind,type MarkerWrite} from '../map/types.ts'
import {createMapWriter,mapReads,mapWrites,uploadPhotos} from '../map/api.ts'
import {ApiError} from '../api/client.ts'
import {mediaError,preparePhoto,type MediaDraft} from '../ui/media.ts'
import {inspectOriginal} from '../map/exif.ts'
import AppIcon from '../components/AppIcon.vue'
import SourceHeader from '../components/SourceHeader.vue'
import GlassButton from '../components/GlassButton.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import MapCanvas from '../components/map/MapCanvas.vue'
import AssociateOverlay from '../components/map/AssociateOverlay.vue'
import {toggleLocation} from '../ui/memoryLocation.ts'
import MapSearch from '../components/map/MapSearch.vue'
import GroupListOverlay from '../components/map/GroupListOverlay.vue'
import GroupPickerOverlay from '../components/map/GroupPickerOverlay.vue'
import PhotoImportSheet from '../components/map/PhotoImportSheet.vue'
import MarkerEditor from '../components/map/MarkerEditor.vue'
import TripDetail from '../components/map/TripDetail.vue'
import PlaceDetailSheet from '../components/map/PlaceDetailSheet.vue'
import NearbyDetailSheet from '../components/map/NearbyDetailSheet.vue'
const emit=defineEmits<{logout:[];expired:[];equipment:[];toggleAppearance:[];menu:[];consumedTarget:[];openTrails:[LibraryScope & {trailId?:string}];openMemories:[{id:string;name:string}];openLibrary:[LibraryScope & {kind:LibraryKind}];navBack:[];chromeHidden:[boolean];trayState:[{open:boolean;satellite:boolean;locating:boolean}]}>()
const props=defineProps<{routePoint?:RoutePoint;keyboardOpen?:boolean;fromTrail?:boolean;atlas?:BrowseMap;publicRead?:boolean;appearanceMode?:'system'|'light'|'dark';openTarget?:{markerId:string;groupId:string;page:number}|null;backLabel?:string}>()
type Mode='browse'|'groups'|'search'|'place'|'editor'|'group-picker'|'photo'|'pick'|'detail'|'associate'
type Camera=ReturnType<InstanceType<typeof MapCanvas>['getCamera']>
type PointRef={id:string;groupId:string}
type DetailDetent='peek'|'half'|'full'
type EditSnapshot={linking?:boolean;selectedId:string;groupId:string;page:number;detent:DetailDetent;camera:Camera;viewportHeight:number;viewportWidth:number}
const data=ref<MapData>({groups:[],markers:[],group_location_links:[]})
const mode=ref<Mode>('browse'),activeGroupFilter=ref('all'),kind=ref<MarkerKind|'all'>('all'),visitFilter=ref<'all'|'unvisited'|'visited'>('all')
const selectedId=ref(''),selectedGroup=ref(''),page=ref(0),refresh=ref(0),detailDetent=ref<DetailDetent>('half')
const detailScope=ref<'single'|'group'>('single')
function openPreview(kind:PreviewTab['kind'],scope:LibraryScope,trailId?:string){
  if(kind==='memory')emit('openMemories',{id:scope.markerId,name:scope.name})
  else if(kind==='trail')emit('openTrails',{...scope,trailId})
  else emit('openLibrary',{...scope,kind})
}
const refreshed=ref<ReturnType<typeof usageScope>>()
const association=computed(()=>refreshed.value??props.atlas)
const atlasIds=computed(()=>{
  if(!props.atlas||!association.value)return null
  const fixed=props.atlas.markerId
  return new Set(association.value.ids.filter(id=>!fixed||id===fixed))
})
const detailMembers=computed(()=>members(data.value,selectedGroup.value).filter(m=>!atlasIds.value||atlasIds.value.has(m.id)))
const selected=computed(()=>detailMembers.value.find(m=>m.id===selectedId.value))
const deletingGroup=ref<MapData['groups'][number]>()
const filters=computed<MapFilters>(()=>({group:activeGroupFilter.value,kind:kind.value,visit:visitFilter.value}))
const visible=computed(()=>{
  const markers=matchingMarkers(data.value,filters.value)
  const ids=atlasIds.value
  return ids ? markers.filter(m=>ids.has(m.id)) : markers
})
const linkIds=ref<string[]>([]),linkKind=ref<MarkerKind|'all'>('all'),linkSearch=ref(false)
const linkedIds=computed(()=>data.value.group_location_links.filter(l=>l.group_id===selectedGroup.value).map(l=>l.marker_id))
const linkChanged=computed(()=>linkedIds.value.length!==linkIds.value.length||linkedIds.value.some(id=>!linkIds.value.includes(id)))
const linkChoices=computed(()=>data.value.markers.filter(m=>m.group_id!==selectedGroup.value&&linkIds.value.includes(m.id)))
const ownedLinks=computed(()=>detailMembers.value.filter(m=>m.group_id===selectedGroup.value&&m.id!==selectedId.value))
const checkedLinks=computed(()=>[...linkIds.value,...ownedLinks.value.map(m=>m.id)])
const linkData=computed(()=>({...data.value,markers:filterMarkers(data.value,'all',linkKind.value).filter(m=>m.group_id!==selectedGroup.value&&m.id!==selectedId.value)}))
const canvasMarkers=computed(()=>{
  if(mode.value==='associate'&&selected.value)return [selected.value,...ownedLinks.value.filter(m=>linkKind.value==='all'||m.kind===linkKind.value),...linkData.value.markers]
  if(!selectedGroup.value)return visible.value
  const byId=new Map(visible.value.map(m=>[m.id,m]))
  for(const m of detailMembers.value)byId.set(m.id,m)
  return [...byId.values()]
})
const relatedIds=computed(()=>detailMembers.value.map(m=>m.id))
const scopeName=computed(()=>activeGroupFilter.value==='all'?'全部分组':data.value.groups.find(g=>g.id===activeGroupFilter.value)?.name??'全部分组')
const draft=ref<MarkerDraft|null>(null),addingGroup=ref(''),addingKind=ref<MarkerKind>('pin')
const lastCreatedPoint=ref<PointRef|null>(null)
const photoQueue=ref<MediaDraft[]>([]),photoBusy=ref(false),photoError=ref('')
type DeviceLocation=Coordinate&{accuracy:number;capturedAt:number}
let captureLocation:Promise<DeviceLocation|null>|null=null
let draftOrigin:'browse'|'photo'|'search'='browse'
let editSnapshot:EditSnapshot|null=null
let restoringDetail=false
let restoredView:{groupId:string;detent:DetailDetent;height:number;width:number;camera:NonNullable<Camera>;waitingForKeyboard:boolean}|null=null
const searchOpen=ref(false),searchPlaces=ref<PlaceResult[]>([]),searchPreviewMarkers=ref<Marker[]>([]),activeSearchPlaceId=ref(''),searchSheetHeight=ref(0)
const activePlace=ref<PlaceResult|null>(null)
const photoPlace=ref<string>(), placePhotos=ref<MediaDraft[]>([]), placeIndex=ref(0)
const nearbyPlaces=ref<NearbyPlace[]>([]),activeNearbyId=ref(''),activeNearby=ref<NearbyAmenity|null>(null)
const busy=ref(false),loading=ref(false),error=ref(''),mapStatus=ref(''),menu=ref<'layers'|'add'|null>(null)
const trayOpen=ref(false)
let restoreTrayAfterPhoto=false
function setTray(open:boolean){
  const next=open&&!props.atlas&&mode.value==='browse'&&!addingGroup.value
  if(trayOpen.value===next)return
  trayOpen.value=next
}
function toggleTray(){setTray(!trayOpen.value)}
function runTrayAction(action:'mark'|'photo'|'layers'|'locate'){
  if(props.atlas)return
  if(action==='mark'){restoreTrayAfterPhoto=false;setTray(false);void locate(true);return}
  if(action==='photo'){restoreTrayAfterPhoto=trayOpen.value;setTray(false);openPhoto();return}
  if(action==='layers'){onlineImagery.value=true;basemap.value=basemap.value==='satellite'?'street':'satellite';return}
  if(action==='locate'){void locate(false)}
}
const location=ref<Coordinate|null>(null),canvas=ref<InstanceType<typeof MapCanvas>>()
const deleting=ref<Marker>(),detailViewerOpen=ref(false)
const shell=ref<HTMLElement>(),detailHost=ref<HTMLElement>(),editorHost=ref<HTMLElement>()
const browseCamera=ref<Camera>(null)
const toast=ref(''),locating=ref(false)
let viewportFrame=0,fitDuration=0,fitDeferred=false,alive=true,detailObserver:ResizeObserver|undefined,observedSheet:Element|null=null,lastObservedSheetHeight=0
const detailPointers=new Set<number>()
let sheetDragging=false,sheetFitUntil=0
let sheetBaseZoom:number|null=null
let skipNextDetailWatchFit=false
let locationSequence=0
const write=mapWrites()
let readSequence=0
let sourceRead:AbortController|undefined
async function reloadMap(){
  const seq=++readSequence
  sourceRead?.abort()
  const request = sourceRead = new AbortController()
  try{
    const [result,scope]=await Promise.all([
      mapReads.map(),
      props.atlas && initialFitted ? refreshMapSource(props.atlas,request.signal) : undefined
    ])
    if(seq!==readSequence||!alive)return
    if(scope)refreshed.value=scope
    data.value=result
    if(activeGroupFilter.value!=='all'&&!result.groups.some(g=>g.id===activeGroupFilter.value))activeGroupFilter.value='all'
    if(selectedId.value&&!selected.value){
      const moved=visible.value.find(m=>m.id===selectedId.value)
      if(moved)selectedGroup.value=moved.group_id
      else if(props.atlas&&!props.atlas.markerId)closeDetail()
      else selectedId.value=''
    }
    if(selected.value)page.value=markerPage(selected.value.kind,page.value)
  }catch(e){
    if(request.signal.aborted)return
    if(e instanceof ApiError&&e.status===401)emit('expired')
    throw e
  }
}
function pickInitialCluster(list:Marker[]){
  if(list.length<=1)return list
  let best:Marker[]=[list[0]]
  for(const m of list){
    const near=list.filter(o=>distanceKm(m,o)<=25)
    if(near.length>best.length)best=near
  }
  return best
}
let initialFitted=false
let routeDraft=props.routePoint
function tryOpenTarget(){
  const t=props.openTarget
  if(!t||!data.value.markers.length)return
  const m=data.value.markers.find(item=>item.id===t.markerId)
  emit('consumedTarget')
  if(!m)return
  const linked=t.groupId&&members(data.value,t.groupId).some(item=>item.id===m.id)
  select(m,false,linked?t.groupId:m.group_id)
  page.value=markerPage(m.kind,t.page)
}
watch(()=>props.openTarget,t=>{if(t)tryOpenTarget()})
async function reload(){
  if(loading.value)return
  loading.value=true;error.value=''
  try{
    await reloadMap();refresh.value++
    if(routeDraft&&!props.publicRead&&!initialFitted){
      initialFitted=true
      const [lon,lat]=routeDraft.point
      begin({lon,lat})
    }else if(props.atlas){
      if(props.atlas.markerId&&!selected.value){
        const marker=visible.value.find(item=>item.id===props.atlas?.markerId)
        if(marker)selectSourceMarker(marker)
        else mode.value='detail'
      }else if(!initialFitted)void nextTick(fit)
      initialFitted=true
    }else if(props.openTarget){
      initialFitted=true
      tryOpenTarget()
    }else if(!initialFitted&&mode.value==='browse'&&visible.value.length){
      initialFitted=true
      const cluster=pickInitialCluster(visible.value)
      void nextTick(()=>canvas.value?.fitBoundsWithSheet(cluster,0,0,cluster.length===1?PIN_FOCUS_ZOOM:undefined))
    }
  }catch(e){error.value=mediaError(e)}finally{loading.value=false}
}
defineExpose({allGroups,reload,loading,openSearch,setTray,toggleTray,runTrayAction})
let away=false
let savedView:{id:string;camera:Camera}|undefined
onDeactivated(()=>{
  setTray(false)
  away=true
  if(mode.value==='detail'){
    resetFitQueue()
    savedView={id:selectedId.value,camera:canvas.value?.getCamera()??null}
    canvas.value?.cancelPendingFit()
  }
})
onActivated(()=>{
  emit('chromeHidden',mode.value!=='browse'||!!addingGroup.value||!!props.atlas)
  if(!away)return
  away=false
  const view=savedView
  savedView=undefined
  if(view?.camera&&mode.value==='detail'&&view.id===selectedId.value&&!props.openTarget){
    const height=shell.value?.clientHeight??0,width=shell.value?.clientWidth??0
    restoredView={groupId:selectedGroup.value,detent:detailDetent.value,height,width,camera:view.camera,waitingForKeyboard:false}
    canvas.value?.restoreCamera(view.camera,0)
  }
  void reload()
})
watch(()=>mode.value!=='browse'||!!addingGroup.value||!!props.atlas,hidden=>{if(hidden)setTray(false);emit('chromeHidden',hidden)},{immediate:true})
watch(()=>({open:trayOpen.value,satellite:basemap.value==='satellite',locating:locating.value}),state=>emit('trayState',state),{immediate:true})
function rememberCamera(){if(!browseCamera.value)browseCamera.value=canvas.value?.getCamera()??null}
function onCameraReady(){if(['detail','editor','group-picker','pick'].includes(mode.value))rememberCamera()}
function onCameraSettled(){if(fitDeferred)scheduleDetailFit()}
function sheetHeight(){
  if(mode.value==='detail')return detailHost.value?.querySelector<HTMLElement>('.map-detail')?.getBoundingClientRect().height??0
  if(mode.value==='editor')return editorHost.value?.getBoundingClientRect().height??0
  return 0
}
const PIN_FOCUS_ZOOM=15.8
function focus(m:Coordinate){restoredView=null;canvas.value?.fitBoundsWithSheet([m],sheetHeight())}
function focusPin(m:Coordinate){restoredView=null;canvas.value?.fitBoundsWithSheet([m],sheetHeight(),650,PIN_FOCUS_ZOOM)}
function fit(){canvas.value?.fitBoundsWithSheet(visible.value,0)}
function fitDetailViewport(height:number,duration:number){
  if(height<=0||!selected.value)return
  if(nearbyPlaces.value.length){
    const active=activeNearbyId.value?nearbyPlaces.value.find(n=>n.id===activeNearbyId.value):undefined
    const pts:Coordinate[]=active?[selected.value,active]:[selected.value,...nearbyPlaces.value.slice(0,8)]
    canvas.value?.fitBoundsWithSheet(pts,height,duration)
    return
  }
  if(detailScope.value==='group'&&detailMembers.value.length>1){
    canvas.value?.fitBoundsWithSheet(detailMembers.value,height,duration)
    return
  }
  const shellH=shell.value?.clientHeight??0
  const halfH=shellH*.62
  const collapseT=shellH>0?Math.max(0,Math.min(1,(halfH-height)/Math.max(1,halfH-88))):0
  const targetZoom=PIN_FOCUS_ZOOM+collapseT*1.2
  canvas.value?.fitBoundsWithSheet([selected.value],height,duration,targetZoom,true)
}
function scheduleDetailFit(duration=0){
  if(away||props.keyboardOpen||mode.value!=='detail'||detailViewerOpen.value||restoringDetail||sheetDragging||performance.now()<sheetFitUntil)return
  if(restoredView){
    const height=shell.value?.clientHeight??0,width=shell.value?.clientWidth??0
    if(restoredView.groupId===selectedGroup.value&&restoredView.detent===detailDetent.value&&restoredView.width===width){
      if(restoredView.waitingForKeyboard){
        if(height<restoredView.height-2)return
        restoredView.waitingForKeyboard=false;restoredView.height=height
        canvas.value?.restoreCamera(restoredView.camera,300);return
      }
      if(restoredView.height===height)return
    }
    restoredView=null
  }
  fitDuration=Math.max(fitDuration,duration)
  if(viewportFrame)return
  viewportFrame=requestAnimationFrame(()=>{
    viewportFrame=0
    if(props.keyboardOpen||mode.value!=='detail'||detailViewerOpen.value||restoringDetail||sheetDragging||performance.now()<sheetFitUntil){fitDuration=0;fitDeferred=false;return}
    if(detailPointers.size||canvas.value?.isDragging()){fitDeferred=true;return}
    fitDeferred=false
    const height=sheetHeight(),duration=fitDuration
    fitDuration=0
    fitDetailViewport(height,duration)
  })
}
function resetFitQueue(){
  if(viewportFrame)cancelAnimationFrame(viewportFrame)
  viewportFrame=0;fitDuration=0;fitDeferred=false
}
function onViewerChange(active:boolean){
  resetFitQueue();detailPointers.clear();detailViewerOpen.value=active
  if(active)canvas.value?.cancelPendingFit()
}
function onSheetDrag(active:boolean){
  sheetDragging=active
  if(active){
    resetFitQueue();sheetFitUntil=0;restoredView=null;canvas.value?.cancelPendingFit()
    const curZoom=canvas.value?.getCamera()?.zoom
    const shellH=shell.value?.clientHeight??0,halfH=shellH*.62
    const curH=sheetHeight()
    const curT=shellH>0?Math.max(0,Math.min(1,(halfH-curH)/Math.max(1,halfH-88))):0
    sheetBaseZoom=curZoom!==undefined?curZoom-curT*1.0:PIN_FOCUS_ZOOM
  }
}
function onSheetFit(height:number,duration:number){
  if(mode.value!=='detail'||detailViewerOpen.value||restoringDetail||height<=0||!selected.value)return
  resetFitQueue();restoredView=null
  sheetFitUntil=duration>0?performance.now()+duration+120:0
  if(nearbyPlaces.value.length){
    fitDetailViewport(height,duration)
    return
  }
  const shellH=shell.value?.clientHeight??0,halfH=shellH*.62
  const collapseT=shellH>0?Math.max(0,Math.min(1,(halfH-height)/Math.max(1,halfH-88))):0
  const base=sheetBaseZoom??(canvas.value?.getCamera()?.zoom??PIN_FOCUS_ZOOM)
  const targetZoom=Math.min(17.5,base+collapseT*1.0)
  if(duration>0)sheetBaseZoom=null
  canvas.value?.fitBoundsWithSheet([selected.value],height,duration,targetZoom,true)
}
watch(()=>props.keyboardOpen,open=>{
  if(open||away)return
  sheetFitUntil=0;scheduleDetailFit()
  if(mode.value==='search'&&searchSheetHeight.value>0){
    const h=Math.round((shell.value?.clientHeight??0)*.34)
    if(h>0){searchSheetHeight.value=h;canvas.value?.fitSearchPreview([...searchPlaces.value,...searchPreviewMarkers.value],h,260)}
  }
},{flush:'post'})
function observeDetail(){
  const sheet=detailHost.value?.querySelector('.map-detail')??null
  if(sheet===observedSheet)return
  detailObserver?.disconnect();observedSheet=sheet
  lastObservedSheetHeight=sheet?Math.round(sheet.getBoundingClientRect().height):0
  if(sheet)detailObserver?.observe(sheet)
}
function detailDown(e:PointerEvent){
  if(e.target instanceof Element&&e.target.closest('.map-detail-viewport')&&mode.value==='detail')detailPointers.add(e.pointerId)
}
function pointerEnd(e:PointerEvent){
  detailPointers.delete(e.pointerId)
  if(fitDeferred)scheduleDetailFit()
}
watch(()=>[mode.value,selectedGroup.value,detailHost.value],()=>{
  observeDetail()
  if(mode.value==='detail'){
    if(skipNextDetailWatchFit){skipNextDetailWatchFit=false;return}
    scheduleDetailFit(300)
  }else {detailPointers.clear();fitDeferred=false;fitDuration=0;sheetDragging=false;sheetFitUntil=0;sheetBaseZoom=null;skipNextDetailWatchFit=false}
},{flush:'post'})
watch(()=>JSON.stringify(detailMembers.value.map(m=>[m.id,m.lat,m.lon])),()=>{
  if(mode.value==='detail'&&detailScope.value==='group'&&!sheetDragging&&performance.now()>=sheetFitUntil)scheduleDetailFit()
},{flush:'post'})
onMounted(()=>{
  detailObserver=new ResizeObserver(entries=>{
    const h=Math.round(entries[0]?.contentRect.height??0)
    if(h===lastObservedSheetHeight)return
    lastObservedSheetHeight=h
  })
  observeDetail()
  window.addEventListener('pointerup',pointerEnd,true)
  window.addEventListener('pointercancel',pointerEnd,true)
  window.addEventListener('blur',clearPointers)
  void reload()
})
function clearPointers(){detailPointers.clear();if(fitDeferred)scheduleDetailFit()}
onBeforeUnmount(()=>{
  alive=false;locationSequence++;sourceRead?.abort()
  window.removeEventListener('pointerup',pointerEnd,true)
  window.removeEventListener('pointercancel',pointerEnd,true)
  window.removeEventListener('blur',clearPointers)
  detailObserver?.disconnect();if(viewportFrame)cancelAnimationFrame(viewportFrame)
})
function select(m:Marker,keepPage=false,g=m.group_id,scope:'single'|'group'='single',preserveZoom=false,keepCamera=false){
  rememberCamera();restoredView=null;sheetFitUntil=preserveZoom||keepCamera?performance.now()+500:0;sheetBaseZoom=null
  if(mode.value!=='detail'||selectedGroup.value!==g)detailDetent.value='half'
  menu.value=null;error.value='';toast.value='';selectedId.value=m.id;selectedGroup.value=g
  detailScope.value=scope;nearbyPlaces.value=[];activeNearbyId.value='';activeNearby.value=null
  page.value=markerPage(m.kind,keepPage?page.value:0)
  skipNextDetailWatchFit=preserveZoom||keepCamera
  mode.value='detail'
  if(keepCamera)return
  void nextTick(()=>{
    if(preserveZoom){
      if(detailDetent.value==='half'){
        const h=sheetHeight()
        if(h>0&&!canvas.value?.isPointVisible(m,h))canvas.value?.fitBoundsWithSheet([m],h,380)
      }
    }else{
      scheduleDetailFit(scope==='group'?750:650)
    }
  })
}
function selectSourceMarker(m:Marker){
  if(!atlasIds.value?.has(m.id))return
  select(m)
  page.value=markerPage(m.kind,2)
}
function canvasSelect(m:Marker){
  if(detailViewerOpen.value||deleting.value)return
  if(props.atlas){selectSourceMarker(m);return}
  if(mode.value==='associate'){
    if(m.id!==selectedId.value)chooseLink(m,linkSearch.value)
    return
  }
  if(mode.value==='detail'){
    const sameGroup=detailMembers.value.some(item=>item.id===m.id)
    if(sameGroup){
      select(m,false,selectedGroup.value,'group',true)
    }else if(!props.publicRead&&page.value===0&&!nearbyPlaces.value.length){
      openLinks(m)
    }else{
      select(m,false,m.group_id,'single',false)
    }
  }else if(mode.value==='browse'){
    const inFilteredGroup=activeGroupFilter.value!=='all'
    select(m,false,inFilteredGroup?activeGroupFilter.value:m.group_id,inFilteredGroup?'group':'single',inFilteredGroup)
  }
}
function selectGroup(id:string){
  if(addingGroup.value)return
  applyFilters({group:id,kind:'all',visit:visitFilter.value})
}
function applyFilters(value:MapFilters){
  activeGroupFilter.value=value.group
  kind.value=value.kind
  visitFilter.value=value.visit
  menu.value=null;mode.value='browse';fit()
}
function allGroups(){selectGroup('all')}
function openGroups(){if(!addingGroup.value){menu.value=null;error.value='';mode.value='groups'}}
function begin(p:Coordinate|null,g='',k:MarkerKind='pin',photos:MediaDraft[]=[],name=''){
  rememberCamera();menu.value=null;error.value='';toast.value=''
  draftOrigin=mode.value==='photo'?'photo':searchOpen.value?'search':'browse'
  draft.value={name,kind:k,color:markerKinds[k].color,groupId:g,newGroupName:'',coordinate:p,photos}
  mode.value=p?'editor':'pick'
  if(p)void nextTick(()=>{if(mode.value==='editor')focusPin(p)})
}
function newAt(p:Coordinate,name='',k:MarkerKind='pin'){
  const g=addingGroup.value||(activeGroupFilter.value==='all'?'':activeGroupFilter.value)
  begin(p,g,addingGroup.value?addingKind.value:k,[],name)
}
function openPlace(p:PlaceResult){
  rememberCamera()
  activePlace.value=p
  activeSearchPlaceId.value=''
  menu.value=null;error.value='';toast.value=''
  mode.value='place'
  void nextTick(()=>{
    const sheetH=shell.value?.querySelector<HTMLElement>('.place-detail-sheet')?.getBoundingClientRect().height??170
    canvas.value?.fitBoundsWithSheet([p],sheetH,650,PIN_FOCUS_ZOOM)
  })
}
function closePlace(){
  activePlace.value=null
  if(searchOpen.value){
    mode.value='search'
    void nextTick(()=>{
      const h=searchSheetHeight.value||Math.round((shell.value?.clientHeight??0)*.34)
      canvas.value?.fitSearchPreview([...searchPlaces.value,...searchPreviewMarkers.value],h,450)
    })
    return
  }
  mode.value='browse'
  const cam=browseCamera.value;browseCamera.value=null
  canvas.value?.cancelPendingFit();if(cam)canvas.value?.restoreCamera(cam,650)
}
function placeKind(p:Coordinate|PlaceResult|null):MarkerKind{
  const category=p&&'category' in p?p.category:null
  return category==='parking'?'parking':category==='camp'?'camp':category==='water'?'waves':category==='park'?'mountain':'pin'
}
function collectPlace(p:PlaceResult){
  activePlace.value=null
  activeSearchPlaceId.value=p.id
  const k=placeKind(p)
  newAt({lat:p.lat,lon:p.lon},p.name,k)
}
function collectNearby(payload:{item:NearbyAmenity;kind:MarkerKind}){
  editSnapshot=detailSnapshot()
  const visibleGroup=data.value.groups.some(g=>g.id===selectedGroup.value)?selectedGroup.value:''
  begin({lat:payload.item.lat,lon:payload.item.lon},visibleGroup,payload.kind,[],payload.item.name)
}
async function ensureSelectedGroup(name?:string):Promise<string|null>{
  const m=selected.value
  if(!m)return null
  if(data.value.groups.some(g=>g.id===selectedGroup.value))return selectedGroup.value
  const res=await mapWrites(createMapWriter()).patchMarker(m.id,{name:m.name,kind:m.kind,color:m.color,new_group_name:name||m.name})
  await reloadMap()
  selectedGroup.value=res.group_id
  return res.group_id
}
function detailSnapshot():EditSnapshot{
  return {linking:mode.value==='associate',selectedId:selectedId.value,groupId:selectedGroup.value,
    page:page.value,detent:detailDetent.value,camera:canvas.value?.getCamera()??null,
    viewportHeight:shell.value?.clientHeight??0,viewportWidth:shell.value?.clientWidth??0}
}
let linkOrigin:EditSnapshot|null=null
function openLinks(first?:Marker){
  if(props.publicRead||props.atlas||busy.value||mode.value!=='detail'||!selected.value||page.value!==0)return
  linkOrigin=detailSnapshot()
  linkIds.value=[...linkedIds.value];linkKind.value='all';linkSearch.value=false
  mode.value='associate';error.value='';toast.value='';restoredView=null
  if(first)chooseLink(first)
  canvas.value?.cancelPendingFit()
  const points=first?[selected.value,first]:[selected.value]
  canvas.value?.fitBoundsWithSheet(points,210,300,canvas.value.getCamera()?.zoom,true)
}
function chooseLink(m:Marker,fromSearch=false){
  if(busy.value||m.group_id===selectedGroup.value||mode.value!=='associate')return
  linkIds.value=toggleLocation(linkIds.value,m.id,fromSearch)
  if(fromSearch){
    linkSearch.value=false
    canvas.value?.fitBoundsWithSheet([m],210,300,PIN_FOCUS_ZOOM)
  }
}
function closeLinks(){
  linkSearch.value=false;error.value=''
  if(linkOrigin&&selectedId.value===linkOrigin.selectedId)void restoreEdit(linkOrigin,selectedGroup.value)
  else mode.value='detail'
  linkOrigin=null
}
async function saveLinks(){
  if(props.publicRead||props.atlas||busy.value||mode.value!=='associate'||!selected.value)return
  busy.value=true;error.value=''
  try{
    if(linkChanged.value){
      const ids=linkChoices.value.map(m=>m.id)
      const gid=await ensureSelectedGroup()
      if(!gid)return
      await write.locations(gid,ids)
      try{await reloadMap()}catch(e){error.value='已保存，重新读取失败：'+mediaError(e);return}
    }
    closeLinks()
  }catch(e){error.value=mediaError(e)}finally{busy.value=false}
}
function associatePlace(p:Coordinate|PlaceResult|null){
  if(busy.value||mode.value!=='associate'||props.publicRead||props.atlas)return
  linkSearch.value=false
  editSnapshot=detailSnapshot()
  const k=placeKind(p)
  const visibleGroup=data.value.groups.some(g=>g.id===selectedGroup.value)?selectedGroup.value:''
  begin(p?{lat:p.lat,lon:p.lon}:null,visibleGroup,k,[],p&&'name' in p?p.name:'')
  if(!visibleGroup&&draft.value)draft.value.newGroupName=selected.value?.name??''
}
function point(p:Coordinate){
  if(!validCoordinate(p)||busy.value)return
  if(mode.value==='pick'&&draft.value){draft.value={...draft.value,coordinate:p};mode.value='editor';void nextTick(()=>{if(mode.value==='editor')focusPin(p)})}
  else if(mode.value==='editor'&&draft.value){draft.value={...draft.value,coordinate:p}}
  else if(mode.value==='associate')associatePlace(p)
  else if(mode.value==='browse'&&!props.atlas)newAt(p)
}
function enterAdding(g:string,k:MarkerKind){
  addingGroup.value=g;addingKind.value=k;activeGroupFilter.value=g;kind.value='all'
  selectedId.value='';selectedGroup.value='';page.value=0;detailDetent.value='half';mode.value='browse';menu.value=null
  browseCamera.value=null;restoredView=null;error.value='';toast.value=''
  canvas.value?.cancelPendingFit()
  fit()
}
function finishAdding(){
  if(!addingGroup.value||busy.value)return
  const target=lastCreatedPoint.value??{id:'',groupId:addingGroup.value}
  addingGroup.value='';addingKind.value='pin';lastCreatedPoint.value=null
  activeGroupFilter.value='all'
  rememberCamera();restoredView=null;selectedId.value=target.id;selectedGroup.value=target.groupId;detailScope.value='single';page.value=0
  menu.value=null;error.value='';toast.value='';mode.value='detail';void nextTick(()=>scheduleDetailFit(650))
}
function edit(m:Marker){
  editSnapshot=detailSnapshot()
  error.value='';toast.value='';restoredView=null
  const visibleGroup=data.value.groups.some(g=>g.id===m.group_id)?m.group_id:''
  draft.value={id:m.id,name:m.name,kind:m.kind,color:m.color,groupId:visibleGroup,newGroupName:'',coordinate:{lat:m.lat,lon:m.lon},photos:[]}
  mode.value='editor';void nextTick(()=>{if(mode.value==='editor')focusPin(m)})
}
async function restoreEdit(snapshot:EditSnapshot,groupId=snapshot.groupId){
  restoringDetail=true;editSnapshot=null;draft.value=null
  selectedId.value=snapshot.selectedId;selectedGroup.value=groupId;page.value=markerPage(data.value.markers.find(m=>m.id===snapshot.selectedId)?.kind??'pin',snapshot.page);detailDetent.value=snapshot.detent;mode.value=snapshot.linking?'associate':'detail'
  if(viewportFrame)cancelAnimationFrame(viewportFrame)
  viewportFrame=0;fitDuration=0;fitDeferred=false;detailPointers.clear()
  await nextTick()
  const height=shell.value?.clientHeight??0,width=shell.value?.clientWidth??0
  const waitingForKeyboard=width===snapshot.viewportWidth&&snapshot.viewportHeight-height>80
  restoredView=snapshot.camera?{groupId,detent:snapshot.detent,height:waitingForKeyboard?snapshot.viewportHeight:height,width,camera:snapshot.camera,waitingForKeyboard}:null
  canvas.value?.cancelPendingFit();if(snapshot.camera)canvas.value?.restoreCamera(snapshot.camera)
  restoringDetail=false;if(!snapshot.camera)scheduleDetailFit(300)
}
function cancel(){
  if(busy.value)return
  error.value=''
  if(mode.value==='pick'&&draft.value?.coordinate){
    mode.value='editor'
    const coord=draft.value.coordinate
    void nextTick(()=>{if(mode.value==='editor')focus(coord)})
    return
  }
  if(editSnapshot){void restoreEdit(editSnapshot);return}
  draft.value=null;activeSearchPlaceId.value=''
  if(routeDraft){routeDraft=undefined;mode.value='browse';emit('navBack');return}
  mode.value=draftOrigin==='photo'?'photo':draftOrigin==='search'&&searchOpen.value?'search':'browse'
  if(mode.value==='search'){
    void nextTick(()=>{
      const h=searchSheetHeight.value||Math.round((shell.value?.clientHeight??0)*.34)
      canvas.value?.fitSearchPreview([...searchPlaces.value,...searchPreviewMarkers.value],h,350)
    })
    return
  }
  const cam=browseCamera.value;browseCamera.value=null
  canvas.value?.cancelPendingFit();if(cam)canvas.value?.restoreCamera(cam)
}
function updateDraft(next:MarkerDraft){
  const prev=draft.value?.coordinate
  draft.value=next
  if(next.coordinate&&(prev?.lat!==next.coordinate.lat||prev?.lon!==next.coordinate.lon))focus(next.coordinate)
}
function chooseDraftGroup(id:string,name:string){
  if(!draft.value)return
  draft.value={...draft.value,groupId:id,newGroupName:name};mode.value='editor'
}
function openPhoto(){menu.value=null;error.value='';photoError.value='';mode.value='photo'}
function closePhoto(){
  if(photoBusy.value)return
  const shouldRestore=restoreTrayAfterPhoto
  restoreTrayAfterPhoto=false
  photoQueue.value=[];photoError.value='';mode.value='browse'
  if(shouldRestore)void nextTick(()=>setTray(true))
}
function startCapture(){captureLocation=fetchDeviceLocation()}
function localTime(){const d=new Date(),pad=(n:number)=>String(n).padStart(2,'0');return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`}
async function queuePhotos(files:File[],source:'album'|'camera'){
  if(photoBusy.value)return
  photoBusy.value=true;photoError.value=''
  const failed:string[]=[]
  try{
    for(const file of files){
      try{
        const photo=await preparePhoto(file,inspectOriginal)
        if(!alive)return
        const {lat,lon}=photo.metadata??{}
        if(source==='camera'&&!(typeof lat==='number'&&typeof lon==='number'&&validCoordinate({lat,lon}))){
          let position=await (captureLocation??fetchDeviceLocation())
          if(position&&Date.now()-position.capturedAt>60000)position=await fetchDeviceLocation()
          if(position)photo.metadata={...photo.metadata,lat:position.lat,lon:position.lon,time:photo.metadata?.time||localTime()}
          else failed.push(file.name+'：定位失败，请手动选点')
        }
        photoQueue.value=[...photoQueue.value,photo]
      }catch(e){failed.push(file.name+'：'+mediaError(e))}
    }
    if(alive)photoError.value=failed.join('；')
  }finally{if(alive)photoBusy.value=false}
}
function choosePhoto(photo:MediaDraft,p:Coordinate|null){
  if(photoBusy.value||!photoQueue.value.some(item=>item.key===photo.key))return
  begin(p,addingGroup.value||(activeGroupFilter.value==='all'?'':activeGroupFilter.value),addingGroup.value?addingKind.value:'pin',[photo])
}
function updateUploadedPhotos(next:MediaDraft[]){
  if(draft.value)draft.value={...draft.value,photos:next}
  const byKey=new Map(next.map(photo=>[photo.key,photo]))
  photoQueue.value=photoQueue.value.map(photo=>byKey.get(photo.key)??photo)
}
async function saveMarker(again:boolean){
  const d=draft.value
  if(!d||busy.value)return
  if(!d.coordinate||!validCoordinate(d.coordinate)){error.value='请选择有效坐标';return}
  restoreTrayAfterPhoto=false
  busy.value=true;error.value=''
  try{
    const newGroup=d.newGroupName.trim()
    const body:MarkerWrite={name:d.name,kind:d.kind,color:d.color,...(d.groupId?{group_id:d.groupId}:newGroup?{new_group_name:newGroup}:{group_id:null})}
    let id:string,g:string
    if(d.id){
      const old=data.value.markers.find(m=>m.id===d.id)
      const oldInGroup=!!old&&data.value.groups.some(item=>item.id===old.group_id)
      if(old&&((oldInGroup&&old.group_id===body.group_id)||(!oldInGroup&&body.group_id===null)))delete body.group_id
      const moved=old?.lat!==d.coordinate.lat||old?.lon!==d.coordinate.lon
      const result=await write.patchMarker(d.id,{...body,...(moved?d.coordinate:{})})
      if(moved&&editSnapshot)editSnapshot.camera=null
      id=result.id;g=result.group_id
    }else{
      const ids=await uploadPhotos(d.photos,updateUploadedPhotos)
      if(editSnapshot?.linking&&body.new_group_name&&!data.value.groups.some(group=>group.id===editSnapshot?.groupId)){
        const gid=await ensureSelectedGroup(body.new_group_name)
        if(!gid)return
        editSnapshot.groupId=gid
        delete body.new_group_name
        body.group_id=gid
        draft.value={...d,groupId:gid,newGroupName:''}
      }
      const result=await write.createMarker({...body,...d.coordinate!,...(routeDraft?{trail_id:routeDraft.trailId}:{}),...(ids[0]?{media_id:ids[0]}:{})})
      id=result.marker_id;g=result.group_id;routeDraft=undefined
    }
    const snapshot=editSnapshot;editSnapshot=null
    const completed=new Set(d.photos.map(photo=>photo.key))
    photoQueue.value=photoQueue.value.filter(photo=>!completed.has(photo.key))
    let reloadError=''
    try{await reloadMap();refresh.value++}
    catch(e){reloadError='已保存，重新读取失败：'+mediaError(e)}
    draft.value=null
    if(snapshot){
      const groupId=d.id&&snapshot.selectedId===id&&snapshot.groupId!==g&&!members(data.value,snapshot.groupId).some(m=>m.id===id)?g:snapshot.groupId
      await restoreEdit(snapshot,groupId)
      if(snapshot.linking&&!reloadError){
        linkKind.value='all'
        if(groupId!==g)linkIds.value=toggleLocation(linkIds.value,id,true)
        if(again){busy.value=false;associatePlace(null)}
      }
    }else if(again||addingGroup.value){
      lastCreatedPoint.value={id,groupId:g};enterAdding(g,addingGroup.value?addingKind.value:'pin')
    }else if(draftOrigin==='photo'&&photoQueue.value.length){
      selectedId.value='';selectedGroup.value='';page.value=0;mode.value='photo'
      const cam=browseCamera.value;browseCamera.value=null
      canvas.value?.cancelPendingFit();if(cam)canvas.value?.restoreCamera(cam)
    }else if(draftOrigin==='search'&&searchOpen.value){
      const doneId=activeSearchPlaceId.value
      activeSearchPlaceId.value=''
      if(doneId)searchPlaces.value=searchPlaces.value.filter(p=>p.id!==doneId)
      selectedId.value='';selectedGroup.value='';page.value=0;mode.value='search'
      toast.value='已保存标注，可继续点击其他搜索结果标点'
      canvas.value?.fitSearchPreview([...searchPlaces.value,...searchPreviewMarkers.value],searchSheetHeight.value,350)
    }else{
      selectedId.value=id;selectedGroup.value=g;detailScope.value='single';page.value=0;activeGroupFilter.value='all';kind.value='all'
      mode.value='detail';await nextTick(()=>scheduleDetailFit(650))
    }
    if(reloadError){if(mode.value==='photo')photoError.value=reloadError;else error.value=reloadError}
  }catch(e){error.value=mediaError(e)}finally{busy.value=false}
}
async function createGroup(name:string){
  if(busy.value)return
  busy.value=true;error.value=''
  try{await write.createGroup(name);await reloadMap()}
  catch(e){error.value=mediaError(e)}finally{busy.value=false}
}
function renameGroup(group:MapData['groups'][number],name:string){
  const oldName=group.name
  error.value=''
  data.value={...data.value,groups:data.value.groups.map(g=>g.id===group.id?{...g,name}:g)}
  void mapWrites(createMapWriter()).renameGroup(group.id,name).then(()=>reloadMap()).catch(e=>{
    data.value={...data.value,groups:data.value.groups.map(g=>g.id===group.id?{...g,name:oldName}:g)}
    error.value='重命名失败：'+mediaError(e)
  })
}
function removeGroup(){
  const target=deletingGroup.value
  if(!target)return
  const prev=data.value
  deletingGroup.value=undefined;error.value=''
  if(activeGroupFilter.value===target.id)activeGroupFilter.value='all'
  data.value={...prev,groups:prev.groups.filter(g=>g.id!==target.id),group_location_links:prev.group_location_links.filter(l=>l.group_id!==target.id)}
  void mapWrites(createMapWriter()).deleteGroup(target.id).then(()=>reloadMap()).catch(e=>{
    data.value=prev;error.value='删除分组失败：'+mediaError(e)
  })
}
function confirmDelete(m:Marker){if(!busy.value&&!deleting.value){deleting.value=m;error.value=''}}
function cancelDelete(){if(!busy.value){deleting.value=undefined;error.value=''}}
function remove(){
  const m=deleting.value
  if(!m)return
  const prev=data.value
  deleting.value=undefined;error.value=''
  if(selectedId.value===m.id){selectedId.value='';selectedGroup.value='';mode.value='browse'}
  data.value={...prev,markers:prev.markers.filter(item=>item.id!==m.id),group_location_links:prev.group_location_links.filter(l=>l.marker_id!==m.id)}
  void mapWrites(createMapWriter()).deleteMarker(m.id).then(async()=>{await reloadMap();refresh.value++}).catch(e=>{
    data.value=prev;error.value='删除标注失败：'+mediaError(e)
  })
}
function onMapBlank(){
  if(mode.value==='detail'&&(nearbyPlaces.value.length>0||activeNearby.value))return
  closeDetail()
}
function closeDetail(){
  if(busy.value||deleting.value||detailViewerOpen.value)return
  if(mode.value==='detail'&&(props.atlas?.markerId||props.fromTrail)){emit('navBack');return}
  if(mode.value==='place'){closePlace();return}
  if(viewportFrame)cancelAnimationFrame(viewportFrame)
  viewportFrame=0;fitDuration=0;fitDeferred=false;detailPointers.clear();restoredView=null;sheetDragging=false;sheetFitUntil=0
  const cam=browseCamera.value;browseCamera.value=null
  selectedId.value='';selectedGroup.value='';detailScope.value='single';page.value=0;detailDetent.value='half';nearbyPlaces.value=[];activeNearbyId.value='';activeNearby.value=null;mode.value='browse';error.value='';toast.value=''
  canvas.value?.cancelPendingFit();if(cam)canvas.value?.restoreCamera(cam,650)
}
function fetchDeviceLocation():Promise<DeviceLocation|null>{
  return new Promise(resolve=>{
    if(!navigator.geolocation){resolve(null);return}
    navigator.geolocation.getCurrentPosition(p=>{
      const c={lat:p.coords.latitude,lon:p.coords.longitude}
      resolve(validCoordinate(c)&&Number.isFinite(p.coords.accuracy)?{...c,accuracy:p.coords.accuracy,capturedAt:p.timestamp}:null)
    },()=>resolve(null),{enableHighAccuracy:true,timeout:12000,maximumAge:0})
  })
}
async function locate(mark=false){
  if(locating.value)return
  toast.value='';menu.value=null
  if(!navigator.geolocation){toast.value='设备定位不可用';return}
  const seq=++locationSequence
  locating.value=true
  const c=await fetchDeviceLocation()
  if(!alive||seq!==locationSequence)return
  locating.value=false
  if(!c){toast.value='定位失败，请检查位置权限';return}
  location.value={lat:c.lat,lon:c.lon}
  if(mode.value!=='browse')return
  if(mark)newAt(c);else focus(c)
}
function pickCenter(){
  const p=canvas.value?.center()
  if(p)point(p);else error.value='底图尚未准备好'
}
function openSearch(){if(props.atlas)return;menu.value=null;error.value='';toast.value='';searchOpen.value=true;searchPlaces.value=[];searchPreviewMarkers.value=[];activeSearchPlaceId.value='';searchSheetHeight.value=0;mode.value='search'}
function closeSearch(){searchOpen.value=false;searchPlaces.value=[];searchPreviewMarkers.value=[];activeSearchPlaceId.value='';searchSheetHeight.value=0;toast.value='';mode.value='browse'}
function previewSearch(payload:{places:PlaceResult[];markers:Marker[];sheetHeight:number}){
  searchPlaces.value=payload.places
  searchPreviewMarkers.value=payload.markers
  searchSheetHeight.value=payload.sheetHeight
  if(payload.sheetHeight<=0)return
  canvas.value?.fitSearchPreview([...payload.places,...payload.markers],payload.sheetHeight,350)
}
function previewNearby(items:NearbyPlace[]){
  photoPlace.value=undefined
  placePhotos.value=[]
  const hadNearby=nearbyPlaces.value.length>0||!!activeNearby.value
  nearbyPlaces.value=items
  activeNearbyId.value=''
  activeNearby.value=null
  if(mode.value!=='detail')return
  if(!items.length&&!hadNearby)return
  if(items.length)detailScope.value='single'
  resetFitQueue();restoredView=null
  const h=sheetHeight()
  if(items.length&&selected.value&&h>0){
    const points:Coordinate[]=[selected.value,...items.slice(0,8)]
    canvas.value?.fitBoundsWithSheet(points,h,550)
  }else if(!items.length){
    scheduleDetailFit(550)
  }
}
function focusNearby(item:NearbyPlace){
  if(item.amenity==='camera'){
    photoPlace.value=new URLSearchParams({photo_lat:String(item.lat),photo_lon:String(item.lon)}).toString()
    return
  }
  activeNearbyId.value=item.id
  activeNearby.value=item
  if(mode.value!=='detail')return
  resetFitQueue();restoredView=null
  void nextTick(()=>{
    const h=shell.value?.querySelector<HTMLElement>('.place-detail-sheet')?.getBoundingClientRect().height??220
    canvas.value?.fitBoundsWithSheet([item],h,550,PIN_FOCUS_ZOOM)
  })
}
function closeNearbyDetail(){
  activeNearby.value=null
  activeNearbyId.value=''
  if(mode.value!=='detail')return
  void nextTick(()=>{
    const h=sheetHeight()
    if(nearbyPlaces.value.length&&selected.value&&h>0){
      canvas.value?.fitBoundsWithSheet([selected.value,...nearbyPlaces.value.slice(0,8)],h,500)
    }else{
      scheduleDetailFit(500)
    }
  })
}
function isNearbySaved(item:NearbyAmenity):boolean{
  return data.value.markers.some(m=>distanceKm(m,item)<0.03&&m.name.trim()===item.name.trim())
}
const nearbyKindMap:Record<NearbyAmenity['amenity'],MarkerKind>={
  parking:'parking',toilet:'toilet',store:'shop'
}
async function createNearbyMarker(payload:{item:NearbyAmenity;linkToGroup:boolean}){
  if(busy.value||isNearbySaved(payload.item))return
  busy.value=true;error.value=''
  try{
    const kind=nearbyKindMap[payload.item.amenity]??'pin'
    let groupId:string|null=null
    if(payload.linkToGroup){
      groupId=await ensureSelectedGroup()
    }
    await mapWrites(createMapWriter()).createMarker({
      name:payload.item.name,
      kind,
      color:markerKinds[kind].color,
      group_id:groupId,
      lat:payload.item.lat,
      lon:payload.item.lon,
    })
    await reloadMap();refresh.value++
    toast.value=payload.linkToGroup?`已关联「${payload.item.name}」`:`已标点「${payload.item.name}」`
  }catch(e){
    error.value=mediaError(e)
  }finally{
    busy.value=false
  }
}
import {routes as readRoutes,areasOf} from '../preview/state.ts'
import type {Trail} from '../../shared/trails.ts'
import TrailMap from '../components/TrailMap.vue'
import IosBottomSheet from '../components/IosBottomSheet.vue'
const showPins=ref(false)
const overview=computed(()=>demoMap&&!props.atlas&&!showPins.value&&mode.value==='browse'&&!addingGroup.value&&!props.openTarget)
const demoMap=import.meta.env.MODE==='demo'
const hikes=ref<Trail[]>([]),region=ref(''),routePanel=ref(false),hike=ref<Trail>()
const regions=computed(()=>areasOf(hikes.value).map(a=>({
  ...a,name:({'杭州 · 临安区':'天目山一带 · 临安','台州 · 临海市':'大雷山一带 · 临海'} as Record<string,string>)[a.id]??a.name
})))
let previousCamera:Camera|undefined
function paintRoutes(){
  if(!demoMap||props.atlas)return
  canvas.value?.showAreas(regions.value)
  if(hike.value?.track)canvas.value?.showTrack(hike.value.track)
  else if(overview.value){
    const tracks=hikes.value.flatMap(t=>t.track?[t.track]:[])
    if(tracks.length){
      canvas.value?.showTrack(tracks[0],tracks.slice(1),true)
      canvas.value?.fitBoundsWithSheet(tracks.flat().map(([lon,lat])=>({lon,lat})),0,0)
    }
  }else canvas.value?.clearTrack()
}
onActivated(async()=>{
  if(!demoMap||props.atlas)return
  try{
    hikes.value=await readRoutes()
    paintRoutes()
    if(!navigator.onLine&&overview.value)showRegion('')
  }catch{mapStatus.value='路线读取失败'}
})
watch(overview,()=>paintRoutes())
function showRegion(id:string){
  if(mode.value!=='browse'||addingGroup.value||hike.value||props.atlas)return
  region.value=id
  routePanel.value=true
  setTray(false)
}
async function confirmRegion(){
  const name=window.prompt('确认区域名称',region.value.replace('（待确认）',''))?.trim()
  if(!name)return
  try{
    await (await import('../api/client.ts')).api.request('/preview/area',{method:'POST',body:{from:region.value,to:name}})
    hikes.value=await readRoutes()
    region.value=name
    paintRoutes()
  }catch{mapStatus.value='区域保存失败'}
}
function openRegionalTrail(t:Trail){
  if(navigator.onLine)return viewHike(t)
  routePanel.value=false
  emit('openTrails',{markerId:'',name:t.name,trailId:t.id})
}
function viewHike(t:Trail){
  if(!t.track)return
  previousCamera=canvas.value?.getCamera()
  hike.value=t;routePanel.value=false
  canvas.value?.showTrack(t.track)
  canvas.value?.fitBoundsWithSheet(t.track.map(([lon,lat])=>({lon,lat})),184)
}
function exitHike(reopen=true){
  hike.value=undefined
  canvas.value?.clearTrack()
  paintRoutes()
  if(previousCamera)canvas.value?.restoreCamera(previousCamera)
  routePanel.value=reopen
}
watch(mode,v=>{if(v!=='browse'&&hike.value)exitHike(false)})
</script>
<template>
  <section ref="shell" class="map-shell" @pointerdown.capture="detailDown">
    <MapCanvas ref="canvas" :markers="overview?[]:canvasMarkers" :selected="selectedId" :related-ids="mode==='associate'?checkedLinks:relatedIds" :linking="mode==='associate'" :group-mode="mode==='associate'||mode==='detail'&&detailScope==='group'&&!nearbyPlaces.length" :draft="draft" :search-results="linkSearch?searchPlaces:searchOpen?searchPlaces.filter(p=>p.id!==activeSearchPlaceId):(activePlace?[activePlace]:[])" :nearby-results="mode==='detail'?nearbyPlaces:[]" :active-nearby-id="activeNearbyId" :picking="mode==='pick'" :detail="(mode==='detail'||mode==='place')&&!detailViewerOpen&&!deleting" :location="location" :basemap="basemap" @select="canvasSelect" @select-place="mode==='associate'?associatePlace($event):openPlace($event)" @select-nearby="focusNearby" @point="point" @blank="onMapBlank" @zoom-action="dir=>setTray(dir==='out')" @camera-ready="onCameraReady" @settled="onCameraSettled" @status="mapStatus=$event" @ready="scheduleDetailFit();paintRoutes()" @select-area="showRegion" />
    <span class="map-attrib" aria-hidden="true">{{basemap==='satellite'?'© Esri · OpenStreetMap':'© OpenFreeMap · OpenStreetMap'}}</span>
    <header v-if="atlas && (mode==='browse' || (mode==='detail'&&!detailViewerOpen&&detailDetent!=='full'))" class="top">
      <div class="scopehead">
        <SourceHeader :back-label="selected&&!atlas.markerId ? '返回全部标点' : backLabel || '返回来源页'"
          :total="selected ? association?.counts[selected.id] ?? 0 : atlas.markerId ? 0 : association?.total ?? 0"
          :title="selected?.name ?? (atlas.markerId ? '标点不可用' : '全部标点')" :subtitle="atlas.name"
          @back="selected&&!atlas.markerId ? closeDetail() : emit('navBack')" />
      </div>
    </header>
    <header v-else-if="mode==='browse'&&!atlas" class="top">
      <div class="scopehead">
        <SourceHeader v-if="overview" :back-label="backLabel" @back="emit('navBack')" title="山地区域" :total="regions.length" :subtitle="hikes.length+' 条路线'" @filter="showRegion('')"/>
        <SourceHeader v-else :back-label="addingGroup ? undefined : activeGroupFilter !== 'all' ? '返回全部分组' : backLabel"
          aria-label="筛选标点" :total="visible.length" :title="scopeName" :disabled="!!addingGroup"
          :subtitle="[kind==='all'?'全部类型':markerKinds[kind].label,visitFilter==='unvisited'?'没去过':visitFilter==='visited'?'去过':''].filter(Boolean).join(' · ')"
          @back="activeGroupFilter !== 'all' ? allGroups() : emit('navBack')"
          @filter="menu=null;setTray(false);openGroups()" />
      </div>
      <div v-if="addingGroup" class="ui-row top-actions">
        <GlassButton label="退出" icon="close" @click="finishAdding" />
        <GlassButton label="完成" variant="primary" @click="finishAdding" />
      </div>
      <div v-else class="top-actions">
        <button v-if="demoMap&&!atlas&&!hike" class="ui-glass" style="border-radius:22px;padding:10px" @click="showPins=!showPins">{{showPins?'路线':'标点'}}</button>
        <GlassButton v-if="demoMap&&!atlas&&!hike" icon="hike" label="区域路线" @click="showRegion('')"/>
        <GlassButton label="菜单" icon="ellipsis" @click="menu=null;setTray(false);emit('menu')" />
      </div>
    </header>
    <IosBottomSheet v-if="routePanel" label="区域路线" :half-ratio="0.48" @close="routePanel=false">
      <template #header><div class="ui-row"><GlassButton :label="region?'全部区域':'关闭'" :icon="region?'back':'close'" @click="region?region='':routePanel=false"/><h2>{{regions.find(r=>r.id===region)?.name||'区域路线'}}</h2></div></template>
      <div v-if="!region" class="hig-list">
        <button class="hig-row" v-for="r in regions" :key="r.id" @click="region=r.id">{{r.name}} · {{hikes.filter(t=>t.location===r.id).length}} 条路线</button>
      </div>
      <GlassButton v-if="region.includes('待确认')" label="确认区域" variant="secondary" @click="confirmRegion"/>
      <button v-for="t in hikes.filter(t=>t.location===region)" :key="t.id" class="hike-row ui-glass" @click="openRegionalTrail(t)">
        <TrailMap v-if="t.track" :track="t.track"/><b>{{t.name}}</b>{{t.distance_km}} 公里
      </button>
      <p class="ui-muted">山地区域按示例路线归组。</p>
    </IosBottomSheet>
    <div v-if="hike" class="hike-panel ui-glass">
      <button @click="emit('openTrails',{markerId:'',name:hike.name,trailId:hike.id})">{{hike.name}} · 详情</button>
      <GlassButton label="退出路线" icon="close" @click="exitHike()"/>
    </div>
    <div v-if="mode==='pick'" class="map-reticle" aria-hidden="true"><span></span></div>
    <div v-if="mode==='pick'" class="bottom map-pick ui-glass">
      <p>移动地图对准中心，或点按/长按选点</p>
      <div class="ui-row"><GlassButton label="取消" variant="secondary" @click="cancel" /><GlassButton label="使用地图中心" variant="primary" @click="pickCenter" /></div>
    </div>
    <div v-if="!deleting&&!detailViewerOpen&&(toast||error||mapStatus)&&['browse','pick','detail'].includes(mode)" class="map-toast ui-glass" role="alert"><span>{{toast||error||mapStatus}}</span><GlassButton v-if="error&&!toast" label="重新读取" variant="secondary" :disabled="loading" @click="reload" /></div>
    <button v-if="mode==='detail'&&!atlas&&backLabel&&!detailViewerOpen&&!deleting&&!activeNearby&&detailDetent!=='full'" type="button" class="ios-nav-back ui-glass" :aria-label="backLabel" @click="emit('navBack')">
      <AppIcon name="back" />
      <span>{{backLabel}}</span>
    </button>
    <AssociateOverlay v-if="mode==='associate'&&selected" v-model:kind="linkKind" v-model:active="linkSearch"
      :data="linkData" :target="data.groups.find(g=>g.id===selectedGroup)?.name||selected.name" :chosen="linkChoices" :owned="ownedLinks" :center="canvas?.center()" :busy="busy" :error="error||mapStatus"
      @back="!busy&&closeLinks()" @save="saveLinks" @select="chooseLink" @create="associatePlace" @preview="previewSearch" />
    <div ref="detailHost" v-if="selected&&['detail','associate','editor','group-picker','pick'].includes(mode)" v-show="mode==='detail'&&!activeNearby" :inert="!!deleting||!!activeNearby||!!photoPlace" class="map-detail-host">
      <TripDetail :source="atlas" :allowed-ids="atlasIds" :read-only="!!atlas||!!publicRead"
        @more="openPreview" :data="data" :group-id="selectedGroup" :marker="selected" v-model:page="page" v-model:detent="detailDetent" :refresh="refresh" :active-nearby-id="activeNearbyId" :reload-map="reloadMap" @close="closeDetail" @select="m=>select(m,true,selectedGroup,'group',true,false)" @edit="edit" @remove="confirmDelete" @associate="openLinks()" @sheet-drag="onSheetDrag" @sheet-fit="onSheetFit" @viewer-change="onViewerChange" @nearby-preview="previewNearby" @nearby-focus="focusNearby" @nearby-collect="collectNearby" />
    </div>
    <section v-if="photoPlace && mode==='detail'" class="memory-options nearby-memories" role="dialog" aria-label="拍摄位置" aria-modal="true">
      <MemoryTimeline mode="place" :filters="photoPlace" public-read :busy="false"
        @expired="emit('expired')" @back="photoPlace = undefined"
        @view="(post,i) => {placePhotos=memoryPhotos(post);placeIndex=i}"
        @actions="(post,i) => {placePhotos=memoryPhotos(post);placeIndex=i}" />
      <PhotoViewer :open="!!placePhotos.length" :photos="placePhotos" v-model:index="placeIndex" @close="placePhotos=[]" />
    </section>
    <NearbyDetailSheet v-if="mode==='detail'&&activeNearby&&selected" :item="activeNearby" :origin-marker="selected" :saved="isNearbySaved(activeNearby)" :busy="busy" @close="closeNearbyDetail" @create="createNearbyMarker" />
    <PlaceDetailSheet v-if="mode==='place'&&activePlace" :place="activePlace" :origin="location" @close="closePlace" @collect="collectPlace" />
    <div v-if="mode==='detail'&&!selected" class="map-pick bottom ui-glass"><p>当前标点暂不可用</p><div class="ui-row"><GlassButton :label="atlas?.markerId ? backLabel || '返回来源页' : '返回地图'" variant="secondary" @click="closeDetail" /><GlassButton label="重新读取" variant="primary" :disabled="loading" @click="reload" /></div></div>
    <GroupListOverlay v-if="mode==='groups'" :data="data" :value="filters" :public-read="publicRead" :busy="busy" :error="error" @back="mode='browse';error=''" @apply="applyFilters" @create="createGroup" @rename="renameGroup" @remove="g=>{deletingGroup=g;error=''}" />
    <MapSearch v-if="searchOpen" v-show="mode==='search'" :data="data" :center="canvas?.center()" :origin="location" @back="closeSearch" @select="m=>{closeSearch();select(m)}" @select-group="id=>{closeSearch();selectGroup(id)}" @coordinate="p=>{closeSearch();newAt(p)}" @place="openPlace" @preview="previewSearch" />
    <PhotoImportSheet v-if="mode==='photo'" :queue="photoQueue" :busy="photoBusy" :error="photoError" @close="closePhoto" @capture-start="startCapture" @files="queuePhotos" @choose="choosePhoto" />
    <Transition :name="mode==='pick'?'':'map-editor'"><div ref="editorHost" v-if="draft" v-show="mode==='editor'" class="map-editor-host"><MarkerEditor :allow-continue="!routeDraft" :draft="draft" :groups="data.groups" :busy="busy" :error="error" @update="updateDraft" @save="saveMarker" @cancel="cancel" @relocate="mode='pick'" @group="mode='group-picker'" /></div></Transition>
    <GroupPickerOverlay v-if="mode==='group-picker'&&draft" :data="data" :draft="draft" @back="mode='editor'" @select="chooseDraftGroup" />
    <ConfirmDialog v-if="deletingGroup" title="删除分组" :message="'删除「'+deletingGroup.name+'」？标点和回忆将保留，可从全部分组打开。'" :busy="busy" :error="error" @cancel="deletingGroup=undefined;error=''" @confirm="removeGroup" />
    <ConfirmDialog v-if="deleting" title="删除标注" :message="`删除「${deleting.name}」？关联的回忆和路线将保留。`" :busy="busy" :error="error" @cancel="cancelDelete" @confirm="remove" />
  </section>
</template>

<style scoped>
.hike-row,.hike-panel{display:flex;align-items:center;gap:12px;border-radius:20px;padding:10px;overflow-wrap:anywhere}
.hike-row{width:100%;margin-bottom:12px;font-size:14px}.hike-row :deep(.track){width:28%;border-radius:12px;flex:none}
.hike-panel{position:absolute;z-index:5;bottom:calc(96px + env(safe-area-inset-bottom));left:16px;right:16px;max-width:510px;margin:auto;justify-content:space-between;padding-left:20px;font-weight:600}
</style>
