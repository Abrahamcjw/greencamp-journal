import type { DatabaseSession, Env } from './env.ts'
import { pagination } from './pagination.ts'
import { AppError, json } from './errors.ts'
import { commitWrite, replay, sha256, writeKey } from './idempotency.ts'
import { abandonUpload, bucket, drainMediaCleanup, reserveUpload } from './media-cleanup.ts'
import { ids, input } from './records/common.ts'
import { cameraKey, captureExif, exifFields, selectionSignature, type Capture, type CaptureExif } from '../shared/media-identity.ts'
import { withCaptureLock } from './media-identity.ts'

const MAX_BYTES = 20 * 1024 * 1024
function text(form: FormData, name: string): string | null {
  const value = form.get(name)
  if (value === null || value === '') return null
  if (typeof value !== 'string' || value.length > 512) throw new AppError(400, 'MEDIA_METADATA', '图片资料无效')
  return value
}
function number(form: FormData, name: string, min: number, max: number, integer = false) {
  const value = text(form, name)
  if (value === null) return null
  const n = Number(value)
  if (!value.trim() || !Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))) throw new AppError(400, 'MEDIA_METADATA', '图片资料无效')
  return n
}
function imageType(data: Uint8Array) {
  const matches = (offset: number, values: number[]) => values.every((n, i) => data[offset + i] === n)
  if (matches(0, [255, 216, 255])) return 'image/jpeg'
  if (matches(0, [137, 80, 78, 71, 13, 10, 26, 10])) return 'image/png'
  if (matches(0, [71, 73, 70, 56]) && [55, 57].includes(data[4]) && data[5] === 97) return 'image/gif'
  if (matches(0, [82, 73, 70, 70]) && matches(8, [87, 69, 66, 80])) return 'image/webp'
  throw new AppError(415, 'MEDIA_TYPE', '请选择 JPEG、PNG、GIF 或 WebP 图片')
}
export async function uploadMedia(request: Request, env: Env, db: DatabaseSession): Promise<Response> {
  const storage = bucket(env)
  if (Number(request.headers.get('Content-Length')) > MAX_BYTES + 512 * 1024 + 65536) throw new AppError(413, 'MEDIA_SIZE', '图片超过上传大小限制')
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('multipart/form-data;')) throw new AppError(415, 'MEDIA_FORM', '请提交图片文件')
  let form: FormData
  try { form = await request.formData() } catch { throw new AppError(400, 'MEDIA_FORM', '图片表单无效') }
  const file = form.get('file')
  if (!(file instanceof File) || !file.size || form.getAll('file').length !== 1) throw new AppError(400, 'MEDIA_FILE', '请选择一张图片')
  if (file.size > MAX_BYTES) throw new AppError(413, 'MEDIA_SIZE', '图片超过上传大小限制')
  const data = await file.arrayBuffer()
  const content_type = imageType(new Uint8Array(data))
  if (file.type && file.type !== content_type && file.type !== 'application/octet-stream') throw new AppError(415, 'MEDIA_TYPE', '图片格式与文件内容不符')
  const filename = text(form, 'filename') ?? file.name.slice(0, 512)
  const width = number(form, 'width', 1, 2147483647, true), height = number(form, 'height', 1, 2147483647, true)
  const time = text(form, 'time'), lat = number(form, 'lat', -90, 90), lon = number(form, 'lon', -180, 180)
  if ((lat === null) !== (lon === null)) throw new AppError(400, 'MEDIA_METADATA', '经纬度须成对提供')
  const thumbRaw = form.get('thumb')
  let thumbData: ArrayBuffer | null = null
  let thumbType: string | null = null
  if (thumbRaw !== null) {
    if (!(thumbRaw instanceof File) || !thumbRaw.size || thumbRaw.size > 512 * 1024) throw new AppError(400, 'MEDIA_THUMB', '缩略图无效')
    thumbData = await thumbRaw.arrayBuffer()
    thumbType = imageType(new Uint8Array(thumbData))
  }
  const metadata = [filename, content_type, width, height, time, lat, lon]
  const original: CaptureExif = {}
  for (const field of exifFields) {
    if (form.getAll(field).length > 1) throw new AppError(400, 'MEDIA_METADATA', '图片资料重复')
    const value = text(form, field)
    if (value) original[field] = value
  }
  const exif = captureExif(original)
  const capture = Object.keys(exif).length ? JSON.stringify(exif) : null
  const fileHash = await sha256(data)
  const fpPayload = thumbData ? [metadata, fileHash, await sha256(thumbData)] : [metadata, fileHash]
  if (Object.keys(original).length) fpPayload.push(JSON.stringify(original))
  const write = await writeKey(request, JSON.stringify(fpPayload))
  async function previousUpload() {
    const existing = await replay(db, write)
    if (!existing) return null
    const { id } = await existing.clone().json() as { id: string }
    await drainMediaCleanup(env, db, id)
    if (!await db.prepare('SELECT id FROM media WHERE id=?').bind(id).first()) throw new AppError(404, 'MEDIA_NOT_FOUND', '图片已删除，请重新上传')
    return existing
  }
  const previous = await previousUpload()
  if (previous) return previous
  await drainMediaCleanup(env, db, write.key)
  return withCaptureLock(db, write, { ...exif, lat, lon }, async (match, checks) => {
    if (checks.length) {
      const concurrent = await previousUpload()
      if (concurrent) return concurrent
    }
    if (match) return commitWrite(db, write, checks, { id: match }, 201)
    const id = write.key, object_key = 'media/' + id + '/' + crypto.randomUUID()
    const thumb_object_key = thumbData ? 'media/' + id + '/thumb-' + crypto.randomUUID() : null
    // Each attempt reserves separate objects. Only the committed attempt keeps them.
    await reserveUpload(db, object_key, id)
    try {
      if (thumb_object_key) await reserveUpload(db, thumb_object_key, id)
      const uploads: Promise<unknown>[] = [storage.put(object_key, data, { httpMetadata: { contentType: content_type } })]
      if (thumb_object_key && thumbData && thumbType) uploads.push(storage.put(thumb_object_key, thumbData, { httpMetadata: { contentType: thumbType } }))
      const failure = (await Promise.allSettled(uploads)).find(r => r.status === 'rejected')
      if (failure) throw failure.reason
      const insert = db.prepare(`INSERT INTO media (id,object_key,thumb_object_key,filename,content_type,width,height,time,lat,lon,capture_exif)
        VALUES (?, (SELECT object_key FROM media_cleanup WHERE object_key=? AND ready_at>unixepoch()*1000),
          (SELECT object_key FROM media_cleanup WHERE object_key=? AND ready_at>unixepoch()*1000), ?,?,?,?,?,?,?,?)`)
        .bind(id, object_key, thumb_object_key, ...metadata, capture)
      const response = await commitWrite(db, write, [...checks, insert], { id }, 201)
      const saved = await db.prepare('SELECT object_key, thumb_object_key FROM media WHERE id=?').bind(id).first<{ object_key: string; thumb_object_key: string | null }>()
      if (saved?.object_key !== object_key) await abandonUpload(env, db, object_key, id)
      if (thumb_object_key && saved?.thumb_object_key !== thumb_object_key) await abandonUpload(env, db, thumb_object_key, id)
      if (!saved) throw new AppError(404, 'MEDIA_NOT_FOUND', '图片已删除，请重新上传')
      return response
    } catch (error) {
      await abandonUpload(env, db, object_key, id)
      if (thumb_object_key) await abandonUpload(env, db, thumb_object_key, id)
      throw error
    }
  })
}
export async function readMedia(request: Request, env: Env, db: DatabaseSession, id: string): Promise<Response> {
  const row = await db.prepare('SELECT object_key, thumb_object_key, content_type FROM media WHERE id = ?').bind(id).first<{ object_key: string; thumb_object_key: string | null; content_type: string }>()
  if (!row) throw new AppError(404, 'MEDIA_NOT_FOUND', '图片不存在')
  const wantThumb = new URL(request.url).searchParams.get('v') === 'thumb'
  const primaryKey = wantThumb && row.thumb_object_key ? row.thumb_object_key : row.object_key
  const cacheControl = env.PUBLIC_READ_ACCESS === 'true' ? 'public, max-age=31536000, immutable' : 'private, max-age=31536000, immutable'
  const etag = `"${primaryKey}"`
  if (request.headers.get('If-None-Match') === etag) {
    return new Response(null, { status: 304, headers: { ETag: etag, 'Cache-Control': cacheControl } })
  }
  let object = await bucket(env).get(primaryKey)
  let usedKey = primaryKey
  if (!object && wantThumb && row.thumb_object_key) {
    object = await bucket(env).get(row.object_key)
    usedKey = row.object_key
  }
  if (!object) throw new AppError(404, 'MEDIA_NOT_FOUND', '图片不存在')
  return new Response(object.body, {
    headers: {
      'Content-Type': object.httpMetadata?.contentType || row.content_type,
      'Cache-Control': cacheControl,
      ETag: `"${usedKey}"`,
      'X-Content-Type-Options': 'nosniff'
    }
  })
}

const inLibrary = `m.content_type LIKE 'image/%' AND (
    EXISTS(SELECT 1 FROM media_links l WHERE l.media_id=m.id) OR
    EXISTS(SELECT 1 FROM memory_post_media pm WHERE pm.media_id=m.id) OR
    EXISTS(SELECT 1 FROM rig_media rm WHERE rm.media_id=m.id) OR
    EXISTS(SELECT 1 FROM trail_media tm WHERE tm.media_id=m.id) OR
    EXISTS(SELECT 1 FROM markers mk WHERE mk.thumbnail_media_id=m.id AND mk.removed_at IS NULL))`

export async function mediaSelection(request: Request, db: DatabaseSession) {
  const { data } = await input(request, ['media_ids'])
  const selected = ids(data.media_ids)
  const { results } = await db.prepare(`SELECT m.id,m.capture_exif,m.lat,m.lon FROM media m
    WHERE m.id IN (SELECT value FROM json_each(?)) AND m.capture_exif IS NOT NULL AND ${inLibrary}
    ORDER BY m.rowid`).bind(JSON.stringify(selected)).all<{ id: string; capture_exif: string; lat: number | null; lon: number | null }>()
  const salt = crypto.randomUUID()
  const items = []
  for (const row of results) {
    const photo: Capture = JSON.parse(row.capture_exif)
    if (!photo.exif_uid && !cameraKey(photo)) continue
    if (row.lat !== null && row.lon !== null) Object.assign(photo, { lat: row.lat, lon: row.lon })
    items.push({ id: row.id, signature: await selectionSignature(photo, salt) })
  }
  return json({ salt, items })
}

export async function listMedia(request: Request, db: DatabaseSession) {
  const { limit, offset } = pagination(request)
  const rows = (await db.prepare(`SELECT m.id,m.filename,m.content_type,m.width,m.height,m.time,m.lat,m.lon,count(*) OVER() total
    FROM media m WHERE ${inLibrary} ORDER BY coalesce(m.time,'') DESC,m.id LIMIT ? OFFSET ?`).bind(limit+1,offset).all<Record<string,unknown>>()).results
  const total = rows.length ? Number(rows[0].total) : (await db.prepare(`SELECT count(*) n FROM media m WHERE ${inLibrary}`).first<{n:number}>())?.n ?? 0
  const items = rows.slice(0,limit).map(({total,...m})=>({...m,media_id:m.id}))
  return json({items,total,has_more:offset+items.length<total,next_offset:offset+items.length})
}
