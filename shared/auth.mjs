const encoder = new TextEncoder()
const hex = bytes => Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('')

export function randomToken() {
  return hex(crypto.getRandomValues(new Uint8Array(32)))
}

export async function digest(value) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))))
}

export function isToken(value) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
}

export async function equalSecret(first, second) {
  if (!isToken(first) || !isToken(second)) return false
  const left = await digest(first)
  const right = await digest(second)
  let delta = 0
  for (let index = 0; index < left.length; index += 1) delta |= left.charCodeAt(index) ^ right.charCodeAt(index)
  return delta === 0
}

export function readCookie(request, name) {
  return request.headers.get('cookie')?.split(';').map(cookie => cookie.trim())
    .find(cookie => cookie.startsWith(name + '='))?.slice(name.length + 1) ?? ''
}

export function secureCookie(name, value, age, sameSite = 'Strict') {
  return name + '=' + value + '; Path=/; Secure; HttpOnly; SameSite=' + sameSite + '; Max-Age=' + age
}
