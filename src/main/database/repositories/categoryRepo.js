import { getDatabase } from '../index.js'

export function getAll() {
  const db = getDatabase()
  return db.prepare('SELECT * FROM categories WHERE is_active = 1 ORDER BY name ASC').all()
}

export function getById(id) {
  const db = getDatabase()
  return db.prepare('SELECT * FROM categories WHERE id = ?').get(id)
}

export function insert(data) {
  const db = getDatabase()
  const stmt = db.prepare(`INSERT OR REPLACE INTO categories (id, name, slug, description, is_active, created_at, updated_at)
    VALUES (@id, @name, @slug, @description, @is_active, @created_at, @updated_at)`)
  const result = stmt.run({
    id: data.id || null,
    name: data.name,
    slug: data.slug || null,
    description: data.description || null,
    is_active: data.is_active !== undefined ? (data.is_active ? 1 : 0) : 1,
    created_at: data.created_at || new Date().toISOString(),
    updated_at: data.updated_at || new Date().toISOString()
  })
  return { ...data, id: data.id || result.lastInsertRowid }
}

export function update(id, data) {
  const db = getDatabase()
  const fields = Object.keys(data).filter(k => k !== 'id').map(k => `${k} = @${k}`).join(', ')
  if (!fields) return
  db.prepare(`UPDATE categories SET ${fields}, updated_at = datetime('now') WHERE id = @id`).run({ ...data, id })
}

export function remove(id) {
  const db = getDatabase()
  db.prepare('DELETE FROM categories WHERE id = ?').run(id)
}

export function bulkInsert(items) {
  const db = getDatabase()
  const stmt = db.prepare(`INSERT OR REPLACE INTO categories (id, name, slug, description, is_active, created_at, updated_at)
    VALUES (@id, @name, @slug, @description, @is_active, @created_at, @updated_at)`)
  const transaction = db.transaction((rows) => {
    for (const data of rows) {
      stmt.run({
        id: data.id || null, name: data.name, slug: data.slug || null,
        description: data.description || null, is_active: data.is_active !== undefined ? (data.is_active ? 1 : 0) : 1,
        created_at: data.created_at || new Date().toISOString(), updated_at: data.updated_at || new Date().toISOString()
      })
    }
  })
  db.pragma('foreign_keys = OFF')
  try {
    transaction(items)
  } finally {
    db.pragma('foreign_keys = ON')
  }
}
