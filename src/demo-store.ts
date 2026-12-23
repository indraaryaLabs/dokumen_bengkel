import { apply, cleanState, type Action, type State } from './model'

async function openDemoDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('bengkel-demo', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('workspace')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(new Error('Penyimpanan demo tidak tersedia di browser ini.'))
  })
}

export async function demoState(action?: Action): Promise<State> {
  const database = await openDemoDatabase()
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction('workspace', action ? 'readwrite' : 'readonly')
      const storage = transaction.objectStore('workspace')
      const request = storage.get('data')
      let state: State
      transaction.oncomplete = () => resolve(state)
      transaction.onabort = () => reject(new Error('Perubahan demo gagal disimpan.'))
      request.onsuccess = () => {
        try {
          state = request.result ?? cleanState()
          if (action) {
            state = apply(state, action, crypto.randomUUID())
            storage.put(state, 'data')
          }
        } catch (error) {
          reject(error)
          transaction.abort()
        }
      }
    })
  } finally { database.close() }
}
