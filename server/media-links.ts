import type { DatabaseSession, Env, Statement } from './env.ts'
import { AppError } from './errors.ts'
import { commitWrite, replay, sha256, writeKey } from './idempotency.ts'
import { drainMediaCleanup } from './media-cleanup.ts'

// Old records can have photos without an explicit cover.
export function equipmentCover(key:'e.id'|'v.id') {
  return `(SELECT media_id FROM media_links WHERE equipment_id=${key} ORDER BY role='main' DESC,position,id LIMIT 1)`
}
export function rigCover(key:'t.id'|'u.technique_id') {
  return `(SELECT media_id FROM rig_media WHERE technique_id=${key} ORDER BY is_cover DESC,position LIMIT 1)`
}

type Owner = 'group' | 'equipment'
const field = (owner: Owner|'marker') => owner+'_id'
interface Link { id: string; media_id: string; role: string | null; position: number }
async function body(request: Request) {
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new AppError(415, 'INVALID_CONTENT_TYPE', '请提交 JSON')
  let value: unknown, raw: string
  try { raw = await request.text(); value = JSON.parse(raw) } catch { throw new AppError(400, 'INVALID_JSON', 'JSON 格式无效') }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AppError(400, 'INVALID_INPUT', '图片关联资料无效')
  return { data: value as Record<string, unknown>, fingerprint: await sha256(raw) }
}
function validId(v: unknown): v is string { return typeof v === 'string' && v.trim().length > 0 && v.length <= 128 }
function requireRole(v: unknown): asserts v is 'main' | 'angle' | 'detail' {
  if (v !== 'main' && v !== 'angle' && v !== 'detail') throw new AppError(400, 'MEDIA_ROLE', '图片用途无效')
}
async function requireOwner(db: DatabaseSession, owner: Owner|'marker', id: string) {
  const sql = owner === 'marker' ? 'SELECT id FROM markers WHERE id=? AND removed_at IS NULL' : owner === 'group' ? 'SELECT id FROM groups WHERE id=?' : 'SELECT id FROM equipment WHERE id=? AND removed_at IS NULL'
  if (!await db.prepare(sql).bind(id).first()) throw new AppError(404, 'MEDIA_OWNER_NOT_FOUND', '图片所属记录不存在或已删除')
}
async function linkOf(db: DatabaseSession, owner: Owner, id: string, linkId: string) {
  const link = await db.prepare('SELECT id, media_id, role, position FROM media_links WHERE id=? AND ' + field(owner) + '=?').bind(linkId, id).first<Link>()
  if (!link) throw new AppError(404, 'MEDIA_LINK_NOT_FOUND', '图片关联不存在')
  return link
}
export async function addMediaLinks(request: Request, db: DatabaseSession, owner: Owner, id: string, markerId?:string) {
  const { data, fingerprint } = await body(request)
  const write = await writeKey(request, fingerprint), existing = await replay(db, write)
  if (existing) return existing
  await requireOwner(db, owner, id)
  const ids = data.media_ids ?? (owner === 'equipment' && data.media_id !== undefined ? [data.media_id] : undefined)
  if (!Array.isArray(ids) || !ids.length || (owner === 'group' && ids.length > 50) || !ids.every(validId) || new Set(ids).size !== ids.length || (data.media_ids !== undefined && data.media_id !== undefined)) throw new AppError(400, 'MEDIA_IDS', '请选择有效且不重复的图片')
  const marker = markerId ?? data.marker_id ?? null, role = data.role ?? 'angle', caption = data.caption ?? ''
  if (owner === 'group' && (data.role !== undefined || data.caption !== undefined)) throw new AppError(400, 'MEDIA_METADATA', '分组图片不使用装备用途')
  if (owner === 'equipment' && marker !== null) throw new AppError(400, 'MEDIA_METADATA', '装备图片不关联标注')
  if (marker !== null && (!validId(marker) || !await db.prepare('SELECT id FROM markers WHERE id=? AND group_id=? AND removed_at IS NULL').bind(marker, id).first())) throw new AppError(400, 'MEDIA_MARKER', '标注不属于当前分组')
  if (owner === 'equipment') requireRole(role)
  if (typeof caption !== 'string') throw new AppError(400, 'MEDIA_METADATA', '图片说明无效')
  const mediaList = JSON.stringify(ids)
  const available = await db.prepare('SELECT count(*) AS n FROM media WHERE id IN (SELECT value FROM json_each(?))').bind(mediaList).first<{n: number}>()
  if (available?.n !== ids.length) throw new AppError(404, 'MEDIA_NOT_FOUND', '图片不存在')
  const previous = await db.prepare('SELECT id FROM media_links WHERE ' + field(owner) + '=? AND media_id IN (SELECT value FROM json_each(?)) AND marker_id IS ? LIMIT 1').bind(id, mediaList, marker).first()
  if (previous) {
    const concurrent = await replay(db, write)
    if (concurrent) return concurrent
    throw new AppError(409, 'MEDIA_ALREADY_LINKED', '图片已关联当前记录')
  }
  const items = ids.map(media_id => ({ id: crypto.randomUUID(), media_id }))
  const payload = JSON.stringify(items)
  // One statement writes the ordered batch; triggers assign initial covers and retain files.
  const sql = owner === 'group'
    ? "INSERT INTO media_links(id,media_id,group_id,marker_id,position) SELECT json_extract(j.value,'$.id'),json_extract(j.value,'$.media_id'),?,?,(SELECT coalesce(max(position),-1) FROM media_links WHERE group_id=?)+CAST(j.key AS INTEGER)+1 FROM json_each(?) j ORDER BY CAST(j.key AS INTEGER)"
    : "INSERT INTO media_links(id,media_id,equipment_id,role,caption,position) SELECT json_extract(j.value,'$.id'),json_extract(j.value,'$.media_id'),?,CASE WHEN CAST(j.key AS INTEGER)=0 AND NOT EXISTS(SELECT 1 FROM media_links WHERE equipment_id=? AND role='main') THEN 'main' WHEN ?='main' THEN 'angle' ELSE ? END,?,(SELECT coalesce(max(position),-1) FROM media_links WHERE equipment_id=?)+CAST(j.key AS INTEGER)+1 FROM json_each(?) j ORDER BY CAST(j.key AS INTEGER)"
  const insert = owner === 'group' ? db.prepare(sql).bind(id, marker, id, payload) : db.prepare(sql).bind(id, id, role, role, caption, id, payload)
  try { return await commitWrite(db, write, [insert], { items }, 201) }
  catch (error) {
    if (String(error).includes('UNIQUE constraint failed:')) throw new AppError(409, 'MEDIA_ALREADY_LINKED', '图片已关联当前记录')
    throw error
  }
}
export async function editMediaLink(request: Request, db: DatabaseSession, owner: Owner, id: string, linkId: string) {
  const { data, fingerprint } = await body(request)
  const write = await writeKey(request, fingerprint), existing = await replay(db, write)
  if (existing) return existing
  await requireOwner(db, owner, id)
  const link = await linkOf(db, owner, id, linkId), statements: Statement[] = []
  if (owner === 'group') {
    if (data.role !== 'main') throw new AppError(400, 'MEDIA_ROLE', '请选择分组封面')
    statements.push(db.prepare('UPDATE groups SET cover_media_link_id=? WHERE id=?').bind(linkId, id))
  } else {
    if (data.role === undefined && data.caption === undefined) throw new AppError(400, 'INVALID_INPUT', '没有图片修改内容')
    if (data.role !== undefined) {
      requireRole(data.role)
      if (data.role === 'main') {
        statements.push(db.prepare("UPDATE media_links SET role='angle' WHERE equipment_id=? AND role='main' AND id<>? AND EXISTS(SELECT 1 FROM media_links WHERE id=? AND equipment_id=?)").bind(id, linkId, linkId, id))
        statements.push(db.prepare("UPDATE media_links SET role='main' WHERE id=? AND equipment_id=?").bind(linkId, id))
      } else {
        // Keep one cover when there is only one image; otherwise promote the next image.
        statements.push(db.prepare("UPDATE media_links SET role=? WHERE id=? AND equipment_id=? AND (role<>'main' OR EXISTS(SELECT 1 FROM media_links WHERE equipment_id=? AND id<>?))").bind(data.role, linkId, id, id, linkId))
        statements.push(db.prepare("UPDATE media_links SET role='main' WHERE id=(SELECT id FROM media_links WHERE equipment_id=? AND id<>? ORDER BY (position<? OR (position=? AND id<?)),position,id LIMIT 1) AND NOT EXISTS(SELECT 1 FROM media_links WHERE equipment_id=? AND role='main')").bind(id, linkId, link.position, link.position, linkId, id))
      }
    }
    if (data.caption !== undefined) {
      if (typeof data.caption !== 'string') throw new AppError(400, 'MEDIA_METADATA', '图片说明无效')
      statements.push(db.prepare('UPDATE media_links SET caption=? WHERE id=? AND equipment_id=?').bind(data.caption, linkId, id))
    }
  }
  return commitWrite(db, write, statements, { id: linkId })
}
export async function removeMediaLink(request: Request, env: Env, db: DatabaseSession, owner: Owner|'marker', id: string, linkId: string) {
  const write = await writeKey(request), existing = await replay(db, write)
  if (existing) {
    const result = await existing.clone().json() as {media_id: string}
    await drainMediaCleanup(env, db, result.media_id)
    return existing
  }
  await requireOwner(db, owner, id)
  const link = await db.prepare('SELECT id, media_id, role, position FROM media_links WHERE id=? AND ' + field(owner) + '=?').bind(linkId, id).first<Link>()
  if (!link) {
    const concurrent = await replay(db, write)
    if (!concurrent) throw new AppError(404, 'MEDIA_LINK_NOT_FOUND', '图片关联不存在')
    const saved = await concurrent.clone().json() as {media_id: string}
    await drainMediaCleanup(env, db, saved.media_id)
    return concurrent
  }
  const result = await commitWrite(db, write, [db.prepare('DELETE FROM media_links WHERE id=? AND ' + field(owner) + '=?').bind(linkId, id)], { id: linkId, media_id: link.media_id })
  await drainMediaCleanup(env, db, link.media_id)
  return result
}
