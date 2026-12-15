import { distanceKm, validCoordinate, type Coordinate } from '../../shared/coordinates.ts'
import { validDate } from '../../shared/time.ts'
import { matchingMarkerKinds } from '../../shared/markers.ts'
import {
  isMemoryPostId, memoryPostError, memoryPostFields, memoryPostPatchFields,
  type MemoryPost, type MemoryPostPatch, type MemoryPostPage, type LocatedPhoto
} from '../../shared/memory-posts.ts'
import type { DatabaseSession, Env, Statement } from '../env.ts'
import { json } from '../errors.ts'
import type { WriteKey } from '../idempotency.ts'
import { pagination } from '../pagination.ts'
import { guard, input, invalid, missing, previous, requireMedia, save, writeKey } from './common.ts'

interface PostRow {
  id: string
  marker_id: string | null
  marker_name: string | null
  date: string | null
  body: string
  cover_media_id: string
  created_at: string
  liked: 0 | 1
  revision: number
  trails: string
  photos: string
}

const gps = 'f.lat BETWEEN -90 AND 90 AND f.lon BETWEEN -180 AND 180'
const located = `EXISTS (SELECT 1 FROM memory_post_media pm JOIN media f ON f.id=pm.media_id
  WHERE pm.post_id=p.id AND (pm.marker_id IS NOT NULL OR (${gps})))`
const source = ' FROM memory_posts p LEFT JOIN markers m ON m.id=p.marker_id'
const columns = `p.id,p.date,p.body,p.cover_media_id,p.liked,p.created_at,p.marker_id,
  p.revision,m.name AS marker_name,
  (SELECT json_group_array(json_object('id',t.id,'name',t.name)) FROM trails t JOIN trail_posts l ON t.id=l.trail_id WHERE l.post_id=p.id) AS trails,
  (SELECT json_group_array(json_object('id',id,'filename',filename,'time',time,
    'width',width,'height',height,'lat',lat,'lon',lon,'marker_id',marker_id,'marker_name',marker_name)) FROM (
    SELECT f.id,f.filename,f.time,f.width,f.height,f.lat,f.lon,pm.marker_id,mk.name AS marker_name
    FROM memory_post_media pm JOIN media f ON f.id=pm.media_id LEFT JOIN markers mk ON mk.id=pm.marker_id WHERE pm.post_id=p.id ORDER BY pm.position
  )) AS photos`

function present(row: PostRow): MemoryPost {
  const photos: LocatedPhoto[] = JSON.parse(row.photos)
  return {
    id: row.id, marker_id: row.marker_id, marker_name: row.marker_name, date: row.date,
    trails: JSON.parse(row.trails), body: row.body, photos, media_ids: photos.map(photo => photo.id), cover_media_id: row.cover_media_id,
    liked: !!row.liked, like_count: row.liked, created_at: row.created_at,
    fuzzy: row.date === null || !photos.some(photo => photo.marker_id ||
      (photo.lat != null && photo.lon != null && validCoordinate({lat: photo.lat, lon: photo.lon})))
  }
}

async function getPost(db: DatabaseSession, id: string) {
  return db.prepare('SELECT ' + columns + source + ' WHERE p.id=?').bind(id).first<PostRow>()
}

export async function readMemoryPost(db: DatabaseSession, id: string) {
  const row = await getPost(db, id)
  return row ? json(present(row)) : missing('回忆不存在')
}

export async function listMemoryPosts(request: Request, db: DatabaseSession) {
  const params = new URL(request.url).searchParams
  const scope = params.get('scope') ?? 'regular', order = params.get('order') ?? 'desc'
  if (scope !== 'regular' && scope !== 'fuzzy' && scope !== 'all') return invalid('回忆范围无效')
  if (order !== 'asc' && order !== 'desc' && order !== 'created') return invalid('排序方式无效')
  const minutes = Number(params.get('offset_minutes') ?? 0)
  if (!Number.isInteger(minutes) || Math.abs(minutes) > 840) return invalid('时区偏移无效')
  const values: string[] = []
  const searching = params.has('q')
  const fuzzy = !searching && scope === 'fuzzy'
  const all = !searching && scope === 'all'
  const where = all ? [] : [fuzzy ? `(p.date IS NULL OR NOT ${located})` : `p.date IS NOT NULL AND ${located}`]
  if(params.has('post_id')){
    where[0]='p.id=?'
    values.push(params.get('post_id')!)
  }
  if (params.has('photo_lat') || params.has('photo_lon')) {
    const lat = params.get('photo_lat'), lon = params.get('photo_lon')
    if (!lat?.trim() || !lon?.trim() || !validCoordinate({lat: Number(lat), lon: Number(lon)}) || searching || fuzzy || all) {
      return invalid('拍摄位置无效')
    }
    where.push(`EXISTS (SELECT 1 FROM memory_post_media pm JOIN media f ON f.id=pm.media_id
      WHERE pm.post_id=p.id AND pm.marker_id IS NULL AND f.lat=? AND f.lon=?)`)
    values.push(lat,lon)
  }
  if (searching) {
    // FEED-10 searches the complete regular feed, independent of the home filters.
    const q = params.get('q')!.trim()
    if (q) {
      where.push(`(instr(lower(p.body),lower(?)) OR EXISTS (
        SELECT 1 FROM memory_post_media pm JOIN markers mk ON mk.id=pm.marker_id
        WHERE pm.post_id=p.id AND (instr(lower(mk.name),lower(?))
          OR mk.kind IN (SELECT value FROM json_each(?))
          OR EXISTS (SELECT 1 FROM groups g WHERE g.id=mk.group_id AND instr(lower(g.name),lower(?)))
          OR EXISTS (SELECT 1 FROM group_location_links l JOIN groups g ON g.id=l.group_id
            WHERE l.marker_id=mk.id AND instr(lower(g.name),lower(?))))))`)
      values.push(q, q, JSON.stringify(matchingMarkerKinds(q)), q, q)
    }
  } else {
    const from = params.get('from'), to = params.get('to')
    if ((from !== null && !validDate(from)) || (to !== null && !validDate(to)) || (from && to && from > to)) {
      return invalid('日期范围无效')
    }
    if (from) { where.push('p.date>=?'); values.push(from) }
    if (to) { where.push('p.date<=?'); values.push(to) }
    const markers = params.getAll('marker_id')
    if (markers.length) {
      if (markers.length === 1 && !markers[0]) where.push('0')
      else {
        if (!markers.every(isMemoryPostId)) return invalid('标点编号无效')
        where.push(`EXISTS (SELECT 1 FROM memory_post_media pm JOIN markers mk ON mk.id=pm.marker_id
          WHERE pm.post_id=p.id AND mk.removed_at IS NULL AND mk.id IN (SELECT value FROM json_each(?)))`)
        values.push(JSON.stringify(markers))
      }
    }
  }
  const { limit, offset } = pagination(request)
  const query = source + (where.length ? ' WHERE ' + where.join(' AND ') : '')
  if (params.has('calendar')) {
    if (params.get('calendar') !== '1' || searching) return invalid('日历查询条件无效')
    const dates = await db.prepare('SELECT p.date,count(*) AS n' + query + ' GROUP BY p.date ORDER BY p.date')
      .bind(...values).all<{ date: string | null; n: number }>()
    return json({
      dates: dates.results.flatMap(day => day.date ? [day.date] : []),
      total: dates.results.reduce((count, day) => count + day.n, 0)
    })
  }
  const direction = order === 'asc' ? 'ASC' : 'DESC'
  const created = order === 'created' || (fuzzy && !params.has('order'))
  // 缺日期时仅排序使用设备当地的创建日期，日历和筛选仍按回忆日期。
  const day = all || fuzzy ? "coalesce(p.date,date(p.created_at, ? || ' minutes'))" : 'p.date'
  const sort = created ? 'p.created_at DESC,p.rowid DESC' : `${day} ${direction},p.created_at ${direction},p.rowid ${direction}`
  const sortValues = !created && (all || fuzzy) ? [String(minutes)] : []
  const rows = await db.prepare(`SELECT ${columns},count(*) OVER() AS total ${query} ORDER BY ${sort} LIMIT ? OFFSET ?`)
    .bind(...values, ...sortValues, limit, offset).all<PostRow & { total: number }>()
  const items = rows.results.map(present)
  const total = rows.results[0]?.total ?? (offset
    ? (await db.prepare('SELECT count(*) AS n' + query).bind(...values).first<{ n: number }>())?.n ?? 0 : 0)
  const next_offset = offset + items.length
  return json({ items, total, next_offset, has_more: next_offset < total } satisfies MemoryPostPage)
}

function revisionGuard(db: DatabaseSession, write: WriteKey, row: PostRow) {
  return guard(db, write, 'EXISTS (SELECT 1 FROM memory_posts WHERE id=? AND revision=?)', row.id, row.revision)
}

export async function nearbyPhotoPlaces(request: Request, db: DatabaseSession) {
  const params = new URL(request.url).searchParams
  const radius = Number(params.get('radius'))
  const id = params.get('marker_id')
  if (!isMemoryPostId(id) || ![1000,3000,5000,10000].includes(radius)) return invalid('周边范围无效')
  const point = await db.prepare('SELECT lat,lon FROM markers WHERE id=? AND removed_at IS NULL').bind(id).first<Coordinate>()
  if (!point) return missing('标点不存在')
  const delta = radius / 110000
  const rows = await db.prepare(`SELECT f.lat,f.lon,count(*) AS photos
    FROM media f JOIN memory_post_media pm ON pm.media_id=f.id JOIN memory_posts p ON p.id=pm.post_id
    WHERE f.lat BETWEEN ? AND ? AND ${gps} AND pm.marker_id IS NULL AND p.date IS NOT NULL
    GROUP BY f.lat,f.lon`).bind(point.lat-delta, point.lat+delta).all<Coordinate & {photos:number}>()
  const items = rows.results.map(row => ({...row, distance_m: distanceKm(point,row)*1000}))
    .filter(row => row.distance_m <= radius).sort((a,b) => a.distance_m - b.distance_m)
  return json({items})
}

async function markerGuard(db: DatabaseSession, write: WriteKey, ids: string[]) {
  const sql = 'SELECT count(*) AS n FROM markers WHERE id IN (SELECT value FROM json_each(?)) AND removed_at IS NULL'
  const payload = JSON.stringify(ids)
  const count = await db.prepare(sql).bind(payload).first<{n:number}>()
  if (count?.n !== ids.length) return missing('标点不存在或已删除')
  return guard(db, write, '(' + sql + ')=?', payload, ids.length)
}

function replaceImages(db: DatabaseSession, statements: Statement[], id: string, images: string[], markers: (string|null)[]) {
  const payload = JSON.stringify(images.map((image,i) => [image,markers[i]]))
  statements.push(db.prepare(`INSERT INTO memory_post_media(post_id,media_id,position,marker_id)
    SELECT ?,json_extract(value,'$[0]'),key,json_extract(value,'$[1]') FROM json_each(?) WHERE 1
    ON CONFLICT(post_id,media_id) DO UPDATE SET position=excluded.position,marker_id=excluded.marker_id
    WHERE position<>excluded.position OR marker_id IS NOT excluded.marker_id`).bind(id, payload))
  statements.push(db.prepare(`DELETE FROM memory_post_media WHERE post_id=?
    AND media_id NOT IN (SELECT value FROM json_each(?))`).bind(id, JSON.stringify(images)))
}

export async function writeMemoryPost(request: Request, env: Env, db: DatabaseSession, postId?: string) {
  const creating = postId === undefined
  const { data, write } = await input(request, creating ? [...memoryPostFields] : [...memoryPostPatchFields])
  const saved = await previous(env, db, write)
  if (saved) return saved
  const error = memoryPostError(data, creating)
  if (error) return invalid(error)
  const patch = data as MemoryPostPatch
  const old = creating ? null : await getPost(db, postId)
  if (!creating && !old) return await previous(env, db, write) ?? missing('回忆不存在')

  const statements: Statement[] = []
  const id = old?.id ?? crypto.randomUUID()
  if (old) statements.push(revisionGuard(db, write, old))
  const date = patch.date === undefined ? old?.date ?? null : patch.date
  const body = patch.body ?? old?.body ?? ''
  const previousPhotos = old ? present(old).photos : []
  const byId = new Map(previousPhotos.map(photo => [photo.id, photo.marker_id]))
  const existing = [...byId.keys()]
  const images = patch.media_ids ?? existing
  // Legacy callers can set a single location. Reordering preserves each existing association.
  const markers = patch.photo_marker_ids ?? images.map(image => patch.marker_id !== undefined
    ? patch.marker_id : byId.has(image) ? byId.get(image)! : old?.marker_id ?? null)
  const changed = new Set<string>()
  markers.forEach((id, i) => { if (id && byId.get(images[i]) !== id) changed.add(id) })
  if (changed.size) statements.push(await markerGuard(db, write, [...changed]))
  const marker = markers.every(id => id === markers[0]) ? markers[0] : null
  const keep = new Set(images)
  const cover = patch.cover_media_id ?? (old && keep.has(old.cover_media_id) ? old.cover_media_id : images[0])
  if (!keep.has(cover)) return invalid('封面须选用本篇图片')
  if (patch.media_ids) {
    await requireMedia(db, images)
    statements.push(guard(db, write, '(SELECT count(*) FROM media WHERE id IN (SELECT value FROM json_each(?)))=?',
      JSON.stringify(images), images.length))
  }
  if (old) {
    const liked = patch.liked === undefined ? old.liked : Number(patch.liked)
    statements.push(db.prepare(`UPDATE memory_posts SET marker_id=?,date=?,body=?,cover_media_id=?,liked=?,
      revision=revision+1 WHERE id=?`).bind(marker, date, body, cover, liked, id))
  } else {
    statements.push(db.prepare(`INSERT INTO memory_posts(id,marker_id,date,body,cover_media_id,created_at)
      VALUES (?,?,?,?,?,?)`).bind(id, marker, date, body, cover, new Date().toISOString()))
  }
  if (patch.media_ids || patch.marker_id !== undefined) replaceImages(db, statements, id, images, markers)
  return save(env, db, write, statements, { id }, existing.filter(key => !keep.has(key)), creating ? 201 : 200)
}

export async function deleteMemoryPost(request: Request, env: Env, db: DatabaseSession, id: string) {
  const write = await writeKey(request)
  const saved = await previous(env, db, write)
  if (saved) return saved
  const old = await getPost(db, id)
  if (!old) return await previous(env, db, write) ?? missing('回忆不存在')
  return save(env, db, write, [
    revisionGuard(db, write, old),
    db.prepare('DELETE FROM memory_posts WHERE id=?').bind(id)
  ], { id }, present(old).media_ids)
}
