import test from 'node:test'
import assert from 'node:assert/strict'
import worker from '../dist/server/index.js'
import { localDatabase } from '../scripts/local-database.mjs'
import { makeGateway } from '../shared/vercel-gateway.mjs'
import { digest, randomToken } from '../shared/auth.mjs'
import { defaultProfile } from '../src/model.ts'

const site = 'https://backend.example.test'
const web = 'https://bengkel.example.test'
const other = 'https://other.example.test'
const owner = 'owner-from-sites'
const secret = randomToken()
const service = randomToken()
const settings = {
  BENGKEL_SITE_ORIGIN: site, BENGKEL_SITE_SERVICE_TOKEN: service,
  BENGKEL_BRIDGE_SECRET: secret, BENGKEL_BRIDGE_ORIGINS: web + ',' + other,
}

const cookiePair = response => response.headers.getSetCookie()[0]?.split(';')[0]
const jsonPost = (base, path, body, headers = {}) => new Request(base + path, {
  method: 'POST', headers: { origin: base, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
})

test('Vercel handoff opens the existing workspace only after a one-time exchange and PIN', async () => {
  const DB = await localDatabase()
  const env = { DB, ...settings }
  const runWorker = request => worker.fetch(request, env)
  const native = { 'oai-authenticated-user-id': owner }
  const setup = await runWorker(jsonPost(site, '/api/session', { pin: '341798', confirm: '341798' }, native))
  const nativeCookie = cookiePair(setup)
  const profile = { ...defaultProfile, name: 'Bengkel yang sudah ada' }
  const initial = await runWorker(jsonPost(site, '/api/state', { operation: crypto.randomUUID(), action: { type: 'profile', profile } },
    { ...native, cookie: nativeCookie }))
  assert.equal(initial.status, 200)

  const forwarded = (url, options) => {
    assert.equal(new URL(url).origin, site)
    assert.equal(options.headers.get('oai-sites-authorization'), 'Bearer ' + service)
    return runWorker(new Request(url, options))
  }
  const gateway = makeGateway(settings, forwarded)
  const start = await gateway(new Request(web + '/api/auth-start'), 'auth-start')
  const stateCookie = cookiePair(start)
  assert.match(start.headers.getSetCookie()[0], /HttpOnly; SameSite=Lax/)
  const signIn = new URL(start.headers.get('location'))
  assert.equal(signIn.pathname, '/signin-with-chatgpt')
  const authorization = new URL(signIn.searchParams.get('return_to'), site)
  const approval = await runWorker(new Request(authorization, { headers: native }))
  assert.equal(approval.status, 303)
  const callbackURL = approval.headers.get('location')
  const code = new URL(callbackURL).searchParams.get('code')
  const verifier = stateCookie.split('.')[1]

  for (const [audience, key] of [[other, secret], [web, randomToken()]]) {
    const rejected = await runWorker(jsonPost(site, '/api/bridge/exchange', { audience, code, verifier }, { 'x-bengkel-bridge': key }))
    assert.ok([401, 404].includes(rejected.status))
  }
  const invalidState = new URL(callbackURL)
  invalidState.searchParams.set('state', randomToken())
  const badCallback = await gateway(new Request(invalidState, { headers: { cookie: stateCookie } }), 'auth-callback')
  assert.equal(badCallback.headers.get('location'), '/?login=expired')

  const callback = await gateway(new Request(callbackURL, { headers: { cookie: stateCookie } }), 'auth-callback')
  assert.equal(callback.headers.get('location'), '/')
  const ownerCookie = callback.headers.getSetCookie().find(cookie => cookie.startsWith('__Host-bengkel-owner=')).split(';')[0]
  const replay = await gateway(new Request(callbackURL, { headers: { cookie: stateCookie } }), 'auth-callback')
  assert.equal(replay.headers.get('location'), '/?login=expired')

  const noPin = await gateway(new Request(web + '/api/state', { headers: { cookie: ownerCookie } }), 'state')
  assert.equal(noPin.status, 401)
  const login = await gateway(jsonPost(web, '/api/session', { pin: '341798' }, { cookie: ownerCookie }), 'session')
  assert.equal(login.status, 200)
  const clientCookies = [ownerCookie, cookiePair(login)].join('; ')
  const home = () => gateway(new Request(web + '/api/state', { headers: { cookie: clientCookies } }), 'state')
  assert.equal((await (await home()).json()).profile.name, profile.name)
  const rejectedOrigin = await gateway(jsonPost(other, '/api/logout', {}, { cookie: clientCookies }), 'logout')
  assert.notEqual(rejectedOrigin.status, 200)
  const logout = await gateway(jsonPost(web, '/api/logout', {}, { cookie: clientCookies }), 'logout')
  assert.equal(logout.status, 200)
  assert.equal(logout.headers.getSetCookie().filter(cookie => cookie.includes('Max-Age=0')).length, 2)
  assert.equal((await home()).status, 401)
  const current = await runWorker(new Request(site + '/api/state', { headers: { ...native, cookie: nativeCookie } }))
  assert.equal(current.status, 200)
})

test('Unauthorized callers cannot issue an owner handoff', async () => {
  const DB = await localDatabase()
  const uri = new URL('/api/bridge/authorize', site)
  uri.search = new URLSearchParams({ audience: web, state: randomToken(), challenge: await digest(randomToken()) })
  assert.equal((await worker.fetch(new Request(uri), { DB, ...settings })).status, 403)
})
