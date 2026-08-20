import { getDatabase } from '../index.js'

export function getByVideoId(videoId) {
  const db = getDatabase()
  return db.prepare(
    'SELECT * FROM video_images WHERE video_id = ? ORDER BY is_primary DESC, id ASC'
  ).all(videoId)
}

export function create(data) {
  const db = getDatabase()
  const result = db.prepare(
    'INSERT INTO video_images (video_id, type, path, is_primary) VALUES (?, ?, ?, ?)'
  ).run(data.video_id, data.type || 'cover', data.path, data.is_primary ? 1 : 0)
  return { id: result.lastInsertRowid, ...data }
}

export function remove(id) {
  const db = getDatabase()
  db.prepare('DELETE FROM video_images WHERE id = ?').run(id)
}

export function setPrimary(videoId, imageId) {
  const db = getDatabase()
  db.prepare('UPDATE video_images SET is_primary = 0 WHERE video_id = ?').run(videoId)
  db.prepare('UPDATE video_images SET is_primary = 1 WHERE id = ?').run(imageId)
}

export function setByVideoId(videoId, images) {
  // images: [{ path: string, is_primary: 0|1 }]
  const db = getDatabase()
  const del = db.prepare('DELETE FROM video_images WHERE video_id = ?')
  const ins = db.prepare(
    'INSERT INTO video_images (video_id, type, path, is_primary) VALUES (?, ?, ?, ?)'
  )
  const tx = db.transaction((rows) => {
    del.run(videoId)
    for (const row of rows) {
      ins.run(videoId, 'cover', row.path, row.is_primary ? 1 : 0)
    }
  })
  tx(images)
}
