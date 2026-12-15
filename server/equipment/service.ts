import type { DatabaseSession, Env, Statement } from '../env.ts'
import { AppError, json } from '../errors.ts'
import { equipmentCover } from '../media-links.ts'
import { input, id, text, invalid, missing, requireMedia, guard, previous, save, writeKey } from '../records/common.ts'
import { validVariantName, isEquipmentType, isEventType, isObject, validParameters, customParameters, validDate, eventStatus, equipmentStatuses, typeLabels, parameterLabels, parameterUnits, optionLabels, type EquipmentType, type EquipmentStatus } from '../../shared/equipment.ts'

import { catalogPage, choices, mapCatalogScope } from './catalog.ts'
import { lastOwner } from '../records/catch-query.ts'

type Row={variant_of:string|null;variant_name:string;id:string;title:string;equipment_type:EquipmentType;owner_id:string|null;brand:string;model:string;parameters:string;custom_parameters:string;purchased_at:string|null;price_minor:number|null;currency:string;purchase_url:string;notes:string;status:EquipmentStatus;removed_at:string|null}
type Photo={id:string;media_id:string;role:string;caption:string|null;position:number}
const fields=['title','equipment_type','owner_id','brand','model','parameters','custom_parameters','purchased_at','price_minor','purchase_url','notes','variant_of','variant_name'] as const
export const publicRow=(r:Row)=>({...r,parameters:JSON.parse(r.parameters),custom_parameters:JSON.parse(r.custom_parameters)})
const today=()=>new Date().toISOString().slice(0,10)
const date=(v:unknown)=>validDate(v)?v:invalid('日期无效')
async function find(db:DatabaseSession,key:string,active=false){
  return await db.prepare('SELECT * FROM equipment WHERE id=?'+(active?' AND removed_at IS NULL':'')).bind(key).first<Row>()??missing('装备不存在或已删除')
}
async function owner(db:DatabaseSession,key:string){return await db.prepare('SELECT id,name FROM equipment_owners WHERE id=?').bind(key).first<{id:string;name:string}>()??missing('角色不存在')}
async function pictures(db:DatabaseSession,key:string){return (await db.prepare('SELECT id,media_id,role,caption,position FROM media_links WHERE equipment_id=? ORDER BY position,id').bind(key).all<Photo>()).results}
function rowGuard(db:DatabaseSession,w:Parameters<typeof guard>[1],r:Row){
  const keys=[...fields,'status','removed_at'] as const
  return guard(db,w,'EXISTS(SELECT 1 FROM equipment WHERE id=? AND '+keys.map(k=>k+' IS ?').join(' AND ')+')',r.id,...keys.map(k=>r[k]))
}
function pictureGuard(db:DatabaseSession,w:Parameters<typeof guard>[1],key:string,old:Photo[]){
  return guard(db,w,'(SELECT json_group_array(json_array(id,media_id,role,caption,position)) FROM (SELECT id,media_id,role,caption,position FROM media_links WHERE equipment_id=? ORDER BY position,id))=?',key,JSON.stringify(old.map(p=>[p.id,p.media_id,p.role,p.caption,p.position])))
}
async function editRow(db:DatabaseSession,r:Row,data:Record<string,unknown>){
  const next={...r}
  for(const k of ['title','brand','model','purchase_url','notes'] as const) if(data[k]!==undefined) next[k]=k==='notes'?text(data[k]):text(data[k]).trim()
  if(data.currency!==undefined&&data.currency!=='CNY')return invalid('币种须为 CNY')
  next.title=next.title.trim()||[next.brand.trim(),next.model.trim()].filter(Boolean).join(' ')
  if(!next.title||[...next.title].length>160) invalid('装备名称无效')
  if(data.equipment_type!==undefined){if(!isEquipmentType(data.equipment_type)) return invalid('装备分类无效');next.equipment_type=data.equipment_type}
  if(data.owner_id!==undefined){next.owner_id=data.owner_id===null?null:id(data.owner_id);if(next.owner_id!==null) await owner(db,next.owner_id)}
  if(data.purchased_at!==undefined) next.purchased_at=data.purchased_at===null?null:date(data.purchased_at)
  if(data.price_minor!==undefined){const p=data.price_minor;if(p!==null&&(typeof p!=='number'||!Number.isSafeInteger(p)||p<0)) return invalid('价格须为非负整数分');next.price_minor=p as number|null}
  const original=next.equipment_type===r.equipment_type?JSON.parse(r.parameters):{}
  const params=data.parameters!==undefined?data.parameters:original
  if(!validParameters(next.equipment_type,params,original)) invalid('分类参数无效')
  next.parameters=JSON.stringify(params)
  if(data.custom_parameters!==undefined){const p=customParameters(data.custom_parameters);if(!p) return invalid('自定义参数无效');next.custom_parameters=JSON.stringify(p)}
  if(data.variant_name!==undefined){if(!validVariantName(data.variant_name))return invalid('规格名称须在 80 个字符以内');next.variant_name=data.variant_name.trim()}
  if(data.variant_of!==undefined)next.variant_of=data.variant_of===null?null:id(data.variant_of)
  if(next.variant_of!==r.variant_of||next.equipment_type!==r.equipment_type){
    if(await db.prepare('SELECT id FROM equipment WHERE variant_of=? LIMIT 1').bind(r.id).first())return invalid('已有同款规格的装备须保留其分类和同款关系')
    if(next.variant_of!==null){
      const root=await find(db,next.variant_of,true)
      if(root.id===r.id||root.variant_of!==null||root.equipment_type!==next.equipment_type)return invalid('同款装备须为同分类主款，且不指向自身')
    }
  }
  return next
}
function variantGuard(db:DatabaseSession,write:Parameters<typeof guard>[1],row:Row){
  return guard(db,write,`NOT EXISTS(SELECT 1 FROM equipment WHERE variant_of=?) AND
    (? IS NULL OR EXISTS(SELECT 1 FROM equipment WHERE id=? AND variant_of IS NULL AND equipment_type=? AND removed_at IS NULL))`,row.id,row.variant_of,row.variant_of,row.equipment_type)
}
async function editPictures(db:DatabaseSession,key:string,old:Photo[],value:unknown,statements:Statement[]){
  if(!Array.isArray(value)) return invalid('图片列表无效')
  const prior=new Map(old.map(p=>[p.media_id,p]))
  const desired:Photo[]=value.map((v,i)=>{
    if(!isObject(v)||Object.keys(v).some(k=>!['media_id','role','caption'].includes(k))) return invalid('图片资料无效')
    const media_id=id(v.media_id),existing=prior.get(media_id),role=v.role===undefined?'angle':v.role
    if(role!=='main'&&role!=='angle'&&role!=='detail') return invalid('图片用途无效')
    return {id:existing?.id??crypto.randomUUID(),media_id,role,caption:v.caption===undefined?'':text(v.caption),position:i}
  })
  if(new Set(desired.map(p=>p.media_id)).size!==desired.length||desired.filter(p=>p.role==='main').length>1) return invalid('图片重复或主图超过一张')
  if(desired.length&&!desired.some(p=>p.role==='main')) desired[0].role='main'
  await requireMedia(db,desired.map(p=>p.media_id))
  const selected=new Set(desired.map(p=>p.media_id))
  const removed=old.filter(p=>!selected.has(p.media_id))
  const payload=JSON.stringify(desired)
  // Insert new links before releasing stale ones and keep existing link IDs.
  statements.push(db.prepare(`INSERT INTO media_links(id,media_id,equipment_id,role,caption,position)
    SELECT json_extract(value,'$.id'),json_extract(value,'$.media_id'),?,'angle',json_extract(value,'$.caption'),key
    FROM json_each(?) WHERE 1 ON CONFLICT(id) DO UPDATE SET caption=excluded.caption,position=excluded.position`).bind(key,payload))
  statements.push(db.prepare("DELETE FROM media_links WHERE equipment_id=? AND id NOT IN (SELECT json_extract(value,'$.id') FROM json_each(?))").bind(key,payload))
  statements.push(db.prepare("UPDATE media_links SET role='angle' WHERE equipment_id=? AND role='main'").bind(key))
  statements.push(db.prepare(`UPDATE media_links AS m SET role=json_extract(j.value,'$.role')
    FROM json_each(?) AS j WHERE m.id=json_extract(j.value,'$.id') AND m.equipment_id=?`).bind(payload,key))
  return removed.map(p=>p.media_id)
}
function event(db:DatabaseSession,key:string,eventId:string,type:keyof typeof eventStatus,when:string,notes:string){return db.prepare('INSERT INTO equipment_events(id,equipment_id,event_type,occurred_at,notes,status_after) VALUES(?,?,?,?,?,?)').bind(eventId,key,type,when,notes,eventStatus[type])}
export async function createEquipment(request:Request,env:Env,db:DatabaseSession){
  const {data,write}=await input(request,[...fields,'currency','media']),saved=await previous(env,db,write);if(saved)return saved
  if(!isEquipmentType(data.equipment_type))return invalid('装备分类无效')
  const r=await editRow(db,{id:crypto.randomUUID(),title:'',equipment_type:data.equipment_type,owner_id:null,brand:'',model:'',parameters:'{}',custom_parameters:'[]',purchased_at:null,price_minor:null,currency:'CNY',purchase_url:'',notes:'',status:'active',removed_at:null,variant_of:null,variant_name:''},data)
  const statements=[db.prepare('INSERT INTO equipment(id,'+fields.join(',')+') VALUES('+Array(fields.length+1).fill('?').join(',')+')').bind(r.id,...fields.map(k=>r[k])),event(db,r.id,crypto.randomUUID(),'purchased',r.purchased_at??today(),'')]
  if(r.variant_of!==null)statements.unshift(variantGuard(db,write,r))
  if(data.media!==undefined)await editPictures(db,r.id,[],data.media,statements)
  return save(env,db,write,statements,{id:r.id},[],201)
}
export async function patchEquipment(request:Request,env:Env,db:DatabaseSession,key:string){
  const {data,write}=await input(request,[...fields,'currency','media']),saved=await previous(env,db,write);if(saved)return saved
  const old=await find(db,key,true),r=await editRow(db,old,data),statements=[rowGuard(db,write,old)]
  if(r.variant_of!==old.variant_of||r.equipment_type!==old.equipment_type)statements.push(variantGuard(db,write,r))
  if(r.equipment_type!==old.equipment_type){
    // Historical rod and reel references remain on techniques, including deleted rigs.
    const loadout='EXISTS(SELECT 1 FROM loadout_version_items WHERE equipment_id=?)'
    const rig=`EXISTS(SELECT 1 FROM rig_components WHERE equipment_id=?)
      OR EXISTS(SELECT 1 FROM techniques WHERE rod_equipment_id=? OR reel_equipment_id=?)`
    const keys=[key,key,key,key]
    const used=await db.prepare(`SELECT ${loadout} AS loadout,(${rig}) AS rig`).bind(...keys).first<{loadout:number;rig:number}>()
    if(used?.loadout)throw new AppError(409,'EQUIPMENT_TYPE_IN_USE','历史组合已引用装备分类')
    if(used?.rig)throw new AppError(409,'EQUIPMENT_TYPE_IN_USE','钓组已引用该装备分类')
    statements.push(guard(db,write,`NOT (${loadout} OR ${rig})`,...keys))
  }
  statements.push(db.prepare('UPDATE equipment SET '+fields.map(k=>k+'=?').join(',')+' WHERE id=?').bind(...fields.map(k=>r[k]),key))
  if(data.purchased_at!==undefined&&r.purchased_at!==null)statements.push(db.prepare("UPDATE equipment_events SET occurred_at=? WHERE id=(SELECT id FROM equipment_events WHERE equipment_id=? AND event_type='purchased' ORDER BY rowid LIMIT 1)").bind(r.purchased_at,key))
  let cleanup:string[]=[]
  if(data.media!==undefined){const oldPhotos=await pictures(db,key);statements.push(pictureGuard(db,write,key,oldPhotos));cleanup=await editPictures(db,key,oldPhotos,data.media,statements)}
  return save(env,db,write,statements,{id:key},cleanup)
}
export async function deleteEquipment(request:Request,env:Env,db:DatabaseSession,key:string){
  const write=await writeKey(request),saved=await previous(env,db,write);if(saved)return saved
  const old=await find(db,key),media=await pictures(db,key)
  return save(env,db,write,[rowGuard(db,write,old),pictureGuard(db,write,key,media),db.prepare('UPDATE equipment SET removed_at=coalesce(removed_at,?) WHERE id=?').bind(new Date().toISOString(),key),db.prepare('DELETE FROM media_links WHERE equipment_id=?').bind(key)],{id:key,deleted:true},media.map(p=>p.media_id))
}
export async function createEvent(request:Request,env:Env,db:DatabaseSession,key:string){
  const {data,write}=await input(request,['event_type','status','occurred_at','notes']),saved=await previous(env,db,write);if(saved)return saved
  const old=await find(db,key,true)
  if(data.status!==undefined&&(data.event_type!==undefined||!equipmentStatuses.some(s=>s===data.status)))return invalid('装备状态无效')
  const type=data.status==='active'?'reactivated':data.status??data.event_type
  if(!isEventType(type))return invalid('状态事件无效')
  const eventId=crypto.randomUUID(),when=date(data.occurred_at),notes=data.notes===undefined?'':text(data.notes)
  return save(env,db,write,[rowGuard(db,write,old),event(db,key,eventId,type,when,notes),db.prepare('UPDATE equipment SET status=? WHERE id=?').bind(eventStatus[type],key)],{id:eventId},[],201)
}
export async function listOwners(db:DatabaseSession){
  const [list,last]=await Promise.all([
    db.prepare('SELECT id,name FROM equipment_owners ORDER BY name,id').all(),
    db.prepare(lastOwner).first<{owner_id:string|null}>()
  ])
  return json({items:list.results,last_owner_id:last?.owner_id??null})
}
export async function deleteOwner(request:Request,env:Env,db:DatabaseSession,key:string){
  const write=await writeKey(request),saved=await previous(env,db,write)
  if(saved)return saved
  const old=await owner(db,key)
  return save(env,db,write,[
    guard(db,write,'EXISTS(SELECT 1 FROM equipment_owners WHERE id=? AND name=?)',key,old.name),
    db.prepare('UPDATE equipment SET owner_id=NULL WHERE owner_id=?').bind(key),
    db.prepare('DELETE FROM equipment_owners WHERE id=?').bind(key)
  ],{id:key})
}
export async function saveOwner(request:Request,env:Env,db:DatabaseSession,key?:string){
  const {data,write}=await input(request,['name']),saved=await previous(env,db,write);if(saved)return saved
  const name=text(data.name,true);if([...name].length>80)return invalid('角色名称过长')
  if(key!==undefined){const old=await owner(db,key);return save(env,db,write,[guard(db,write,'EXISTS(SELECT 1 FROM equipment_owners WHERE id=? AND name=?)',key,old.name),db.prepare('UPDATE equipment_owners SET name=? WHERE id=?').bind(name,key)],{id:key})}
  const newId=crypto.randomUUID();return save(env,db,write,[db.prepare('INSERT INTO equipment_owners(id,name) VALUES(?,?)').bind(newId,name)],{id:newId,name},[],201)
}
export function equipmentTerms(row:Row) {
  const parameters=JSON.parse(row.parameters) as Record<string,unknown>
  const custom=JSON.parse(row.custom_parameters) as {label:string;value:string}[]
  const details=[row.variant_name,row.notes??'',...custom.flatMap(p=>[p.label,p.value])]
  const prefix=[row.brand,typeLabels[row.equipment_type]]
  for(const [key,value] of Object.entries(parameters)) {
    if(value==null||value==='')continue
    const raw=String(value)
    const label=Object.hasOwn(optionLabels,raw)?optionLabels[raw]:raw
    details.push(parameterLabels[key]??key,raw,label)
    if(parameterUnits[key])details.push(raw+parameterUnits[key])
    if(['lure_family','lure_type','reel_type','line_type'].includes(key))prefix.push(label)
  }
  return {exact:[row.title,row.model],prefix,details}
}

export async function matchingEquipment(request:Request,db:DatabaseSession,includeNotes=false){
  const q=new URL(request.url).searchParams
  const equipment_type=choices(q,'equipment_type'),owner_id=choices(q,'owner_id'),status=choices(q,'status')
  if(equipment_type.delete('line')){equipment_type.add('main_line');equipment_type.add('leader')}
  if([...equipment_type].some(type=>!isEquipmentType(type)))return invalid('分类筛选无效')
  if([...status].some(value=>value!=='retired'&&!equipmentStatuses.some(s=>s===value)))return invalid('状态筛选无效')
  const grouped=q.get('group_variants')==='1'
  const family=q.get('variant_of')
  const scope=mapCatalogScope(q,'equipment')
  const search=q.get('q')?.trim()?',title,brand,model,variant_name,parameters,custom_parameters':''
  const index=db.prepare(`SELECT id,owner_id,equipment_type,status,price_minor,variant_of${search}${includeNotes?',notes':''}
    FROM equipment WHERE removed_at IS NULL AND (? IS NULL OR coalesce(variant_of,id)=?) ${scope.sql} ORDER BY title,id`)
  const filter=family?id(family):null
  const rows=await index.bind(filter,filter,...scope.args).all<Row>()
  return catalogPage(request,rows.results,{equipment_type,owner_id,status},row=>({
    equipment_type:row.equipment_type,owner_id:row.owner_id??'unassigned',status:row.status
  }),equipmentTerms,grouped?row=>row.variant_of??row.id:undefined)
}

export async function dex(request:Request,db:DatabaseSession){
  const q=new URL(request.url).searchParams
  const grouped=q.get('group_variants')==='1',slim=q.get('slim')==='1'
  const {items:page,info,matches}=await matchingEquipment(request,db)
  const fields=slim?'e.id,e.title,e.equipment_type,e.owner_id,e.brand,e.model,e.variant_of,e.variant_name,e.purchased_at,e.price_minor,e.currency,e.status,e.removed_at':'e.*'
  const variants=grouped?`,(SELECT json_group_array(json_object('id',v.id,'title',v.title,'variant_of',v.variant_of,'variant_name',v.variant_name,'parameters',json(v.parameters),'owner_id',v.owner_id,'price_minor',v.price_minor,'status',v.status,'main_media_id',${equipmentCover('v.id')})) FROM equipment v WHERE v.removed_at IS NULL AND coalesce(v.variant_of,v.id)=coalesce(e.variant_of,e.id)) variants_json`:''
  const selected=await db.prepare(`SELECT ${fields},o.name owner_name,
    ${equipmentCover('e.id')} main_media_id${variants}
    FROM json_each(?) p JOIN equipment e ON e.id=p.value LEFT JOIN equipment_owners o ON o.id=e.owner_id
    WHERE e.removed_at IS NULL ORDER BY p.key`).bind(JSON.stringify(page.map(row=>row.id))).all<Row & {variants_json?:string}>()
  const items=selected.results.map(({variants_json,...row})=>{
    const item=slim?row:publicRow(row)
    return variants_json===undefined?item:{...item,variants:JSON.parse(variants_json)}
  })
  return json({...info,items,active_count:matches.filter(e=>e.status==='active').length,
    total_price_minor:matches.reduce((n,e)=>n+(e.price_minor??0),0)})
}
export async function detail(db:DatabaseSession,key:string){
  const [mainRow,mediaRes,eventsRes,tripsRes,catchesRes,versionsRes]=await Promise.all([
    db.prepare('SELECT e.*,o.name owner_name FROM equipment e LEFT JOIN equipment_owners o ON o.id=e.owner_id WHERE e.id=?').bind(key).first<Row & {owner_name:string|null}>(),
    db.prepare('SELECT l.id,l.media_id,l.role,l.caption,l.position,m.filename,m.content_type,m.width,m.height,m.time,m.lat,m.lon FROM media_links l JOIN media m ON m.id=l.media_id WHERE l.equipment_id=? ORDER BY l.position,l.id').bind(key).all(),
    db.prepare('SELECT * FROM equipment_events WHERE equipment_id=? ORDER BY occurred_at DESC,id').bind(key).all(),
    db.prepare('SELECT g.id,g.name,g.date,g.loadout_version_id,v.version_number,u.name usage_name FROM groups g LEFT JOIN loadout_versions v ON v.id=g.loadout_version_id LEFT JOIN group_equipment u ON u.group_id=g.id AND u.equipment_id=? WHERE u.id IS NOT NULL OR EXISTS(SELECT 1 FROM loadout_version_items v WHERE v.version_id=g.loadout_version_id AND v.equipment_id=?) ORDER BY g.date DESC,g.id').bind(key,key).all(),
    db.prepare("SELECT c.id,CASE WHEN trim(c.name)='' THEN '未命名渔获' ELSE c.name END name,c.group_id,c.loadout_version_id,c.occurred_at date,v.version_number FROM catches c JOIN groups g ON g.id=c.group_id LEFT JOIN loadout_versions v ON v.id=c.loadout_version_id WHERE c.id IN (SELECT catch_id FROM catch_equipment_usage WHERE equipment_id=?) ORDER BY c.occurred_at IS NULL,julianday(c.occurred_at) DESC,c.created_at DESC,c.id DESC").bind(key).all(),
    db.prepare('SELECT l.id,l.title, v.id version_id,v.version_number,v.title_snapshot,v.created_at FROM loadouts l JOIN loadout_versions v ON v.loadout_id=l.id WHERE EXISTS(SELECT 1 FROM loadout_version_items i WHERE i.version_id=v.id AND i.equipment_id=?) ORDER BY v.created_at DESC,l.id,v.version_number DESC').bind(key).all<{id:string;title:string;version_id:string;version_number:number;title_snapshot:string;created_at:string}>()
  ])
  if(!mainRow)return missing('装备不存在或已删除')
  const {owner_name,...r}=mainRow
  const loadouts=new Map<string,{id:string;title:string;versions:Omit<typeof versionsRes.results[number],'id'|'title'>[]}>()
  for(const {id,title,...version} of versionsRes.results){const current=loadouts.get(id)??{id,title,versions:[]};current.versions.push(version);loadouts.set(id,current)}
  return json({equipment:publicRow(r),owner:r.owner_id===null||owner_name===null?null:{id:r.owner_id,name:owner_name},media:mediaRes.results,events:eventsRes.results,relations:{trips:tripsRes.results,catches:catchesRes.results,loadouts:[...loadouts.values()]}})
}
