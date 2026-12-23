import { scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { apply, cleanState, newDocument, RuleError } from '../src/model.ts'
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

function exampleState() {
  const draft = newDocument('invoice')
  draft.paidOnIssue = false
  draft.title = 'Fabrikasi dudukan pompa'
  draft.customer.name = 'PT Contoh Teknik'
  draft.lines[0] = { ...draft.lines[0], label: 'Dudukan baja 8 mm', detail: 'Potong, las, dan periksa kelurusan.', qty: '2', unit: 'set', price: 425_000 }
  draft.description = 'Data contoh portofolio.'
  const state = apply(cleanState(), { type: 'issue', doc: draft, expected: 0 }, crypto.randomUUID())
  return apply(state, { type: 'payment', docId: draft.id, amount: 300_000, method: 'Transfer', date: draft.date, note: 'Contoh uang muka' }, crypto.randomUUID())
}

export function makePortfolio(store, clock = Date.now) {
  return async function portfolio(request, path) {
    const { method } = request
    const url = new URL(request.url)
    const now = clock()
    if (path === 'ready' && method === 'GET') return reply({ ready: true, storage: 'private-blob' })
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
    if (!isToken(device)) {
      if (path !== 'session' || method !== 'GET') return reply({ error: 'Buka kembali halaman masuk.', code: 'LOCKED' }, 401)
      return reply({ setup: true, unlocked: false, portfolio: true }, 200, [secureCookie(deviceCookie, randomToken(), deviceLifetime, 'Lax')])
    }
    const key = 'portfolio/' + await digest(device) + '.json'

    try {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const version = await store.read(key, method === 'POST')
        const account = version?.value
        const token = readCookie(request, sessionCookie)
        const validUntil = account ? Math.min(account.expires, account.idleUntil ?? account.expires) : 0
        const unlocked = Boolean(validUntil > now && isToken(token) && await equalSecret(await digest(token), account.session))
        const save = async (value, checkCapacity = false) => {
          if (checkCapacity && JSON.stringify(value).length > 1_200_000) throw new RuleError('Ruang portofolio penuh. Unduh cadangan untuk menyimpan arsip.')
          if (!await store.write(key, value, version?.etag)) throw new Conflict()
        }

        try {
          if (method === 'GET' && path === 'session') return reply({ setup: !account, unlocked, portfolio: true, validUntil: unlocked ? validUntil : undefined })
          if (path === 'session') {
            const pin = body?.pin
            if (typeof pin !== 'string' || !/^\d{6,10}$/.test(pin)) return reply({ error: 'Masukkan PIN 6–10 digit.' }, 400)
            if (account?.retryAt > now) return reply({ error: 'Terlalu banyak percobaan. Coba lagi setelah dua menit.' }, 429)
            const recovering = typeof body?.recovery === 'string'
            const replace = !account || recovering
            if (replace && body.confirm !== pin) return reply({ error: 'Kedua PIN harus sama.' }, 400)
            if (account) {
              const valid = recovering
                ? /^[a-f0-9]{32}$/.test(body.recovery.toLowerCase().replace(/[\s-]/g, '')) &&
                  await equalSecret(await digest(body.recovery.toLowerCase().replace(/[\s-]/g, '')), account.recovery)
                : timingSafeEqual(await hashPin(pin, account.salt, 32), Buffer.from(account.verifier, 'hex'))
              if (!valid) {
                const failures = account.failures + 1
                await save({ ...account, failures: failures >= 5 ? 0 : failures, retryAt: failures >= 5 ? now + 120_000 : 0 })
                return reply({ error: recovering ? 'Kode pemulihan salah.' : 'PIN salah. Periksa kembali PIN Anda.' }, 401)
              }
            }

            const session = randomToken()
            const next = account ?? { state: exampleState(), operations: [] }
            let recovery
            if (replace) {
              const salt = randomToken()
              const raw = randomToken().slice(0, 32)
              next.salt = salt
              next.verifier = (await hashPin(pin, salt, 32)).toString('hex')
              next.recovery = await digest(raw)
              recovery = raw.match(/.{8}/g).join('-').toUpperCase()
            }
            await save({ ...next, session: await digest(session), expires: now + sessionMaxAge * 1_000, idleUntil: now + sessionIdleMs, failures: 0, retryAt: 0 })
            return reply({ unlocked: true, recovery }, 200, [
              secureCookie(sessionCookie, session, sessionMaxAge),
              secureCookie(deviceCookie, device, deviceLifetime, 'Lax'),
            ])
          }

          if (!unlocked) return reply({ error: 'Masukkan PIN untuk membuka ruang ini.', code: 'LOCKED' }, 401)
          if (path === 'activity') {
            const idleUntil = Math.min(now + sessionIdleMs, account.expires)
            if (account.idleUntil === undefined || idleUntil > validUntil) await save({ ...account, idleUntil })
            return reply({ validUntil: idleUntil })
          }
          if (path === 'lock' || path === 'logout') {
            await save({ ...account, session: '', expires: 0 })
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
      return reply({ error: 'Perubahan bersamaan terdeteksi. Coba kembali.' }, 409)
    } catch (error) {
      if (error instanceof RuleError) return reply({ error: error.message }, 400)
      console.error('Portfolio storage request failed', error instanceof Error ? error.name : 'Unknown')
      return reply({ error: 'Penyimpanan sedang tidak tersedia. Coba lagi.' }, 503)
    }
  }
}
