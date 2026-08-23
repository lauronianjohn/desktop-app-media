import { getDatabase } from '../index.js'

export function getAll(filters = {}) {
  const db = getDatabase()
  let sql = 'SELECT * FROM studios WHERE 1=1'
  const params = []
  if (filters.is_active !== undefined) {
    sql += ' AND is_active = ?'
    params.push(filters.is_active ? 1 : 0)
  }
  if (filters.search) {
    sql += ' AND name LIKE ?'
    params.push(`%${filters.search}%`)
  }
  sql += ' ORDER BY name ASC'
  return db.prepare(sql).all(...params)
}

export function getById(id) {
  const db = getDatabase()
  return db.prepare('SELECT * FROM studios WHERE id = ?').get(id)
}

export function insert(data) {
  const db = getDatabase()
  const stmt = db.prepare(`INSERT OR REPLACE INTO studios (id, name, slug, description, logo_path, website_url, founded, is_active, created_at, updated_at)
    VALUES (@id, @name, @slug, @description, @logo_path, @website_url, @founded, @is_active, @created_at, @updated_at)`)
  const result = stmt.run({
    id: data.id || null, name: data.name, slug: data.slug || null,
    description: data.description || null, logo_path: data.logo_path || null,
    website_url: data.website_url || null, founded: data.founded || null,
    is_active: data.is_active !== undefined ? (data.is_active ? 1 : 0) : 1,
    created_at: data.created_at || new Date().toISOString(), updated_at: data.updated_at || new Date().toISOString()
  })
  return { ...data, id: data.id || result.lastInsertRowid }
}

export function update(id, data) {
  const db = getDatabase()
  const fields = Object.keys(data).filter(k => k !== 'id').map(k => `${k} = @${k}`).join(', ')
  if (!fields) return
  db.prepare(`UPDATE studios SET ${fields}, updated_at = datetime('now') WHERE id = @id`).run({ ...data, id })
}

export function remove(id) {
  const db = getDatabase()
  db.prepare('DELETE FROM studios WHERE id = ?').run(id)
}

export function getDistinctNames() {
  return getDatabase()
    .prepare(`SELECT DISTINCT name FROM studios WHERE name IS NOT NULL AND name != '' ORDER BY name ASC`)
    .all()
    .map(r => r.name)
}

export function renameByName(oldName, newName) {
  const db = getDatabase()
  db.prepare(`UPDATE studios SET name = ?, updated_at = datetime('now') WHERE LOWER(TRIM(name)) = LOWER(TRIM(?))`)
    .run(newName.trim(), oldName)
}

// Deletes the studio row(s) outright; videos.studio_id is set to NULL via ON DELETE SET NULL
export function deleteByName(name) {
  const db = getDatabase()
  db.prepare(`DELETE FROM studios WHERE LOWER(TRIM(name)) = LOWER(TRIM(?))`).run(name)
}

export function bulkInsert(items) {
  const db = getDatabase()
  const stmt = db.prepare(`INSERT OR REPLACE INTO studios (id, name, slug, description, logo_path, website_url, founded, is_active, created_at, updated_at)
    VALUES (@id, @name, @slug, @description, @logo_path, @website_url, @founded, @is_active, @created_at, @updated_at)`)
  const transaction = db.transaction((rows) => {
    for (const data of rows) {
      stmt.run({
        id: data.id || null, name: data.name, slug: data.slug || null,
        description: data.description || null, logo_path: data.logo_path || null,
        website_url: data.website_url || null, founded: data.founded || null,
        is_active: data.is_active !== undefined ? (data.is_active ? 1 : 0) : 1,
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
