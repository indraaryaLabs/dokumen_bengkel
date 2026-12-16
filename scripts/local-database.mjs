import { DatabaseSync } from 'node:sqlite'
import { readdir, readFile } from 'node:fs/promises'

export async function localDatabase() {
  const database = new DatabaseSync(':memory:')
  const migrationFolder = new URL('../drizzle/', import.meta.url)
  for (const file of (await readdir(migrationFolder)).filter(name => name.endsWith('.sql')).sort()) {
    database.exec(await readFile(new URL(file, migrationFolder), 'utf8'))
  }
  function prepare(sql, args = []) {
    const compiled = database.prepare(sql)
    return {
      bind: (...values) => prepare(sql, values),
      first: async () => compiled.get(...args) ?? null,
      run: async () => ({ meta: compiled.run(...args) }),
      execute: () => /^SELECT|RETURNING owner/i.test(sql) ? { results: compiled.all(...args) } : { meta: compiled.run(...args), results: [] },
    }
  }
  return {
    prepare,
    batch: async statements => {
      database.exec('BEGIN')
      try {
        const result = statements.map(item => item.execute())
        database.exec('COMMIT')
        return result
      } catch (error) {
        database.exec('ROLLBACK')
        throw error
      }
    },
  }
}
