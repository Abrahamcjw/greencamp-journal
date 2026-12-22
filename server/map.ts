import type { DatabaseSession, Statement } from './env.ts'
import { AppError, json } from './errors.ts'
import { commitWrite, replay, sha256, writeKey } from './idempotency.ts'
import { markerKinds, isVisitOverride, type VisitOverride, type MarkerKind as Kind } from '../shared/markers.ts'

const kinds = markerKinds
interface Marker {
  id: string; group_id: string; name: string; kind: Kind; color: string
  lat: number; lon: number; thumbnail_media_id: string | null; removed_at: string | null; visited: VisitOverride
}
type Input = Record<string, unknown>
function invalid(message: string): never { throw new AppError(400, 'INVALID_INPUT', message) }
function validId(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 128
}
function kindOf(value: unknown): Kind {
  if (typeof value !== 'string' || !Object.hasOwn(kinds, value)) return invalid('标注类型无效')
  return value as Kind
}
function colorOf(value: unknown): string {
  if (typeof value !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(value)) return invalid('标注颜色无效')
  return value
}
function nameOf(value: unknown, kind: Kind): string {
  if (value === undefined) return kinds[kind].label
  if (typeof value !== 'string' || [...value.trim()].length > 80) return invalid('标注名称无效')
  return value.trim() || kinds[kind].label
}
function coordinate(value: unknown, limit: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > limit) return invalid('WGS-84 坐标无效')
  return value
}
async function input(request: Request) {
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new AppError(415, 'INVALID_CONTENT_TYPE', '请提交 JSON')
  let data: unknown, raw: string
  try { raw = await request.text(); data = JSON.parse(raw) } catch { throw new AppError(400, 'INVALID_JSON', 'JSON 格式无效') }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return invalid('标注资料无效')
  return { data: data as Input, write: await writeKey(request, await sha256(raw)) }
}
function fields(data: Input, allowed: string[]) {
  if (Object.keys(data).some(key => !allowed.includes(key))) invalid('存在未允许修改的字段')
}
async function requireGroup(db: DatabaseSession, id: string) {
  if (!await db.prepare('SELECT id FROM groups WHERE id=? AND deleted_at IS NULL').bind(id).first()) throw new AppError(404, 'GROUP_NOT_FOUND', '分组不存在')
}
async function markerOf(db: DatabaseSession, id: string) {
  const marker = await db.prepare('SELECT * FROM markers WHERE id=?').bind(id).first<Marker>()
  if (!marker) throw new AppError(404, 'MARKER_NOT_FOUND', '标注不存在')
  return marker
}
function groupNameOf(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || [...value.trim()].length > 80) return invalid('分组名称须为 1–80 个字符')
  return value.trim()
}
async function selectGroup(db: DatabaseSession, data: Input, name: string, statements: Statement[], current?: string) {
  if (data.group_id !== undefined && data.new_group_name !== undefined) return invalid('请选择已有分组或新建分组')
  if (data.group_id === null) {
    if (current !== undefined) {
      const existing = await db.prepare('SELECT deleted_at FROM groups WHERE id=?').bind(current).first<{deleted_at: string | null}>()
      if (existing?.deleted_at !== null) return current
    }
    const id = crypto.randomUUID(), now = new Date().toISOString()
    statements.push(db.prepare('INSERT INTO groups(id,name,date,deleted_at) VALUES(?,?,?,?)').bind(id, name, now, now))
    return id
  }
  if (data.group_id !== undefined) {
    if (!validId(data.group_id)) return invalid('分组编号无效')
    await requireGroup(db, data.group_id)
    return data.group_id
  }
  if (current !== undefined && data.new_group_name === undefined) return current
  if (data.new_group_name !== undefined && typeof data.new_group_name !== 'string') return invalid('分组名称无效')
  const id = crypto.randomUUID()
  const groupName = typeof data.new_group_name === 'string' ? data.new_group_name.trim() || name : name
  statements.push(db.prepare('INSERT INTO groups(id,name,date) VALUES(?,?,?)').bind(id, groupName, new Date().toISOString()))
  return id
}
// Read the current JSON and marker rows within the same write transaction.
// Each group keeps its first snapshot for a marker, even after it is unlinked.
function appendSnapshots(db: DatabaseSession, groupId: string, ids: string[]) {
  return db.prepare(
    "UPDATE groups SET location_snapshots=(SELECT json_group_array(json(value)) FROM (" +
    "SELECT value FROM json_each(groups.location_snapshots) UNION ALL " +
    "SELECT json_object('id',m.id,'group_id',m.group_id,'name',m.name,'kind',m.kind,'color',m.color,'lat',m.lat,'lon',m.lon) " +
    "FROM json_each(?) requested JOIN markers m ON m.id=requested.value " +
    "WHERE NOT EXISTS(SELECT 1 FROM json_each(groups.location_snapshots) s WHERE json_extract(s.value,'$.id')=m.id)" +
    ")) WHERE id=?"
  ).bind(JSON.stringify(ids), groupId)
}
export async function readMap(db: DatabaseSession) {
  // A single SQL statement gives all three lists the same read snapshot.
  const row = await db.prepare(
    `WITH activity AS (
      SELECT coalesce(c.marker_id,c.spot_id) marker_id,coalesce(c.occurred_at,c.created_at,g.date) time
      FROM catches c JOIN groups g ON g.id=c.group_id
      UNION ALL
      SELECT l.marker_id,coalesce(md.time,l.created_at,m.created_at,g.date)
      FROM media_links l JOIN media md ON md.id=l.media_id JOIN markers m ON m.id=l.marker_id JOIN groups g ON g.id=m.group_id
      UNION ALL
      SELECT m.id,coalesce(m.created_at,g.date) FROM markers m JOIN groups g ON g.id=m.group_id WHERE trim(m.notes)<>''
    ), stats AS (
      SELECT marker_id,count(DISTINCT date(time)) visit_count FROM activity GROUP BY marker_id
    ), catch_stats AS (
      SELECT coalesce(marker_id,spot_id) marker_id,count(*) catch_count FROM catches GROUP BY coalesce(marker_id,spot_id)
    ), month_stats AS (
      SELECT marker_id,json_group_array(month) active_months FROM (
        SELECT DISTINCT marker_id,CAST(strftime('%m',time) AS INTEGER) month FROM activity WHERE strftime('%m',time) IS NOT NULL ORDER BY marker_id,month
      ) GROUP BY marker_id
    ) SELECT ` +
    "(SELECT json_group_array(json_object('id',id,'name',name,'date',date,'cover_media_link_id',cover_media_link_id,'marker_count',marker_count)) FROM " +
    "(SELECT g.id,g.name,g.date,g.cover_media_link_id,(SELECT count(*) FROM markers m WHERE m.group_id=g.id AND m.removed_at IS NULL) marker_count FROM groups g WHERE g.deleted_at IS NULL ORDER BY g.date DESC,g.id)) groups_json," +
    "(SELECT json_group_array(json_object('id',id,'group_id',group_id,'name',name,'kind',kind,'color',color,'lat',lat,'lon',lon,'thumbnail_media_id',thumbnail_media_id,'removed_at',removed_at,'created_at',created_at,'visited',effective_visited,'visited_override',visited,'visit_count',visit_count,'catch_count',catch_count,'active_months',json(active_months))) FROM " +
    `(SELECT m.*,coalesce(m.visited,CASE WHEN s.marker_id IS NOT NULL OR m.thumbnail_media_id IS NOT NULL THEN 1 ELSE 0 END) effective_visited,
      coalesce(s.visit_count,0) visit_count,
      coalesce(cs.catch_count,0) catch_count,
      coalesce(ms.active_months,'[]') active_months
      FROM markers m LEFT JOIN stats s ON s.marker_id=m.id LEFT JOIN catch_stats cs ON cs.marker_id=m.id LEFT JOIN month_stats ms ON ms.marker_id=m.id WHERE m.removed_at IS NULL ORDER BY m.id)) markers_json,` +
    "(SELECT json_group_array(json_object('group_id',group_id,'marker_id',marker_id)) FROM " +
    "(SELECT l.group_id,l.marker_id FROM group_location_links l JOIN groups g ON g.id=l.group_id JOIN markers m ON m.id=l.marker_id WHERE g.deleted_at IS NULL AND m.removed_at IS NULL AND m.group_id<>l.group_id ORDER BY l.group_id,l.marker_id)) links_json"
  ).first<{groups_json:string; markers_json:string; links_json:string}>()
  if (!row) throw new Error('Map query did not return a row')
  return json({ groups: JSON.parse(row.groups_json), markers: JSON.parse(row.markers_json), group_location_links: JSON.parse(row.links_json) })
}
export async function createMarker(request: Request, db: DatabaseSession) {
  const {data,write} = await input(request), saved = await replay(db,write)
  if (saved) return saved
  fields(data,['name','kind','color','lat','lon','group_id','new_group_name','media_id','trail_id'])
  const kind = kindOf(data.kind), name = nameOf(data.name,kind), color = colorOf(data.color)
  const lat = coordinate(data.lat,90), lon = coordinate(data.lon,180)
  const statements: Statement[] = [], id = crypto.randomUUID()
  const groupId = await selectGroup(db,data,name,statements)
  const mediaId = data.media_id
  if (mediaId !== undefined) {
    if (!validId(mediaId)) return invalid('图片编号无效')
    if (!await db.prepare('SELECT id FROM media WHERE id=?').bind(mediaId).first()) throw new AppError(404,'MEDIA_NOT_FOUND','图片不存在')
  }
  const now = new Date().toISOString()
  statements.push(db.prepare('INSERT INTO markers(id,group_id,name,kind,color,lat,lon,created_at) VALUES(?,?,?,?,?,?,?,?)').bind(id,groupId,name,kind,color,lat,lon,now))
  if (data.trail_id !== undefined) {
    const trail = data.trail_id
    if (!validId(trail)) return invalid('路线编号无效')
    if (!await db.prepare('SELECT id FROM trails WHERE id=?').bind(trail).first())
      throw new AppError(404,'TRAIL_NOT_FOUND','路线不存在')
    statements.push(db.prepare('INSERT INTO trail_markers(trail_id,marker_id,position) SELECT ?,?,coalesce(max(position),-1)+1 FROM trail_markers WHERE trail_id=?').bind(trail,id,trail))
    statements.push(db.prepare('UPDATE trails SET revision=revision+1,updated_at=? WHERE id=?').bind(now,trail))
  }
  statements.push(appendSnapshots(db,groupId,[id]))
  if (mediaId !== undefined) statements.push(db.prepare('INSERT INTO media_links(id,media_id,group_id,marker_id,position,created_at) VALUES(?,?,?,?,(SELECT coalesce(max(position),-1)+1 FROM media_links WHERE group_id=?),?)').bind(crypto.randomUUID(),mediaId,groupId,id,groupId,now))
  return commitWrite(db,write,statements,{marker_id:id,group_id:groupId},201)
}
export async function patchMarker(request: Request, db: DatabaseSession, id: string) {
  const {data,write} = await input(request), saved = await replay(db,write)
  if (saved) return saved
  fields(data,['name','kind','color','group_id','new_group_name','lat','lon','visited'])
  if ((data.lat === undefined) !== (data.lon === undefined)) return invalid('经纬度须同时提供')
  if (!Object.keys(data).length) return invalid('没有标注修改内容')
  const old = await markerOf(db,id)
  if (old.removed_at !== null) {
    const concurrent = await replay(db,write)
    if (concurrent) return concurrent
    throw new AppError(404,'MARKER_NOT_FOUND','标注已删除')
  }
  const kind = data.kind === undefined ? old.kind : kindOf(data.kind)
  const name = data.name === undefined ? old.name : nameOf(data.name,kind)
  const color = data.color === undefined ? old.color : colorOf(data.color)
  const lat = data.lat === undefined ? old.lat : coordinate(data.lat,90)
  const lon = data.lon === undefined ? old.lon : coordinate(data.lon,180)
  const visited = data.visited === undefined ? old.visited : data.visited
  if (!isVisitOverride(visited)) return invalid('去过状态须为 0、1 或 null')
  const statements: Statement[] = []
  const groupId = await selectGroup(db,data,name,statements,old.group_id)
  // The response is stored with the receipt. Reject a stale read instead of
  // overwriting a concurrent edit or reporting a write that did not happen.
  statements.push(db.prepare(
    'UPDATE markers SET name=CASE WHEN removed_at IS NULL AND group_id=? AND name=? AND kind=? AND color=? AND lat=? AND lon=? AND thumbnail_media_id IS ? AND visited IS ? THEN ? ELSE NULL END,kind=?,color=?,group_id=?,lat=?,lon=?,visited=? WHERE id=?'
  ).bind(old.group_id,old.name,old.kind,old.color,old.lat,old.lon,old.thumbnail_media_id,old.visited,name,kind,color,groupId,lat,lon,visited,id))
  if (groupId !== old.group_id) statements.push(appendSnapshots(db,groupId,[id]))
  try {
    return await commitWrite(db,write,statements,{...old,name,kind,color,lat,lon,visited,group_id:groupId})
  } catch (error) {
    if (String(error).includes('NOT NULL constraint failed: markers.name')) throw new AppError(409,'MARKER_CHANGED','标注已变化，请重新读取后编辑')
    throw error
  }
}
export async function createGroup(request: Request, db: DatabaseSession) {
  const {data,write} = await input(request), saved = await replay(db,write)
  if (saved) return saved
  fields(data,['name'])
  const name = groupNameOf(data.name), id = crypto.randomUUID(), date = new Date().toISOString()
  return commitWrite(db,write,[db.prepare('INSERT INTO groups(id,name,date) VALUES(?,?,?)').bind(id,name,date)],{id,name,date,cover_media_link_id:null,marker_count:0},201)
}
export async function patchGroup(request: Request, db: DatabaseSession, id: string) {
  const {data,write} = await input(request), saved = await replay(db,write)
  if (saved) return saved
  fields(data,['name'])
  await requireGroup(db,id)
  const name = groupNameOf(data.name)
  return commitWrite(db,write,[db.prepare('UPDATE groups SET name=? WHERE id=? AND deleted_at IS NULL').bind(name,id)],{id,name})
}
export async function deleteGroup(request: Request, db: DatabaseSession, id: string) {
  const write=await writeKey(request), saved=await replay(db,write)
  if(saved)return saved
  if(!await db.prepare('SELECT id FROM groups WHERE id=?').bind(id).first()) throw new AppError(404,'GROUP_NOT_FOUND','分组不存在')
  return commitWrite(db,write,[db.prepare('UPDATE groups SET deleted_at=coalesce(deleted_at,?) WHERE id=?').bind(new Date().toISOString(),id),db.prepare('DELETE FROM group_location_links WHERE group_id=?').bind(id)],{id})
}
export async function deleteMarker(request: Request, db: DatabaseSession, id: string) {
  const write = await writeKey(request), saved = await replay(db,write)
  if (saved) return saved
  await markerOf(db,id)
  return commitWrite(db,write,[db.prepare('UPDATE markers SET removed_at=? WHERE id=? AND removed_at IS NULL').bind(new Date().toISOString(),id)],{id})
}
export async function putLocations(request: Request, db: DatabaseSession, groupId: string) {
  const {data,write} = await input(request), saved = await replay(db,write)
  if (saved) return saved
  fields(data,['marker_ids'])
  const ids = data.marker_ids
  if (!Array.isArray(ids) || !ids.every(validId) || new Set(ids).size !== ids.length) return invalid('请选择有效且不重复的标注')
  await requireGroup(db,groupId)
  const list = JSON.stringify(ids)
  const count = await db.prepare('SELECT count(*) n FROM markers WHERE id IN (SELECT value FROM json_each(?)) AND removed_at IS NULL AND group_id<>?').bind(list,groupId).first<{n:number}>()
  if (count?.n !== ids.length) {
    const concurrent = await replay(db,write)
    if (concurrent) return concurrent
    return invalid('标注不存在、已删除或属于当前分组')
  }
  // Triggers and foreign keys recheck references in the transaction, including
  // changes that happen after the preliminary validation.
  const statements = [
    db.prepare('DELETE FROM group_location_links WHERE group_id=? AND marker_id NOT IN (SELECT value FROM json_each(?))').bind(groupId,list),
    db.prepare('INSERT INTO group_location_links(group_id,marker_id) SELECT ?,value FROM json_each(?) WHERE 1 ON CONFLICT(group_id,marker_id) DO NOTHING').bind(groupId,list),
    appendSnapshots(db,groupId,ids)
  ]
  try {
    return await commitWrite(db,write,statements,{items:ids.map(marker_id=>({group_id:groupId,marker_id}))})
  } catch(error) {
    if (String(error).includes('invalid cross-group location') || String(error).includes('FOREIGN KEY constraint failed')) throw new AppError(409,'LOCATION_CHANGED','标注已变化，请重新选择')
    throw error
  }
}
