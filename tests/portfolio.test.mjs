import assert from 'node:assert/strict'
import test from 'node:test'
import { sessionIdleMs, sessionMaxAge } from '../shared/session-policy.ts'
import { makePortfolio } from '../shared/portfolio.mjs'
import { digest } from '../shared/auth.mjs'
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
  const api = makePortfolio(store, () => now, { allowLegacySetup: true })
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

test('akun utama memakai arsip lama pada dua perangkat dengan sesi PIN terpisah', async () => {
  let now = 1_798_000_000_000
  const records = new Map()
  let revision = 0
  const store = {
    async read(key) { return records.has(key) ? structuredClone(records.get(key)) : null },
    async write(key, value, etag) {
      if (etag !== records.get(key)?.etag) return false
      records.set(key, { value: structuredClone(value), etag: String(++revision) })
      return true
    },
  }
  const local = makePortfolio(store, () => now, { allowLegacySetup: true })
  const migration = makePortfolio(store, () => now)
  const laptop = new Map()
  const phone = new Map()
  const another = new Map()
  const request = async (api, jar, path, body, host = 'bengkel.example') => {
    const site = 'https://' + host
    const headers = new Headers({ cookie: [...jar].map(([key, value]) => key + '=' + value).join('; ') })
    if (body !== undefined) { headers.set('origin', site); headers.set('content-type', 'application/json') }
    const response = await api(new Request(site + '/api/' + path, {
      method: body === undefined ? 'GET' : 'POST', headers, body: body === undefined ? undefined : JSON.stringify(body),
    }), path)
    for (const cookie of response.headers.getSetCookie()) {
      const [name, value] = cookie.split(';', 1)[0].split('=')
      jar.set(name, value)
    }
    return { status: response.status, data: await response.json() }
  }
  const action = (api, jar, data, host) => request(api, jar, 'state', { action: data, operation: crypto.randomUUID() }, host)
  assert.equal((await request(migration, phone, 'session')).data.awaitingOwner, true)
  assert.equal((await request(migration, phone, 'session', { pin: '432198', confirm: '432198' })).status, 401)
  assert.equal(phone.size, 0)
  await request(local, laptop, 'session')
  assert.equal((await request(local, laptop, 'session', { pin: '1234567', confirm: '1234567' })).status, 400)
  assert.equal((await request(local, laptop, 'session', { pin: '432198', confirm: '432198' })).status, 200)
  const saved = await action(local, laptop, { type: 'profile', changes: { bank: 'Bank Uji', account: '0000123400' } })
  assert.equal(saved.data.profile.account, '0000123400')
  const workspace = (await request(migration, laptop, 'session')).data.workspaceId
  assert.match(workspace, /^[a-f0-9]{64}$/)
  assert.notEqual(laptop.get('__Host-ilham-device'), workspace)

  // Exercise an existing production record with the original single-session storage shape.
  const row = records.get('portfolio/' + workspace + '.json')
  const { sessions, ...legacy } = row.value
  const [original] = sessions
  row.value = { ...legacy, session: original.hash, expires: original.expires, idleUntil: original.idleUntil }
  const shared = makePortfolio(store, () => now, { ownerWorkspaceId: workspace })
  assert.equal((await request(shared, laptop, 'session')).data.unlocked, true)
  assert.equal((await request(shared, phone, 'session')).data.setup, false)
  assert.equal((await request(shared, phone, 'session')).data.workspaceId, undefined)
  assert.equal((await request(shared, phone, 'state')).status, 401)
  const phoneHost = 'bengkel-default.vercel.app'
  assert.equal((await request(shared, phone, 'session', { pin: '432198' }, phoneHost)).status, 200)
  assert.equal(phone.has('__Host-ilham-device'), false)
  assert.equal((await request(shared, phone, 'state', undefined, phoneHost)).data.profile.account, '0000123400')
  await action(shared, phone, { type: 'profile', changes: { address: 'Alamat dari ponsel' } }, phoneHost)
  const laptopState = await request(shared, laptop, 'state')
  assert.equal(laptopState.data.profile.address, 'Alamat dari ponsel')
  assert.equal(laptopState.data.profile.account, '0000123400')
  await request(shared, phone, 'lock', {}, phoneHost)
  assert.equal((await request(shared, laptop, 'state')).status, 200)
  assert.equal((await request(shared, phone, 'state', undefined, phoneHost)).status, 401)

  const unrelated = makePortfolio(store, () => now, { ownerWorkspaceId: await digest('absent workspace') })
  assert.equal((await request(unrelated, another, 'session')).data.awaitingOwner, true)
  assert.equal((await request(unrelated, another, 'session', { pin: '432198', confirm: '432198' })).status, 401)
  assert.equal(records.size, 1)
})
