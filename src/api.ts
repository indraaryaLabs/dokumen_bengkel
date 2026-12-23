import type { Action, State } from './model'

export type Session = { unlocked: boolean; setup: boolean; email: string; portfolio?: boolean; shared?: boolean; workspaceId?: string; awaitingOwner?: boolean; legacyPin?: boolean; validUntil?: number }
export class RequestError extends Error {
  code?: string
  status: number
  loginUrl?: string
  constructor(message: string, status: number, code?: string, loginUrl?: string) {
    super(message)
    this.code = code
    this.status = status
    this.loginUrl = loginUrl
  }
}

export async function request<T>(path: string, payload?: unknown, retry = false): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, payload === undefined ? { cache: 'no-store', signal: AbortSignal.timeout(14_000) } : {
      method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(14_000), headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
    })
  } catch (error) {
    if (retry) return request<T>(path, payload)
    throw new RequestError('Koneksi terputus. Periksa internet dan coba lagi.', 0)
  }
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) {
    const loggedOut = response.status === 401 && !data
    throw new RequestError(data?.error ?? 'Layanan sedang tidak tersedia. Coba lagi.', response.status, loggedOut ? 'SIGN_IN' : data?.code, data?.loginUrl)
  }
  return data as T
}

export const getSession = () => request<Session>('/api/session')
export const getState = () => request<State>('/api/state')
export const saveAction = (action: Action) => request<State>('/api/state', { action, operation: crypto.randomUUID() }, true)
