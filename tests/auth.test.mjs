import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setup } from './support.mjs'
import { commitWrite, writeKey } from '../server/idempotency.ts'
import { limitLogin } from '../server/login-limit.ts'
import { createApi } from '../src/api/client.ts'

test('login, immediate session read, CSRF and logout use primary', async t => {
  const f = setup(t), r = await f.login(); assert.equal(r.status, 200)
  const cookie = r.headers.get('Set-Cookie').split(';')[0], auth = await r.json()
  assert.notEqual(f.db.prepare('SELECT token_hash FROM auth_sessions').get().token_hash, cookie.split('=')[1])
  assert.match(r.headers.get('Set-Cookie'), /HttpOnly; SameSite=Strict; Max-Age=34560000; Secure/)
  f.db.prepare('UPDATE auth_sessions SET expires_at = ?').run(Date.now() + 10000)
  const session = await f.call('/auth/session', { headers: { Cookie: cookie } })
  assert.equal((await session.json()).csrf_token, auth.csrf_token)
  assert.match(session.headers.get('Set-Cookie'), /Max-Age=34560000/)
  assert.ok(f.db.prepare('SELECT expires_at FROM auth_sessions').get().expires_at > Date.now() + 399 * 86400000)
  assert.equal(session.headers.get('Cache-Control'), 'no-store')
  assert.equal((await f.call('/auth/logout', { method: 'POST', headers: { Cookie: cookie } })).status, 403)
  assert.equal((await f.call('/auth/logout', { method: 'POST', headers: { Cookie: cookie, 'X-CSRF-Token': auth.csrf_token, Origin: 'https://other.invalid' } })).status, 403)
  assert.equal((await f.call('/auth/logout', { method: 'POST', headers: { Cookie: cookie, 'X-CSRF-Token': auth.csrf_token } })).status, 200)
  assert.deepEqual(await (await f.call('/auth/session', { headers: { Cookie: cookie } })).json(), { authenticated: false })
  assert.equal(f.primary(), 6)
})
test('wrong passwords limited atomically and new window allowed', async t => {
  const f = setup(t)
  for (let i = 0; i < 5; i++) assert.equal((await f.login('wrong')).status, 401)
  assert.equal(f.db.prepare('SELECT count(*) n FROM auth_sessions').get().n, 0)
  const blocked = await f.login(); assert.equal(blocked.status, 429); assert.ok(Number(blocked.headers.get('Retry-After')) > 0)
  assert.equal((await f.login('test-password', { 'CF-Connecting-IP': '192.0.2.1' })).status, 200)
  const r = new Request('https://test.invalid/auth/login')
  assert.equal(await limitLogin(r, f.adapter, Date.now() + 900000), null)
})
test('unauthenticated, expiry, and malformed requests', async t => {
  const f = setup(t); assert.equal((await f.call('/map')).status, 401)
  assert.equal((await f.login('test-password', { Origin: 'https://other.invalid' })).status, 403)
  assert.equal((await f.call('/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' })).status, 400)
  const r = await f.login(), cookie = r.headers.get('Set-Cookie').split(';')[0]
  f.db.exec('UPDATE auth_sessions SET expires_at=0')
  assert.deepEqual(await (await f.call('/auth/session', { headers: { Cookie: cookie } })).json(), { authenticated: false })
})

test('temporary public browsing allows reads while writes still need login', async t => {
  const f = setup(t)
  f.env.PUBLIC_READ_ACCESS = 'true'
  assert.deepEqual(await (await f.call('/auth/session')).json(), { authenticated: false, public_read: true })
  assert.equal((await f.call('/map')).status, 200)
  assert.equal((await f.call('/equipment/owners')).status, 200)
  assert.equal((await f.call('/markers', { method: 'POST', body: '{}' })).status, 401)
  assert.equal((await f.call('/auth/logout', { method: 'POST' })).status, 401)
  const login = await f.login()
  assert.equal(login.status, 200)
  const cookie = login.headers.get('Set-Cookie').split(';')[0]
  assert.equal((await f.call('/auth/session', { headers: { Cookie: cookie } })).status, 200)
})
test('receipt and writes atomic, retry replays result, altered payload rejected', async t => {
  const f = setup(t), key = crypto.randomUUID()
  const req = body => new Request('https://test.invalid/example', { method: 'POST', headers: { 'X-Idempotency-Key': key }, body })
  const w = await writeKey(req('a')), sql = f.adapter.prepare('INSERT INTO sample VALUES (?,?)').bind('1', 'a')
  assert.equal((await commitWrite(f.adapter, w, [sql], { id: '1' }, 201)).status, 201)
  const retry = await commitWrite(f.adapter, w, [sql], { id: 'other' }, 201)
  assert.deepEqual(await retry.json(), { id: '1' }); assert.equal(f.db.prepare('SELECT count(*) n FROM sample').get().n, 1)
  await assert.rejects(commitWrite(f.adapter, await writeKey(req('b')), [], {}), e => e.status === 409)
  const failed = { key: crypto.randomUUID(), fingerprint: 'x' }
  await assert.rejects(commitWrite(f.adapter, failed, [sql], {}))
  assert.equal(f.db.prepare('SELECT count(*) n FROM request_receipts').get().n, 1)
})
test('client shares pending writes, sends cookie and csrf, retries same key explicitly', async () => {
  const calls = []; let release; let fail = false
  const api = createApi(async (path, options) => {
    calls.push([path, options]); if (path === '/auth/session') return Response.json({ authenticated: true, csrf_token: 'token' })
    if (fail) throw new Error('offline')
    await new Promise(resolve => { release = resolve }); return Response.json({ id: '1' })
  })
  await api.request('/auth/session')
  const a = api.request('/sample', { method: 'POST', body: { n: 1 } }), b = api.request('/sample', { method: 'POST', body: { n: 1 } })
  assert.equal(a, b); assert.equal(calls.length, 2); assert.equal(calls[1][1].credentials, 'same-origin'); assert.equal(calls[1][1].headers.get('X-CSRF-Token'), 'token'); release(); await a
  fail = true; let key
  await assert.rejects(api.request('/sample', { method: 'POST', body: { n: 2 } }), e => { key = e.requestKey; return e.code === 'NETWORK_ERROR' })
  fail = false; const retry = api.request('/sample', { method: 'POST', body: { n: 2 }, requestKey: key }); assert.equal(calls.at(-1)[1].headers.get('X-Idempotency-Key'), key); release(); await retry
})
