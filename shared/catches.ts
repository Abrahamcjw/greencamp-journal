import type { MemoryPhoto } from './memory-posts.ts'
import type { MarkerKind } from './markers.ts'
import type { EquipmentType } from './equipment.ts'
import { presetSpecies } from './species.ts'
import { validDate } from './time.ts'

export interface CatchWrite {
  preset_species_id: string
  owner_id: string | null
  media_ids: string[]
  offset_minutes?: number
  cover_media_id?: string
  equipment_ids?: string[]
  rig_ids?: string[]
  marker_id?: string | null
  length_cm?: number | null
  weight_g?: number | null
  note?: string
}

export interface CatchRig {
  id: string
  name: string
  notes: string
  rig_type: string
  removed_at: string | null
  cover_media_id: string | null
}

export interface CatchEquipment {
  id: string
  title: string
  equipment_type: EquipmentType
  main_media_id: string | null
  removed_at: string | null
}

export interface CatchRecord extends Required<Omit<CatchWrite, 'preset_species_id' | 'cover_media_id' | 'offset_minutes'>> {
  id: string
  name: string
  raw_name: string
  preset_species_id: string | null
  species_id: string | null
  owner_name: string | null
  photos: MemoryPhoto[]
  cover_media_id: string | null
  marker_name: string | null
  marker_kind: MarkerKind | null
  marker_color: string | null
  marker_lat: number | null
  marker_lon: number | null
  marker_removed_at: string | null
  marker_group_id: string | null
  group_id: string
  group_name: string | null
  spot_id: string | null
  spot_snapshot: {id:string; group_id:string; name:string; kind:MarkerKind; color:string; lat:number; lon:number} | null
  loadout_version_id: string | null
  technique_id: string | null
  technique_name: string | null
  technique_rig_type: string | null
  equipment: CatchEquipment[]
  rigs: CatchRig[]
  occurred_at: string | null
  ended_at: string | null
  created_at: string | null
}

export interface CatchPage {
  items: CatchRecord[]
  total: number
  has_more: boolean
  next_offset: number
  last_owner_id: string | null
  counts: Record<'owner_id'|'preset_species_id'|'group_id', Record<string,number>>
  dates: string[]
}

export const catchFields = ['preset_species_id','owner_id','marker_id','length_cm','weight_g','note','media_ids','offset_minutes','cover_media_id','equipment_ids','rig_ids'] as const
export { catchPageSize } from './pagination.ts'

export function validCatchOffset(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && Math.abs(value) <= 840
}

// Compare unzoned EXIF times using the device offset, without assigning it to the original photo.
export function catchStamp(raw?: string | null, offsetMinutes?: number): {value:string; ms:number} | null {
  if (!raw) return null
  const value = raw.trim().replace(/^(\d{4}):(\d\d):(\d\d) /, '$1-$2-$3T').replace(' ', 'T')
  if (!validDate(value.slice(0,10)) || !/^\d{4}-\d\d-\d\d(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(Z|[+-]\d\d:\d\d)?)?$/.test(value)) return null
  const zoned = /(Z|[+-]\d\d:\d\d)$/.test(value)
  const ms = zoned ? Date.parse(value)
    : Date.parse(value.includes('T') ? value+'Z' : value) - (offsetMinutes ?? -new Date().getTimezoneOffset()) * 60_000
  return Number.isFinite(ms) ? {value, ms} : null
}

export function catchTimeRange(times: readonly (string | null | undefined)[], offsetMinutes = -new Date().getTimezoneOffset()) {
  let first = Infinity, last = -Infinity
  let occurred_at: string | null = null, ended_at: string | null = null
  for (const raw of times) {
    const stamp = catchStamp(raw, offsetMinutes)
    if (!stamp) continue
    const {ms,value} = stamp
    if (ms < first) { first = ms; occurred_at = value }
    if (ms > last) { last = ms; ended_at = value }
  }
  return {occurred_at, ended_at}
}

export function catchWriteError(data: Partial<CatchWrite>, creating: boolean): string | null {
  const validId = (v: unknown): v is string => typeof v === 'string' && !!v.trim() && v.length <= 128
  if ((creating || data.preset_species_id !== undefined) && !presetSpecies.some(s => s.id === data.preset_species_id)) return '请选择预设鱼种'
  if ((creating || data.owner_id != null) && !validId(data.owner_id)) return '请选择角色'
  if (data.marker_id != null && !validId(data.marker_id)) return '标点编号无效'
  if (data.offset_minutes !== undefined && !validCatchOffset(data.offset_minutes)) return '时区偏移无效'
  if (data.note !== undefined && typeof data.note !== 'string') return '备注无效'
  for (const n of [data.length_cm,data.weight_g]) if (n != null && (!Number.isFinite(n) || n < 0)) return '体长和重量须为非负数'
  if ((creating || data.media_ids !== undefined) && !data.media_ids?.length) return '渔获至少需要一张图片'
  for (const ids of [data.media_ids, data.equipment_ids, data.rig_ids]) {
    if (ids !== undefined && (!Array.isArray(ids) || !ids.every(validId) || new Set(ids).size !== ids.length)) return '关联编号无效或重复'
  }
  if (data.cover_media_id !== undefined && (!validId(data.cover_media_id) || (data.media_ids && !data.media_ids.includes(data.cover_media_id)))) return '封面须选用本条渔获的图片'
  return null
}

export interface SpeciesMapScope {
  speciesId: string
  name: string
  ids: string[]
  markerId?: string
  total: number
  counts: Record<string, number>
}
