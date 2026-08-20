import { getDatabase } from '../index.js'

export function getAll(userId, filter = 'all') {
  const db = getDatabase()
  let sql = `SELECT wh.*, v.title, v.thumbnail_path, v.local_thumbnail_path,
    v.video_path, v.local_video_path, v.video_type, v.duration,
    CASE WHEN v.duration > 0 THEN CAST(ROUND(wh.watch_time_seconds * 100.0 / v.duration) AS INTEGER) ELSE 0 END AS progress
    FROM watch_history wh JOIN videos v ON wh.video_id = v.id WHERE wh.user_id = ?`
  if (filter === 'in_progress') sql += ' AND wh.completed = 0 AND wh.watch_time_seconds > 0'
  if (filter === 'completed') sql += ' AND wh.completed = 1'
  sql += ' ORDER BY wh.last_watched_at DESC'
  return db.prepare(sql).all(userId)
}

export function getByVideoId(userId, videoId) {
  const db = getDatabase()
  return db.prepare('SELECT * FROM watch_history WHERE user_id = ? AND video_id = ?').get(userId, videoId)
}

export function upsert(userId, videoId, data) {
  const db = getDatabase()
  db.prepare(`INSERT INTO watch_history (user_id, video_id, watch_time_seconds, completed, last_watched_at)
    VALUES (@user_id, @video_id, @watch_time_seconds, @completed, datetime('now'))
    ON CONFLICT(user_id, video_id) DO UPDATE SET
    watch_time_seconds = @watch_time_seconds, completed = @completed, last_watched_at = datetime('now'), updated_at = datetime('now')`)
    .run({
      user_id: userId,
      video_id: videoId,
      watch_time_seconds: data.watch_time_seconds || 0,
      completed: data.completed ? 1 : 0
    })
}

export function remove(userId, videoId) {
  const db = getDatabase()
  db.prepare('DELETE FROM watch_history WHERE user_id = ? AND video_id = ?').run(userId, videoId)
}

export function clear(userId) {
  const db = getDatabase()
  db.prepare('DELETE FROM watch_history WHERE user_id = ?').run(userId)
}

export function bulkInsert(userId, items) {
  const db = getDatabase()
  const stmt = db.prepare(`INSERT OR IGNORE INTO watch_history (user_id, video_id, watch_time_seconds, completed, last_watched_at, created_at, updated_at)
    VALUES (@user_id, @video_id, @watch_time_seconds, @completed, @last_watched_at, @created_at, @updated_at)`)
  const transaction = db.transaction((rows) => {
    for (const item of rows) {
      stmt.run({
        user_id: userId,
        video_id: item.video_id || item.video?.id,
        watch_time_seconds: item.watch_time_seconds || 0,
        completed: item.completed ? 1 : 0,
        last_watched_at: item.last_watched_at || new Date().toISOString(),
        created_at: item.created_at || new Date().toISOString(),
        updated_at: item.updated_at || new Date().toISOString()
      })
    }
  })
  db.pragma('foreign_keys = OFF')
  try {
    transaction(items)
  } finally {
    db.pragma('foreign_keys = ON')
  }
  // Diagnostic
  const rawCount = db.prepare('SELECT COUNT(*) as cnt FROM watch_history WHERE user_id = ?').get(userId)
  const joinCount = db.prepare('SELECT COUNT(*) as cnt FROM watch_history wh JOIN videos v ON wh.video_id = v.id WHERE wh.user_id = ?').get(userId)
  console.log(`[watchHistoryRepo] bulkInsert done: raw=${rawCount.cnt} joinWithVideos=${joinCount.cnt} (userId=${userId})`)
  if (rawCount.cnt > 0 && joinCount.cnt === 0) {
    const histIds = db.prepare('SELECT video_id FROM watch_history WHERE user_id = ? LIMIT 5').all(userId).map(r => r.video_id)
    const vidIds = db.prepare('SELECT id FROM videos LIMIT 5').all().map(r => r.id)
    console.warn(`[watchHistoryRepo] ID MISMATCH! wh video_ids: [${histIds}] | videos ids sample: [${vidIds}]`)
  }
}
