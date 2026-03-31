import { getDatabase } from '../index.js'

export function add(entityType, entityId, action, payload) {
  const db = getDatabase()
  // Upsert: if an unsynced entry for this entity+action already exists, replace it
  // This prevents duplicate queue entries when the same record is saved multiple times offline
  db.prepare(`
    INSERT INTO sync_queue (entity_type, entity_id, action, payload)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(entity_type, entity_id, action) DO UPDATE SET
      payload = excluded.payload,
      synced = 0,
      created_at = datetime('now')
  `).run(entityType, entityId, action, JSON.stringify(payload))
}

export function getPending() {
  const db = getDatabase()
  return db.prepare('SELECT * FROM sync_queue WHERE synced = 0 ORDER BY created_at ASC').all()
}

export function markSynced(ids) {
  const db = getDatabase()
  const placeholders = ids.map(() => '?').join(',')
  db.prepare(`UPDATE sync_queue SET synced = 1 WHERE id IN (${placeholders})`).run(...ids)
}

export function markFailed(ids) {
  const db = getDatabase()
  const placeholders = ids.map(() => '?').join(',')
  db.prepare(`UPDATE sync_queue SET synced = 2 WHERE id IN (${placeholders})`).run(...ids)
}

export function clearSynced() {
  const db = getDatabase()
  db.prepare('DELETE FROM sync_queue WHERE synced = 1').run()
}

export function getSyncMeta(entityType) {
  const db = getDatabase()
  return db.prepare('SELECT * FROM sync_meta WHERE entity_type = ?').get(entityType)
}

export function setSyncMeta(entityType, lastSyncedAt) {
  const db = getDatabase()
  db.prepare('INSERT OR REPLACE INTO sync_meta (entity_type, last_synced_at) VALUES (?, ?)')
    .run(entityType, lastSyncedAt)
}

export function clearSyncMeta() {
  const db = getDatabase()
  db.prepare('DELETE FROM sync_meta').run()
}
