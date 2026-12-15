import type { DatabaseSession, Env, Statement } from '../env.ts'
import { id, ids, text, input, invalid, missing, groupExists, requireMedia, guard, previous, save, writeKey, photos, photoGuard, replacePhotos } from './common.ts'

type Kind = 'equipment' | 'techniques'
const config = {
  equipment: { table:'group_equipment', source:'equipment', foreign:'equipment_id', photo:'group_equipment_id', title:'title', selected:'equipment_ids', removed:'s.removed_at' },
  techniques: { table:'group_techniques', source:'techniques', foreign:'technique_id', photo:'group_technique_id', title:'name', selected:'technique_ids', removed:'s.removed_at' }
} as const
interface Usage {
  id:string; group_id:string; source_id:string; name:string; note:string
  removed_at:string|null; photo_media_id:string|null; photo_link_id:string|null
}
function query(kind:Kind,byMarker=false) {
  const c=config[kind]
  return 'SELECT u.id,u.group_id,u.'+c.foreign+' source_id,u.name,u.note,'+c.removed+' removed_at,m.media_id photo_media_id,m.id photo_link_id FROM '+c.table+' u JOIN '+c.source+' s ON s.id=u.'+c.foreign+' LEFT JOIN media_links m ON m.'+c.photo+'=u.id WHERE '+(byMarker?'u.marker_id':'u.group_id')+'=?'
}
async function list(db:DatabaseSession,kind:Kind,group:string,marker?:string) {
  return (await db.prepare(query(kind,!!marker)+' ORDER BY u.id').bind(marker??group).all<Usage>()).results
}
function stateGuard(db:DatabaseSession,write:Parameters<typeof guard>[1],kind:Kind,group:string,old:Usage[],marker?:string) {
  const fields=['id','group_id','source_id','name','note','removed_at','photo_media_id','photo_link_id'] as const
  return guard(db,write,'(SELECT json_group_array(json_array('+fields.join(',')+')) FROM ('+query(kind,!!marker)+' ORDER BY u.id))=?',marker??group,JSON.stringify(old.map(r=>fields.map(k=>r[k]))))
}
async function usageOf(db:DatabaseSession,kind:Kind,group:string,key:string) {
  const row=await db.prepare(query(kind)+' AND u.id=?').bind(group,key).first<Usage>()
  return row ?? missing('本次使用关联不存在')
}
function publicUsage(kind:Kind,row:Usage) {
  return {id:row.id,group_id:row.group_id,[config[kind].foreign]:row.source_id,name:row.name,note:row.note,photo_media_id:row.photo_media_id,...(kind==='equipment'?{removed_at:row.removed_at}:{})}
}
function usageGuard(db:DatabaseSession,write:Parameters<typeof guard>[1],kind:Kind,row:Usage) {
  return guard(db,write,'EXISTS(SELECT 1 FROM ('+query(kind)+' AND u.id=?) WHERE source_id=? AND name=? AND note=? AND removed_at IS ? AND photo_media_id IS ? AND photo_link_id IS ?)',row.group_id,row.id,row.source_id,row.name,row.note,row.removed_at,row.photo_media_id,row.photo_link_id)
}
export async function putUsage(request:Request,env:Env,db:DatabaseSession,kind:Kind,group:string,marker?:string) {
  const c=config[kind], {data,write}=await input(request,[c.selected]), saved=await previous(env,db,write)
  if(saved) return saved
  await groupExists(db,group)
  if(marker&&!await db.prepare('SELECT id FROM markers WHERE id=? AND group_id=? AND removed_at IS NULL').bind(marker,group).first()) return missing('标注不存在')
  const selected=ids(data[c.selected]), old=await list(db,kind,group,marker)
  const statements:Statement[]=[stateGuard(db,write,kind,group,old,marker)]
  const kept=old.filter(r=>selected.includes(r.source_id) || r.removed_at!==null)
  const removed=old.filter(r=>!kept.includes(r))
  for(const key of selected) {
    if(kept.some(r=>r.source_id===key)) continue
    const source=await db.prepare('SELECT id,'+c.title+' name,'+c.removed+' removed_at FROM '+c.source+' s WHERE id=?').bind(key).first<{id:string;name:string;removed_at:string|null}>()
    if(!source) return missing('装备或手法不存在')
    if(source.removed_at!==null) return invalid(kind==='equipment'?'已删除装备不可新建关联':'已删除钓组不可新建关联')
    const row:Usage={id:crypto.randomUUID(),group_id:group,source_id:key,name:source.name,note:'',removed_at:null,photo_media_id:null,photo_link_id:null}
    statements.push(guard(db,write,'EXISTS(SELECT 1 FROM '+c.source+' s WHERE id=? AND '+c.title+'=? AND '+c.removed+' IS NULL)',key,source.name))
    statements.push(db.prepare('INSERT INTO '+c.table+'(id,group_id,'+c.foreign+',name,marker_id) VALUES(?,?,?,?,?)').bind(row.id,group,key,row.name,marker??null))
    kept.push(row)
  }
  for(const row of removed) statements.push(db.prepare('DELETE FROM '+c.table+' WHERE group_id=? AND id=?').bind(row.group_id,row.id))
  return save(env,db,write,statements,{items:kept.map(r=>publicUsage(kind,r))},removed.flatMap(r=>r.photo_media_id===null?[]:[r.photo_media_id]))
}
export async function patchUsage(request:Request,env:Env,db:DatabaseSession,kind:Kind,group:string,key:string) {
  const c=config[kind], {data,write}=await input(request,['name','note','photo_media_id']), saved=await previous(env,db,write)
  if(saved) return saved
  const old=await usageOf(db,kind,group,key), oldPhotos=await photos(db,c.photo,key)
  const row={...old}
  if(data.name!==undefined) row.name=text(data.name,true)
  if(data.note!==undefined) row.note=text(data.note)
  if(data.photo_media_id!==undefined) row.photo_media_id=data.photo_media_id===null?null:id(data.photo_media_id)
  const desired=row.photo_media_id===null?[]:[row.photo_media_id]
  if(data.photo_media_id!==undefined) await requireMedia(db,desired)
  const statements=[usageGuard(db,write,kind,old),photoGuard(db,write,c.photo,key,oldPhotos),db.prepare('UPDATE '+c.table+' SET name=?,note=? WHERE id=? AND group_id=?').bind(row.name,row.note,key,group)]
  const cleanup=data.photo_media_id===undefined?[]:replacePhotos(db,c.photo,key,oldPhotos,desired,statements)
  return save(env,db,write,statements,publicUsage(kind,row),cleanup)
}
export async function deleteUsage(request:Request,env:Env,db:DatabaseSession,kind:Kind,group:string,key:string) {
  const c=config[kind],write=await writeKey(request),saved=await previous(env,db,write)
  if(saved) return saved
  const row=await usageOf(db,kind,group,key)
  return save(env,db,write,[usageGuard(db,write,kind,row),db.prepare('DELETE FROM '+c.table+' WHERE id=? AND group_id=?').bind(key,group)],{id:key},row.photo_media_id===null?[]:[row.photo_media_id])
}
