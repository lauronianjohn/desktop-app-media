import { getDatabase } from '../index.js'

export function getVideos(userId) {
  const db = getDatabase()
  return db.prepare('SELECT v.*, fv.created_at as favorited_at FROM favorite_videos fv JOIN videos v ON fv.video_id = v.id WHERE fv.user_id = ? ORDER BY fv.created_at DESC').all(userId)
}

export function addVideo(userId, videoId) {
  const db = getDatabase()
  const result = db.prepare('INSERT OR IGNORE INTO favorite_videos (user_id, video_id) VALUES (?, ?)').run(userId, videoId)
  if (result.changes === 0) {
    console.warn(`[favoriteRepo] addVideo silently skipped — userId=${userId} videoId=${videoId} (FK or UNIQUE constraint)`)
  }
  return result.changes > 0
}

export function removeVideo(userId, videoId) {
  const db = getDatabase()
  db.prepare('DELETE FROM favorite_videos WHERE user_id = ? AND video_id = ?').run(userId, videoId)
}

export function checkVideo(userId, videoId) {
  const db = getDatabase()
  const row = db.prepare('SELECT id FROM favorite_videos WHERE user_id = ? AND video_id = ?').get(userId, videoId)
  return !!row
}

export function getPerformers(userId) {
  const db = getDatabase()
  return db.prepare('SELECT p.*, fp.created_at as favorited_at FROM favorite_performers fp JOIN performers p ON fp.performer_id = p.id WHERE fp.user_id = ? ORDER BY fp.created_at DESC').all(userId)
}

export function addPerformer(userId, performerId) {
  const db = getDatabase()
  db.prepare('INSERT OR IGNORE INTO favorite_performers (user_id, performer_id) VALUES (?, ?)').run(userId, performerId)
}

export function removePerformer(userId, performerId) {
  const db = getDatabase()
  db.prepare('DELETE FROM favorite_performers WHERE user_id = ? AND performer_id = ?').run(userId, performerId)
}

export function checkPerformer(userId, performerId) {
  const db = getDatabase()
  const row = db.prepare('SELECT id FROM favorite_performers WHERE user_id = ? AND performer_id = ?').get(userId, performerId)
  return !!row
}

export function bulkInsertVideos(userId, items) {
  const db = getDatabase()
  // Replace all: delete existing and re-insert from server so stale IDs don't accumulate
  const deleteFavs = db.prepare('DELETE FROM favorite_videos WHERE user_id = ?')
  const stmt = db.prepare('INSERT OR IGNORE INTO favorite_videos (user_id, video_id, created_at) VALUES (?, ?, ?)')
  const transaction = db.transaction((rows) => {
    deleteFavs.run(userId)
    for (const item of rows) {
      stmt.run(userId, item.video_id || item.id, item.created_at || new Date().toISOString())
    }
  })
  db.pragma('foreign_keys = OFF')
  try {
    transaction(items)
  } finally {
    db.pragma('foreign_keys = ON')
  }
  // Diagnostic
  const rawCount = db.prepare('SELECT COUNT(*) as cnt FROM favorite_videos WHERE user_id = ?').get(userId)
  const joinCount = db.prepare('SELECT COUNT(*) as cnt FROM favorite_videos fv JOIN videos v ON fv.video_id = v.id WHERE fv.user_id = ?').get(userId)
  console.log(`[favoriteRepo] bulkInsert done: raw=${rawCount.cnt} joinWithVideos=${joinCount.cnt} (userId=${userId})`)
  if (rawCount.cnt > 0 && joinCount.cnt === 0) {
    const favIds = db.prepare('SELECT video_id FROM favorite_videos WHERE user_id = ? LIMIT 5').all(userId).map(r => r.video_id)
    const vidIds = db.prepare('SELECT id FROM videos LIMIT 5').all().map(r => r.id)
    console.warn(`[favoriteRepo] ID MISMATCH! fav video_ids: [${favIds}] | videos ids sample: [${vidIds}]`)
  }
}

export function bulkInsertPerformers(userId, items) {
  const db = getDatabase()
  const stmt = db.prepare('INSERT OR IGNORE INTO favorite_performers (user_id, performer_id, created_at) VALUES (?, ?, ?)')
  const transaction = db.transaction((rows) => {
    for (const item of rows) {
      stmt.run(userId, item.performer_id || item.id, item.created_at || new Date().toISOString())
    }
  })
  db.pragma('foreign_keys = OFF')
  try {
    transaction(items)
  } finally {
    db.pragma('foreign_keys = ON')
  }
}
