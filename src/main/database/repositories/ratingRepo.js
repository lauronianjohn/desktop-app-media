import { getDatabase } from '../index.js'

export function getByVideoId(videoId) {
  const db = getDatabase()
  return db.prepare('SELECT * FROM ratings WHERE video_id = ? ORDER BY created_at DESC').all(videoId)
}

export function getUserRating(userId, videoId) {
  const db = getDatabase()
  return db.prepare('SELECT * FROM ratings WHERE user_id = ? AND video_id = ?').get(userId, videoId)
}

export function upsert(userId, videoId, rating) {
  const db = getDatabase()
  db.prepare(`INSERT INTO ratings (user_id, video_id, rating)
    VALUES (@user_id, @video_id, @rating)
    ON CONFLICT(user_id, video_id) DO UPDATE SET rating = @rating, updated_at = datetime('now')`)
    .run({ user_id: userId, video_id: videoId, rating })
}

export function remove(userId, videoId) {
  const db = getDatabase()
  db.prepare('DELETE FROM ratings WHERE user_id = ? AND video_id = ?').run(userId, videoId)
}
