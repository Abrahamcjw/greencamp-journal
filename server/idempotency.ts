import type { DatabaseSession, Statement } from './env.ts'
import { AppError, json } from './errors.ts'
import { sha256 } from '../shared/digest.ts'
export { sha256 }

interface Receipt { fingerprint: string; response_json: string; response_status: number }
export interface WriteKey { key: string; fingerprint: string }
export async function writeKey(request: Request, payloadFingerprint?: string): Promise<WriteKey> {
  const key = request.headers.get('X-Idempotency-Key') || ''
  if (!/^[a-f0-9-]{36}$/i.test(key)) throw new AppError(400, 'REQUEST_KEY_REQUIRED', '缺少有效请求编号')
  const url = new URL(request.url)
  return { key, fingerprint: await sha256(JSON.stringify([request.method, url.pathname, url.search, payloadFingerprint ?? await sha256(await request.clone().arrayBuffer())])) }
}
export async function replay(db: DatabaseSession, write: WriteKey): Promise<Response | null> {
  const row = await db.prepare('SELECT fingerprint, response_json, response_status FROM request_receipts WHERE request_key = ?').bind(write.key).first<Receipt>()
  if (!row) return null
  if (row.fingerprint !== write.fingerprint) throw new AppError(409, 'REQUEST_KEY_CONFLICT', '请求编号已用于其他操作')
  return json(JSON.parse(row.response_json), row.response_status)
}
// D1 batch commits the receipt and business writes together, or rolls all of them back.
export async function commitWrite(db: DatabaseSession, write: WriteKey, statements: Statement[], body: unknown, status = 200): Promise<Response> {
  const existing = await replay(db, write)
  if (existing) return existing
  try {
    await db.batch([db.prepare('INSERT INTO request_receipts (request_key, fingerprint, response_json, response_status, created_at) VALUES (?, ?, ?, ?, ?)').bind(write.key, write.fingerprint, JSON.stringify(body), status, Date.now()), ...statements])
  } catch (error) {
    const concurrent = await replay(db, write)
    if (concurrent) return concurrent
    throw error
  }
  return json(body, status)
}
export async function pruneReceipts(db: DatabaseSession, maxAgeMs = 7 * 86400 * 1000) {
  const cutoff = Date.now() - maxAgeMs
  await db.prepare('DELETE FROM request_receipts WHERE created_at > 0 AND created_at < ?').bind(cutoff).run()
}
