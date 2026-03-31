import { getDatabase } from '../index.js'

export function getActive() {
  const db = getDatabase()
  return db.prepare('SELECT * FROM characters ORDER BY updated_at DESC LIMIT 1').get() || null
}

export function save(data) {
  const db = getDatabase()
  const existing = getActive()
  if (existing) {
    db.prepare(`UPDATE characters SET morph_targets = @morph_targets, hair_style = @hair_style, updated_at = datetime('now') WHERE id = @id`)
      .run({ id: existing.id, morph_targets: data.morph_targets, hair_style: data.hair_style })
    return { ...existing, ...data }
  } else {
    const result = db.prepare('INSERT INTO characters (name, morph_targets, hair_style) VALUES (@name, @morph_targets, @hair_style)')
      .run({ name: data.name || 'default', morph_targets: data.morph_targets, hair_style: data.hair_style })
    return { id: result.lastInsertRowid, ...data }
  }
}
