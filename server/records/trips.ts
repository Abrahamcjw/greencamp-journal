import type { DatabaseSession, Env } from '../env.ts'
import { AppError, json } from '../errors.ts'
import { text, input, missing, groupExists, previous, save } from './common.ts'

import { listResponse } from '../pagination.ts'

type Catalog = 'species' | 'techniques'
interface CatalogRow { id:string; name:string }
export async function listTrips(db: DatabaseSession, request?: Request) {
  return listResponse(db,'SELECT id,name,date FROM groups WHERE deleted_at IS NULL ORDER BY date DESC,id',request)
}
export async function readTrip(db: DatabaseSession, key: string) {
  // Read the group and its historical records in one statement.
  const row=await db.prepare(
    "SELECT g.*, "+
    "(SELECT json_group_array(json_object('id',id,'media_id',media_id,'marker_id',marker_id,'position',position,'filename',filename,'content_type',content_type,'width',width,'height',height,'time',time,'lat',lat,'lon',lon)) FROM (SELECT l.id,l.media_id,l.marker_id,l.position,m.filename,m.content_type,m.width,m.height,m.time,m.lat,m.lon FROM media_links l JOIN media m ON m.id=l.media_id WHERE l.group_id=g.id ORDER BY l.position,l.id)) media_json,"+
    "(SELECT json_group_array(json_object('id',c.id,'group_id',c.group_id,'name',c.name,'species_id',c.species_id,'length_cm',c.length_cm,'weight_g',c.weight_g,'spot_id',c.spot_id,'spot_snapshot',json(c.spot_snapshot),'note',c.note,'loadout_version_id',c.loadout_version_id,'occurred_at',c.occurred_at,'created_at',c.created_at,'technique_id',c.technique_id,'technique_rig_type',(SELECT rig_type FROM techniques WHERE id=c.technique_id),'media_ids',json((SELECT json_group_array(media_id) FROM (SELECT media_id FROM media_links WHERE catch_id=c.id ORDER BY position,id))))) FROM (SELECT * FROM catches WHERE group_id=g.id ORDER BY id) c) catches_json,"+
    "(SELECT json_group_array(json_object('id',u.id,'group_id',u.group_id,'equipment_id',u.equipment_id,'name',u.name,'note',u.note,'photo_media_id',m.media_id,'removed_at',e.removed_at)) FROM group_equipment u JOIN equipment e ON e.id=u.equipment_id LEFT JOIN media_links m ON m.group_equipment_id=u.id WHERE u.group_id=g.id) equipment_json,"+
    "(SELECT json_group_array(json_object('id',u.id,'group_id',u.group_id,'technique_id',u.technique_id,'name',u.name,'note',u.note,'photo_media_id',m.media_id)) FROM group_techniques u LEFT JOIN media_links m ON m.group_technique_id=u.id WHERE u.group_id=g.id) techniques_json "+
    "FROM groups g WHERE g.id=?"
  ).bind(key).first<Record<string,unknown> & {location_snapshots:string;media_json:string;catches_json:string;equipment_json:string;techniques_json:string}>()
  if(!row) return missing('出钓记录不存在')
  const {location_snapshots,media_json,catches_json,equipment_json,techniques_json,...group}=row
  return json({group:{...group,location_snapshots:JSON.parse(location_snapshots)},media:JSON.parse(media_json),catches:JSON.parse(catches_json),equipment:JSON.parse(equipment_json),techniques:JSON.parse(techniques_json)})
}
export async function patchTrip(request: Request, env: Env, db: DatabaseSession, key: string) {
  const {data,write}=await input(request,['notes']), saved=await previous(env,db,write)
  if(saved) return saved
  await groupExists(db,key)
  const notes=text(data.notes)
  return save(env,db,write,[db.prepare('UPDATE groups SET notes=? WHERE id=?').bind(notes,key)],{id:key,notes})
}
export async function listCatalog(db: DatabaseSession, table: Catalog, request?: Request) {
  return listResponse(db,'SELECT id,name FROM '+table+(table==='techniques'?' WHERE removed_at IS NULL':'')+' ORDER BY name,id',request)
}
export async function createCatalog(request: Request, env: Env, db: DatabaseSession, table: Catalog) {
  const {data,write}=await input(request,['name']), saved=await previous(env,db,write)
  if(saved) return saved
  const name=text(data.name,true)
  // Retry a concurrent same-name insert using its actual persisted identifier.
  for(let attempt=0;attempt<2;attempt++) {
    const old=await db.prepare('SELECT id,name'+(table==='techniques'?',removed_at':'')+' FROM '+table+' WHERE name=?').bind(name).first<CatalogRow & {removed_at?:string|null}>()
    if(old?.removed_at) throw new AppError(409,'DUPLICATE_RIG','已存在同名钓组')
    if(old) return save(env,db,write,[],{id:old.id,name:old.name})
    const row={id:crypto.randomUUID(),name}
    try { return await save(env,db,write,[db.prepare('INSERT INTO '+table+'(id,name) VALUES(?,?)').bind(row.id,name)],row,[],201) }
    catch(error) { if(attempt || !String(error).includes('UNIQUE constraint failed: '+table+'.name')) throw error }
  }
  throw new AppError(409,'CATALOG_CHANGED','基础资料已变化')
}
