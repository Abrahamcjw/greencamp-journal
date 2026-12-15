import type { DatabaseSession, Env, Statement } from '../env.ts'
import { AppError, json } from '../errors.ts'
import { rigCover } from '../media-links.ts'
import { listTypes, isValidRigType, rigSlots, rigMultiple, rigSlotTypes, rigTypeLabels, type RigComponent, type RigItem, type RigSlot } from '../../shared/rigs.ts'
import { isObject, customParameters } from '../../shared/equipment.ts'
import { guard, id, ids, input, invalid, missing, number, previous, requireMedia, save, text, writeKey } from './common.ts'
import { catalogPage, choices, mapCatalogScope } from '../equipment/catalog.ts'

const components = `(SELECT json_group_array(json_object(
    'slot',slot,'equipment_id',equipment_id,'manual_text',manual_text,
    'title',title,'brand',brand,'model',model,'removed_at',removed_at))
  FROM (
    SELECT p.*,e.title,e.brand,e.model,e.removed_at FROM rig_components p
    LEFT JOIN equipment e ON e.id=p.equipment_id
    WHERE p.technique_id=t.id ORDER BY p.position
  ))`
const columns = `t.*,r.title rod_title,rl.title reel_title,
  ${components} components,
  ${rigCover('t.id')} cover_media_id,
  (SELECT json_group_array(json_object('id',id,'filename',filename,'time',time,
    'width',width,'height',height,'lat',lat,'lon',lon)) FROM (
      SELECT m.* FROM rig_media p JOIN media m ON m.id=p.media_id WHERE p.technique_id=t.id ORDER BY p.position
  )) photos`
const joins = `LEFT JOIN equipment r ON r.id=t.rod_equipment_id LEFT JOIN equipment rl ON rl.id=t.reel_equipment_id`
type RigRow = Omit<RigItem,'media_ids'|'components'|'custom_parameters'|'photos'|'spots'|'catches'|'catch_count'|'usage_count'|'last_used_at'>
  & {photos:string;components:string;custom_parameters:string;revision:number}
function dataOf(row:RigRow) {
  const photos:RigItem['photos']=JSON.parse(row.photos)
  const parts=JSON.parse(row.components) as RigComponent[]
  // The map summary still uses the old display fields. Read them from the
  // current components rather than the archived text from before migration.
  const describe=(slot:RigSlot)=>parts.filter(p=>p.slot===slot).map(p=>p.title||p.manual_text).join('、')
  const lure=parts.find(p=>p.slot==='lure'&&p.equipment_id)
  return {...row,photos,media_ids:photos.map(p=>p.id),components:parts,
    lure:describe('lure'),lure_title:lure?.title??null,lure_equipment_id:lure?.equipment_id??null,
    hook:describe('hook')||describe('jighead'),weight:describe('weight'),line:describe('leader'),accessories:describe('accessories'),
    custom_parameters:JSON.parse(row.custom_parameters) as RigItem['custom_parameters']}
}

function rigTerms(row:RigRow) {
  const parts=JSON.parse(row.components) as (RigComponent & {brand?:string;model?:string})[]
  const custom=JSON.parse(row.custom_parameters) as RigItem['custom_parameters']
  const label=rigTypeLabels[row.rig_type as keyof typeof rigTypeLabels]??'未设置'
  const details=[row.notes,...parts.flatMap(p=>[p.manual_text,p.title,p.brand,p.model]),...custom.flatMap(p=>[p.label,p.value])]
  return {exact:[row.name],prefix:[label],details:details.filter((s):s is string=>!!s)}
}

export async function matchingRigs(db:DatabaseSession,request:Request,includeNotes=false) {
  const params=new URL(request.url).searchParams
  const rig_type=choices(params,'rig_type')
  for(const type of rig_type) if(type!=='unset'&&type!=='fly'&&!isValidRigType(type))invalid('清单类型无效')
  const search=params.get('q')?.trim()?`,t.name,t.custom_parameters,${components} components`:''
  const scope=mapCatalogScope(params,'rig')
  const rows=await db.prepare(`SELECT t.id,t.rig_type${search}${includeNotes?',t.notes':''} FROM techniques t WHERE t.removed_at IS NULL
    ${scope.sql} ORDER BY coalesce(t.created_at,'') DESC,t.name,t.id`).bind(...scope.args).all<RigRow>()
  return catalogPage(request,rows.results,{rig_type},row=>({rig_type:row.rig_type||'unset'}),rigTerms)
}

export async function listRigs(db:DatabaseSession,request:Request) {
  const page=await matchingRigs(db,request)
  const items=await rigsById(db,page.items.map(r=>r.id),false)
  return json({...page.info,items})
}

export async function readRig(db:DatabaseSession,key:string) {
  const [row]=await rigsById(db,[key],true)
  return row?json(row):missing('清单不存在')
}

async function rigsById(db:DatabaseSession,keys:string[],includeRemoved:boolean) {
  if(!keys.length)return []
  const selected=JSON.stringify(keys)
  const page=await db.prepare(`SELECT ${columns} FROM json_each(?) p JOIN techniques t ON t.id=p.value
    ${joins} ${includeRemoved?'':'WHERE t.removed_at IS NULL'} ORDER BY p.key`).bind(selected).all<RigRow>()
  const [usageRes, catchRes] = await Promise.all([
    db.prepare(
      'SELECT gt.technique_id, gt.group_id, gt.marker_id, m.name marker_name, m.color marker_color, m.kind marker_kind, ' +
      'CASE WHEN g.deleted_at IS NULL THEN g.name ELSE NULL END group_name, COALESCE(m.created_at, g.date) date ' +
      'FROM group_techniques gt ' +
      'JOIN groups g ON g.id=gt.group_id ' +
      'LEFT JOIN markers m ON m.id=gt.marker_id AND m.removed_at IS NULL ' +
      'WHERE gt.technique_id IN (SELECT value FROM json_each(?)) ORDER BY COALESCE(m.created_at, g.date) DESC'
    ).bind(selected).all<Record<string, unknown>>(),
    db.prepare(
      "SELECT c.id, c.group_id, COALESCE(c.marker_id,c.spot_id) marker_id, cr.technique_id, CASE WHEN trim(c.name)='' THEN '未命名渔获' ELSE c.name END name, " +
      'c.length_cm, c.weight_g, c.occurred_at, ' +
      'm.name marker_name,m.color marker_color,m.kind marker_kind,m.removed_at,CASE WHEN g.deleted_at IS NULL THEN g.name ELSE NULL END group_name,c.loadout_version_id,v.loadout_id,v.version_number,v.title_snapshot loadout_title, ' +
      'coalesce(c.cover_media_id,(SELECT media_id FROM media_links WHERE catch_id=c.id ORDER BY position, id LIMIT 1)) media_id ' +
      'FROM catch_rigs cr JOIN catches c ON c.id=cr.catch_id JOIN groups g ON g.id=c.group_id ' +
      'LEFT JOIN markers m ON m.id=COALESCE(c.marker_id, c.spot_id) ' +
      'LEFT JOIN loadout_versions v ON v.id=c.loadout_version_id ' +
      'WHERE cr.technique_id IN (SELECT value FROM json_each(?)) ' +
      'ORDER BY c.occurred_at IS NULL,julianday(c.occurred_at) DESC,c.created_at DESC,c.id'
    ).bind(selected).all<Record<string, unknown>>()
  ])

  const catchesByTech = new Map<string, Record<string, unknown>[]>()
  for (const c of catchRes.results) {
    if (c.technique_id) {
      const k = String(c.technique_id)
      const arr = catchesByTech.get(k)
      if (arr) arr.push(c)
      else catchesByTech.set(k, [c])
    }
  }

  const spotsByTech = new Map<string, Record<string, unknown>[]>()
  for (const u of usageRes.results) {
    const tid = String(u.technique_id)
    const arr = spotsByTech.get(tid)
    if (arr) arr.push(u)
    else spotsByTech.set(tid, [u])
  }

  return page.results.map(r => {
    const tid = String(r.id)
    const usages = spotsByTech.get(tid) ?? []
    const seenSpots = new Set<string>()
    const spots = []
    const spotSources: Record<string,unknown>[]=[...usages,...(catchesByTech.get(tid)??[]).filter(c=>c.removed_at===null).map(c=>({...c,date:c.occurred_at}))]
      .sort((a,b)=>String(b.date??'').localeCompare(String(a.date??'')))
    for (const u of spotSources) {
      if (!u.marker_id || !u.marker_name) continue
      const mid = String(u.marker_id)
      if (seenSpots.has(mid)) continue
      seenSpots.add(mid)
      spots.push({
        marker_id: mid,
        marker_name: String(u.marker_name),
        marker_color: String(u.marker_color ?? '#155D43'),
        marker_kind: String(u.marker_kind ?? 'fish'),
        group_id: String(u.group_id),
        group_name: u.group_name ? String(u.group_name) : null,
        date: String(u.date ?? '')
      })
    }

    const catches = (catchesByTech.get(tid) ?? [])
      .map(c => ({
        id: String(c.id),
        name: String(c.name),
        length_cm: typeof c.length_cm === 'number' ? c.length_cm : null,
        weight_g: typeof c.weight_g === 'number' ? c.weight_g : null,
        occurred_at: String(c.occurred_at ?? ''),
        marker_id: c.marker_id ? String(c.marker_id) : null,
        marker_name: c.marker_name ? String(c.marker_name) : null,
        group_id: String(c.group_id),
        media_id: c.media_id ? String(c.media_id) : null,
        loadout_version_id: c.loadout_version_id ? String(c.loadout_version_id) : null,
        loadout: c.loadout_version_id ? {id:String(c.loadout_id),version_id:String(c.loadout_version_id),version_number:Number(c.version_number),title:String(c.loadout_title)} : null
      }))

    const dates = [
      ...spots.map(s => s.date),
      ...catches.map(c => c.occurred_at)
    ].filter(Boolean).sort((a, b) => b.localeCompare(a))

    return {
      ...dataOf(r),
      usage_count: usages.length,
      catch_count: catches.length,
      last_used_at: dates[0] ?? null,
      spots,
      catches
    }
  })
}

const rigFields=['name','rig_type','notes','components','media_ids','cover_media_id','leader_length_cm','hook_distance_cm','custom_parameters']
function parseComponents(value:unknown, type:string, retained:RigComponent[]) {
  if(!Array.isArray(value))return invalid('清单组成无效')
  const slots=rigSlots(type)
  const seen=new Set<string>(),links=new Set<string>()
  // Existing rigs can have parts that the current type does not offer. A
  // same-type change only replaces the fields available in the editor.
  const result=retained.filter(p=>!slots.includes(p.slot))
  for(const item of value) {
    if(!isObject(item)||typeof item.slot!=='string'||!Object.hasOwn(rigSlotTypes,item.slot))return invalid('清单组成字段无效')
    const slot=item.slot as RigSlot
    if(!slots.includes(slot))continue
    if(seen.has(slot)&&!rigMultiple(type,slot))return invalid('该字段只允许选择一项')
    seen.add(slot)
    const equipment_id=item.equipment_id==null?null:id(item.equipment_id)
    const manual_text=item.manual_text==null?null:text(item.manual_text,true)
    if((equipment_id===null)===(manual_text===null))return invalid('请选择装备或手动填写')
    if(equipment_id) {
      const pair=slot+':'+equipment_id
      if(links.has(pair))return invalid('同一字段内装备重复')
      links.add(pair)
    }
    result.push({slot,equipment_id,manual_text})
  }
  return result
}

async function updateComponents(db:DatabaseSession,statements:Statement[],write:Parameters<typeof guard>[1],
  key:string,previous:RigComponent[],parts:RigComponent[]) {
  const existing=new Set(previous.map(p=>p.slot+':'+p.equipment_id))
  const chosen=parts.filter(p=>p.equipment_id&&!existing.has(p.slot+':'+p.equipment_id))
    .map(p=>({id:p.equipment_id,category:rigSlotTypes[p.slot]}))
  if(chosen.length) {
    const allChosen=`(SELECT count(*) FROM json_each(?) j JOIN equipment e ON e.id=json_extract(j.value,'$.id')
      AND e.equipment_type=json_extract(j.value,'$.category') AND e.removed_at IS NULL)=?`
    const ids=JSON.stringify(chosen)
    if(!await db.prepare('SELECT 1 WHERE '+allChosen).bind(ids,chosen.length).first())invalid('关联装备不存在、已删除或分类不符')
    statements.push(guard(db,write,allChosen,ids,chosen.length))
  }
  statements.push(db.prepare('DELETE FROM rig_components WHERE technique_id=?').bind(key))
  if(parts.length)statements.push(db.prepare(`INSERT INTO rig_components(technique_id,slot,position,equipment_id,manual_text)
    SELECT ?,json_extract(value,'$.slot'),key,json_extract(value,'$.equipment_id'),json_extract(value,'$.manual_text')
    FROM json_each(?)`).bind(key,JSON.stringify(parts)))
}

export async function createRig(request:Request,env:Env,db:DatabaseSession) {
  return writeRig(request,env,db)
}

export async function patchRig(request:Request,env:Env,db:DatabaseSession,key:string) {
  return writeRig(request,env,db,key)
}

async function writeRig(request:Request,env:Env,db:DatabaseSession,key?:string) {
  const {data,write}=await input(request,rigFields), saved=await previous(env,db,write)
  if(saved)return saved
  const row=key?await db.prepare(`SELECT ${columns} FROM techniques t ${joins} WHERE t.id=? AND t.removed_at IS NULL`).bind(key).first<RigRow>():null
  if(key&&!row)return missing('清单不存在')
  const old=row?dataOf(row):undefined
  const rigId=key??crypto.randomUUID()
  const name=text(data.name===undefined?old?.name:data.name,true)
  if(name!==old?.name&&await db.prepare('SELECT 1 FROM techniques WHERE name=?').bind(name).first())
    throw new AppError(409,'DUPLICATE_RIG','已存在同名清单')
  const notes=data.notes===undefined?old?.notes??'':text(data.notes)
  const type=data.rig_type===undefined?old?.rig_type??'':text(data.rig_type??'')
  if(type!==old?.rig_type&&!isValidRigType(type))invalid('清单类型无效')
  const typeChanged=type!==old?.rig_type
  const leader=type==='carolina'?number(data.leader_length_cm===undefined?old?.leader_length_cm??null:data.leader_length_cm):null
  const distance=type==='dropshot'?number(data.hook_distance_cm===undefined?old?.hook_distance_cm??null:data.hook_distance_cm):null
  const custom=customParameters(data.custom_parameters===undefined?old?.custom_parameters??[]:data.custom_parameters)
  if(!custom)return invalid('自定义参数无效')
  const media=data.media_ids===undefined?old?.media_ids??[]:ids(data.media_ids)
  if(!media.length&&!listTypes.some(t=>t===type))return invalid('清单至少需要一张图片')
  const selected=new Set(media)
  const requested=data.cover_media_id===undefined?undefined:data.cover_media_id===null?null:id(data.cover_media_id)
  if(requested&&!selected.has(requested))return invalid('封面须选用当前清单的图片')
  const cover=requested??(old?.cover_media_id&&selected.has(old.cover_media_id)?old.cover_media_id:media[0]??null)
  await requireMedia(db,media)
  const statements:Statement[]=[]
  const values=[name,type,notes,leader,distance,JSON.stringify(custom)]
  if(old) {
    statements.push(guard(db,write,'EXISTS(SELECT 1 FROM techniques WHERE id=? AND revision=? AND removed_at IS NULL)',rigId,old.revision))
    statements.push(db.prepare(`UPDATE techniques SET name=?,rig_type=?,notes=?,leader_length_cm=?,hook_distance_cm=?,
      custom_parameters=?,revision=revision+1 WHERE id=?`).bind(...values,rigId))
  } else {
    statements.push(db.prepare(`INSERT INTO techniques(name,rig_type,notes,leader_length_cm,hook_distance_cm,custom_parameters,id,created_at)
      VALUES(?,?,?,?,?,?,?,?)`).bind(...values,rigId,new Date().toISOString()))
  }
  if(data.components!==undefined||typeChanged) {
    const parts=parseComponents(data.components===undefined?old?.components??[]:data.components,type,
      old&&!typeChanged?old.components:[])
    await updateComponents(db,statements,write,rigId,old?.components??[],parts)
  }
  const cleanup=(old?.media_ids??[]).filter(id=>!selected.has(id))
  if(data.media_ids!==undefined||cover!==old?.cover_media_id) {
    statements.push(db.prepare('UPDATE rig_media SET is_cover=0 WHERE technique_id=? AND is_cover=1').bind(rigId))
    const payload=JSON.stringify(media)
    statements.push(db.prepare(`INSERT INTO rig_media(technique_id,media_id,position,is_cover)
      SELECT ?,value,key,value=? FROM json_each(?) WHERE 1
      ON CONFLICT(technique_id,media_id) DO UPDATE SET position=excluded.position,is_cover=excluded.is_cover`).bind(rigId,cover,payload))
    if(cleanup.length)statements.push(db.prepare('DELETE FROM rig_media WHERE technique_id=? AND media_id NOT IN (SELECT value FROM json_each(?))').bind(rigId,payload))
  }
  return save(env,db,write,statements,{id:rigId,name,rig_type:type},cleanup,old?200:201)
}

export async function deleteRig(request: Request, env: Env, db: DatabaseSession, key: string) {
  const write = await writeKey(request)
  const saved = await previous(env, db, write)
  if (saved) return saved
  const active = 'SELECT id FROM techniques WHERE id=? AND removed_at IS NULL'
  if (!await db.prepare(active).bind(key).first()) return missing('清单不存在')
  return save(env, db, write, [
    guard(db, write, 'EXISTS('+active+')', key),
    db.prepare('UPDATE techniques SET removed_at=? WHERE id=?').bind(new Date().toISOString(), key)
  ], { id:key })
}
