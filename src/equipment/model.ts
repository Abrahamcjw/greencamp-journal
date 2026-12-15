import { customParameters, parameterKeys, parameterLabels, parameterRules, optionLabels, parameterUnits, typeLabels, validDate, validParameters, type EquipmentType, type EquipmentStatus, type EventType } from '../../shared/equipment.ts'
import { slotsForLoadoutKind, type LoadoutKind, type LoadoutSelection, type LoadoutSlot } from '../../shared/loadouts.ts'
import type { MediaDraft, MediaRole } from '../ui/media.ts'

export { typeLabels, statusLabels, parameterLabels, optionLabels, parameterUnits } from '../../shared/equipment.ts'
export const eventLabels: Record<EventType,string> = {
  purchased:'购入',maintenance:'维修',repaired:'修复',retired:'退役',sold:'已出售',lost:'丢失',reactivated:'恢复使用',
  idle:'闲置',damaged:'损坏'
}
export function displayOption(value: unknown) {
  if (value == null || value === '') return '未设置'
  return Object.hasOwn(optionLabels, String(value)) ? optionLabels[String(value)] : String(value)
}

export function parameterRows(item: Pick<Equipment, 'equipment_type' | 'parameters' | 'custom_parameters'>) {
  const { equipment_type: type, parameters: values } = item
  const rows: { label: string; value: string }[] = []
  const keys = new Set([...parameterKeys(type, values), ...Object.keys(values)])
  for (const key of keys) {
    const raw = values[key]
    if (raw == null || raw === '' || key === 'lure_family') continue
    const rule = parameterRules[type][key]
    let value = rule && 'options' in rule ? displayOption(raw) : String(raw)
    if (key === 'sections' && typeof raw === 'number') value += ' 节'
    if (key === 'lure_type' && values.lure_family) value = values.lure_family + ' · ' + value
    const unit = parameterUnits[key]
    if (unit && !value.trim().toLowerCase().endsWith(unit)) value += ' ' + unit
    rows.push({ label: parameterLabels[key] ?? key, value })
  }
  return [...rows, ...item.custom_parameters]
}
export interface Owner { id:string; name:string }
export type Holding={spec:string;owner:string;name:string;qty:number;price:number|null}
export interface Equipment {
  stock?:Holding[]
  id:string; title:string; equipment_type:EquipmentType; owner_id:string|null; brand:string; model:string;
  parameters:Record<string,unknown>; custom_parameters:{label:string;value:string}[];
  purchased_at:string|null; price_minor:number|null; currency:string; purchase_url:string; notes:string;
  status:EquipmentStatus; removed_at:string|null; owner_name?:string|null; main_media_id?:string|null;
  variant_of?:string|null; variant_name?:string
}
export interface Photo {id:string;media_id:string;role:MediaRole;caption:string|null;filename?:string|null;position:number;time?:string|null;width?:number|null;height?:number|null;lat?:number|null;lon?:number|null}
export interface Event {id:string;event_type:EventType;occurred_at:string;notes:string;status_after:EquipmentStatus}
export interface Relation {id:string;name?:string;title?:string;date?:string;group_id?:string;version_id?:string|null;loadout_version_id?:string|null;version_number?:number|null;usage_name?:string|null}
export interface EquipmentDetail {equipment:Equipment;owner:Owner|null;media:Photo[];events:Event[];variants?:Equipment[];parent?:Equipment|null;relations:{trips:Relation[];catches:Relation[];loadouts:{id:string;title:string;versions:{version_id:string;version_number:number;title_snapshot:string;created_at:string}[]}[]}}
export interface Snapshot {id:string;title:string;equipment_type:EquipmentType;brand:string;model:string;status:EquipmentStatus;parameters:Record<string,unknown>;price_minor:number|null;notes:string;snapshot_at:string;media:Photo[];variant_of?:string|null;variant_name?:string}
export interface Version {id:string;version_number:number;title_snapshot:string;notes_snapshot:string;created_at:string;items:{slot:LoadoutSlot;equipment_id:string;snapshot:Snapshot}[]}
export interface Loadout {id:string;title:string;notes:string;kind:LoadoutKind;versions:Version[];linked:{trips:Relation[];catches:Relation[]}}
export interface LoadoutList {id:string;title:string;notes:string;kind:LoadoutKind;version_count:number;current_version:Version}
export interface EquipmentDraft {
  title:string; equipment_type:EquipmentType; owner_id:string|null;brand:string;model:string;
  parameters:Record<string,unknown>;custom_parameters:{label:string;value:string}[];purchased_at:string;price:string;purchase_url:string;notes:string;
  variant_of:string|null; variant_name:string
}
export function makeDraft(type:EquipmentType,owner_id:string|null=null,e?:Equipment):EquipmentDraft {
  return {title:e?.title??'',equipment_type:e?.equipment_type??type,owner_id:e?e.owner_id:owner_id,brand:e?.brand??'',model:e?.model??'',parameters:e?{...e.parameters}:{},custom_parameters:(e?.custom_parameters??[]).map(p=>({...p})),purchased_at:e?.purchased_at??'',price:e?.price_minor==null?'':(e.price_minor/100).toFixed(2),purchase_url:e?.purchase_url??'',notes:e?.notes??'',variant_of:e?.variant_of??null,variant_name:e?.variant_name??''}
}
export function changeType(d:EquipmentDraft,type:EquipmentType){if(d.equipment_type!==type){d.equipment_type=type;d.parameters={}}}
export function priceMinor(raw:string):number|null {
  if(!raw.trim())return null
  if(!/^\d+(?:\.\d{1,2})?$/.test(raw.trim()))throw new Error('价格须为非负金额，最多两位小数')
  const [whole,fraction='']=raw.trim().split('.'),minor=Number(whole)*100+Number(fraction.padEnd(2,'0'))
  if(!Number.isSafeInteger(minor))throw new Error('价格超出范围')
  return minor
}
export function equipmentBody(d:EquipmentDraft,original?:Equipment){
  const title=d.title.trim()||[d.brand.trim(),d.model.trim()].filter(Boolean).join(' ')
  if(!title||[...title].length>160)throw new Error('装备名称无效')
  if(!validParameters(d.equipment_type,d.parameters,original?.equipment_type===d.equipment_type?original.parameters:undefined))throw new Error('分类参数无效')
  const custom=customParameters(d.custom_parameters)
  if(!custom)throw new Error('自定义参数须填写名称和值')
  if(d.purchased_at&&!validDate(d.purchased_at))throw new Error('购入日期无效')
  const {price,...rest}=d
  return {...rest,title,brand:d.brand.trim(),model:d.model.trim(),custom_parameters:custom,purchased_at:d.purchased_at||null,price_minor:priceMinor(price),purchase_url:d.purchase_url.trim(),variant_of:d.variant_of||null,variant_name:d.variant_name.trim()}
}
export function filterEquipment(items:readonly Equipment[],category:EquipmentType|'all',owner:string,keyword:string,status:EquipmentStatus|'all'='all'){
  const q=keyword.trim().toLowerCase()
  return items.filter(e=>!e.removed_at&&(category==='all'||e.equipment_type===category)&&(owner==='all'||(owner==='unassigned'?e.owner_id===null:e.owner_id===owner))&&(status==='all'||e.status===status)&&(!q||[e.title,e.brand,e.model].join(' ').toLowerCase().includes(q)))
}
export function photoDraft(p: Photo): MediaDraft {
  return {
    key: p.id, media_id: p.media_id, role: p.role, caption: p.caption, filename: p.filename,
    metadata: {
      time: p.time ?? undefined, lat: p.lat ?? undefined, lon: p.lon ?? undefined,
      width: p.width ?? undefined, height: p.height ?? undefined
    }
  }
}
export function mainPhoto(e:Equipment):MediaDraft|undefined{return e.main_media_id?{key:e.main_media_id,media_id:e.main_media_id}:undefined}
export function snapshotPhoto(s:Snapshot):MediaDraft|undefined{const p=s.media.find(p=>p.role==='main')??s.media[0];return p?photoDraft(p):undefined}
export function relationRows(trips:readonly Relation[],catches:readonly Relation[]){
  const result=new Map<string,Relation&{kind:'trips'|'catches'}>()
  for(const [kind,rows] of [['trips',trips],['catches',catches]] as const)
    for(const row of rows){const key=kind+':'+row.id;if(!result.has(key))result.set(key,{...row,kind})}
  return [...result.values()].sort((a,b)=>(b.date??'').localeCompare(a.date??'')||a.id.localeCompare(b.id)||a.kind.localeCompare(b.kind))
}
export function selectSlot(items:LoadoutSelection,slot:LoadoutSlot,id:string,checked:boolean):LoadoutSelection{
  return {...items,[slot]:checked?id:items[slot]===id?null:items[slot]}
}
export function loadoutBody(title:string,notes:string,items:LoadoutSelection,equipment:readonly Equipment[],kind:LoadoutKind='full_set'){
  title=title.trim()
  if(!title||[...title].length>160)throw new Error('组合名称无效')
  const selection:LoadoutSelection={}
  for(const slot of slotsForLoadoutKind(kind)){const id=items[slot];if(!id)continue
    if(!equipment.some(e=>e.id===id&&e.equipment_type===slot&&!e.removed_at))throw new Error(typeLabels[slot]+'已删除或分类不符，请重新选择')
    selection[slot]=id
  }
  if(!Object.keys(selection).length)throw new Error('至少选择一件装备')
  return {title,notes,kind,items:selection}
}
