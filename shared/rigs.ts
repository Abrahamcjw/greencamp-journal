import { outdoorTypes, typeLabels, type EquipmentType } from './equipment.ts'
import type { MemoryPhoto } from './memory-posts.ts'

export const listTypes = ['hiking','camping','overnight','general'] as const
export const rigTypes = [...listTypes,
  'texas',
  'carolina',
  'dropshot',
  'wacky',
  'weightless',
  'jighead',
  'ned',
  'neko',
  'free',
  'jika',
  'tokyo',
  'shaky',
  'splitshot',
  'hardbait',
  'spoon',
  'custom'
] as const

export type RigType = typeof rigTypes[number]

export function isValidRigType(value: string): boolean {
  return value === '' || (rigTypes as readonly string[]).includes(value)
}

export const rigTypeLabels: Record<RigType | 'fly', string> = {
  hiking:'徒步',camping:'露营',overnight:'重装徒步',general:'通用',
  texas: '德州钓组',
  carolina: '卡罗莱纳钓组',
  dropshot: '倒钓钓组',
  wacky: 'Wacky 钓组',
  weightless: '无铅钓组',
  jighead: '铅头钩钓组',
  ned: 'Ned 钓组',
  neko: 'Neko 钓组',
  free: 'Free Rig',
  jika: 'Jika Rig',
  tokyo: 'Tokyo Rig',
  shaky: 'Shaky Head',
  splitshot: '咬铅钓组',
  hardbait: '硬饵/米诺',
  spoon: '亮片/铁板',
  fly: '飞蝇钩',
  custom: '自定义'
}

export const rigSlotLabels = {
  pack:typeLabels.pack,shelter:typeLabels.shelter,sleep:typeLabels.sleep,kitchen:typeLabels.kitchen,clothing:typeLabels.clothing,footwear:typeLabels.footwear,trekking:typeLabels.trekking,lighting:typeLabels.lighting,other:typeLabels.other,
  lure:'拟饵',hook:'配钩',weight:'配重',jighead:'铅头钩',leader:'前导线',accessories:'其他配件'}
export type RigSlot = keyof typeof rigSlotLabels
export const rigSlotTypes:Record<RigSlot,EquipmentType> = {
  pack:'pack',shelter:'shelter',sleep:'sleep',kitchen:'kitchen',clothing:'clothing',footwear:'footwear',trekking:'trekking',lighting:'lighting',other:'other',
  lure:'lure',hook:'accessory',weight:'accessory',jighead:'accessory',leader:'leader',accessories:'accessory'
}
export function rigSlots(type:string|null):RigSlot[] {
  if (listTypes.some(t=>t===type)) return [...outdoorTypes]
  const slots:RigSlot[] = []
  if(type&&isValidRigType(type)) {
    slots.push('lure')
    if (['jighead','ned','shaky'].includes(type)) slots.push('jighead')
    else if (!['hardbait','spoon'].includes(type)) {
      slots.push('hook')
      if(type!=='weightless') slots.push('weight')
    }
  }
  return [...slots,'leader','accessories']
}
export function rigMultiple(type:string|null,slot:RigSlot) {
  return (listTypes.some(t=>t===type)&&outdoorTypes.some(k=>k===slot))||slot==='accessories'||(type==='custom'&&['lure','hook','weight'].includes(slot))
}
export interface RigComponent {
  slot: RigSlot
  equipment_id?: string | null
  manual_text?: string | null
  title?: string | null
  removed_at?: string | null
}

export interface RigStatSpot {
  marker_id: string
  marker_name: string
  marker_color: string
  marker_kind: string
  group_id: string
  group_name: string | null
  date: string
}

export interface RigStatCatch {
  id: string
  name: string
  length_cm: number | null
  weight_g: number | null
  occurred_at: string
  marker_id: string | null
  marker_name: string | null
  group_id: string
  media_id: string | null
  loadout_version_id?: string | null
  loadout?: { id: string; version_id: string; version_number: number; title: string } | null
}

export interface RigItem {
  id: string
  name: string
  rig_type: string
  components: RigComponent[]
  media_ids: string[]
  cover_media_id: string | null
  photos: MemoryPhoto[]
  removed_at: string | null
  custom_parameters: {label:string;value:string}[]
  leader_length_cm: number | null
  hook_distance_cm: number | null
  lure: string
  hook: string
  weight: string
  line: string
  accessories: string
  notes: string
  rod_equipment_id: string | null
  reel_equipment_id: string | null
  lure_equipment_id: string | null
  rod_title?: string | null
  reel_title?: string | null
  lure_title?: string | null
  created_at: string | null
  usage_count: number
  catch_count: number
  last_used_at: string | null
  spots: RigStatSpot[]
  catches: RigStatCatch[]
}

export interface RigWrite {
  name: string
  rig_type?: string | null
  components?: RigComponent[]
  media_ids: string[]
  cover_media_id?: string | null
  custom_parameters?: {label:string;value:string}[]
  leader_length_cm?: number | null
  hook_distance_cm?: number | null
  notes?: string
}
