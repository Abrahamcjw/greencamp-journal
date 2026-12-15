import { catchFields, catchTimeRange, catchWriteError, type CatchWrite } from '../../shared/catches.ts'
import { presetSpecies } from '../../shared/species.ts'
import type { DatabaseSession, Env, Statement } from '../env.ts'
import type { WriteKey } from '../idempotency.ts'
import { guard, input, invalid, missing, photoGuard, photos, previous, replacePhotos, save, writeKey } from './common.ts'

const inbox = 'standalone-catches-inbox'
type Saved = {
  id:string; group_id:string; marker_id:string|null; spot_id:string|null; spot_snapshot:string|null
  preset_species_id:string|null; owner_id:string|null; name:string; note:string; length_cm:number|null; weight_g:number|null
  occurred_at:string|null; ended_at:string|null; cover_media_id:string|null
}
const relations = {
  equipment_ids: { table:'catch_equipment', field:'equipment_id', source:'equipment', label:'装备' },
  rig_ids: { table:'catch_rigs', field:'technique_id', source:'techniques', label:'钓组' }
} as const

async function current(db: DatabaseSession, key:string, write:WriteKey, statements: Statement[]) {
  const row = await db.prepare('SELECT * FROM catches WHERE id=?').bind(key).first<Saved>()
  if (!row) missing('渔获不存在')
  // Read all stored columns so an edit to a legacy field such as the combo version also invalidates this write.
  const fields = Object.keys(row)
  statements.push(guard(db, write, 'EXISTS(SELECT 1 FROM catches WHERE '+fields.map(k=>k+' IS ?').join(' AND ')+')', ...Object.values(row)))
  return row
}

async function references(db:DatabaseSession, write:WriteKey, statements:Statement[], key:string,
                          kind:keyof typeof relations, selected:string[], creating:boolean) {
  const {table,field,source,label}=relations[kind]
  const query = `SELECT ${field} value FROM ${table} WHERE catch_id=? ORDER BY position`
  const old = creating ? [] : (await db.prepare(query).bind(key).all<{value:string}>()).results.map(r=>r.value)
  if (!creating) statements.push(guard(db,write,`(SELECT json_group_array(value) FROM (${query}))=?`,key,JSON.stringify(old)))
  if (JSON.stringify(old) === JSON.stringify(selected)) return
  const existing = new Set(old)
  const added = selected.filter(id => !existing.has(id))
  if (added.length) {
    const found = `SELECT count(*) n FROM ${source} WHERE removed_at IS NULL AND id IN (SELECT value FROM json_each(?))`
    const keys = JSON.stringify(added)
    if ((await db.prepare(found).bind(keys).first<{n:number}>())?.n !== added.length) invalid(label+'不存在或已删除，请重新确认「装备及钓组」')
    statements.push(guard(db,write,'('+found+')=?',keys,added.length))
  }
  if (old.length) statements.push(db.prepare(`DELETE FROM ${table} WHERE catch_id=?`).bind(key))
  if (selected.length) statements.push(db.prepare(`INSERT INTO ${table}(catch_id,${field},position) SELECT ?,value,key FROM json_each(?)`).bind(key,JSON.stringify(selected)))
}

export async function writeCatch(request:Request, env:Env, db:DatabaseSession, key?:string, scope?:{group?:string; marker?:string}) {
  const {data,write} = await input(request,[...catchFields])
  const saved = await previous(env,db,write)
  if (saved) return saved
  const changes = data as Partial<CatchWrite>
  if (scope?.marker) {
    if (changes.marker_id !== undefined && changes.marker_id !== scope.marker) invalid('标点与入口不一致')
    changes.marker_id = scope.marker
  }
  const problem = catchWriteError(changes,!key)
  if (problem) invalid(problem)
  const statements:Statement[]=[]
  const row = key ? await current(db,key,write,statements) : null
  const id = key ?? crypto.randomUUID()
  const old = key ? await photos(db,'catch_id',id) : []
  if (row) statements.push(photoGuard(db,write,'catch_id',id,old))
  const media = changes.media_ids ?? old.map(p=>p.media_id)
  if (!media.length) invalid('渔获至少需要一张图片')
  const cover = changes.cover_media_id ?? (row?.cover_media_id && media.includes(row.cover_media_id) ? row.cover_media_id : media[0])
  if (!media.includes(cover)) invalid('封面须选用本条渔获的图片')

  // A cover change does not require resolving an ambiguous historical species.
  if (row && changes.cover_media_id !== undefined && Object.keys(changes).length === 1) {
    statements.push(db.prepare('UPDATE catches SET cover_media_id=? WHERE id=?').bind(cover,id))
    return save(env,db,write,statements,{id})
  }

  const species = presetSpecies.find(s => s.id === (changes.preset_species_id ?? row?.preset_species_id))
  if (!species) invalid('请选择预设鱼种')
  const owner = changes.owner_id === undefined ? row?.owner_id ?? null : changes.owner_id
  if (!owner && (!row || row.owner_id)) invalid('请选择角色')
  if (owner && owner !== row?.owner_id) {
    const query = 'SELECT 1 FROM equipment_owners WHERE id=?'
    if (!await db.prepare(query).bind(owner).first()) invalid('角色不存在')
    statements.push(guard(db,write,'EXISTS('+query+')',owner))
  }
  const previousMarker = row?.marker_id ?? row?.spot_id ?? null
  const marker = changes.marker_id === undefined ? previousMarker : changes.marker_id
  let group = row?.group_id ?? scope?.group ?? inbox
  if (scope?.group) {
    const active = 'SELECT 1 FROM groups WHERE id=? AND deleted_at IS NULL'
    if (!await db.prepare(active).bind(group).first()) missing('出钓记录不存在')
    statements.push(guard(db,write,'EXISTS('+active+')',group))
  }
  let spot = row?.spot_id ?? null, snapshot = row?.spot_snapshot ?? null
  if (marker !== previousMarker) {
    if (marker) {
      const source = "SELECT id,group_id,name,kind,color,lat,lon FROM markers WHERE id=? AND kind IN ('fish','waves') AND removed_at IS NULL"
      const location = await db.prepare(source).bind(marker).first<{id:string;group_id:string;name:string;kind:string;color:string;lat:number;lon:number}>()
      if (!location) invalid('请选择有效的钓点或水域')
      if (scope?.group && location.group_id !== scope.group) invalid('标点不在本次出钓分组')
      group = location.group_id
      spot = marker
      snapshot = JSON.stringify(location)
      statements.push(guard(db,write,`EXISTS(${source} AND group_id=? AND name=? AND kind=? AND color=? AND lat=? AND lon=?)`,
        marker,group,location.name,location.kind,location.color,location.lat,location.lon))
    } else {
      group = inbox
      spot = null
      snapshot = null
    }
  }
  if (group === inbox && row?.group_id !== inbox) {
    statements.push(db.prepare("INSERT OR IGNORE INTO groups(id,name,date,deleted_at) VALUES(?,'快速渔获','1970-01-01T00:00:00.000Z','1970-01-01T00:00:00.000Z')").bind(inbox))
  }
  let occurred = row?.occurred_at ?? null, ended = row?.ended_at ?? null
  const desired = new Set(media)
  const changedPhotos = !row || !!changes.media_ids && (old.length !== media.length || old.some(p=>!desired.has(p.media_id)))
  if (changedPhotos) {
    const keys = JSON.stringify(media)
    const source='FROM media WHERE id IN (SELECT value FROM json_each(?))'
    const files = (await db.prepare('SELECT time '+source).bind(keys).all<{time:string|null}>()).results
    if (files.length !== media.length) missing('图片不存在')
    statements.push(guard(db,write,'(SELECT count(*) '+source+')=?',keys,media.length))
    const range = catchTimeRange(files.map(p=>p.time), changes.offset_minutes ?? 0)
    occurred = range.occurred_at
    ended = range.ended_at
  }
  const length = changes.length_cm === undefined ? row?.length_cm ?? null : changes.length_cm
  const weight = changes.weight_g === undefined ? row?.weight_g ?? null : changes.weight_g
  const note = changes.note ?? row?.note ?? ''
  const storedMarker = row && marker === previousMarker ? row.marker_id : marker
  const values = [group,storedMarker,spot,snapshot,species.id,owner,length,weight,note,occurred,ended,cover]
  if (row) {
    statements.push(db.prepare(`UPDATE catches SET group_id=?,marker_id=?,spot_id=?,spot_snapshot=?,
      preset_species_id=?,owner_id=?,length_cm=?,weight_g=?,note=?,occurred_at=?,ended_at=?,cover_media_id=?,
      name=? WHERE id=?`).bind(...values, row.preset_species_id === species.id ? row.name : species.name, id))
  } else {
    statements.push(db.prepare(`INSERT INTO catches(group_id,marker_id,spot_id,spot_snapshot,preset_species_id,
      owner_id,length_cm,weight_g,note,occurred_at,ended_at,cover_media_id,name,id,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(...values,species.name,id,new Date().toISOString()))
    statements.push(db.prepare('UPDATE equipment_owners SET last_catch_owner=0 WHERE last_catch_owner=1'),
      db.prepare('UPDATE equipment_owners SET last_catch_owner=1 WHERE id=?').bind(owner))
  }
  for (const kind of ['equipment_ids','rig_ids'] as const) {
    const selected = changes[kind]
    if (selected !== undefined) await references(db,write,statements,id,kind,selected,!row)
  }
  // The first rig also feeds historical trip and marker readers.
  if (changes.rig_ids) statements.push(db.prepare('UPDATE catches SET technique_id=? WHERE id=?').bind(changes.rig_ids[0] ?? null,id))
  const cleanup = changes.media_ids ? replacePhotos(db,'catch_id',id,old,media,statements) : []
  return save(env,db,write,statements,{id},cleanup,row?200:201)
}

export async function deleteCatch(request:Request,env:Env,db:DatabaseSession,id:string) {
  const write=await writeKey(request), saved=await previous(env,db,write)
  if (saved) return saved
  const statements:Statement[]=[]
  await current(db,id,write,statements)
  const old=await photos(db,'catch_id',id)
  statements.push(photoGuard(db,write,'catch_id',id,old), db.prepare('DELETE FROM catches WHERE id=?').bind(id))
  return save(env,db,write,statements,{id},old.map(p=>p.media_id))
}
