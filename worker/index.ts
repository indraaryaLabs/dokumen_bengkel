import { BUSINESS_NAME } from '../src/branding.ts'
import { apply, cleanState, RuleError } from '../src/model.ts'
import type { Action, State } from '../src/model.ts'
import { sessionIdleMs, sessionMaxAge } from '../shared/session-policy.ts'
import { assets } from './assets.generated.ts'

import { hostAuthorization, ownerCookie, remoteIdentity, type Environment, type Store } from './host-auth.ts'
import { secureCookie, readCookie } from '../shared/auth.mjs'

const cookieName = '__Host-bengkel'
const requestHeaders = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex, nofollow',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
}
const security = {
  ...requestHeaders,
  'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'",
}
const stringBytes = new TextEncoder()

function json(data: unknown, status = 200, headers?: HeadersInit) {
  return Response.json(data, { status, headers: { ...requestHeaders, ...headers } })
}
function hex(bytes: Uint8Array) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}
function fromHex(value: string) {
  return Uint8Array.from(value.match(/.{2}/g) ?? [], chunk => Number.parseInt(chunk, 16))
}
async function pinDigest(pin: string, salt: string) {
  const key = await crypto.subtle.importKey('raw', stringBytes.encode(pin), 'PBKDF2', false, ['deriveBits'])
  const digest = await crypto.subtle.deriveBits({
    name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(salt), iterations: 100_000,
  }, key, 256)
  return hex(new Uint8Array(digest))
}
function matches(first: string, second: string) {
  let difference = first.length ^ second.length
  for (let i = 0; i < first.length; i += 1) difference |= first.charCodeAt(i) ^ second.charCodeAt(i)
  return difference === 0
}
async function tokenHash(token: string) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', stringBytes.encode(token))))
}
function readToken(request: Request) {
  const value = readCookie(request, cookieName)
  return value && /^[a-f0-9]{64}$/.test(value) ? value : ''
}
function tokenCookie(value: string, duration: number) {
  return cookieName + '=' + value + '; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=' + duration
}
async function ownerSession(db: Store, owner: string, token: string, now: number) {
  return token ? db.prepare('SELECT token, expires, MIN(expires, COALESCE(idle_expires, expires)) AS validUntil FROM garage_sessions WHERE token = ? AND owner = ? AND expires > ? AND COALESCE(idle_expires, expires) > ?')
    .bind(await tokenHash(token), owner, now, now).first<{ token: string; expires: number; validUntil: number }>() : null
}
async function readPinLock(db: Store, owner: string) {
  return db.prepare('SELECT salt, digest, recovery_digest, failures, retry_at FROM garage_locks WHERE owner = ?')
    .bind(owner).first<{ salt: string; digest: string; recovery_digest: string; failures: number; retry_at: number }>()
}

async function failedAttempt(db: Store, owner: string, now: number) {
  await db.prepare(`UPDATE garage_locks SET
    retry_at = CASE WHEN failures >= 4 THEN ? ELSE retry_at END,
    failures = CASE WHEN failures >= 4 THEN 0 ELSE failures + 1 END
    WHERE owner = ? AND retry_at <= ?`).bind(now + 120_000, owner, now).run()
}
function newRecovery() {
  return hex(crypto.getRandomValues(new Uint8Array(16)))
}
function readableCode(code: string) {
  return code.match(/.{8}/g)?.join('-').toUpperCase() ?? code
}
async function signIn(request: Request, db: Store, owner: string, now: number) {
  const body = await request.json() as { pin?: unknown; confirm?: unknown; recovery?: unknown }
  const pin = body?.pin
  if (typeof pin !== 'string' || !/^\d{6,10}$/.test(pin)) return json({ error: 'Masukkan PIN 6–10 digit.' }, 400)
  const lock = await readPinLock(db, owner)
  if ((!lock || typeof body.recovery === 'string') && pin.length !== 6) return json({ error: 'Buat PIN yang terdiri dari 6 digit.' }, 400)
  if (lock && lock.retry_at > now) return json({ error: 'Terlalu banyak percobaan. Coba lagi setelah dua menit.' }, 429)
  const token = hex(crypto.getRandomValues(new Uint8Array(32)))
  const hashedToken = await tokenHash(token)
  const expires = now + sessionMaxAge * 1000
  const idleUntil = now + sessionIdleMs
  const storeSession = db.prepare('INSERT INTO garage_sessions (token, owner, expires, idle_expires) VALUES (?, ?, ?, ?)').bind(hashedToken, owner, expires, idleUntil)
  let recovery = ''
  if (lock && typeof body.recovery === 'string') {
    const supplied = body.recovery.toLowerCase().replace(/[\s-]/g, '')
    if (body.confirm !== pin) return json({ error: 'Konfirmasi PIN harus sama.' }, 400)
    if (!/^[a-f0-9]{32}$/.test(supplied) || !matches(await tokenHash(supplied), lock.recovery_digest)) {
      await failedAttempt(db, owner, now)
      return json({ error: 'Kode pemulihan salah.' }, 401)
    }
    recovery = newRecovery()
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)))
    const digest = await pinDigest(pin, salt)
    const newRecoveryHash = await tokenHash(recovery)
    const change = await db.batch([
      db.prepare('UPDATE garage_locks SET salt = ?, digest = ?, recovery_digest = ?, failures = 0, retry_at = 0 WHERE owner = ? AND recovery_digest = ? RETURNING owner')
        .bind(salt, digest, newRecoveryHash, owner, lock.recovery_digest),
      db.prepare('DELETE FROM garage_sessions WHERE owner = ? AND EXISTS (SELECT 1 FROM garage_locks WHERE owner = ? AND recovery_digest = ?)')
        .bind(owner, owner, newRecoveryHash),
      db.prepare('INSERT INTO garage_sessions (token, owner, expires, idle_expires) SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM garage_locks WHERE owner = ? AND recovery_digest = ?)')
        .bind(hashedToken, owner, expires, idleUntil, owner, newRecoveryHash),
    ])
    if (!change[0].results.length) return json({ error: 'Kode pemulihan sudah digunakan.' }, 409)
  } else if (lock) {
    if (!matches(await pinDigest(pin, lock.salt), lock.digest)) {
      await failedAttempt(db, owner, now)
      return json({ error: 'PIN salah. Periksa kembali PIN Anda.' }, 401)
    }
    const login = await db.batch([
      db.prepare('UPDATE garage_locks SET failures = 0, retry_at = 0 WHERE owner = ? AND digest = ? RETURNING owner').bind(owner, lock.digest),
      db.prepare('DELETE FROM garage_sessions WHERE owner = ? AND COALESCE(idle_expires, expires) <= ?').bind(owner, now),
      db.prepare('INSERT INTO garage_sessions (token, owner, expires, idle_expires) SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM garage_locks WHERE owner = ? AND digest = ?)')
        .bind(hashedToken, owner, expires, idleUntil, owner, lock.digest),
    ])
    if (!login[0].results.length) return json({ error: 'PIN telah berubah. Gunakan PIN terbaru.' }, 409)
  } else {
    if (body.confirm !== pin) return json({ error: 'Konfirmasi PIN harus sama.' }, 400)
    recovery = newRecovery()
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)))
    const digest = await pinDigest(pin, salt)
    const created = await db.prepare('INSERT OR IGNORE INTO garage_locks (owner, salt, digest, recovery_digest) VALUES (?, ?, ?, ?)')
      .bind(owner, salt, digest, await tokenHash(recovery)).run()
    if (!created.meta.changes) return json({ error: 'PIN telah dibuat. Muat ulang untuk masuk.' }, 409)
    await storeSession.run()
  }
  return json({ unlocked: true, recovery: recovery ? readableCode(recovery) : undefined }, 200, { 'set-cookie': tokenCookie(token, sessionMaxAge) })
}

async function readState(db: Store, owner: string): Promise<State> {
  const [workspace, documents, entries] = await db.batch([
    db.prepare('SELECT revision, profile, serials FROM garage_workspaces WHERE owner = ?').bind(owner),
    db.prepare('SELECT payload FROM garage_documents WHERE owner = ? ORDER BY updated DESC, id').bind(owner),
    db.prepare('SELECT payload FROM garage_entries WHERE owner = ? ORDER BY created, id').bind(owner),
  ])
  const record = workspace.results[0]
  const baseline = cleanState()
  if (!record) return baseline
  return {
    revision: Number(record.revision), profile: { ...baseline.profile, ...JSON.parse(String(record.profile)) },
    serials: JSON.parse(String(record.serials)),
    docs: documents.results.map(item => JSON.parse(String(item.payload))),
    entries: entries.results.map(item => JSON.parse(String(item.payload))),
  }
}

async function commit(db: Store, owner: string, operation: string, action: Action) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const duplicate = await db.prepare('SELECT id FROM garage_operations WHERE owner = ? AND id = ?').bind(owner, operation).first()
    const old = await readState(db, owner)
    if (duplicate) return old
    let next: State
    try {
      next = apply(old, action, operation)
    } catch (error) {
      if (await db.prepare('SELECT id FROM garage_operations WHERE owner = ? AND id = ?').bind(owner, operation).first()) {
        return readState(db, owner)
      }
      throw error
    }
    const stamp = new Date().toISOString()
    const changes = [
      db.prepare('INSERT OR IGNORE INTO garage_workspaces (owner) VALUES (?)').bind(owner),
      db.prepare('INSERT INTO garage_operations (owner, id, expected) VALUES (?, ?, ?)').bind(owner, operation, old.revision),
      db.prepare('UPDATE garage_workspaces SET revision = ?, profile = ?, serials = ? WHERE owner = ?').bind(next.revision, JSON.stringify(next.profile), JSON.stringify(next.serials), owner),
    ]
    const oldDocuments = new Map(old.docs.map(doc => [doc.id, doc]))
    for (const doc of next.docs) {
      const previous = oldDocuments.get(doc.id)
      oldDocuments.delete(doc.id)
      if (doc === previous) continue
      changes.push(db.prepare(`INSERT INTO garage_documents (owner, id, number, updated, payload) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (owner, id) DO UPDATE SET number = excluded.number, updated = excluded.updated, payload = excluded.payload`)
        .bind(owner, doc.id, doc.number || null, stamp, JSON.stringify(doc)))
    }
    for (const doc of oldDocuments.values()) {
      changes.push(db.prepare('DELETE FROM garage_documents WHERE owner = ? AND id = ?').bind(owner, doc.id))
    }
    const oldEntries = new Set(old.entries.map(entry => entry.id))
    for (const entry of next.entries) {
      if (oldEntries.delete(entry.id)) continue
      changes.push(db.prepare('INSERT INTO garage_entries (owner, id, created, payload) VALUES (?, ?, ?, ?)')
        .bind(owner, entry.id, stamp, JSON.stringify(entry)))
    }
    for (const id of oldEntries) {
      changes.push(db.prepare('DELETE FROM garage_entries WHERE owner = ? AND id = ?').bind(owner, id))
    }
    try {
      await db.batch(changes)
      return next
    } catch (error) {
      if (!/STALE_REVISION|garage_operations\.owner/.test(String(error))) throw error
    }
  }
  return null
}

async function api(request: Request, url: URL, env: Environment) {
  const nativeOwner = request.headers.get('oai-authenticated-user-id')
  const remote = nativeOwner ? null : await remoteIdentity(request, env)
  const owner = nativeOwner || remote?.owner
  if (!owner) return json({ error: `Masuk dengan akun pemilik untuk membuka ${BUSINESS_NAME}.`, code: 'SIGN_IN' }, 401)
  if (!env.DB) return json({ error: 'Database bengkel sedang disiapkan.' }, 503)
  const db = env.DB
  const method = request.method
  if (method === 'POST') {
    if (request.headers.get('origin') !== url.origin || !request.headers.get('content-type')?.startsWith('application/json')) {
      return json({ error: 'Permintaan berasal dari halaman yang tidak dikenal.' }, 403)
    }
    if (Number(request.headers.get('content-length') ?? 0) > 300_000) return json({ error: 'Data melebihi batas ukuran.' }, 413)
  }
  const now = Date.now()
  const token = readToken(request)
  const signedIn = await ownerSession(db, owner, token, now)
  if (url.pathname === '/api/session') {
    if (method === 'GET') {
      const lock = await readPinLock(db, owner)
      return json({ setup: !lock, unlocked: Boolean(signedIn), validUntil: signedIn?.validUntil, email: request.headers.get('oai-authenticated-user-email') ?? '' })
    }
    if (method === 'POST') return signIn(request, db, owner, now)
  }
  if (url.pathname === '/api/logout' && method === 'POST') {
    const deletions = []
    if (token) deletions.push(db.prepare('DELETE FROM garage_sessions WHERE token = ? AND owner = ?')
      .bind(await tokenHash(token), owner))
    if (remote) deletions.push(db.prepare('DELETE FROM garage_host_sessions WHERE token = ? AND owner = ?')
      .bind(remote.token, owner))
    if (deletions.length) await db.batch(deletions)
    const response = json({ redirect: remote ? '/' : '/signout-with-chatgpt?return_to=/' }, 200, { 'set-cookie': tokenCookie('', 0) })
    if (remote) response.headers.append('set-cookie', secureCookie(ownerCookie, '', 0))
    return response
  }
  if (!signedIn) return json({ error: 'Buka kembali ruang kerja dengan PIN Anda.', code: 'LOCKED' }, 401)
  if (url.pathname === '/api/activity' && method === 'POST') {
    const validUntil = Math.min(now + sessionIdleMs, signedIn.expires)
    const updated = await db.prepare(`UPDATE garage_sessions SET idle_expires = ?
      WHERE token = ? AND owner = ? AND expires > ? AND COALESCE(idle_expires, expires) > ?`)
      .bind(validUntil, signedIn.token, owner, now, now).run()
    return updated.meta.changes ? json({ validUntil }) : json({ error: 'Sesi PIN telah berakhir.', code: 'LOCKED' }, 401)
  }
  if (url.pathname === '/api/lock' && method === 'POST') {
    await db.prepare('DELETE FROM garage_sessions WHERE token = ? AND owner = ?').bind(await tokenHash(token), owner).run()
    return json({ unlocked: false }, 200, { 'set-cookie': tokenCookie('', 0) })
  }
  if (url.pathname === '/api/state') {
    if (method === 'GET') return json(await readState(db, owner))
    if (method === 'POST') {
      const payload = await request.text()
      if (payload.length > 300_000) return json({ error: 'Data melebihi batas ukuran.' }, 413)
      const body = JSON.parse(payload) as { operation: string; action: Action }
      if (!body?.operation || !/^[a-f0-9-]{36}$/i.test(body.operation)) return json({ error: 'ID permintaan tidak valid.' }, 400)
      const result = await commit(db, owner, body.operation, body.action)
      return result ? json(result) : json({ error: 'Data berubah bersamaan. Coba kembali.' }, 409)
    }
  }
  return json({ error: 'Halaman tidak ditemukan.' }, 404)
}

export default {
  async fetch(request: Request, env: Environment): Promise<Response> {
    const url = new URL(request.url)
    try {
      if (url.pathname === '/api/ready' && request.method === 'GET') {
        if (!env.DB) return json({ ready: false }, 503)
        const schema = await env.DB.prepare(`SELECT COUNT(*) AS count FROM sqlite_schema
          WHERE type = 'table' AND name IN ('garage_locks', 'garage_sessions', 'garage_workspaces', 'garage_documents', 'garage_entries', 'garage_operations')`)
          .first<{ count: number }>()
        const ready = schema?.count === 6
        return json({ ready }, ready ? 200 : 503)
      }
      if (url.pathname.startsWith('/api/bridge/')) return await hostAuthorization(request, env)
      if (url.pathname.startsWith('/api/')) return await api(request, url, env)
      const key = url.pathname === '/' ? '/index.html' : url.pathname
      const file = Object.hasOwn(assets, key) ? assets[key] : undefined
      if (!file || !['GET', 'HEAD'].includes(request.method)) return new Response('Halaman tidak ditemukan.', { status: 404, headers: security })
      const [type, body] = file
      let bytes: Uint8Array | null = null
      if (request.method !== 'HEAD') {
        const decoded = atob(body)
        bytes = new Uint8Array(decoded.length)
        for (let index = 0; index < decoded.length; index += 1) bytes[index] = decoded.charCodeAt(index)
      }
      return new Response(bytes, {
        headers: { ...security, 'content-type': type, 'cache-control': key.startsWith('/assets/') ? 'private, max-age=31536000, immutable' : 'no-store' },
      })
    } catch (error) {
      if (error instanceof RuleError) return json({ error: error.message }, 422)
      if (error instanceof SyntaxError) return json({ error: 'Format permintaan tidak valid.' }, 400)
      console.error('Bengkel request error', error instanceof Error ? error.message : String(error))
      return json({ error: 'Layanan sedang mengalami gangguan. Coba lagi sebentar.' }, 503)
    }
  },
}
