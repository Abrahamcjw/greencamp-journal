import type { DatabaseSession, Env, Statement } from '../env.ts'
import { AppError, json } from '../errors.ts'
import { commitWrite, replay, sha256, writeKey, type WriteKey } from '../idempotency.ts'
import { drainMediaCleanup } from '../media-cleanup.ts'

export type Input = Record<string, unknown>
export function invalid(message: string): never { throw new AppError(400, 'INVALID_INPUT', message) }
export function missing(message: string): never { throw new AppError(404, 'NOT_FOUND', message) }
export function id(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 128) return invalid('编号无效')
  return value
}
export function ids(value: unknown, max = Infinity): string[] {
  if (!Array.isArray(value) || value.length > max) return invalid('列表无效')
  const list = value.map(id)
  if (new Set(list).size !== list.length) return invalid('编号重复')
  return list
}
export function text(value: unknown, required = false): string {
  if (typeof value !== 'string' || (required && !value.trim())) return invalid('文本无效')
  return required ? value.trim() : value
}
export function number(value: unknown): number | null {
  if (value === null) return null
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return invalid('数值须为非负数')
  return value
}
export async function input(request: Request, allowed: string[]) {
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new AppError(415, 'INVALID_CONTENT_TYPE', '请提交 JSON')
  let raw: string, value: unknown
  try { raw = await request.text(); value = JSON.parse(raw) } catch { throw new AppError(400, 'INVALID_JSON', 'JSON 格式无效') }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid('请求内容无效')
  const data = value as Input
  if (!Object.keys(data).length || Object.keys(data).some(k => !allowed.includes(k))) return invalid('请求字段无效')
  return { data, write: await writeKey(request, await sha256(raw)) }
}
export async function groupExists(db: DatabaseSession, group: string) {
  if (!await db.prepare('SELECT id FROM groups WHERE id=?').bind(group).first()) missing('出钓记录不存在')
}
export async function requireMedia(db: DatabaseSession, list: string[]) {
  const row = await db.prepare('SELECT count(*) n FROM media WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(list)).first<{n:number}>()
  if (row?.n !== list.length) missing('图片不存在')
}
// The receipt status CHECK aborts a batch if a read used to prepare it is stale.
// The receipt and all business statements are rolled back together.
export function guard(db: DatabaseSession, write: WriteKey, condition: string, ...values: unknown[]) {
  return db.prepare('UPDATE request_receipts SET response_status=CASE WHEN ('+condition+') THEN response_status ELSE 0 END WHERE request_key=?').bind(...values,write.key)
}
interface ReceiptBody { data: unknown; cleanup: string[] }
async function finish(env: Env, db: DatabaseSession, response: Response) {
  const result = await response.json() as ReceiptBody
  if (result.cleanup.length) await drainMediaCleanup(env, db, result.cleanup)
  return json(result.data,response.status)
}
export async function previous(env: Env, db: DatabaseSession, write: WriteKey) {
  const response = await replay(db,write)
  return response ? finish(env,db,response) : null
}
export async function save(env: Env, db: DatabaseSession, write: WriteKey, statements: Statement[], data: unknown, cleanup: string[] = [], status = 200) {
  let response: Response
  try { response = await commitWrite(db,write,statements,{data,cleanup:[...new Set(cleanup)]},status) }
  catch (error) {
    if (String(error).includes('response_status BETWEEN')) throw new AppError(409,'RECORD_CHANGED','记录已变化，请重新读取')
    throw error
  }
  return finish(env,db,response)
}
export { writeKey }

export type PhotoOwner = 'catch_id' | 'group_equipment_id' | 'group_technique_id'
export interface Photo { id:string; media_id:string; position:number }
export async function photos(db: DatabaseSession, field: PhotoOwner, owner: string) {
  return (await db.prepare('SELECT id,media_id,position FROM media_links WHERE '+field+'=? ORDER BY position,id').bind(owner).all<Photo>()).results
}
export function photoGuard(db: DatabaseSession, write: WriteKey, field: PhotoOwner, owner: string, old: Photo[]) {
  return guard(db,write,'(SELECT json_group_array(json_array(id,media_id,position)) FROM (SELECT id,media_id,position FROM media_links WHERE '+field+'=? ORDER BY position,id))=?',owner,JSON.stringify(old.map(p=>[p.id,p.media_id,p.position])))
}
export function addPhoto(db: DatabaseSession, field: PhotoOwner, owner: string, media: string, position: number) {
  return db.prepare('INSERT INTO media_links(id,media_id,'+field+',position) VALUES(?,?,?,?)').bind(crypto.randomUUID(),media,owner,position)
}
export function replacePhotos(db: DatabaseSession, field: PhotoOwner, owner: string, old: Photo[], desired: string[], statements: Statement[]) {
  const keep = new Set(desired), removed = old.filter(p=>!keep.has(p.media_id))
  if (field === 'catch_id') {
    // Preserve link IDs when reordering. The number of statements does not depend on the photo count.
    const current = new Map(old.map(p=>[p.media_id,p]))
    const changes = desired.flatMap((media,position) => {
      const link = current.get(media)
      return link?.position === position ? [] : [[link?.id ?? crypto.randomUUID(),media,position]]
    })
    if (changes.length) statements.push(db.prepare(`INSERT INTO media_links(id,media_id,catch_id,position)
      SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]'),?,json_extract(value,'$[2]') FROM json_each(?) WHERE 1
      ON CONFLICT(id) DO UPDATE SET position=excluded.position
      WHERE media_links.catch_id=excluded.catch_id AND media_links.media_id=excluded.media_id`).bind(owner,JSON.stringify(changes)))
    if (removed.length) statements.push(db.prepare('DELETE FROM media_links WHERE catch_id=? AND id IN (SELECT value FROM json_each(?))')
      .bind(owner,JSON.stringify(removed.map(p=>p.id))))
    return removed.map(p=>p.media_id)
  }
  // A usage record has a unique single-photo slot. A different old file
  // must be released before inserting its replacement, inside the same batch.
  for (const p of removed) statements.push(db.prepare('DELETE FROM media_links WHERE id=?').bind(p.id))
  for (const [position,media] of desired.entries()) {
    const existing = old.find(p=>p.media_id===media)
    if (!existing) statements.push(addPhoto(db,field,owner,media,position))
    else if (existing.position!==position) statements.push(db.prepare('UPDATE media_links SET position=? WHERE id=?').bind(position,existing.id))
  }
  return removed.map(p=>p.media_id)
}
