import type { DatabaseSession,Env } from '../env.ts'
import { json } from '../errors.ts'
import { equipmentCover, rigCover } from '../media-links.ts'
import { input,text,missing,previous,save } from './common.ts'

export async function markerGroup(db:DatabaseSession,id:string){
  const row=await db.prepare('SELECT group_id FROM markers WHERE id=? AND removed_at IS NULL').bind(id).first<{group_id:string}>()
  return row?.group_id??missing('标注不存在')
}
export async function readMarkerRecord(db:DatabaseSession,id:string){
  const [row,group,mediaRes,catchRes,equipRes,techRes]=await Promise.all([
    db.prepare('SELECT * FROM markers WHERE id=? AND removed_at IS NULL').bind(id).first<Record<string,unknown>>(),
    db.prepare('SELECT g.* FROM groups g JOIN markers m ON m.group_id=g.id WHERE m.id=? AND m.removed_at IS NULL').bind(id).first<Record<string,unknown>>(),
    db.prepare('SELECT l.*,m.filename,m.content_type,m.width,m.height,m.time,m.lat,m.lon FROM media_links l JOIN media m ON m.id=l.media_id WHERE l.marker_id=? OR l.id=(SELECT cover_media_link_id FROM markers WHERE id=? AND removed_at IS NULL) ORDER BY l.position,l.id').bind(id,id).all(),
    db.prepare("SELECT c.*,(SELECT rig_type FROM techniques WHERE id=c.technique_id) technique_rig_type,json((SELECT json_group_array(media_id) FROM (SELECT media_id FROM media_links WHERE catch_id=c.id ORDER BY position,id))) media_ids FROM catches c WHERE coalesce(c.marker_id,c.spot_id)=? ORDER BY c.id").bind(id).all<Record<string,unknown>>(),
    db.prepare(`SELECT u.*,COALESCE(m.media_id,${equipmentCover('e.id')}) photo_media_id,e.removed_at FROM group_equipment u JOIN equipment e ON e.id=u.equipment_id LEFT JOIN media_links m ON m.group_equipment_id=u.id WHERE u.marker_id=?`).bind(id).all(),
    db.prepare(`SELECT u.*,COALESCE(m.media_id,${rigCover('u.technique_id')}) photo_media_id FROM group_techniques u LEFT JOIN media_links m ON m.group_technique_id=u.id WHERE u.marker_id=?`).bind(id).all(),
  ])
  if(!row)return missing('标注不存在')
  const catches=catchRes.results.map(c=>({...c,spot_snapshot:c.spot_snapshot?JSON.parse(String(c.spot_snapshot)):null,media_ids:JSON.parse(String(c.media_ids))}))
  return json({marker:row,group:group??null,notes:row.notes,cover_media_link_id:row.cover_media_link_id,media:mediaRes.results,catches,equipment:equipRes.results,techniques:techRes.results})
}
export async function patchMarkerRecord(request:Request,env:Env,db:DatabaseSession,id:string){
  const {data,write}=await input(request,['notes','cover_media_link_id']),saved=await previous(env,db,write)
  if(saved)return saved
  await markerGroup(db,id)
  const statements=[]
  if(data.notes!==undefined)statements.push(db.prepare('UPDATE markers SET notes=? WHERE id=?').bind(text(data.notes),id))
  if(data.cover_media_link_id!==undefined){
    const cover=data.cover_media_link_id
    if(cover!==null&&(typeof cover!=='string'||!await db.prepare('SELECT id FROM media_links WHERE id=? AND marker_id=?').bind(cover,id).first()))return missing('照片不存在')
    statements.push(db.prepare('UPDATE markers SET cover_media_link_id=? WHERE id=?').bind(cover,id))
  }
  return save(env,db,write,statements,{id,...data})
}
