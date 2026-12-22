<script setup lang="ts">
import { markerDisplayColor } from '../../../shared/markers.ts'
import { onMounted,onBeforeUnmount,ref,watch,h,render } from 'vue'
import type { GeoJSONSource, Map as LibreMap, Marker as LibreMarker } from 'maplibre-gl'
import { distanceKm, validCoordinate, type Coordinate, type NearbyPlace, type PlaceCategory, type PlaceResult } from '../../../shared/coordinates.ts'
import { markerKinds, type Marker, type MarkerDraft } from '../../map/types.ts'
import { icons, type IconName } from '../../ui/icons.ts'
import AppIcon from '../AppIcon.vue'

type Camera={center:[number,number];zoom:number;bearing:number;pitch:number;padding:ReturnType<LibreMap['getPadding']>}
const props=defineProps<{ markers:Marker[]; selected?:string; relatedIds?:string[]; groupMode?:boolean; linking?:boolean; draft?:MarkerDraft|null; photoPoints?:readonly Coordinate[]; searchResults?:PlaceResult[]; nearbyResults?:NearbyPlace[]; activeNearbyId?:string; picking:boolean; detail:boolean; location?:Coordinate|null; basemap?:'street'|'satellite'; embedded?:boolean }>()
const emit=defineEmits<{select:[Marker];selectArea:[string];selectPlace:[PlaceResult];selectNearby:[NearbyPlace];point:[Coordinate];blank:[];zoomAction:['in'|'out'];cameraReady:[];settled:[];viewportChange:[];status:[string];ready:[number]}>()
const placeColors:Record<PlaceCategory,string>={water:'#0ea5e9',park:'#429443',parking:'#258ad6',camp:'#b78b63',pin:'#ef4444'}
const placeIcons:Record<PlaceCategory,IconName>={water:'waves',park:'mountain',parking:'parking',camp:'camp',pin:'pin'}
const amenityColors:Record<NearbyPlace['amenity'],string>={parking:'#258ad6',toilet:'#14b8a6',store:'#2C5601',camera:markerKinds.camera.color}
const amenityIcons:Record<NearbyPlace['amenity'],IconName>={parking:'parking',toilet:'toilet',store:'shop',camera:'camera'}
const host=ref<HTMLElement>()
const satSourceId='satellite-imagery',satLayerId='satellite-imagery-layer'
const clusterSourceId='user-markers-src',clusterCircleLayer='user-clusters',clusterCountLayer='user-cluster-count',pinSymbolLayer='user-pins'
type LayerSnapshot={id:string;role:'background'|'boundary'|'label'|'street';water?:boolean;visibility:'visible'|'none';paint:Record<string,unknown>}
let map:LibreMap|undefined,lib:typeof import('maplibre-gl')|undefined,alive=true,styleReady=false,observer:ResizeObserver|undefined
let baseLayers:LayerSnapshot[]|null=null
let clusterLayersReady=false
let markerLookup=new Map<string,Marker>()
function spriteKey(kind:IconName,color:string,unvisited=false){return `pin:${kind}:${color.toLowerCase()}:${unvisited?1:0}`}
function ensurePinSprite(kind:IconName,color:string,unvisited=false):string{
  const key=spriteKey(kind,color,unvisited)
  if(!map||map.hasImage(key))return key
  const size=96,cx=48,cy=46,r=36
  const canvas=document.createElement('canvas')
  canvas.width=size;canvas.height=size
  const ctx=canvas.getContext('2d')
  if(!ctx)return key
  // Soft elevation shadow
  ctx.save()
  if(unvisited)ctx.globalAlpha=0.72
  ctx.shadowColor='rgba(15,23,42,0.34)'
  ctx.shadowBlur=12
  ctx.shadowOffsetY=4
  ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.fillStyle=color;ctx.fill()
  ctx.restore()
  // Gloss highlight + crisp white ring (dashed for unvisited spots)
  const grad=ctx.createLinearGradient(cx,cy-r,cx,cy+r)
  grad.addColorStop(0,'rgba(255,255,255,0.28)')
  grad.addColorStop(0.5,'rgba(255,255,255,0)')
  ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.fillStyle=grad;ctx.fill()
  ctx.save()
  ctx.lineWidth=4;ctx.strokeStyle='rgba(255,255,255,0.94)'
  if(unvisited)ctx.setLineDash([9,6])
  ctx.stroke()
  ctx.restore()
  // Icon glyph from shared SVG paths
  const shape=icons[kind] as readonly [string,string,number?]
  if(shape){
    const [vx,vy,vw,vh]=shape[0].split(/\s+/).map(Number)
    if(vw>0&&vh>0){
      const iconBox=40,scale=Math.min(iconBox/vw,iconBox/vh)
      ctx.save()
      ctx.translate(cx,cy)
      ctx.scale(scale,scale)
      ctx.translate(-(vx+vw/2),-(vy+vh/2))
      if(shape[2]){ctx.translate(0,shape[2]);ctx.scale(1,-1)}
      ctx.fillStyle='#ffffff'
      ctx.fill(new Path2D(shape[1]))
      ctx.restore()
    }
  }
  const img=ctx.getImageData(0,0,size,size)
  map.addImage(key,{width:size,height:size,data:img.data},{pixelRatio:2})
  return key
}
function detectStyleFont():string[]{
  const layers=map?.getStyle()?.layers??[]
  let fallback:string[]|null=null
  for(const l of layers){
    if(l.type==='symbol'&&l.layout&&'text-font' in l.layout){
      const tf=l.layout['text-font']
      if(Array.isArray(tf)&&tf.length&&typeof tf[0]==='string'){
        const arr=tf as string[]
        if(!arr.some(name=>/italic|oblique/i.test(name))){
          if(arr.some(name=>/bold|semibold|medium/i.test(name)))return arr
          if(!fallback)fallback=arr
        }
      }
    }
  }
  return fallback??['Noto Sans Regular']
}
function ensureClusterLayers(){
  if(!map||!styleReady||clusterLayersReady)return
  captureBaseLayers()
  map.addSource(clusterSourceId,{
    type:'geojson',
    data:{type:'FeatureCollection',features:[]},
    cluster:true,
    clusterMaxZoom:8,
    clusterRadius:28
  })
  map.addLayer({
    id:clusterCircleLayer,
    type:'circle',
    source:clusterSourceId,
    filter:['has','point_count'],
    paint:{
      'circle-color':['step',['get','point_count'],'#1C2434',10,'#007AFF',40,'#142800'],
      'circle-radius':['step',['get','point_count'],15,10,18,40,21],
      'circle-stroke-width':2.2,
      'circle-stroke-color':'rgba(255,255,255,0.95)',
      'circle-opacity':0.92
    }
  })
  map.addLayer({
    id:clusterCountLayer,
    type:'symbol',
    source:clusterSourceId,
    filter:['has','point_count'],
    layout:{
      'text-field':['get','point_count_abbreviated'],
      'text-font':detectStyleFont(),
      'text-size':12.5,
      'text-allow-overlap':true
    },
    paint:{'text-color':'#ffffff'}
  })
  map.addLayer({
    id:pinSymbolLayer,
    type:'symbol',
    source:clusterSourceId,
    filter:['!',['has','point_count']],
    layout:{
      'icon-image':['get','sprite'],
      'icon-size':['interpolate',['linear'],['zoom'],6,0.16,8,0.44,12,0.96,15,1.02],
      'icon-allow-overlap':true,
      'icon-ignore-placement':true
    },
    paint:{
      'icon-opacity':['interpolate',['linear'],['zoom'],5.5,0,6.5,1]
    }
  })
  map.on('click',clusterCircleLayer,async e=>{
    if(!map)return
    const feat=e.features?.[0]
    const clusterId=feat?.properties?.cluster_id
    if(clusterId===undefined||feat?.geometry.type!=='Point')return
    const src=map.getSource(clusterSourceId) as GeoJSONSource|undefined
    if(!src)return
    try{
      const zoom=await src.getClusterExpansionZoom(Number(clusterId))
      map.easeTo({center:feat.geometry.coordinates as [number,number],zoom:Math.min(16.5,zoom+0.6),duration:420},
        props.embedded ? {originalEvent:e.originalEvent} : undefined)
    }catch{}
  })
  map.on('click',pinSymbolLayer,e=>{
    const id=e.features?.[0]?.properties?.id
    if(!id)return
    const m=markerLookup.get(String(id))
    if(!m)return
    if(props.picking)emit('point',{lat:m.lat,lon:m.lon})
    else emit('select',m)
  })
  map.on('mouseenter',clusterCircleLayer,()=>{if(map)map.getCanvas().style.cursor='pointer'})
  map.on('mouseleave',clusterCircleLayer,()=>{if(map)map.getCanvas().style.cursor=''})
  map.on('mouseenter',pinSymbolLayer,()=>{if(map)map.getCanvas().style.cursor='pointer'})
  map.on('mouseleave',pinSymbolLayer,()=>{if(map)map.getCanvas().style.cursor=''})
  clusterLayersReady=true
}
type Entry={marker:LibreMarker;node:HTMLElement;anchor:'center'|'bottom';lon:number;lat:number;offsetY:number;sig:string;draggable:boolean}
let rendered=new Map<string,Entry>()
let gesture:{id:number;x:number;y:number;startX:number;startY:number;timer:ReturnType<typeof setTimeout>}|undefined
let pressedAt=0,dragged=false
let pendingFit:{points:Coordinate[];sheetHeightPx:number;duration:number;zoom?:number;exactZoom?:boolean}|undefined
const stop=()=>{if(gesture)clearTimeout(gesture.timer);gesture=undefined}
function pointAt(x:number,y:number){
  if(!map||!host.value)return
  const r=host.value.getBoundingClientRect(),p=map.unproject([x-r.left,y-r.top])
  emit('point',{lat:p.lat,lon:p.lng})
}
function down(event:PointerEvent){
  stop()
  if(!event.isPrimary||event.button!==0){dragged=true;return}
  dragged=false;pressedAt=0
  const {pointerId:id,clientX:x,clientY:y}=event
  gesture={id,x,y,startX:x,startY:y,timer:setTimeout(()=>{if(!gesture)return;const {x,y}=gesture;gesture=undefined;pressedAt=Date.now();pointAt(x,y)},360)}
}
function move(event:PointerEvent){if(gesture?.id!==event.pointerId)return;if(Math.hypot(event.clientX-gesture.startX,event.clientY-gesture.startY)>8){dragged=true;stop();return}gesture.x=event.clientX;gesture.y=event.clientY}
function clearMarkers(){for(const item of rendered.values()){render(null,item.node);item.marker.remove()}rendered.clear()}
function isRelated(m:Marker){return m.id===props.selected||!!props.relatedIds?.includes(m.id)}
function pinMetrics(zoom:number){
  if(zoom>=12)return {scale:1,opacity:1}
  if(zoom>=8)return {scale:.36+((zoom-8)/4)*.64,opacity:1}
  if(zoom>6){const t=(zoom-6)/2;return {scale:.1+t*.26,opacity:t}}
  return {scale:0,opacity:0}
}
function syncPinScale(){
  if(!map)return
  const {scale,opacity}=pinMetrics(map.getZoom())
  const selectedScale=Math.max(.68,scale)
  host.value?.style.setProperty('--pin-scale',String(scale))
  host.value?.style.setProperty('--pin-opacity',String(opacity))
  host.value?.style.setProperty('--pin-selected-scale',String(selectedScale))
  host.value?.classList.toggle('pins-hidden',opacity===0)
  for(const entry of rendered.values()){
    const active=entry.anchor==='bottom'
    const offsetY=active?-6*selectedScale:0
    if(entry.offsetY!==offsetY){entry.marker.setOffset([0,offsetY]);entry.offsetY=offsetY}
  }
}
function draw(){
  if(!lib||!map)return
  const {scale}=pinMetrics(map.getZoom()),selectedScale=Math.max(.68,scale)
  const markers=props.markers.filter(m=>m.id!==props.draft?.id)
  const used=new Set<string>()
  function item(key:string,anchor:'center'|'bottom',className:string,lon:number,lat:number,draggable=false){
    used.add(key)
    let entry=rendered.get(key)
    if(entry&&(entry.anchor!==anchor||entry.draggable!==draggable)){render(null,entry.node);entry.marker.remove();rendered.delete(key);entry=undefined}
    if(!entry){
      const node=document.createElement('div'),offsetY=anchor==='bottom'?-6*selectedScale:0
      const marker=new lib!.Marker({element:node,anchor,offset:[0,offsetY],draggable}).setLngLat([lon,lat]).addTo(map!)
      node.removeAttribute('role');node.removeAttribute('tabindex');node.removeAttribute('aria-label')
      if(draggable)marker.on('dragend',()=>{const p=marker.getLngLat();emit('point',{lat:p.lat,lon:p.lng})})
      entry={node,anchor,lon,lat,offsetY,sig:'',draggable,marker}
      rendered.set(key,entry)
    }
    const classes=className.split(' ')
    for(const name of ['map-marker','is-selected','is-group-member','is-draft','is-photo','is-dim','is-search','is-nearby','is-active','map-location'])entry.node.classList.toggle(name,classes.includes(name))
    if(entry.lon!==lon||entry.lat!==lat){entry.marker.setLngLat([lon,lat]);entry.lon=lon;entry.lat=lat}
    const offsetY=anchor==='bottom'?-6*selectedScale:0
    if(entry.offsetY!==offsetY){entry.marker.setOffset([0,offsetY]);entry.offsetY=offsetY}
    return entry
  }
  const hasSelection=!!props.selected&&!props.linking
  const domMarkers:Marker[]=[]
  const glMarkers:Marker[]=[]
  markerLookup=new Map(markers.map(m=>[m.id,m]))
  for(const m of markers){
    const selected=m.id===props.selected
    const inGroup=!selected&&!!props.groupMode&&isRelated(m)
    if(selected||inGroup||!styleReady)domMarkers.push(m)
    else glMarkers.push(m)
  }
  if(styleReady){
    ensureClusterLayers()
    const src=map.getSource(clusterSourceId) as GeoJSONSource|undefined
    if(src){
      const features=glMarkers.map(m=>({
        type:'Feature' as const,
        geometry:{type:'Point' as const,coordinates:[m.lon,m.lat]},
        properties:{id:m.id,sprite:ensurePinSprite(m.kind,markerDisplayColor(m.color),m.visited===false)}
      }))
      src.setData({type:'FeatureCollection',features})
    }
    const bgOpacity=hasSelection?0.24:1
    if(map.getLayer(pinSymbolLayer))map.setPaintProperty(pinSymbolLayer,'icon-opacity',hasSelection?bgOpacity:['interpolate',['linear'],['zoom'],5.5,0,6.5,1])
    if(map.getLayer(clusterCircleLayer))map.setPaintProperty(clusterCircleLayer,'circle-opacity',hasSelection?0.22:0.94)
    if(map.getLayer(clusterCountLayer))map.setPaintProperty(clusterCountLayer,'text-opacity',hasSelection?0.28:1)
  }
  for(const m of domMarkers){
    const selected=m.id===props.selected
    const inGroup=!selected&&!!props.groupMode&&isRelated(m)
    const dim=hasSelection&&!selected&&!inGroup
    const entry=item('marker:'+m.id,'center',['map-marker',selected?'is-selected':'',inGroup?'is-group-member':'',dim?'is-dim':''].filter(Boolean).join(' '),m.lon,m.lat)
    const checked=!!props.linking&&inGroup
    const sig=`${m.name}|${m.kind}|${markerDisplayColor(m.color)}|${selected}|${props.picking}|${checked}`
    if(entry.sig!==sig){
      entry.sig=sig
      render(h('button',{type:'button',class:['map-pin',{'is-selected':selected}],style:{backgroundColor:markerDisplayColor(m.color)},'aria-label':m.name,onPointerdown:(e:PointerEvent)=>e.stopPropagation(),onClick:(e:MouseEvent)=>{e.stopPropagation();if(props.picking)emit('point',{lat:m.lat,lon:m.lon});else emit('select',m)}},[h(AppIcon,{name:m.kind}),checked?h(AppIcon,{name:'check',class:'map-link-check'}):null]),entry.node)
    }
  }
  const d=props.draft
  if(d?.coordinate){
    const entry=item('draft','bottom','map-marker is-draft',d.coordinate.lon,d.coordinate.lat,true)
    const sig=`draft|${d.kind}|${markerDisplayColor(d.color)}`
    if(entry.sig!==sig){
      entry.sig=sig
      render(h('span',{class:'map-pin is-draft',style:{backgroundColor:markerDisplayColor(d.color)}},[h(AppIcon,{name:d.kind})]),entry.node)
    }
  }
  if(props.photoPoints?.length){
    const keyOf=({lon,lat}:Coordinate)=>lon+','+lat
    const occupied=new Set(markers.map(keyOf))
    if(d?.coordinate)occupied.add(keyOf(d.coordinate))
    for(const point of props.photoPoints){
      if(!validCoordinate(point))continue
      const key=keyOf(point)
      if(occupied.has(key))continue
      occupied.add(key)
      const {lon,lat}=point
      const entry=item('photo:'+key,'center','map-marker is-photo',lon,lat)
      if(entry.sig===key)continue
      entry.sig=key
      render(h('button',{
        type:'button',class:'map-pin is-photo','aria-label':'照片位置',
        style:{backgroundColor:markerKinds.camera.color},
        onPointerdown:(e:PointerEvent)=>e.stopPropagation(),
        onClick:(e:MouseEvent)=>{e.stopPropagation();emit('point',{lat,lon})}
      },[h(AppIcon,{name:'camera'})]),entry.node)
    }
  }
  for(const p of props.searchResults??[]){
    const cat=p.category??'pin',color=placeColors[cat],icon=placeIcons[cat]
    const entry=item('place:'+p.id,'bottom','map-marker is-search',p.lon,p.lat)
    const sig=`place|${p.name}|${cat}`
    if(entry.sig!==sig){
      entry.sig=sig
      render(h('button',{type:'button',class:'map-pin is-search-result',style:{backgroundColor:color},'aria-label':p.name,onPointerdown:(e:PointerEvent)=>e.stopPropagation(),onClick:(e:MouseEvent)=>{e.stopPropagation();emit('selectPlace',p)}},[h(AppIcon,{name:icon}),h('span',{class:'map-search-label'},p.name)]),entry.node)
    }
  }
  for(const n of props.nearbyResults??[]){
    const color=amenityColors[n.amenity],icon=amenityIcons[n.amenity],active=n.id===props.activeNearbyId
    const entry=item('nearby:'+n.id,'bottom',['map-marker','is-nearby',active?'is-active':''].filter(Boolean).join(' '),n.lon,n.lat)
    const sig=`nearby|${n.name}|${n.amenity}|${active}`
    if(entry.sig!==sig){
      entry.sig=sig
      render(h('button',{type:'button',class:['map-pin','is-search-result','is-nearby-result',{'is-active':active}],style:{backgroundColor:color},'aria-label':n.name,onPointerdown:(e:PointerEvent)=>e.stopPropagation(),onClick:(e:MouseEvent)=>{e.stopPropagation();emit('selectNearby',n)}},[h(AppIcon,{name:icon}),h('span',{class:'map-search-label'},n.name)]),entry.node)
    }
  }
  if(props.location)item('location','center','map-location',props.location.lon,props.location.lat)
  for(const [key,entry] of rendered)if(!used.has(key)){render(null,entry.node);entry.marker.remove();rendered.delete(key)}
}
const ZERO_PADDING={top:0,bottom:0,left:0,right:0}
const SEARCH_PREVIEW_RADIUS_KM=80
const SEARCH_SINGLE_ZOOM=15.2
function fitSearchPreview(points:Coordinate[],sheetHeightPx:number,duration=350){
  if(!points.length||sheetHeightPx<=0)return
  const anchor=points[0]
  const nearby=points.filter(p=>distanceKm(anchor,p)<=SEARCH_PREVIEW_RADIUS_KM)
  const target=nearby.length?nearby:[anchor]
  fitBoundsWithSheet(target,sheetHeightPx,duration,target.length===1?SEARCH_SINGLE_ZOOM:undefined)
}
function fitBoundsWithSheet(points:Coordinate[],sheetHeightPx:number,duration=300,zoom?:number,exactZoom=false){
  if(!points.length)return
  if(!map||!lib){pendingFit={points:[...points],sheetHeightPx,duration,zoom,exactZoom};return}
  map.resize()
  const height=host.value?.clientHeight??0,width=host.value?.clientWidth??0
  let top=sheetHeightPx>0?52:120
  let bottom=sheetHeightPx>0?sheetHeightPx+32:160
  if(props.embedded){
    top=Math.min(36,Math.round(height*.13))
    bottom=sheetHeightPx+top
  }
  if(height-top-bottom<12)bottom=Math.max(36,height-top-12)
  if(height-top-bottom<12||width<=72)return
  const side=Math.min(48,Math.max(24,Math.round(width*.1)))
  const padding={top,bottom,left:side,right:side}
  map.stop()
  const curPad=map.getPadding()
  if(curPad.top||curPad.bottom||curPad.left||curPad.right)map.setPadding(ZERO_PADDING)
  if(points.length===1||(props.embedded&&points.every(p=>p.lat===points[0].lat&&p.lon===points[0].lon))){
    const p=points[0]
    const offset:[number,number]=[0,(top-bottom)/2]
    if(zoom!==undefined){
      const desired=exactZoom?zoom:Math.max(map.getZoom(),zoom)
      const targetZoom=Math.max(map.getMinZoom(),Math.min(map.getMaxZoom(),desired))
      map.easeTo({center:[p.lon,p.lat],zoom:targetZoom,offset,padding:ZERO_PADDING,duration,essential:true})
    }else{
      map.easeTo({center:[p.lon,p.lat],offset,padding:ZERO_PADDING,duration})
    }
    return
  }
  if(!props.embedded&&(height-top-bottom<80||width-side*2<80))return
  const bounds=new lib.LngLatBounds()
  points.forEach(p=>bounds.extend([p.lon,p.lat]))
  map.fitBounds(bounds,{padding,maxZoom:exactZoom&&zoom!==undefined?zoom:17.6,duration,linear:true})
}
function isPointVisible(point:Coordinate,sheetHeightPx:number){
  if(!map||!host.value)return false
  const width=host.value.clientWidth,height=host.value.clientHeight
  const top=sheetHeightPx>0?52:124
  const bottomLimit=sheetHeightPx>0?height-sheetHeightPx-28:height-150
  const side=Math.min(36,Math.max(18,Math.round(width*.06)))
  if(bottomLimit<=top+24||width<=side*2)return false
  const pt=map.project([point.lon,point.lat])
  return pt.x>=side&&pt.x<=width-side&&pt.y>=top&&pt.y<=bottomLimit
}
function visibleMarkerIds():string[]|null {
  const instance=map, container=host.value
  if(!instance||!container||!container.clientWidth||!container.clientHeight)return null
  const {clientWidth:width,clientHeight:height}=container
  const ids:string[]=[]
  for(const m of props.markers){
    const {x,y}=instance.project([m.lon,m.lat])
    if(x>=0&&x<=width&&y>=0&&y<=height)ids.push(m.id)
  }
  return ids
}
function getCamera():Camera|null{
  if(!map)return null
  const p=map.getCenter()
  return {center:[p.lng,p.lat],zoom:map.getZoom(),bearing:map.getBearing(),pitch:map.getPitch(),padding:map.getPadding()}
}
function restoreCamera(cam:Camera,duration=650){pendingFit=undefined;map?.stop();map?.easeTo({...cam,bearing:0,pitch:0,padding:ZERO_PADDING,duration})}
function cancelPendingFit(){pendingFit=undefined}
function stopMovement(){map?.stop()}
function center():Coordinate|null{const p=map?.getCenter();return p?{lat:p.lat,lon:p.lng}:null}
function isDragging(){return !!map?.dragPan.isActive()||!!gesture}
function captureBaseLayers(){
  if(!map||baseLayers)return
  const layers=map.getStyle()?.layers??[]
  baseLayers=layers.filter(l=>l.id!==satLayerId&&!l.id.startsWith('user-')).map(layer=>{
    const vis=map!.getLayoutProperty(layer.id,'visibility')==='none'?'none':'visible'
    const srcLayer='source-layer' in layer?String(layer['source-layer']):''
    if(layer.type==='background'){
      return {id:layer.id,role:'background',visibility:vis,paint:{'background-color':map!.getPaintProperty(layer.id,'background-color')}}
    }
    if(layer.type==='line'&&(layer.id.includes('boundary')||srcLayer==='boundary')){
      return {id:layer.id,role:'boundary',visibility:vis,paint:{'line-color':map!.getPaintProperty(layer.id,'line-color'),'line-opacity':map!.getPaintProperty(layer.id,'line-opacity')}}
    }
    if(layer.type==='symbol'&&!layer.id.includes('oneway')&&map!.getLayoutProperty(layer.id,'text-field')!=null){
      return {
        id:layer.id,
        role:'label',
        water:layer.id.includes('water')||srcLayer.includes('water'),
        visibility:vis,
        paint:{
          'text-color':map!.getPaintProperty(layer.id,'text-color'),
          'text-halo-color':map!.getPaintProperty(layer.id,'text-halo-color'),
          'text-halo-width':map!.getPaintProperty(layer.id,'text-halo-width'),
          'text-halo-blur':map!.getPaintProperty(layer.id,'text-halo-blur')
        }
      }
    }
    return {id:layer.id,role:'street',visibility:vis,paint:{}}
  })
}
function syncBasemap(){
  if(!map||!styleReady)return
  const show=props.basemap==='satellite'
  if(!show&&!baseLayers)return
  captureBaseLayers()
  if(show&&!map.getSource(satSourceId)){
    map.addSource(satSourceId,{type:'raster',tiles:['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],tileSize:256,maxzoom:18})
    const firstOverlay=baseLayers?.find(l=>l.role==='boundary'||l.role==='label')?.id
    map.addLayer({id:satLayerId,type:'raster',source:satSourceId,paint:{'raster-opacity':1,'raster-fade-duration':180}},firstOverlay)
  }
  if(map.getLayer(satLayerId))map.setLayoutProperty(satLayerId,'visibility',show?'visible':'none')
  for(const item of baseLayers??[]){
    if(!map.getLayer(item.id))continue
    if(show){
      if(item.role==='background'){
        map.setLayoutProperty(item.id,'visibility','visible')
        map.setPaintProperty(item.id,'background-color','#0b1622')
      }else if(item.role==='street'){
        map.setLayoutProperty(item.id,'visibility','none')
      }else if(item.role==='boundary'){
        map.setLayoutProperty(item.id,'visibility',item.visibility)
        map.setPaintProperty(item.id,'line-color','rgba(255, 255, 255, 0.45)')
        map.setPaintProperty(item.id,'line-opacity',0.7)
      }else{
        map.setLayoutProperty(item.id,'visibility',item.visibility)
        map.setPaintProperty(item.id,'text-color',item.water?'#dbeafe':'#f8fafc')
        map.setPaintProperty(item.id,'text-halo-color','rgba(7, 17, 29, 0.85)')
        map.setPaintProperty(item.id,'text-halo-width',1.4)
        map.setPaintProperty(item.id,'text-halo-blur',0.5)
      }
    }else{
      map.setLayoutProperty(item.id,'visibility',item.visibility)
      for(const [prop,val] of Object.entries(item.paint))map.setPaintProperty(item.id,prop,val)
    }
  }
}
function showTrack(points:[number,number][],others:[number,number][][]=[] ,overview=false){
  if(!map||!styleReady||points.length<2)return
  const data:import('geojson').FeatureCollection={type:'FeatureCollection',features:[
    {type:'Feature',properties:{},geometry:{type:'LineString',coordinates:points}},
    ...others.map(coordinates=>({type:'Feature' as const,properties:{},geometry:{type:'LineString' as const,coordinates}})),
    ...(overview?[]:[points[0],points[points.length-1]]).map((coordinates,i)=>({
      type:'Feature' as const,properties:{color:i?'#db6635':'#2C5601'},geometry:{type:'Point' as const,coordinates}
    }))
  ]}
  const source=map.getSource<GeoJSONSource>('hike')
  if(source){source.setData(data);return}
  map.addSource('hike',{type:'geojson',data})
  for(const [id,color,width] of [['border','#142800',8],['line','#5DE372',4.5]] as const){
    map.addLayer({id:'hike-'+id,type:'line',source:'hike',filter:['==',['geometry-type'],'LineString'],
      layout:{'line-join':'round','line-cap':'round'},paint:{'line-color':color,'line-width':width}})
  }
  map.addLayer({id:'hike-ends',type:'circle',source:'hike',filter:['==',['geometry-type'],'Point'],
    paint:{'circle-radius':6,'circle-color':['get','color'],'circle-stroke-width':2,'circle-stroke-color':'white'}})
}
function clearTrack(){
  const source=map?.getSource<GeoJSONSource>('hike')
  if(source)source.setData({type:'FeatureCollection',features:[]})
}
function showAreas(areas:readonly {id:string;name:string;bounds:[number,number,number,number];pending:boolean}[]){
  if(!map||!styleReady)return
  const data:import('geojson').FeatureCollection={type:'FeatureCollection',features:areas.map(a=>{
    const [w,s,e,n]=a.bounds
    return {type:'Feature',properties:{id:a.id,name:a.name,color:a.pending?'#d38a20':'#2C5601'},geometry:{type:'Polygon',coordinates:[[[w,s],[e,s],[e,n],[w,n],[w,s]]]}}
  })}
  const source=map.getSource<GeoJSONSource>('route-areas')
  if(source){source.setData(data);return}
  map.addSource('route-areas',{type:'geojson',data})
  map.addLayer({id:'route-areas-fill',type:'fill',source:'route-areas',paint:{'fill-color':['get','color'],'fill-opacity':.19}})
  map.addLayer({id:'route-areas-edge',type:'line',source:'route-areas',paint:{'line-color':['get','color'],'line-width':2}})
  map.on('click','route-areas-fill',e=>{
    if(!map||props.picking||props.detail||props.linking)return
    if(clusterLayersReady&&map.queryRenderedFeatures(e.point,{layers:[clusterCircleLayer,pinSymbolLayer]}).length)return
    const id=e.features?.[0]?.properties?.id
    if(id)emit('selectArea',String(id))
  })
}
defineExpose({showTrack,clearTrack,showAreas,fitBoundsWithSheet,fitSearchPreview,isPointVisible,visibleMarkerIds,getCamera,restoreCamera,cancelPendingFit,stopMovement,center,isDragging})
onMounted(async()=>{
  const start=performance.now()
  try{
    const [sdk]=await Promise.all([import('maplibre-gl'),import('maplibre-gl/dist/maplibre-gl.css')])
    if(!alive||!host.value)return
    lib=sdk
    const photo=props.photoPoints?.find(validCoordinate)
    map=new sdk.Map({container:host.value,style:'https://tiles.openfreemap.org/styles/liberty',center:photo?[photo.lon,photo.lat]:[120.3,31.57],zoom:photo?15:10,minZoom:0,maxZoom:19,maxPitch:0,dragRotate:false,pitchWithRotate:false,touchPitch:false,renderWorldCopies:false,attributionControl:false,pixelRatio:Math.min(window.devicePixelRatio||1,2),fadeDuration:0,dragPan:{linearity:0.92,maxSpeed:4000,deceleration:520,easing:t=>1-Math.pow(1-t,3.6)}})
    map.touchZoomRotate.disableRotation()
    map.keyboard.disableRotation()
    let cameraReady=false
    function signalCameraReady(){
      if(cameraReady||!host.value)return
      if(props.embedded&&(!host.value.clientHeight||!host.value.clientWidth))return
      cameraReady=true
      emit('cameraReady')
    }
    signalCameraReady()
    map.once('load',()=>{
      if(!map||!alive)return
      styleReady=true
      syncBasemap();syncPinScale();draw();emit('status','');emit('ready',Math.round(performance.now()-start))
    })
    let userZoomStart:number|null=null
    let userZoomApplied:'in'|'out'|null=null
    map.on('zoomstart',e=>{
      if(e.originalEvent&&map){userZoomStart=map.getZoom();userZoomApplied=null}
      else{userZoomStart=null;userZoomApplied=null}
    })
    map.on('zoom',()=>{
      syncPinScale()
      if(!map||userZoomStart===null)return
      const delta=map.getZoom()-userZoomStart
      if(delta>=0.18&&userZoomApplied!=='in'){userZoomApplied='in';emit('zoomAction','in')}
      else if(delta<=-0.18&&userZoomApplied!=='out'){userZoomApplied='out';emit('zoomAction','out')}
    })
    map.on('zoomend',()=>{userZoomStart=null;userZoomApplied=null})
    map.on('moveend',event=>{
      if(props.embedded&&event.originalEvent)emit('viewportChange')
      emit('settled')
    })
    if(pendingFit){const fit=pendingFit;pendingFit=undefined;fitBoundsWithSheet(fit.points,fit.sheetHeightPx,fit.duration,fit.zoom,fit.exactZoom)}
    map.on('error',()=>emit('status','底图加载异常，请检查网络'))
    map.on('dragstart',()=>{dragged=true;stop()})
    map.on('dragend',()=>emit('settled'))
    map.on('click',event=>{
      if(!map||dragged||Date.now()-pressedAt<=350)return
      const target=event.originalEvent.target
      if(target instanceof Element&&target.closest('.maplibregl-marker,.maplibregl-ctrl'))return
      if(clusterLayersReady){
        const hit=map.queryRenderedFeatures(event.point,{layers:[clusterCircleLayer,pinSymbolLayer]})
        if(hit.length)return
      }
      if(props.picking)emit('point',{lat:event.lngLat.lat,lon:event.lngLat.lng})
      else if(props.detail)emit('blank')
    })
    const canvas=map.getCanvas()
    canvas.addEventListener('pointerdown',down,{passive:true});canvas.addEventListener('pointermove',move,{passive:true})
    canvas.addEventListener('pointerup',stop,{passive:true});canvas.addEventListener('pointercancel',stop,{passive:true});canvas.addEventListener('pointerleave',stop,{passive:true})
    observer=new ResizeObserver(()=>{map?.resize();signalCameraReady()});observer.observe(host.value)
    syncPinScale();draw()
  }catch(e){if(alive)emit('status',e instanceof Error?e.message:'地图加载失败')}
})
watch(()=>props.basemap,syncBasemap)
watch(()=>[props.markers,props.selected,props.relatedIds,props.groupMode,props.linking,props.draft,props.photoPoints,props.searchResults,props.nearbyResults,props.activeNearbyId,props.location,props.picking],draw,{deep:true})
onBeforeUnmount(()=>{alive=false;styleReady=false;clusterLayersReady=false;baseLayers=null;stop();observer?.disconnect();clearMarkers();map?.remove()})
</script>
<template><div ref="host" class="map-canvas" aria-label="地图"></div></template>
