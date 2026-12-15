import { cameraKey, captureSignature, matchCapture, type Capture } from '../shared/media-identity.ts'
import type { DatabaseSession, Statement } from './env.ts'
import { AppError } from './errors.ts'
import type { WriteKey } from './idempotency.ts'
import { guard } from './records/common.ts'

const active = `NOT EXISTS (
  SELECT 1 FROM media_cleanup c WHERE c.object_key=m.object_key AND c.ready_at<=unixepoch()*1000
)`
const busy = () => new AppError(503, 'MEDIA_RETRY', '图片正在处理，请重试')

interface Candidate { id: string; capture_exif: string; lat: number | null; lon: number | null }

async function findMatch(db: DatabaseSession, photo: Capture): Promise<string | null> {
  const query = `SELECT m.id,m.capture_exif,m.lat,m.lon FROM media m
    WHERE m.capture_exif IS NOT NULL AND ` + active + ' AND '
  const candidates = async (condition: string, ...args: unknown[]) =>
    (await db.prepare(query + condition + ' ORDER BY m.rowid').bind(...args).all<Candidate>()).results
  // Do not attach different known UIDs to an earlier camera-only row.
  const rows = photo.exif_uid
    ? await candidates("json_extract(m.capture_exif, '$.exif_uid')=?", photo.exif_uid)
    : await candidates(`json_extract(m.capture_exif, '$.exif_serial')=?
      AND json_extract(m.capture_exif, '$.exif_original')=?`, photo.exif_serial, photo.exif_original)

  return matchCapture(captureSignature(photo), rows, row => {
    const prior: Capture = JSON.parse(row.capture_exif)
    if (row.lat !== null && row.lon !== null) Object.assign(prior, { lat: row.lat, lon: row.lon })
    return captureSignature(prior)
  })?.id ?? null
}

// Claim both identifiers together. An upload with fewer tags may only share one of them.
async function claim(db: DatabaseSession, keys: string, owner: string) {
  const sql = `INSERT INTO media_identity_locks(identity,owner,expires_at)
    SELECT value,?,unixepoch()+60 FROM json_each(?)
    WHERE NOT EXISTS (SELECT 1 FROM media_identity_locks
      WHERE identity IN (SELECT value FROM json_each(?)) AND expires_at>unixepoch())
    ON CONFLICT(identity) DO UPDATE SET owner=excluded.owner,expires_at=excluded.expires_at
    RETURNING 1`
  for (const delay of [0, 20, 60, 150, 300, 600]) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay))
    const { results } = await db.prepare(sql).bind(owner, keys, keys).all()
    if (results.length) return
  }
  throw busy()
}

export async function withCaptureLock(
  db: DatabaseSession, write: WriteKey, photo: Capture,
  upload: (match: string | null, checks: Statement[]) => Promise<Response>
): Promise<Response> {
  const camera = cameraKey(photo)
  const identities = [photo.exif_uid, camera].filter(Boolean)
  if (!identities.length) return upload(null, [])
  const owner = crypto.randomUUID(), keys = JSON.stringify(identities)
  await claim(db, keys, owner)
  try {
    const checks = [guard(db, write, `(SELECT count(*) FROM media_identity_locks
      WHERE identity IN (SELECT value FROM json_each(?)) AND owner=? AND expires_at>unixepoch())=?`,
      keys, owner, identities.length)]
    const id = await findMatch(db, photo)
    if (id) {
      checks.push(guard(db, write, 'EXISTS (SELECT 1 FROM media m WHERE m.id=? AND ' + active + ')', id))
      // An unlinked upload may be reused just before its original reservation expires.
      checks.push(db.prepare(`UPDATE media_cleanup SET ready_at=unixepoch()*1000+3600000
        WHERE media_id=? AND object_key IN (
          SELECT object_key FROM media WHERE id=? UNION SELECT thumb_object_key FROM media WHERE id=?
        )`).bind(id, id, id))
    }
    return await upload(id, checks)
  } catch (error) {
    if (String(error).includes('response_status BETWEEN')) throw busy()
    throw error
  } finally {
    await db.prepare(`DELETE FROM media_identity_locks WHERE expires_at<=unixepoch()
      OR (identity IN (SELECT value FROM json_each(?)) AND owner=?)`).bind(keys, owner).run()
  }
}
