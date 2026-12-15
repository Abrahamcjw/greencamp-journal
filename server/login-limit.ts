import type { DatabaseSession } from './env.ts'
import { json } from './errors.ts'

const WINDOW = 15 * 60 * 1000
export async function limitLogin(request: Request, db: DatabaseSession, now = Date.now()) {
  const ip = request.headers.get('CF-Connecting-IP') || 'local'
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ip))
  const key = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('')
  const start = Math.floor(now / WINDOW) * WINDOW
  await db.prepare('DELETE FROM auth_attempts WHERE window_start < ?').bind(start).run()
  const result = await db.prepare('INSERT INTO auth_attempts (client_key, window_start, attempts) VALUES (?, ?, 1) ON CONFLICT(client_key, window_start) DO UPDATE SET attempts = attempts + 1 WHERE attempts < 5 RETURNING attempts').bind(key, start).first<{ attempts: number }>()
  if (!result) return json({ error: { code: 'LOGIN_LIMIT', message: '登录尝试过多，请稍后重试' } }, 429, { 'Retry-After': String(Math.ceil((start + WINDOW - now) / 1000)) })
  return null
}
