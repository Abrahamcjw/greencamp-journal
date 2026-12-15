import type { DatabaseSession, Env } from './env.ts'
import { AppError, json } from './errors.ts'
import { limitLogin } from './login-limit.ts'

const COOKIE = 'gcj_session'
const TTL = 400 * 24 * 60 * 60
const encoder = new TextEncoder()
const random = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('')
async function digest(value: string) {
  const hash = await crypto.subtle.digest('SHA-256', encoder.encode(value))
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('')
}
function decode(value: string) {
  return Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
}
function equal(a: Uint8Array, b: Uint8Array) {
  let diff = a.length ^ b.length
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ (b[i] ?? 0)
  return diff === 0
}
export async function verifyPassword(password: string, encoded: string) {
  const m = /^pbkdf2-sha256\$100000\$([A-Za-z0-9_-]{22})\$([A-Za-z0-9_-]{43})$/.exec(encoded)
  if (!m) throw new AppError(503, 'AUTH_CONFIG', '认证配置未完成')
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: decode(m[1]), iterations: 100000 }, key, 256)
  return equal(new Uint8Array(bits), decode(m[2]))
}
function cookie(request: Request, token: string, age: number) {
  const url = new URL(request.url)
  const local = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${local ? '' : '; Secure'}`
}
function tokenOf(request: Request) {
  const values = (request.headers.get('Cookie') ?? '').split(';').map(x => x.trim()).filter(x => x.startsWith(`${COOKIE}=`))
  const token = values.length === 1 ? values[0].slice(COOKIE.length + 1) : ''
  return /^[a-f0-9]{64}$/.test(token) ? token : null
}
export function checkOrigin(request: Request) {
  const origin = request.headers.get('Origin')
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get('Sec-Fetch-Site') === 'cross-site') {
    throw new AppError(403, 'ORIGIN_DENIED', '请求来源无效')
  }
}
export interface Session { token_hash: string; csrf_token: string; expires_at: number }
export async function sessionOf(request: Request, db: DatabaseSession): Promise<Session | null> {
  const token = tokenOf(request)
  if (!token) return null
  return db.prepare('SELECT token_hash, csrf_token, expires_at FROM auth_sessions WHERE token_hash = ? AND expires_at > ?').bind(await digest(token), Date.now()).first<Session>()
}
export async function renewSession(request: Request, db: DatabaseSession, session: Session) {
  const expires_at = Date.now() + TTL * 1000
  await db.prepare('UPDATE auth_sessions SET expires_at = ? WHERE token_hash = ?').bind(expires_at, session.token_hash).run()
  return json({ authenticated: true, csrf_token: session.csrf_token, expires_at }, 200, { 'Set-Cookie': cookie(request, tokenOf(request)!, TTL) })
}
export function requireCsrf(request: Request, session: Session) {
  checkOrigin(request)
  const supplied = request.headers.get('X-CSRF-Token') ?? ''
  if (!/^[a-f0-9]{64}$/.test(supplied) || !equal(encoder.encode(supplied), encoder.encode(session.csrf_token))) {
    throw new AppError(403, 'CSRF_INVALID', '请求校验失败')
  }
}
export async function login(request: Request, env: Env, db: DatabaseSession) {
  checkOrigin(request)
  if (!env.OWNER_USERNAME || !env.EDIT_PASSWORD_HASH) throw new AppError(503, 'AUTH_CONFIG', '认证配置未完成')
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new AppError(415, 'INVALID_CONTENT_TYPE', '请提交 JSON')
  let body: unknown
  try { body = await request.json() } catch { throw new AppError(400, 'INVALID_JSON', 'JSON 格式无效') }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AppError(400, 'INVALID_INPUT', '请输入账号及密码')
  const { username, password } = body as Record<string, unknown>
  if (typeof username !== 'string' || typeof password !== 'string' || !username || !password || username.length > 256 || password.length > 1024) throw new AppError(400, 'INVALID_INPUT', '请输入有效账号及密码')
  const limited = await limitLogin(request, db)
  if (limited) return limited
  const valid = await verifyPassword(password, env.EDIT_PASSWORD_HASH)
  if (!valid || username !== env.OWNER_USERNAME) throw new AppError(401, 'INVALID_CREDENTIALS', '账号或密码错误')
  const token = random(), csrf_token = random(), expires_at = Date.now() + TTL * 1000
  const previous = tokenOf(request)
  const statements = []
  if (previous) statements.push(db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').bind(await digest(previous)))
  statements.push(db.prepare('DELETE FROM auth_sessions WHERE expires_at <= ?').bind(Date.now()))
  statements.push(db.prepare('INSERT INTO auth_sessions (token_hash, csrf_token, expires_at) VALUES (?, ?, ?)').bind(await digest(token), csrf_token, expires_at))
  await db.batch(statements)
  return json({ authenticated: true, csrf_token, expires_at }, 200, { 'Set-Cookie': cookie(request, token, TTL) })
}
export async function logout(request: Request, db: DatabaseSession, session: Session) {
  requireCsrf(request, session)
  await db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').bind(session.token_hash).run()
  return json({ authenticated: false }, 200, { 'Set-Cookie': cookie(request, '', 0) })
}
