import type { Coordinate } from '../../shared/coordinates.ts'
import type { EquipmentType, EquipmentStatus } from '../../shared/equipment.ts'
import { markerKinds, markerColors, matchMarkerQuery, scoreMarkerQuery, type MarkerKind, type MarkerActivity } from '../../shared/markers.ts'
import type { MediaDraft } from '../ui/media.ts'

export { markerKinds, markerColors, matchMarkerQuery, scoreMarkerQuery, type MarkerKind }
export interface Marker extends Coordinate, Partial<Omit<MarkerActivity,'visited'>> {id:string;group_id:string;name:string;kind:MarkerKind;color:string;thumbnail_media_id:string|null;removed_at:string|null;created_at?:string|null;visited?:boolean}
export interface Group {id:string;name:string;date:string;cover_media_link_id:string|null;marker_count:number}
export type MapResponse = Omit<MapData,'markers'> & {markers:(Omit<Marker,'visited'> & MarkerActivity)[]}
export interface LocationLink {group_id:string;marker_id:string}
export interface MapData {groups:Group[];markers:Marker[];group_location_links:LocationLink[]}
export interface MarkerDraft {id?:string;name:string;kind:MarkerKind;color:string;groupId:string;newGroupName:string;coordinate:Coordinate|null;photos:MediaDraft[]}
export type MarkerWrite={name:string;kind:MarkerKind;color:string;group_id?:string|null;new_group_name?:string;visited?:0|1|null}
export type MarkerCreate=MarkerWrite&Coordinate&{media_id?:string;trail_id?:string}
export type MarkerCreated={marker_id:string;group_id:string}
export interface LocationSnapshot extends Coordinate {id:string;group_id:string;name:string;kind:MarkerKind;color:string}
export interface GroupPhoto {id:string;media_id:string;marker_id:string|null;position:number;filename:string|null;content_type:string;width:number|null;height:number|null;time:string|null;lat:number|null;lon:number|null}
export interface CatchRecord {id:string;preset_species_id?:string|null;cover_media_id?:string|null;group_id:string;name:string;raw_name?:string;species_id:string|null;length_cm:number|null;weight_g:number|null;spot_id:string|null;spot_snapshot:LocationSnapshot|null;note:string;media_ids:string[];loadout_version_id:string|null;loadout?:{id:string;version_id:string;version_number:number;title:string}|null;marker_id?:string|null;technique_id?:string|null;technique_name?:string|null;technique_rig_type?:string|null;occurred_at?:string|null;created_at?:string|null;marker_name?:string|null;marker_kind?:MarkerKind|null;marker_color?:string|null;group_name?:string|null}
export type CatchWrite=Pick<CatchRecord,'name'|'species_id'|'length_cm'|'weight_g'|'spot_id'|'note'|'media_ids'>&{occurred_at?:string|null;marker_id?:string|null;technique_id?:string|null;loadout_version_id?:string|null}
export interface MediaLibraryItem {id:string;media_id:string;filename:string|null;content_type:string;width:number|null;height:number|null;time:string|null;lat:number|null;lon:number|null}
export interface PageResult<T> {items:T[];total:number;has_more:boolean;next_offset:number}
export interface SummaryStats {trails:number;markers:number;catches:number;records:number;rigs:number;equipment:number;loadouts:number}
export interface TimelineItem {id:string;type:'record'|'catch'|'rig'|'marker';occurred_at:string;title:string;subtitle:string;marker_id:string|null;marker_name:string|null;marker_kind:MarkerKind|null;marker_color:string|null;group_id:string;group_name:string|null;media_ids:string[];length_cm?:number|null;weight_g?:number|null;species_id?:string|null;catch_id?:string;rig_id?:string;rigs?:{id:string;name:string;rig_type:string}[]}
export interface TimelineResponse {items:TimelineItem[];counts:{all:number;record:number;catch:number;rig:number;marker:number};total?:number;has_more?:boolean;next_offset?:number}
export interface GlobalSearchResult {
  posts:{id:string;date:string|null;body:string}[]
  trails:{id:string;name:string}[]
  query:string
  markers:{id:string;group_id:string;name:string;kind:MarkerKind;color:string;group_name:string|null}[]
  catches:{id:string;name:string;group_id:string;marker_id:string|null;marker_name:string|null;occurred_at:string;media_id:string|null}[]
  rigs:{id:string;name:string;subtitle:string}[]
  equipment:{id:string;title:string;equipment_type:string;brand:string;status:string}[]
  records:{marker_id:string;group_id:string;marker_name:string;marker_color:string;notes:string;created_at:string}[]
}
export type UsageKind='equipment'|'techniques'
export interface Usage {id:string;group_id:string;name:string;note:string;photo_media_id:string|null;equipment_id?:string;technique_id?:string;removed_at?:string|null}
export interface CatalogItem {id:string;name:string}
export interface EquipmentChoice {id:string;title:string;equipment_type:EquipmentType;status:EquipmentStatus;main_media_id:string|null;removed_at:string|null}
export interface TripDetail {group:Omit<Group,'marker_count'>&{notes:string;location_snapshots:LocationSnapshot[];loadout_version_id:string|null};media:GroupPhoto[];catches:CatchRecord[];equipment:Usage[];techniques:Usage[]}
export type MarkerRecord = Pick<TripDetail,'media'|'catches'|'equipment'|'techniques'> & {marker:Marker;group:{id:string;name:string;date:string};notes:string;cover_media_link_id:string|null}
export function members(data:MapData,groupId:string):Marker[]{
  const linked=new Set(data.group_location_links.filter(l=>l.group_id===groupId).map(l=>l.marker_id))
  return data.markers.filter(m=>m.group_id===groupId||linked.has(m.id))
}
export function filterMarkers(data:MapData,groupId:string,kind:MarkerKind|'all',query=''):Marker[]{
  const list=groupId==='all'?data.markers:members(data,groupId)
  const q=query.trim()
  const filtered=list.filter(m=>kind==='all'||m.kind===kind)
  if(!q)return filtered
  return filtered
    .map(m=>({m,score:scoreMarkerQuery(m,data.groups.find(g=>g.id===m.group_id)?.name,q)}))
    .filter(item=>item.score>0)
    .sort((a,b)=>b.score-a.score)
    .map(item=>item.m)
}
export type MapFilters = { group: string; kind: MarkerKind | 'all'; visit: 'all' | 'unvisited' | 'visited' }
export const allMarkers: MapFilters = { group: 'all', kind: 'all', visit: 'all' }

function visitState(marker: Marker) {
  return marker.visited === false ? 'unvisited' : 'visited'
}
export function matchingMarkers(data: MapData, filters: MapFilters) {
  const list = filterMarkers(data, filters.group, filters.kind)
  return filters.visit === 'all' ? list : list.filter(m => visitState(m) === filters.visit)
}
export function mapChoiceCounts(data: MapData, filters: MapFilters, field: keyof MapFilters) {
  const matches = matchingMarkers(data, {...filters, [field]: 'all'})
  const counts: Record<string,number> = Object.create(null)
  function add(id: string) { counts[id] = (counts[id] ?? 0) + 1 }
  if (field === 'group') {
    const owners = new Map(matches.map(m => [m.id, m.group_id]))
    for (const m of matches) add(m.group_id)
    for (const link of data.group_location_links) {
      if (owners.has(link.marker_id) && owners.get(link.marker_id) !== link.group_id) add(link.group_id)
    }
  } else {
    for (const m of matches) add(field === 'visit' ? visitState(m) : m.kind)
  }
  return counts
}
export function markerPhoto(m:Marker):MediaDraft|undefined{return m.thumbnail_media_id?{key:m.thumbnail_media_id,media_id:m.thumbnail_media_id}:undefined}
export function groupPhoto(p:GroupPhoto):MediaDraft {
  return {key:p.id,media_id:p.media_id,filename:p.filename,metadata:{filename:p.filename??undefined,width:p.width??undefined,height:p.height??undefined,time:p.time??undefined,lat:p.lat??undefined,lon:p.lon??undefined}}
}
