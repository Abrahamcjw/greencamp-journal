import type { DatabaseSession, Env } from '../env.ts'
import { AppError, json } from '../errors.ts'
import { guard, ids, input, invalid, missing, previous, requireMedia, save, text } from './common.ts'
import { linkKinds, type LinkKind, type TrailLink } from '../../shared/trails.ts'
import { validDate } from '../../shared/time.ts'

// SQL identifiers are fixed here. Only values are taken from requests.
const relations = {
  markers: {table:'markers', key:'marker_id', name:'s.name', extra:',s.group_id,s.lon,s.lat,s.color', cover:''},
  posts: {table:'memory_posts', key:'post_id', name:"coalesce(s.date,'日期未定') || ' · ' || coalesce(nullif(substr(s.body,1,60),''),'照片回忆')", extra:'', cover:',s.cover_media_id AS cover'},
  equipment: {table:'equipment', key:'equipment_id', name:"s.title || CASE WHEN coalesce(s.variant_name,'')<>'' THEN ' · ' || s.variant_name ELSE '' END", extra:'', cover:''},
  lists: {table:'techniques', key:'list_id', name:'s.name', extra:'', cover:''}
}
function fields(kind:LinkKind) {
  const r=relations[kind]
  return `s.id,${r.name} AS name${r.extra}${r.cover},${kind==='posts'?'0':'s.removed_at IS NOT NULL'} AS removed`
}
export async function trailChoices(request:Request,db:DatabaseSession) {
  const params=new URL(request.url).searchParams
  const kind=params.get('kind') as LinkKind
  if (!linkKinds.includes(kind)) return invalid('关联类型无效')
  const offset=Number(params.get('offset')??0)
  if (!Number.isSafeInteger(offset)||offset<0) return invalid('分页位置无效')
  const order=kind==='posts'?'s.date DESC,s.created_at DESC':'name'
  const rows=await db.prepare(`SELECT ${fields(kind)} FROM ${relations[kind].table} s
    WHERE ${kind==='posts'?'1':'s.removed_at IS NULL'} AND instr(lower(${relations[kind].name}),lower(?))>0
    ORDER BY ${order},s.id LIMIT 41 OFFSET ?`).bind((params.get('q')??'').trim(),offset).all<TrailLink>()
  return json({items:rows.results.slice(0,40),more:rows.results.length>40})
}

const columns=linkKinds.map(kind=>{
  const r=relations[kind]
  const attributes=["'id',id","'name',name","'removed',removed"]
  if (r.extra) attributes.push("'group_id',group_id","'lat',lat","'lon',lon","'color',color")
  if (r.cover) attributes.push("'cover',cover")
  return `(SELECT json_group_array(json_object(${attributes.join(',')})) FROM
    (SELECT ${fields(kind)} FROM trail_${kind} l JOIN ${r.table} s ON s.id=l.${r.key}
     WHERE l.trail_id=t.id ORDER BY l.position)) AS ${kind}`
}).join(', ')

export async function listTrails(request:Request,db:DatabaseSession) {
  const params=new URL(request.url).searchParams
  const filters:string[]=[], args:string[]=[]
  for (const [key,sql] of Object.entries({
    markerId:'SELECT trail_id FROM trail_markers WHERE marker_id=?',
    postId:'SELECT trail_id FROM trail_posts WHERE post_id=?',
    equipmentId:'SELECT trail_id FROM trail_gear WHERE equipment_id=?',
    rigId:'SELECT trail_id FROM trail_lists WHERE list_id=?',
    trailId:'SELECT id FROM trails WHERE id=?'
  })) {
    const value=params.get(key)
    if (value) {filters.push('t.id IN ('+sql+')');args.push(value)}
  }
  const q=params.get('q')?.trim()
  if(q){
    filters.push("(instr(lower(t.name||' '||t.location||' '||t.notes),lower(?))>0 OR EXISTS(SELECT 1 FROM trail_markers l JOIN markers m ON m.id=l.marker_id WHERE l.trail_id=t.id AND instr(lower(m.name),lower(?))>0))")
    args.push(q,q)
  }
  const rows=await db.prepare(`SELECT t.id,t.name,t.url,t.notes,t.revision,t.location,t.track,t.distance_km,t.ascent_m,
    CASE WHEN t.profile IS NOT NULL THEN (SELECT json_group_array(json_extract(value,'$[0]'))
      FROM json_each(t.profile,'$.samples')) END AS elevations,
    t.unlocked_on,t.hikers,(SELECT json_group_array(media_id) FROM
      (SELECT media_id FROM trail_media WHERE trail_id=t.id ORDER BY position)) AS media_ids,${columns} FROM trails t
    ${filters.length?'WHERE '+filters.join(' AND '):''} ORDER BY t.track IS NULL,t.sort_order,t.id`).bind(...args).all<Record<string,string>>()
  return json({items:rows.results.map(row=>({
    ...row,track:row.track ? JSON.parse(row.track) : null,
    elevations:row.elevations ? JSON.parse(row.elevations) : null,
    media_ids:JSON.parse(row.media_ids),...Object.fromEntries(linkKinds.map(k=>[k,JSON.parse(row[k])]))
  }))})
}

export async function writeTrail(request:Request,env:Env,db:DatabaseSession,trailId:string) {
  const {data,write}=await input(request,['notes','revision','unlocked_on','hikers','media_ids',...linkKinds])
  const saved=await previous(env,db,write)
  if(saved)return saved
  const old=await db.prepare('SELECT revision,notes,unlocked_on,hikers FROM trails WHERE id=?').bind(trailId)
    .first<{revision:number;notes:string;unlocked_on:string|null;hikers:string}>()
  if(!old)return missing('路线不存在')
  if(data.revision!==old.revision)throw new AppError(409,'RECORD_CHANGED','路线已更新，请重新打开')
  const notes=data.notes===undefined?old.notes:text(data.notes)
  const unlocked=data.unlocked_on===undefined?old.unlocked_on:data.unlocked_on
  if(unlocked!==null&&!validDate(unlocked))return invalid('解锁日期无效')
  const hikers=data.hikers===undefined?old.hikers:text(data.hikers).trim()
  const statements=[
    guard(db,write,'EXISTS(SELECT 1 FROM trails WHERE id=? AND revision=?)',trailId,old.revision),
    db.prepare('UPDATE trails SET notes=?,unlocked_on=?,hikers=?,updated_at=?,revision=revision+1 WHERE id=?')
      .bind(notes,unlocked,unlocked?hikers:'',new Date().toISOString(),trailId)
  ]
  let cleanup:string[]=[]
  if(data.media_ids!==undefined){
    const photos=ids(data.media_ids,50)
    await requireMedia(db,photos)
    const current=await db.prepare('SELECT media_id FROM trail_media WHERE trail_id=?').bind(trailId).all<{media_id:string}>()
    cleanup=current.results.map(row=>row.media_id).filter(id=>!photos.includes(id))
    if(photos.length)statements.push(db.prepare(`INSERT INTO trail_media(trail_id,media_id,position)
      SELECT ?,value,key FROM json_each(?) WHERE 1
      ON CONFLICT(trail_id,media_id) DO UPDATE SET position=excluded.position`).bind(trailId,JSON.stringify(photos)))
    if(cleanup.length)statements.push(db.prepare('DELETE FROM trail_media WHERE trail_id=? AND media_id IN (SELECT value FROM json_each(?))')
      .bind(trailId,JSON.stringify(cleanup)))
  }
  for (const kind of linkKinds) {
    if(data[kind]===undefined)continue
    const list=ids(data[kind])
    const r=relations[kind],table='trail_'+kind
    if(list.length){
      const allowed=kind==='posts'?'1':`s.removed_at IS NULL OR EXISTS(SELECT 1 FROM ${table} h WHERE h.trail_id=? AND h.${r.key}=s.id)`
      const check=`(SELECT count(*) FROM ${r.table} s WHERE s.id IN (SELECT value FROM json_each(?)) AND (${allowed}))=?`
      const args=[JSON.stringify(list),...(kind==='posts'?[]:[trailId]),list.length]
      if(!await db.prepare('SELECT 1 WHERE '+check).bind(...args).first())return invalid('所选资料已删除或不存在')
      statements.push(guard(db,write,check,...args))
    }
    statements.push(db.prepare('DELETE FROM '+table+' WHERE trail_id=?').bind(trailId))
    if(list.length)statements.push(db.prepare(`INSERT INTO ${table}(trail_id,${r.key},position)
      SELECT ?,value,key FROM json_each(?)`).bind(trailId,JSON.stringify(list)))
  }
  return save(env,db,write,statements,{id:trailId,revision:old.revision+1},cleanup)
}
