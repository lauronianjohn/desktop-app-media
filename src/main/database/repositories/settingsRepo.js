import { getDatabase } from '../index.js'

export function get(key) {
  const db = getDatabase()
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key)
  return row ? row.value : null
}

export function set(key, value) {
  const db = getDatabase()
  db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, value)
}

export function getAll() {
  const db = getDatabase()
  const rows = db.prepare('SELECT * FROM settings').all()
  const result = {}
  for (const row of rows) {
    result[row.key] = row.value
  }
  return result
}

export function remove(key) {
  const db = getDatabase()
  db.prepare('DELETE FROM settings WHERE key = ?').run(key)
}
