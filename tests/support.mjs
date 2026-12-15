import assert from 'node:assert/strict'
import { pbkdf2Sync, randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, readdirSync } from 'node:fs'
import { handle } from '../server/index.ts'

export function setup(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec('PRAGMA foreign_keys=ON')
  const migrations = new URL('../migrations/', import.meta.url)
  for (const name of readdirSync(migrations).filter(n => n.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(name, migrations), 'utf8'))
  db.exec('CREATE TABLE sample(id TEXT PRIMARY KEY, value TEXT NOT NULL)')
  let primary = 0
  const adapter = { prepare(sql) {
    const statement = db.prepare(sql); let args = []
    return { bind(...values) { args = values; return this }, async first() { return statement.get(...args) ?? null }, async all() { return { results: statement.all(...args) } }, async run() { return this.execute() }, execute() { return statement.run(...args) } }
  }, async batch(statements) {
    db.exec('BEGIN'); try { const result = statements.map(s => s.execute()); db.exec('COMMIT'); return result } catch (e) { db.exec('ROLLBACK'); throw e }
  }, withSession(mode) { assert.equal(mode, 'first-primary'); primary++; return this } }
  const salt = randomBytes(16), hash = pbkdf2Sync('test-password', salt, 100000, 32, 'sha256')
  const env = { DB: adapter, OWNER_USERNAME: 'owner', EDIT_PASSWORD_HASH: `pbkdf2-sha256$100000$${salt.toString('base64url')}$${hash.toString('base64url')}` }
  const call = (path, opts) => handle(new Request('https://test.invalid' + path, opts), env)
  const login = (password = 'test-password', headers = {}) => call('/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ username: 'owner', password }) })
  return { db, adapter, call, login, env, primary: () => primary }
}
