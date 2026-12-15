import { api, ApiError } from '../api/client.ts'
import { uploadDraft, equipmentMedia, type MediaDraft } from '../ui/media.ts'
import type { EquipmentStatus, EventType } from '../../shared/equipment.ts'
import type { LibraryKind, LibraryPage } from './library.ts'
import type { TripDetail } from '../map/types.ts'
import { equipmentBody, type EquipmentDraft, type Equipment, type EquipmentDetail, type Owner, type Loadout, type LoadoutList, type Relation, type loadoutBody } from './model.ts'
const encode=encodeURIComponent
const equipment=(id:string)=>'/equipment/'+encode(id)
const loadout=(id:string)=>'/loadouts/'+encode(id)

export function createEquipmentWriter(client:Pick<typeof api,'request'>=api){
  let pending:{signature:string;key:string}|undefined
  return async function write<T>(path:string,method:string,body?:unknown):Promise<T>{
    const signature=JSON.stringify([path,method,body])
    if(pending?.signature!==signature)pending={signature,key:crypto.randomUUID()}
    const key=pending.key
    try{const result=await client.request<T>(path,{method,body,requestKey:key});if(pending?.key===key)pending=undefined;return result}
    catch(e){if(pending?.key===key&&e instanceof ApiError&&e.status>=400&&e.status<500)pending=undefined;throw e}
  }
}
export function equipmentReads(client:Pick<typeof api,'request'>=api){
  return {
    browse:(kind:LibraryKind,params:URLSearchParams,signal?:AbortSignal)=>
      client.request<LibraryPage>((kind==='rig'?'/rigs?':'/equipment/dex?')+params,{signal}),
    list:async(limit=200,offset=0)=>(await client.request<{items:Equipment[]}>(`/equipment/dex?limit=${limit}&offset=${offset}`)).items,
    owners:async()=>(await client.request<{items:Owner[]}>('/equipment/owners')).items,
    detail:(id:string)=>client.request<EquipmentDetail>(equipment(id)),
    loadouts:async(limit=200,offset=0)=>(await client.request<{items:LoadoutList[]}>(`/loadouts/dex?limit=${limit}&offset=${offset}`)).items,
    loadout:(id:string)=>client.request<Loadout>(loadout(id)),
    records:async(kind:'trips'|'catches')=>(await client.request<{items:Relation[]}>('/'+kind+'?limit=200')).items,
    trip:(id:string)=>client.request<TripDetail>('/trips/'+encode(id))
  }
}
export function equipmentWrites(write=createEquipmentWriter()){
  return {
    save:(id:string|undefined,draft:EquipmentDraft,photos:MediaDraft[],original?:Equipment)=>write<{id:string}>(id?equipment(id):'/equipment',id?'PATCH':'POST',{...equipmentBody(draft,original),media:equipmentMedia(photos)}),
    media:(id:string,photos:MediaDraft[])=>write<{id:string}>(equipment(id),'PATCH',{media:equipmentMedia(photos)}),
    remove:(id:string)=>write(equipment(id),'DELETE'),
    event:(id:string,event_type:EventType,occurred_at:string,notes:string)=>write(equipment(id)+'/events','POST',{event_type,occurred_at,notes}),
    status:(id:string,status:EquipmentStatus,occurred_at:string,notes:string)=>write(equipment(id)+'/events','POST',{status,occurred_at,notes}),
    owner:(id:string|undefined,name:string)=>write<{id:string}>(id?'/equipment/owners/'+encode(id):'/equipment/owners',id?'PATCH':'POST',{name:name.trim()}),
    loadout:(id:string|undefined,body:ReturnType<typeof loadoutBody>)=>write<{id:string;version_id:string}>(id?loadout(id)+'/versions':'/loadouts','POST',body),
    removeLoadout:(id:string)=>write(loadout(id),'DELETE'),
    link:(id:string,kind:'trips'|'catches',record:string)=>write(loadout(id)+'/'+kind+'/'+encode(record),'PUT')
  }
}
export async function uploadEquipmentPhotos(items:MediaDraft[],update:(items:MediaDraft[])=>void){
  const next=[...items]
  for(let i=0;i<next.length;i++){next[i]=await uploadDraft(next[i]);update([...next])}
  return next
}
