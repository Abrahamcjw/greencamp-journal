import type { DatabaseSession, Env } from './env.ts'
import { AppError } from './errors.ts'

export function bucket(env: Env) {
  if (!env.MEDIA) throw new AppError(503, 'MEDIA_CONFIG', '媒体存储未配置')
  return env.MEDIA
}

// A live media row always protects its object. A ready task cannot be adopted by an upload.
export async function drainMediaCleanup(env: Env, db: DatabaseSession, mediaId?: string | readonly string[]) {
  const storage = bucket(env)
  // Use a fixed number of database statements even for a long list of photos.
  const scope = mediaId === undefined ? '' : ' AND media_id IN (SELECT value FROM json_each(?))'
  const ids = JSON.stringify(typeof mediaId === 'string' ? [mediaId] : mediaId)
  const expired = db.prepare('DELETE FROM media WHERE object_key IN (SELECT object_key FROM media_cleanup WHERE ready_at <= unixepoch()*1000' + scope + ') AND NOT EXISTS (SELECT 1 FROM retained_media WHERE media_id=media.id)')
  await (mediaId === undefined ? expired : expired.bind(ids)).run()
  const query = 'SELECT object_key FROM media_cleanup c WHERE ready_at <= unixepoch()*1000 AND NOT EXISTS (SELECT 1 FROM media WHERE object_key=c.object_key OR thumb_object_key=c.object_key)'
  const selected = mediaId === undefined ? db.prepare(query + ' ORDER BY ready_at, object_key LIMIT 20') : db.prepare(query + scope + ' ORDER BY object_key').bind(ids)
  const { results } = await selected.all<{ object_key: string }>()
  const removed: string[] = []
  for (const { object_key } of results) {
    try {
      await storage.delete(object_key)
      removed.push(object_key)
    } catch { /* Keep this file's task for the next retry. */ }
  }
  if (!results.length) return
  const pending = new AppError(503, 'MEDIA_CLEANUP_PENDING', '图片文件清理失败，请重试')
  if (removed.length) {
    try {
      await db.prepare('DELETE FROM media_cleanup WHERE object_key IN (SELECT value FROM json_each(?))')
        .bind(JSON.stringify(removed)).run()
    } catch { throw pending }
  }
  if (removed.length !== results.length) throw pending
}

export async function reserveUpload(db: DatabaseSession, key: string, id: string) {
  await db.prepare('INSERT INTO media_cleanup(object_key,media_id,ready_at) VALUES(?,?,unixepoch()*1000+3600000)').bind(key, id).run()
}

export async function abandonUpload(env: Env, db: DatabaseSession, key: string, id: string) {
  // Do not collect a successfully committed object even if its response was lost.
  await db.prepare('INSERT INTO media_cleanup(object_key,media_id,ready_at) SELECT ?,?,0 WHERE NOT EXISTS (SELECT 1 FROM media WHERE object_key=?) ON CONFLICT(object_key) DO UPDATE SET ready_at=0').bind(key, id, key).run()
  await drainMediaCleanup(env, db, id)
}
