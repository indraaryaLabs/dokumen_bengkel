import { scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { apply, cleanState, RuleError } from '../src/model.ts'
import { sessionIdleMs, sessionMaxAge } from './session-policy.ts'
import { digest, equalSecret, isToken, randomToken, readCookie, secureCookie } from './auth.mjs'

const hashPin = promisify(scrypt)
const deviceCookie = '__Host-ilham-device'
const sessionCookie = '__Host-ilham-portfolio'
const deviceLifetime = 365 * 24 * 60 * 60
const identifier = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const headers = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' }

class Conflict extends Error {}

function reply(data, status = 200, cookies = []) {
  const outgoing = new Headers(headers)
  cookies.forEach(cookie => outgoing.append('set-cookie', cookie))
  return Response.json(data, { status, headers: outgoing })
}

function activeSessions(account, now) {
  const sessions = account?.sessions ?? (isToken(account?.session)
    ? [{ hash: account.session, expires: account.expires, idleUntil: account.idleUntil ?? account.expires }]
    : [])
  return sessions.filter(session => Math.min(session.expires, session.idleUntil) > now)
}

function withSessions(account, sessions) {
  const { session, expires, idleUntil, ...data } = account
  return { ...data, sessions }
}

export function makePortfolio(store, clock = Date.now, { ownerWorkspaceId, allowLegacySetup = false } = {}) {
  const shared = isToken(ownerWorkspaceId)
  return async function portfolio(request, path) {
    const { method } = request
    const url = new URL(request.url)
    const now = clock()
    if (ownerWorkspaceId !== undefined && !shared) return reply({ error: 'Akun utama belum terkonfigurasi.' }, 503)
    if (path === 'ready' && method === 'GET') return reply({ ready: true, storage: 'private-blob', shared })
    if (!['session', 'state', 'activity', 'lock', 'logout'].includes(path)) return reply({ error: 'Halaman tidak ditemukan.' }, 404)
    if (!['GET', 'POST'].includes(method) || (['activity', 'lock', 'logout'].includes(path) && method !== 'POST')) {
      return reply({ error: 'Metode tidak tersedia.' }, 405)
    }

    let body
    if (method === 'POST') {
      if (request.headers.get('origin') !== url.origin || !request.headers.get('content-type')?.startsWith('application/json')) {
        return reply({ error: 'Permintaan harus berasal dari aplikasi ini.' }, 403)
      }
      if (Number(request.headers.get('content-length')) > 250_000) return reply({ error: 'Permintaan terlalu besar.' }, 413)
      const raw = await request.text()
      if (raw.length > 250_000) return reply({ error: 'Permintaan terlalu besar.' }, 413)
      try { body = JSON.parse(raw) } catch { return reply({ error: 'Data permintaan tidak valid.' }, 400) }
    }

    const device = readCookie(request, deviceCookie)
    const canCreate = !shared && allowLegacySetup
    const sessionStatus = (account, current, workspaceId) => ({
      setup: !account && canCreate,
      unlocked: Boolean(current),
      portfolio: true,
      shared,
      awaitingOwner: !account && !canCreate,
      legacyPin: Boolean(account && account.pinDigits !== 6),
      validUntil: current ? Math.min(current.expires, current.idleUntil) : undefined,
      workspaceId: current && !shared ? workspaceId : undefined,
    })
    if (!shared && !isToken(device)) {
      if (path !== 'session' || method !== 'GET') return reply({ error: 'Buka kembali halaman masuk.', code: 'LOCKED' }, 401)
      return reply(sessionStatus(), 200, canCreate ? [secureCookie(deviceCookie, randomToken(), deviceLifetime, 'Lax')] : [])
    }
    const workspaceId = shared ? ownerWorkspaceId : await digest(device)
    const key = 'portfolio/' + workspaceId + '.json'
    const token = readCookie(request, sessionCookie)
    const tokenHash = isToken(token) ? await digest(token) : ''

    try {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const version = await store.read(key, method === 'POST')
        const account = version?.value
        const sessions = activeSessions(account, now)
        const current = sessions.find(session => session.hash === tokenHash)
        const save = async (value, checkCapacity = false) => {
          if (checkCapacity && JSON.stringify(value).length > 1_200_000) throw new RuleError('Ruang kerja penuh. Unduh cadangan untuk menyimpan arsip.')
          if (!await store.write(key, value, version?.etag)) throw new Conflict()
        }

        try {
          if (method === 'GET' && path === 'session') return reply(sessionStatus(account, current, workspaceId))
          if (path === 'session') {
            if (!account && !canCreate) return reply({ error: 'Akun utama belum ditautkan.', code: 'LOCKED' }, 401)
            const pin = body?.pin
            const recovering = typeof body?.recovery === 'string'
            const replace = !account || recovering
            const pinPattern = replace ? /^\d{6}$/ : /^\d{6,10}$/
            if (typeof pin !== 'string' || !pinPattern.test(pin)) {
              return reply({ error: replace ? 'Buat PIN yang terdiri dari 6 digit.' : 'Masukkan PIN ruang kerja Anda.' }, 400)
            }
            const failuresKey = recovering ? 'recoveryFailures' : 'failures'
            const retryKey = recovering ? 'recoveryRetryAt' : 'retryAt'
            if (account?.[retryKey] > now) return reply({ error: 'Terlalu banyak percobaan. Coba kembali nanti.', retryAt: account[retryKey] }, 429)
            if (replace && body.confirm !== pin) return reply({ error: 'Kedua PIN harus sama.' }, 400)
            if (account) {
              const recovered = recovering ? body.recovery.toLowerCase().replace(/[\s-]/g, '') : ''
              const valid = recovering
                ? /^[a-f0-9]{32}$/.test(recovered) && await equalSecret(await digest(recovered), account.recovery)
                : timingSafeEqual(await hashPin(pin, account.salt, 32), Buffer.from(account.verifier, 'hex'))
              if (!valid) {
                const failures = (account[failuresKey] ?? 0) + 1
                const pause = failures % 5 === 0 ? 120_000 * 2 ** Math.min(7, Math.floor(failures / 5) - 1) : 0
                await save({ ...account, [failuresKey]: failures, [retryKey]: pause ? now + pause : 0 })
                return reply({ error: recovering ? 'Kode pemulihan salah.' : 'PIN salah. Periksa kembali PIN Anda.' }, 401)
              }
            }

            const session = randomToken()
            const retained = replace ? [] : sessions.filter(item => item.hash !== tokenHash).slice(-7)
            const newSession = { hash: await digest(session), expires: now + sessionMaxAge * 1_000, idleUntil: now + sessionIdleMs }
            const next = withSessions(account ?? { state: cleanState(), operations: [] }, [...retained, newSession])
            let recovery
            if (replace) {
              const salt = randomToken()
              const raw = randomToken().slice(0, 32)
              next.salt = salt
              next.verifier = (await hashPin(pin, salt, 32)).toString('hex')
              next.recovery = await digest(raw)
              recovery = raw.match(/.{8}/g).join('-').toUpperCase()
              next.recoveryFailures = 0
              next.recoveryRetryAt = 0
            }
            await save({ ...next, pinDigits: pin.length, failures: 0, retryAt: 0 })
            const cookies = [secureCookie(sessionCookie, session, sessionMaxAge)]
            if (!shared) cookies.push(secureCookie(deviceCookie, device, deviceLifetime, 'Lax'))
            return reply({ unlocked: true, recovery }, 200, cookies)
          }

          if (!current) return reply({ error: 'Masukkan PIN untuk membuka ruang ini.', code: 'LOCKED' }, 401)
          if (path === 'activity') {
            const validUntil = Math.min(now + sessionIdleMs, current.expires)
            const idleUntil = Math.max(current.idleUntil, validUntil)
            if (idleUntil !== current.idleUntil) {
              await save(withSessions(account, sessions.map(session => session === current ? { ...session, idleUntil } : session)))
            }
            return reply({ validUntil: Math.min(idleUntil, current.expires) })
          }
          if (path === 'lock' || path === 'logout') {
            await save(withSessions(account, sessions.filter(session => session !== current)))
            return reply({ unlocked: false, redirect: '/' }, 200, [secureCookie(sessionCookie, '', 0)])
          }
          if (method === 'GET') return reply(account.state)
          if (!body?.action || typeof body?.operation !== 'string' || !identifier.test(body.operation)) {
            return reply({ error: 'Perubahan dokumen tidak valid.' }, 400)
          }
          if (account.operations.includes(body.operation)) return reply(account.state)
          const state = apply(account.state, body.action, body.operation, new Date(now).toISOString())
          await save({ ...account, state, operations: [...account.operations.slice(-79), body.operation] }, true)
          return reply(state)
        } catch (error) {
          if (!(error instanceof Conflict)) throw error
        }
      }
      return reply({ error: 'Perubahan bersamaan terdeteksi. Coba kembali.', code: 'CONFLICT' }, 409)
    } catch (error) {
      if (error instanceof RuleError) return reply({ error: error.message }, 400)
      console.error('Portfolio storage request failed', error instanceof Error ? error.name : 'Unknown')
      return reply({ error: 'Penyimpanan sedang tidak tersedia. Coba lagi.', code: 'STORAGE' }, 503)
    }
  }
}
