import { digest, equalSecret, randomToken, secureCookie, readCookie, isToken } from '../shared/auth.mjs'

export const ownerCookie = '__Host-bengkel-owner'
export const sessionSeconds = 12 * 60 * 60

export type SqlRow = Record<string, string | number | null>
export type Statement = {
  bind(...values: (string | number | null)[]): Statement
  first<T = SqlRow>(): Promise<T | null>
  run(): Promise<{ meta: { changes: number } }>
}
export type Store = {
  prepare(query: string): Statement
  batch(statements: Statement[]): Promise<{ results: SqlRow[] }[]>
}
export type Environment = { DB: Store; BENGKEL_BRIDGE_SECRET?: string; BENGKEL_BRIDGE_ORIGINS?: string }
export type RemoteIdentity = { owner: string; token: string }

function allowed(origin: string, env: Environment) {
  return Boolean(origin && env.BENGKEL_BRIDGE_ORIGINS?.split(',').map(item => item.trim()).includes(origin))
}

async function trusted(request: Request, env: Environment) {
  const key = request.headers.get('x-bengkel-bridge')
  return Boolean(isToken(env.BENGKEL_BRIDGE_SECRET) && isToken(key) && await equalSecret(key, env.BENGKEL_BRIDGE_SECRET))
}

export async function remoteIdentity(request: Request, env: Environment): Promise<RemoteIdentity | null> {
  const audience = request.headers.get('x-bengkel-audience') ?? ''
  const token = readCookie(request, ownerCookie)
  if (!env.DB || !isToken(token) || !allowed(audience, env) || !await trusted(request, env)) return null
  const hashed = await digest(token)
  const record = await env.DB.prepare('SELECT owner FROM garage_host_sessions WHERE token = ? AND audience = ? AND expires > ?')
    .bind(hashed, audience, Date.now()).first<{ owner: string }>()
  return record ? { owner: record.owner, token: hashed } : null
}

export async function hostAuthorization(request: Request, env: Environment): Promise<Response> {
  const url = new URL(request.url)
  const headers = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' }
  if (!env.DB) return new Response('Database belum tersedia.', { status: 503, headers })
  const now = Date.now()
  if (url.pathname === '/api/bridge/authorize' && request.method === 'GET') {
    const owner = request.headers.get('oai-authenticated-user-id')
    const audience = url.searchParams.get('audience') ?? ''
    const state = url.searchParams.get('state')
    const challenge = url.searchParams.get('challenge')
    if (!owner || !allowed(audience, env) || !isToken(state) || !isToken(challenge)) {
      return new Response('Otorisasi ini tidak valid.', { status: 403, headers })
    }
    const code = randomToken()
    await env.DB.batch([
      env.DB.prepare('DELETE FROM garage_host_codes WHERE expires <= ?').bind(now),
      env.DB.prepare('INSERT INTO garage_host_codes (token, owner, audience, challenge, expires) VALUES (?, ?, ?, ?, ?)')
        .bind(await digest(code), owner, audience, challenge, now + 90_000),
    ])
    const callback = new URL('/api/auth-callback', audience)
    callback.searchParams.set('code', code)
    callback.searchParams.set('state', state)
    return new Response(null, { status: 303, headers: { ...headers, location: callback.href } })
  }
  if (url.pathname === '/api/bridge/exchange' && request.method === 'POST' && await trusted(request, env)) {
    const { code, verifier, audience } = await request.json() as Record<string, unknown>
    if (!isToken(code) || !isToken(verifier) || typeof audience !== 'string' || !allowed(audience, env)) {
      return Response.json({ error: 'Otorisasi ini tidak valid.' }, { status: 403, headers })
    }
    const codeHash = await digest(code)
    const challenge = await digest(verifier)
    const token = randomToken()
    const [session] = await env.DB.batch([
      env.DB.prepare(`INSERT INTO garage_host_sessions (token, owner, audience, expires)
        SELECT ?, owner, audience, ? FROM garage_host_codes
        WHERE token = ? AND challenge = ? AND audience = ? AND expires > ? RETURNING owner`)
        .bind(await digest(token), now + sessionSeconds * 1000, codeHash, challenge, audience, now),
      env.DB.prepare('DELETE FROM garage_host_codes WHERE token = ? AND challenge = ? AND audience = ? AND expires > ?')
        .bind(codeHash, challenge, audience, now),
      env.DB.prepare('DELETE FROM garage_host_sessions WHERE expires <= ?').bind(now),
    ])
    if (!session.results.length) return Response.json({ error: 'Sesi login telah kedaluwarsa. Masuk kembali.' }, { status: 401, headers })
    return Response.json({ ok: true }, { headers: { ...headers, 'set-cookie': secureCookie(ownerCookie, token, sessionSeconds) } })
  }
  return new Response('Halaman tidak ditemukan.', { status: 404, headers })
}
