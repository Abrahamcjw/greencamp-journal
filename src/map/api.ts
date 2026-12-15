import type { CatchPage, CatchRecord as CatchPost } from '../../shared/catches.ts'
import { api, ApiError } from '../api/client.ts'
import { mediaIds, uploadDraft, type MediaDraft } from '../ui/media.ts'
import type { MapResponse,MapData,Group,Marker,MarkerCreate,MarkerWrite,MarkerCreated,MarkerRecord,CatchRecord,CatchWrite,CatalogItem,EquipmentChoice,UsageKind,Usage,TimelineResponse,GlobalSearchResult,SummaryStats,MediaLibraryItem,PageResult } from './types.ts'
import type { RigItem, RigWrite } from '../../shared/rigs.ts'
import type { AmenityType, Coordinate, NearbyAmenity, PlaceResult } from '../../shared/coordinates.ts'
import type { EquipmentType } from '../../shared/equipment.ts'
const e=encodeURIComponent
const marker=(id:string)=>'/markers/'+e(id)
const usage=(id:string,kind:UsageKind,link?:string)=>marker(id)+'/'+kind+(link?'/'+e(link):'')
// A failed or uncertain request may be retried with the same payload and request key.
// A changed payload is a separate user action. Only one write is in progress per editor.
export function createMapWriter(){
  let pending:{signature:string;key:string}|undefined
  return async function write<T>(path:string,method:string,body?:unknown):Promise<T>{
    const signature=JSON.stringify([path,method,body])
    if(pending?.signature!==signature)pending={signature,key:crypto.randomUUID()}
    try{
      const result=await api.request<T>(path,{method,body,requestKey:pending.key})
      pending=undefined
      return result
    }catch(error){
      if(error instanceof ApiError&&error.status>=400&&error.status<500)pending=undefined
      throw error
    }
  }
}
export const mapReads={
  photoPlaces:(id:string,radius:number,signal:AbortSignal)=>
    api.request<{items:(Coordinate & {distance_m:number;photos:number})[]}>(
      '/records/photo-places?' + new URLSearchParams({marker_id:id,radius:String(radius)}), {signal}),
  async map():Promise<MapData>{
    const data=await api.request<MapResponse>('/map')
    return {...data,markers:data.markers.map(m=>({...m,visited:m.visited===1}))}
  },
  geocode:async(q:string,center?:Coordinate|null,signal?:AbortSignal)=>{
    const params=new URLSearchParams({q})
    if(center){params.set('lat',String(center.lat));params.set('lon',String(center.lon))}
    return (await api.request<{items:PlaceResult[]}>('/map/geocode?'+params.toString(),{signal})).items
  },
  nearby:async(center:Coordinate,type:AmenityType,radius?:number,signal?:AbortSignal)=>{
    const params=new URLSearchParams({lat:String(center.lat),lon:String(center.lon),type})
    if(radius)params.set('radius',String(radius))
    return (await api.request<{items:NearbyAmenity[];type:AmenityType;radius:number}>('/map/nearby?'+params.toString(),{signal}))
  },
  record:(id:string)=>api.request<MarkerRecord>(marker(id)+'/record'),
  summary:()=>api.request<SummaryStats>('/summary'),
  catches:(params:URLSearchParams,signal?:AbortSignal)=>api.request<CatchPage>('/catches?'+params,{signal}),
  catchPost:(id:string)=>api.request<CatchPost>('/catches/'+e(id)+'?offset_minutes='+(-new Date().getTimezoneOffset())),
  timeline:(limit=200,offset=0)=>api.request<TimelineResponse>(`/records/timeline?limit=${limit}&offset=${offset}`),
  rigs:async(limit=200,offset=0)=>(await api.request<PageResult<RigItem>>(`/rigs?limit=${limit}&offset=${offset}`)).items,
  rig:(id:string)=>api.request<RigItem>('/rigs/'+e(id)),
  mediaLibrary:(limit=48,offset=0)=>api.request<PageResult<MediaLibraryItem>>(`/media?limit=${limit}&offset=${offset}`),
  search:(q:string,signal?:AbortSignal)=>api.request<GlobalSearchResult>('/search?'+new URLSearchParams({q}).toString(),{signal}),
  species:async()=>(await api.request<{items:CatalogItem[]}>('/species?limit=200')).items,
  techniques:async()=>(await api.request<{items:CatalogItem[]}>('/techniques?limit=200')).items,
  equipment:async()=>(await api.request<{items:EquipmentChoice[]}>('/equipment/dex?limit=200')).items
}
export function mapWrites(write=createMapWriter()){
  return {
    createMarker:(body:MarkerCreate)=>write<MarkerCreated>('/markers','POST',body),
    patchMarker:(id:string,body:Partial<MarkerWrite & Pick<Marker,'lat'|'lon'>>)=>write<Marker>(marker(id),'PATCH',body),
    deleteMarker:(id:string)=>write<{id:string}>(marker(id),'DELETE'),
    createGroup:(name:string)=>write<Group>('/groups','POST',{name}),
    renameGroup:(id:string,name:string)=>write<{id:string;name:string}>('/groups/'+e(id),'PATCH',{name}),
    deleteGroup:(id:string)=>write('/groups/'+e(id),'DELETE'),
    locations:(id:string,marker_ids:string[])=>write('/groups/'+e(id)+'/locations','PUT',{marker_ids}),
    notes:(id:string,notes:string)=>write(marker(id)+'/record','PATCH',{notes}),
    addPhotos:(id:string,media_ids:string[])=>write(marker(id)+'/media','POST',{media_ids}),
    removePhoto:(id:string,key:string)=>write(marker(id)+'/media/'+e(key),'DELETE'),
    cover:(id:string,key:string)=>write(marker(id)+'/record','PATCH',{cover_media_link_id:key}),
    saveCatch:(markerId:string|null|undefined,id:string|undefined,body:CatchWrite)=>id?write<CatchRecord>('/catches/'+e(id),'PATCH',body):markerId?write<CatchRecord>(marker(markerId)+'/catches','POST',body):write<CatchRecord>('/catches','POST',body),
    deleteCatch:(id:string)=>write('/catches/'+e(id),'DELETE'),
    catalog:(kind:'species'|'techniques',name:string)=>write<CatalogItem>('/'+kind,'POST',{name}),
    saveRig:(...[id,body]:[string|undefined,RigWrite]|[string,{cover_media_id:string}])=>id?write<Pick<RigItem,'id'|'name'|'rig_type'>>('/rigs/'+e(id),'PATCH',body):write<Pick<RigItem,'id'|'name'|'rig_type'>>('/rigs','POST',body),
    deleteRig:(id:string)=>write<{id:string}>('/rigs/'+e(id),'DELETE'),
    createEquipment:(title:string,equipment_type:EquipmentType)=>write<{id:string}>('/equipment','POST',{title,equipment_type}),
    selectUsage:(id:string,kind:UsageKind,ids:string[])=>write<{items:Usage[]}>(usage(id,kind),'PUT',{[kind==='equipment'?'equipment_ids':'technique_ids']:ids}),
    patchUsage:(id:string,kind:UsageKind,link:string,body:{name:string;note:string;photo_media_id:string|null})=>write(usage(id,kind,link),'PATCH',body),
    deleteUsage:(id:string,kind:UsageKind,link:string)=>write(usage(id,kind,link),'DELETE')
  }
}
export async function uploadPhotos(items:MediaDraft[],update:(items:MediaDraft[])=>void){
  const next=[...items]
  const results=await Promise.allSettled(next.map(async(item,i)=>{
    next[i]=await uploadDraft(item)
    update([...next])
  }))
  const failed=results.find((r):r is PromiseRejectedResult=>r.status==='rejected')
  if(failed)throw failed.reason
  return mediaIds(next)
}
