import assert from 'node:assert/strict'
import test from 'node:test'
import { sessionIdleMs, sessionMaxAge } from '../shared/session-policy.ts'
import { makePortfolio } from '../shared/portfolio.mjs'
import { newDocument } from '../src/model.ts'

test('portofolio menyimpan dokumen per browser dan memvalidasi sesi PIN', async () => {
  const records = new Map()
  let requestedConflict = false
  let revision = 0
  let now = Date.now()
  const store = {
    async read(key) { return records.has(key) ? structuredClone(records.get(key)) : null },
    async write(key, value, expected) {
      if (requestedConflict) { requestedConflict = false; return false }
      if (expected !== records.get(key)?.etag) return false
      records.set(key, { value: structuredClone(value), etag: String(++revision) })
      return true
    },
  }
  const api = makePortfolio(store, () => now)
  const origin = 'https://portfolio.example'
  function browser() {
    const jar = new Map()
    return async (path, payload, from = origin) => {
      const headers = new Headers({ cookie: [...jar].map(([key, value]) => key + '=' + value).join('; ') })
      if (payload !== undefined) {
        headers.set('content-type', 'application/json')
        headers.set('origin', from)
      }
      const response = await api(new Request(origin + '/api/' + path, {
        method: payload === undefined ? 'GET' : 'POST', headers, body: payload === undefined ? undefined : JSON.stringify(payload),
      }), path)
      for (const header of response.headers.getSetCookie()) {
        assert.match(header, /; Secure; HttpOnly;/)
        const [name, value] = header.split(';')[0].split('=')
        jar.set(name, value)
      }
      return response
    }
  }
  const owner = browser()
  const visitor = browser()
  assert.equal((await owner('session')).status, 200)
  assert.equal((await owner('state')).status, 401)
  const setup = await owner('session', { pin: '602894', confirm: '602894' })
  const { recovery } = await setup.json()
  assert.ok(recovery)
  assert.deepEqual((await (await owner('state')).json()).docs, [])
  const operation = crypto.randomUUID()
  const action = { type: 'save', doc: { ...newDocument('invoice'), title: 'Draft portofolio' }, expected: 0 }
  assert.equal((await owner('state', { action, operation }, 'https://outside.example')).status, 403)
  requestedConflict = true
  const result = await (await owner('state', { action, operation })).json()
  assert.equal(result.docs[0].title, 'Draft portofolio')
  assert.equal((await (await owner('state', { action, operation })).json()).revision, result.revision)
  await visitor('session')
  await visitor('session', { pin: '439620', confirm: '439620' })
  assert.ok(!(await (await visitor('state')).json()).docs.some(doc => doc.title === 'Draft portofolio'))
  assert.equal((await owner('lock', {})).status, 200)
  assert.equal((await owner('state')).status, 401)
  for (let index = 0; index < 5; index += 1) assert.equal((await owner('session', { pin: '439620' })).status, 401)
  assert.equal((await owner('session', { pin: '602894' })).status, 429)
  now += 121_000
  assert.equal((await owner('session', { pin: '439620', confirm: '439620', recovery })).status, 200)
  assert.equal((await (await owner('state')).json()).docs[0].title, 'Draft portofolio')
  const issuedAt = now
  const firstDeadline = (await (await owner('session')).json()).validUntil
  assert.equal(firstDeadline, now + sessionIdleMs)
  now += sessionIdleMs - 30_000
  assert.equal((await owner('activity', {}, 'https://outside.example')).status, 403)
  assert.equal((await (await owner('activity', {})).json()).validUntil, now + sessionIdleMs)
  now = firstDeadline
  assert.equal((await owner('state')).status, 200)
  while (now + sessionIdleMs < issuedAt + sessionMaxAge * 1000) {
    const response = await owner('activity', {})
    assert.equal(response.status, 200)
    now += sessionIdleMs - 1000
  }
  assert.equal((await (await owner('activity', {})).json()).validUntil, issuedAt + sessionMaxAge * 1000)
  now = issuedAt + sessionMaxAge * 1000
  assert.equal((await owner('activity', {})).status, 401)
  assert.equal((await owner('state')).status, 401)
  assert.equal((await owner('session', { pin: '439620' })).status, 200)
  now += sessionIdleMs
  assert.equal((await owner('activity', {})).status, 401)
  assert.equal((await owner('session', { pin: '439620' })).status, 200)
  assert.equal((await owner('logout', {})).status, 200)
  assert.equal((await owner('state')).status, 401)
})
