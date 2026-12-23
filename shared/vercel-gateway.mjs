import { digest, isToken, randomToken, readCookie, secureCookie } from './auth.mjs'

const ownerCookie = '__Host-bengkel-owner'
const pinCookie = '__Host-bengkel'
const stateCookie = '__Host-bengkel-state'
const responseHeaders = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff' }
const json = (data, status = 200) => Response.json(data, { status, headers: responseHeaders })
const redirect = (target, cookies = []) => {
  const headers = new Headers({ ...responseHeaders, location: target })
  for (const cookie of cookies) headers.append('set-cookie', cookie)
  return new Response(null, { status: 303, headers })
}

export function makeGateway(env, forward = fetch) {
  return async function gateway(request, path) {
    const url = new URL(request.url)
    const backend = env.BENGKEL_SITE_ORIGIN
    const secret = env.BENGKEL_BRIDGE_SECRET
    const gatewayToken = env.BENGKEL_SITE_SERVICE_TOKEN
    const allowed = env.BENGKEL_BRIDGE_ORIGINS?.split(',').map(entry => entry.trim()) ?? []
    if (!backend || !isToken(secret) || !gatewayToken || !allowed.includes(url.origin)) {
      return json({ error: 'Integrasi workspace belum siap pada alamat ini.' }, 503)
    }
    if (path === 'auth-start' && request.method === 'GET') {
      const state = randomToken()
      const verifier = randomToken()
      const callback = new URL('/api/bridge/authorize', backend)
      callback.searchParams.set('audience', url.origin)
      callback.searchParams.set('state', state)
      callback.searchParams.set('challenge', await digest(verifier))
      const login = new URL('/signin-with-chatgpt', backend)
      login.searchParams.set('return_to', callback.pathname + callback.search)
      return redirect(login.href, [secureCookie(stateCookie, state + '.' + verifier, 600, 'Lax')])
    }
    const headers = new Headers({
      'oai-sites-authorization': 'Bearer ' + gatewayToken,
      'x-bengkel-bridge': secret,
      'x-bengkel-audience': url.origin,
    })
    try {
      if (path === 'auth-callback' && request.method === 'GET') {
        const [state, verifier] = readCookie(request, stateCookie).split('.')
        const code = url.searchParams.get('code')
        const clear = secureCookie(stateCookie, '', 0, 'Lax')
        if (!isToken(state) || !isToken(verifier) || state !== url.searchParams.get('state') || !isToken(code)) {
          return redirect('/?login=expired', [clear])
        }
        headers.set('content-type', 'application/json')
        const response = await forward(new URL('/api/bridge/exchange', backend), {
          method: 'POST', headers, redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(11_000),
          body: JSON.stringify({ code, verifier, audience: url.origin }),
        })
        const cookies = response.headers.getSetCookie().filter(value => value.startsWith(ownerCookie + '='))
        return response.ok && cookies.length ? redirect('/', [clear, ...cookies]) : redirect('/?login=expired', [clear])
      }
      if (!['session', 'state', 'activity', 'lock', 'logout', 'ready'].includes(path)) return json({ error: 'Halaman tidak ditemukan.' }, 404)
      if (!['GET', 'POST'].includes(request.method)) return json({ error: 'Metode permintaan tidak tersedia.' }, 405)
      const owner = readCookie(request, ownerCookie)
      const pin = readCookie(request, pinCookie)
      if (!isToken(owner) && path !== 'ready') return json({ error: 'Masuk untuk membuka ruang kerja.', code: 'SIGN_IN', loginUrl: '/api/auth-start' }, 401)
      const cookies = [isToken(owner) ? ownerCookie + '=' + owner : '', isToken(pin) ? pinCookie + '=' + pin : ''].filter(Boolean)
      if (cookies.length) headers.set('cookie', cookies.join('; '))
      let body
      if (request.method === 'POST') {
        if (request.headers.get('origin') !== url.origin || !request.headers.get('content-type')?.startsWith('application/json')) {
          return json({ error: 'Permintaan berasal dari halaman yang tidak dikenal.' }, 403)
        }
        if (Number(request.headers.get('content-length') ?? 0) > 300_000) return json({ error: 'Data melebihi batas ukuran.' }, 413)
        body = await request.text()
        if (body.length > 300_000) return json({ error: 'Data melebihi batas ukuran.' }, 413)
        headers.set('origin', new URL(backend).origin)
        headers.set('content-type', 'application/json')
      }
      const response = await forward(new URL('/api/' + path, backend), {
        method: request.method, headers, body, redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(11_000),
      })
      if (response.status === 401 && path === 'session' && request.method === 'GET') {
        const detail = await response.clone().json().catch(() => null)
        if (detail?.code === 'SIGN_IN') return json({ ...detail, loginUrl: '/api/auth-start' }, 401)
      }
      const outgoing = new Headers({ ...responseHeaders, 'content-type': 'application/json; charset=utf-8' })
      for (const cookie of response.headers.getSetCookie()) {
        if (cookie.startsWith(pinCookie + '=') || cookie.startsWith(ownerCookie + '=')) outgoing.append('set-cookie', cookie)
      }
      return new Response(response.body, { status: response.status, headers: outgoing })
    } catch {
      return json({ error: 'Koneksi server terganggu. Coba beberapa saat lagi.' }, 503)
    }
  }
}
