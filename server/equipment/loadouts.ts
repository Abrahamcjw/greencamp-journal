import type { DatabaseSession, Env, Statement } from '../env.ts'
import { AppError, json } from '../errors.ts'
import { input, id, text, invalid, missing, guard, previous, save, writeKey } from '../records/common.ts'
import { isObject } from '../../shared/equipment.ts'
import { isLoadoutKind, isLoadoutSlot, slotsForLoadoutKind, type LoadoutKind, type LoadoutSlot } from '../../shared/loadouts.ts'

import { listPage } from '../pagination.ts'

interface Version { id:string; version_number:number; kind?:LoadoutKind }
const currentSQL='SELECT v.id,v.version_number,l.kind FROM loadout_versions v JOIN loadouts l ON l.id=v.loadout_id WHERE v.loadout_id=? ORDER BY v.version_number DESC LIMIT 1'
async function current(db:DatabaseSession,key:string) {
  return await db.prepare(currentSQL).bind(key).first<Version>()??missing('组合不存在')
}
// JSON is read from version rows, never from current equipment. Media links have their own identities.
const versionJson = `json_object('id',v.id,'loadout_id',v.loadout_id,'version_number',v.version_number,
  'title_snapshot',v.title_snapshot,'notes_snapshot',v.notes_snapshot,'created_at',v.created_at,
  'items',json((SELECT json_group_array(json_object('slot',i.slot,'equipment_id',i.equipment_id,
    'snapshot',json_set(i.snapshot,'$.media',json((SELECT json_group_array(json_object('id',id,'media_id',media_id,'role',role,'caption',caption,'position',position,'filename',filename,'content_type',content_type,'width',width,'height',height))
    FROM (SELECT l.id,l.media_id,l.role,l.caption,l.position,m.filename,m.content_type,m.width,m.height FROM media_links l JOIN media m ON m.id=l.media_id WHERE l.version_id=i.version_id AND l.slot=i.slot ORDER BY l.position,l.id))))))
    FROM (SELECT * FROM loadout_version_items WHERE version_id=v.id ORDER BY CASE slot WHEN 'rod' THEN 0 WHEN 'reel' THEN 1 WHEN 'main_line' THEN 2 WHEN 'leader' THEN 3 ELSE 4 END) i)))`
export async function loadoutDex(db:DatabaseSession,request?:Request) {
  const page=await listPage(db,`SELECT l.*, (SELECT count(*) FROM loadout_versions WHERE loadout_id=l.id) version_count,
    (SELECT ${versionJson} FROM loadout_versions v WHERE v.loadout_id=l.id ORDER BY v.version_number DESC LIMIT 1) current_json
    FROM loadouts l ORDER BY l.title,l.id`,request)
  return json({...page,items:page.items.map(({current_json,...row})=>({...row,current_version:JSON.parse(String(current_json))}))})
}
export async function loadoutDetail(db:DatabaseSession,key:string) {
  const row=await db.prepare(`SELECT l.*,
    (SELECT json_group_array(${versionJson}) FROM (SELECT * FROM loadout_versions WHERE loadout_id=l.id ORDER BY version_number DESC) v) versions_json,
    (SELECT json_group_array(json_object('id',id,'title',name,'date',date,'version_id',version_id,'version_number',version_number)) FROM
      (SELECT g.id,g.name,g.date,v.id version_id,v.version_number FROM groups g JOIN loadout_versions v ON v.id=g.loadout_version_id WHERE v.loadout_id=l.id ORDER BY g.date DESC,g.id)) trips_json,
    (SELECT json_group_array(json_object('id',id,'title',name,'date',date,'group_id',group_id,'version_id',version_id,'version_number',version_number)) FROM
      (SELECT c.id,CASE WHEN trim(c.name)='' THEN '未命名渔获' ELSE c.name END name,COALESCE(c.occurred_at,c.created_at,g.date) date,c.group_id,v.id version_id,v.version_number FROM catches c JOIN groups g ON g.id=c.group_id JOIN loadout_versions v ON v.id=c.loadout_version_id WHERE v.loadout_id=l.id ORDER BY COALESCE(c.occurred_at,c.created_at,g.date) DESC,c.id)) catches_json
    FROM loadouts l WHERE l.id=?`).bind(key).first<{id:string;title:string;notes:string;kind:LoadoutKind;versions_json:string;trips_json:string;catches_json:string}>()
  if(!row)return missing('组合不存在')
  const {versions_json,trips_json,catches_json,...loadout}=row
  return json({...loadout,versions:JSON.parse(versions_json),linked:{trips:JSON.parse(trips_json),catches:JSON.parse(catches_json)}})
}
function selection(value:unknown, kind:LoadoutKind) {
  const allowed=slotsForLoadoutKind(kind)
  if(!isObject(value)||Object.keys(value).some(k=>!isLoadoutSlot(k)||!allowed.includes(k)))return invalid('组合槽位无效')
  const items:{slot:LoadoutSlot;equipment_id:string}[]=[]
  for(const slot of allowed)if(Object.hasOwn(value,slot)&&value[slot]!==null)items.push({slot,equipment_id:id(value[slot])})
  if(!items.length||new Set(items.map(i=>i.equipment_id)).size!==items.length)return invalid('组合至少选择一件且装备不可重复')
  return items
}
export async function saveLoadout(request:Request,env:Env,db:DatabaseSession,key?:string) {
  const {data,write}=await input(request,['title','notes','items','kind']),saved=await previous(env,db,write);if(saved)return saved
  const old=key===undefined?null:await current(db,key)
  const rawKind=data.kind===undefined?(old?.kind??'full_set'):data.kind
  if(!isLoadoutKind(rawKind))return invalid('组合类型无效')
  const kind:LoadoutKind=rawKind
  const title=text(data.title,true),notes=data.notes===undefined?'':text(data.notes),items=selection(data.items,kind)
  if([...title].length>160)return invalid('组合名称过长')
  const loadoutId=key??crypto.randomUUID(),versionId=crypto.randomUUID(),created=new Date().toISOString()
  const statements:Statement[]=old===null?[db.prepare('INSERT INTO loadouts(id,title,notes,kind) VALUES(?,?,?,?)').bind(loadoutId,title,notes,kind)]:[
    guard(db,write,'(SELECT id FROM loadout_versions WHERE loadout_id=? ORDER BY version_number DESC LIMIT 1)=?',loadoutId,old.id),
    db.prepare('UPDATE loadouts SET title=?,notes=?,kind=? WHERE id=?').bind(title,notes,kind,loadoutId)]
  statements.push(db.prepare('INSERT INTO loadout_versions(id,loadout_id,version_number,title_snapshot,notes_snapshot,created_at) VALUES(?,?,?,?,?,?)').bind(versionId,loadoutId,(old?.version_number??0)+1,title,notes,created))
  for(const {slot,equipment_id} of items){
    const equipment=await db.prepare('SELECT equipment_type,removed_at FROM equipment WHERE id=?').bind(equipment_id).first<{equipment_type:string;removed_at:string|null}>()
    if(!equipment)return missing('装备不存在')
    if(equipment.removed_at!==null||equipment.equipment_type!==slot)return invalid('装备已删除或与槽位分类不符')
    // Validate again in the batch and copy the current row and media within that same transaction.
    statements.push(guard(db,write,'EXISTS(SELECT 1 FROM equipment WHERE id=? AND equipment_type=? AND removed_at IS NULL)',equipment_id,slot))
    statements.push(db.prepare(`INSERT INTO loadout_version_items(version_id,slot,equipment_id,snapshot)
      SELECT ?,?,id,json_object('id',id,'title',title,'equipment_type',equipment_type,'brand',brand,'model',model,'variant_of',variant_of,'variant_name',variant_name,'status',status,'parameters',json(parameters),'price_minor',price_minor,'notes',notes,'snapshot_at',?) FROM equipment WHERE id=?`).bind(versionId,slot,created,equipment_id))
    statements.push(db.prepare(`INSERT INTO media_links(id,media_id,version_id,slot,role,caption,position)
      SELECT lower(hex(randomblob(16))),media_id,?,?,role,caption,position FROM media_links WHERE equipment_id=? ORDER BY position,id`).bind(versionId,slot,equipment_id))
  }
  return save(env,db,write,statements,{id:loadoutId,version_id:versionId},[],201)
}
const noReferences=`NOT EXISTS(SELECT 1 FROM groups g JOIN loadout_versions v ON v.id=g.loadout_version_id WHERE v.loadout_id=?) AND NOT EXISTS(SELECT 1 FROM catches c JOIN loadout_versions v ON v.id=c.loadout_version_id WHERE v.loadout_id=?)`
export async function deleteLoadout(request:Request,env:Env,db:DatabaseSession,key:string) {
  const write=await writeKey(request),saved=await previous(env,db,write);if(saved)return saved
  const old=await current(db,key)
  const allowed=await db.prepare('SELECT ('+noReferences+') allowed').bind(key,key).first<{allowed:number}>()
  if(!allowed?.allowed)throw new AppError(409,'LOADOUT_IN_USE','组合仍被出钓或渔获引用')
  const media=(await db.prepare('SELECT DISTINCT m.media_id FROM media_links m JOIN loadout_versions v ON v.id=m.version_id WHERE v.loadout_id=? ORDER BY m.media_id').bind(key).all<{media_id:string}>()).results.map(r=>r.media_id)
  return save(env,db,write,[guard(db,write,'(SELECT id FROM loadout_versions WHERE loadout_id=? ORDER BY version_number DESC LIMIT 1)=? AND '+noReferences,key,old.id,key,key),
    db.prepare('DELETE FROM loadouts WHERE id=?').bind(key)],{id:key},media)
}
export async function linkLoadout(request:Request,env:Env,db:DatabaseSession,key:string,kind:'trips'|'catches',recordId:string) {
  const write=await writeKey(request),saved=await previous(env,db,write);if(saved)return saved
  const raw=await request.text()
  if(raw.trim()) {let value:unknown;try{value=JSON.parse(raw)}catch{return invalid('请求内容无效')}if(!isObject(value)||Object.keys(value).length)return invalid('关联操作仅使用当前版本')}
  const version=await current(db,key),table=kind==='trips'?'groups':'catches'
  const row=await db.prepare('SELECT loadout_version_id FROM '+table+' WHERE id=?').bind(recordId).first<{loadout_version_id:string|null}>()
  if(!row)return missing('记录不存在')
  if(kind==='catches')throw new AppError(409,'CATCH_LOADOUT_LOCKED','渔获保留历史组合版本，暂不支持新增或更换组合')
  return save(env,db,write,[guard(db,write,'(SELECT id FROM loadout_versions WHERE loadout_id=? ORDER BY version_number DESC LIMIT 1)=?',key,version.id),
    guard(db,write,'EXISTS(SELECT 1 FROM '+table+' WHERE id=? AND loadout_version_id IS ?)',recordId,row.loadout_version_id),
    db.prepare('UPDATE '+table+' SET loadout_version_id=? WHERE id=?').bind(version.id,recordId)],{tripId:recordId})
}
