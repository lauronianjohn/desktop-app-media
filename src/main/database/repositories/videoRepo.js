import { getDatabase } from '../index.js'

const COLS = `id, category_id, studio_id, uploaded_by, title, alternative_title, slug, description, synopsis,
  video_path, local_video_path, thumbnail_path, local_thumbnail_path, file_size, duration, mime_type,
  views_count, average_rating, ratings_count, is_published, published_at,
  video_type, parent_video_id, scene_number,
  topic, location, distributor, cast_scene, clothing, cumshot_location, keywords, is_interracial, is_lesbian,
  gender, ethnicity, iafd_link, director, country_of_origin, quality, created_at, updated_at,
  start_time_seconds, end_time_seconds`

const VALS = `@id, @category_id, @studio_id, @uploaded_by, @title, @alternative_title, @slug, @description, @synopsis,
  @video_path, @local_video_path, @thumbnail_path, @local_thumbnail_path, @file_size, @duration, @mime_type,
  @views_count, @average_rating, @ratings_count, @is_published, @published_at,
  @video_type, @parent_video_id, @scene_number,
  @topic, @location, @distributor, @cast_scene, @clothing, @cumshot_location, @keywords, @is_interracial, @is_lesbian,
  @gender, @ethnicity, @iafd_link, @director, @country_of_origin, @quality, @created_at, @updated_at,
  @start_time_seconds, @end_time_seconds`

// Returns true if a path looks like a local file path (Windows or Unix absolute)
function isLocalPath(p) {
  if (!p) return false
  return /^[A-Za-z]:[/\\]/.test(p) || p.startsWith('/') || p.startsWith('\\\\')
}

function mapData(data) {
  const rawVideo = data.video_url || data.video_path || null
  const rawThumb = data.thumbnail_url || data.thumbnail_path || null

  return {
    id: data.id || null,
    category_id: data.category_id || null,
    studio_id: data.studio_id || null,
    uploaded_by: data.uploaded_by || null,
    title: data.title,
    slug: data.slug || null,
    description: data.description || null,
    synopsis: data.synopsis || null,
    // Only store HTTP(S) URLs in video_path/thumbnail_path; local paths go to local_* columns
    video_path: isLocalPath(rawVideo) ? null : rawVideo,
    local_video_path: data.local_video_path || (isLocalPath(rawVideo) ? rawVideo : null),
    thumbnail_path: isLocalPath(rawThumb) ? null : rawThumb,
    local_thumbnail_path: data.local_thumbnail_path || (isLocalPath(rawThumb) ? rawThumb : null),
    file_size: data.file_size || null,
    duration: data.duration || null,
    mime_type: data.mime_type || null,
    views_count: data.views_count || 0,
    average_rating: data.average_rating || 0,
    ratings_count: data.ratings_count || 0,
    is_published: data.is_published ? 1 : 0,
    published_at: data.published_at || null,
    video_type: data.video_type || 'full',
    parent_video_id: data.parent_video_id || null,
    scene_number: data.scene_number || null,
    topic: data.topic || null,
    location: data.location || null,
    distributor: data.distributor || null,
    cast_scene: data.cast_scene || null,
    clothing: data.clothing || null,
    cumshot_location: data.cumshot_location || null,
    keywords: data.keywords || null,
    is_interracial: data.is_interracial ? 1 : 0,
    is_lesbian: data.is_lesbian ? 1 : 0,
    gender: data.gender || null,
    ethnicity: data.ethnicity || null,
    iafd_link: data.iafd_link || null,
    alternative_title: data.alternative_title || null,
    director: data.director || null,
    country_of_origin: data.country_of_origin || null,
    quality: data.quality || null,
    created_at: data.created_at || new Date().toISOString(),
    updated_at: data.updated_at || new Date().toISOString(),
    start_time_seconds: data.start_time_seconds ?? null,
    end_time_seconds: data.end_time_seconds ?? null,
  }
}

function multiLike(col, value, params) {
  const vals = String(value).split(',').map(v => v.trim()).filter(Boolean)
  if (!vals.length) return ''
  const conds = vals.map(() => `${col} LIKE ?`).join(' OR ')
  for (const v of vals) params.push(`%${v}%`)
  return ` AND (${conds})`
}

function multiExact(col, value, params) {
  const vals = String(value).split(',').map(v => v.trim()).filter(Boolean)
  if (!vals.length) return ''
  const conds = vals.map(() => `UPPER(${col}) = UPPER(?)`).join(' OR ')
  for (const v of vals) params.push(v)
  return ` AND (${conds})`
}

export function getAll(filters = {}) {
  const db = getDatabase()
  let sql = `SELECT v.*, c.name as category_name, s.name as studio_name,
    pv.title as parent_title,
    (SELECT GROUP_CONCAT(p2.name, ', ') FROM (
      SELECT p.name FROM performers p
      JOIN performer_video pv2 ON pv2.performer_id = p.id
      WHERE pv2.video_id = v.id
      LIMIT 3
    ) p2) as performers_list
    FROM videos v
    LEFT JOIN categories c ON v.category_id = c.id
    LEFT JOIN studios s ON v.studio_id = s.id
    LEFT JOIN videos pv ON v.parent_video_id = pv.id
    WHERE 1=1`
  const params = []

  if (filters.category_id) {
    sql += ' AND v.category_id = ?'
    params.push(filters.category_id)
  }
  if (filters.is_published !== undefined) {
    sql += ' AND v.is_published = ?'
    params.push(filters.is_published ? 1 : 0)
  }
  if (filters.search) {
    const q = `%${filters.search}%`
    sql += ` AND (
      v.title LIKE ?
      OR s.name LIKE ?
      OR v.keywords LIKE ?
      OR v.cast_scene LIKE ?
      OR EXISTS (
        SELECT 1 FROM performer_video pv2
        JOIN performers p2 ON p2.id = pv2.performer_id
        WHERE pv2.video_id = v.id AND p2.name LIKE ?
      )
    )`
    params.push(q, q, q, q, q)
  }
  if (filters.studio_id) {
    sql += ' AND v.studio_id = ?'
    params.push(filters.studio_id)
  }
  if (filters.studio) {
    sql += multiLike('s.name', filters.studio, params)
  }
  if (filters.letter) {
    sql += ' AND v.title LIKE ?'
    params.push(`${filters.letter}%`)
  }
  if (filters.video_type) {
    sql += ' AND v.video_type = ?'
    params.push(filters.video_type)
  }
  if (filters.media_type) {
    sql += ' AND v.video_type = ?'
    params.push(filters.media_type)
  }
  if (filters.parent_video_id) {
    sql += ' AND v.parent_video_id = ?'
    params.push(filters.parent_video_id)
  }
  if (filters.year) {
    const years = String(filters.year).split(',').map(y => y.trim()).filter(Boolean)
    if (years.length === 1) {
      sql += " AND strftime('%Y', v.published_at) = ?"
      params.push(years[0])
    } else if (years.length > 1) {
      const ph = years.map(() => '?').join(', ')
      sql += ` AND strftime('%Y', v.published_at) IN (${ph})`
      params.push(...years)
    }
  }
  if (filters.topic) {
    sql += multiLike('v.topic', filters.topic, params)
  }
  if (filters.ethnicity) {
    sql += multiLike('v.ethnicity', filters.ethnicity, params)
  }
  if (filters.distributor) {
    sql += multiLike('v.distributor', filters.distributor, params)
  }
  if (filters.clothing) {
    sql += multiLike('v.clothing', filters.clothing, params)
  }
  if (filters.location) {
    sql += multiLike('v.location', filters.location, params)
  }
  if (filters.country_of_origin) {
    sql += multiLike('v.country_of_origin', filters.country_of_origin, params)
  }
  if (filters.interracial) {
    sql += ' AND v.is_interracial = 1'
  }
  if (filters.lesbian) {
    sql += ' AND v.is_lesbian = 1'
  }
  if (filters.cast_scene) {
    sql += multiExact('v.cast_scene', filters.cast_scene, params)
  }
  if (filters.cumshot_location) {
    sql += multiLike('v.cumshot_location', filters.cumshot_location, params)
  }
  if (filters.keywords) {
    const kws = String(filters.keywords).split(',').map(k => k.trim()).filter(Boolean)
    if (kws.length) {
      const conds = kws.map(() => 'v.keywords LIKE ?').join(' OR ')
      sql += ` AND (${conds})`
      for (const kw of kws) params.push(`%${kw}%`)
    }
  }
  if (filters.date_added) {
    sql += " AND DATE(v.created_at, 'localtime') = ?"
    params.push(filters.date_added)
  }
  if (filters.gender) {
    const g = filters.gender.toLowerCase()
    if (g === 'customizable') {
      if (filters.gender_custom) {
        sql += ' AND v.gender LIKE ?'
        params.push(`customizable%${filters.gender_custom}%`)
      } else {
        sql += " AND v.gender LIKE 'customizable%'"
      }
    } else {
      sql += ' AND v.gender = ?'
      params.push(g)
    }
  }
  if (filters.ethnicity) {
    const eths = String(filters.ethnicity).split(',').map(e => e.trim()).filter(Boolean)
    if (eths.length) {
      const conds = eths.map(() => 'LOWER(pax.ethnicity) = ?').join(' OR ')
      sql += ` AND v.id IN (
        SELECT pvx.video_id FROM performer_video pvx
        JOIN performer_attributes pax ON pvx.performer_id = pax.performer_id
        WHERE (${conds}))`
      for (const e of eths) params.push(e.toLowerCase())
    }
  }

  const SORT_COLS = {
    title: 'v.title',
    video_type: 'v.video_type',
    distributor: 'v.distributor',
    scene_number: 'v.scene_number',
    year: 'v.published_at',
    published_at: 'v.published_at',
    created_at: 'v.created_at',
  }
  const sortCol = SORT_COLS[filters.sort_by] || 'v.title'
  const sortDir = filters.sort_dir === 'desc' ? 'DESC' : 'ASC'
  const collate = sortCol === 'v.title' ? ' COLLATE NOCASE' : ''
  sql += ` ORDER BY ${sortCol}${collate} ${sortDir}`

  if (filters.limit) {
    sql += ' LIMIT ?'
    params.push(filters.limit)
    if (filters.offset) {
      sql += ' OFFSET ?'
      params.push(filters.offset)
    }
  }

  return db.prepare(sql).all(...params)
}

export function getById(id) {
  const db = getDatabase()
  const video = db.prepare(`SELECT v.*, c.name as category_name, s.name as studio_name,
    pv.title as parent_title, pv.thumbnail_path as parent_thumbnail
    FROM videos v
    LEFT JOIN categories c ON v.category_id = c.id
    LEFT JOIN studios s ON v.studio_id = s.id
    LEFT JOIN videos pv ON v.parent_video_id = pv.id
    WHERE v.id = ?`).get(id)

  if (video && video.video_type === 'full') {
    video.scenes = db.prepare(
      'SELECT * FROM videos WHERE parent_video_id = ? ORDER BY scene_number ASC'
    ).all(id)
  }

  return video
}

export function getScenes(parentVideoId) {
  const db = getDatabase()
  return db.prepare('SELECT * FROM videos WHERE parent_video_id = ? ORDER BY scene_number ASC').all(parentVideoId)
}

export function insert(data) {
  const db = getDatabase()
  const stmt = db.prepare(`INSERT INTO videos (${COLS}) VALUES (${VALS})`)
  const result = stmt.run(mapData(data))
  const videoId = data.id || result.lastInsertRowid
  if (Array.isArray(data.performer_ids) && data.performer_ids.length) {
    const pivot = db.prepare(`INSERT OR IGNORE INTO performer_video (performer_id, video_id) VALUES (?, ?)`)
    for (const performerId of data.performer_ids) {
      pivot.run(performerId, videoId)
    }
  }
  return { ...data, id: videoId }
}

export function update(id, data) {
  const db = getDatabase()
  const { performer_ids, slug, ...rest } = data  // exclude slug to avoid UNIQUE conflicts
  const fields = Object.keys(rest).filter(k => k !== 'id').map(k => `${k} = @${k}`).join(', ')
  if (fields) {
    const stmt = db.prepare(`UPDATE videos SET ${fields}, updated_at = datetime('now') WHERE id = @id`)
    stmt.run({ ...rest, id })
  }
  if (Array.isArray(performer_ids)) {
    const db2 = getDatabase()
    db2.prepare('DELETE FROM performer_video WHERE video_id = ?').run(id)
    const pivot = db2.prepare(`INSERT OR IGNORE INTO performer_video (performer_id, video_id) VALUES (?, ?)`)
    for (const performerId of performer_ids) {
      pivot.run(performerId, id)
    }
  }
}

export function checkPaths(paths) {
  const db = getDatabase()
  if (!paths || !paths.length) return []
  const ph = paths.map(() => '?').join(',')
  return db.prepare(`SELECT id, local_video_path FROM videos WHERE local_video_path IN (${ph})`).all(paths)
}

export function checkTitles(titles) {
  const db = getDatabase()
  if (!titles || !titles.length) return []
  const ph = titles.map(() => '?').join(',')
  return db.prepare(`SELECT id, title FROM videos WHERE LOWER(TRIM(title)) IN (${ph})`).all(
    titles.map(t => t.toLowerCase().trim())
  )
}

export function remove(id) {
  const db = getDatabase()
  db.prepare('DELETE FROM videos WHERE id = ?').run(id)
}

export function bulkUpdateLocalPaths(updates) {
  const db = getDatabase()
  const stmt = db.prepare(`UPDATE videos SET
    local_video_path = COALESCE(@local_video_path, local_video_path),
    local_thumbnail_path = COALESCE(@local_thumbnail_path, local_thumbnail_path),
    updated_at = datetime('now')
    WHERE id = @id`)
  const tx = db.transaction((rows) => { for (const r of rows) stmt.run(r) })
  tx(updates)
}

export function clearVideoThumbnailPaths() {
  getDatabase()
    .prepare(`UPDATE videos SET local_thumbnail_path = NULL, updated_at = datetime('now') WHERE video_type IN ('full', 'scene')`)
    .run()
}

export function getByPerformerId(performerId) {
  const db = getDatabase()
  return db.prepare('SELECT v.* FROM videos v JOIN performer_video pv ON v.id = pv.video_id WHERE pv.performer_id = ?').all(performerId)
}

export function getPerformerIds(videoId) {
  return getDatabase()
    .prepare('SELECT performer_id FROM performer_video WHERE video_id = ?')
    .all(videoId)
    .map(r => r.performer_id)
}

const ALLOWED_DISTINCT_COLS = new Set(['location', 'distributor', 'topic', 'clothing', 'cumshot_location', 'cast_scene', 'ethnicity', 'country_of_origin'])

export function getDistinctValues(column) {
  if (!ALLOWED_DISTINCT_COLS.has(column)) return []
  return getDatabase()
    .prepare(`SELECT DISTINCT ${column} FROM videos WHERE ${column} IS NOT NULL AND ${column} != '' ORDER BY ${column} ASC`)
    .all()
    .map(r => r[column])
}

export function getDistinctKeywords() {
  const rows = getDatabase()
    .prepare(`SELECT keywords FROM videos WHERE keywords IS NOT NULL AND keywords != ''`)
    .all()
  const set = new Set()
  for (const r of rows) {
    for (const kw of r.keywords.split(',')) {
      const t = kw.trim()
      if (t) set.add(t)
    }
  }
  return [...set].sort((a, b) => a.localeCompare(b))
}

export function renameFilterValue(column, oldValue, newValue) {
  if (!ALLOWED_DISTINCT_COLS.has(column)) throw new Error('Invalid column')
  const db = getDatabase()
  db.prepare(`UPDATE videos SET ${column} = ?, updated_at = datetime('now') WHERE LOWER(TRIM(${column})) = LOWER(TRIM(?))`)
    .run(newValue.trim(), oldValue)
}

export function deleteFilterValue(column, value) {
  if (!ALLOWED_DISTINCT_COLS.has(column)) throw new Error('Invalid column')
  const db = getDatabase()
  db.prepare(`UPDATE videos SET ${column} = NULL, updated_at = datetime('now') WHERE LOWER(TRIM(${column})) = LOWER(TRIM(?))`)
    .run(value)
}

// Year of Production is derived from published_at ('YYYY-01-01'), not a plain column
export function getDistinctProductionYears() {
  return getDatabase()
    .prepare(`SELECT DISTINCT substr(published_at, 1, 4) AS year FROM videos WHERE published_at IS NOT NULL AND published_at != '' ORDER BY year ASC`)
    .all()
    .map(r => r.year)
}

export function renameProductionYear(oldYear, newYear) {
  if (!/^\d{4}$/.test(String(newYear).trim())) throw new Error('Invalid year')
  const db = getDatabase()
  db.prepare(`UPDATE videos SET published_at = ? || substr(published_at, 5), updated_at = datetime('now') WHERE substr(published_at, 1, 4) = ?`)
    .run(String(newYear).trim(), String(oldYear).trim())
}

export function deleteProductionYear(year) {
  const db = getDatabase()
  db.prepare(`UPDATE videos SET published_at = NULL, updated_at = datetime('now') WHERE substr(published_at, 1, 4) = ?`)
    .run(String(year).trim())
}

export function renameKeyword(oldKw, newKw) {
  const db = getDatabase()
  const rows = db.prepare(`SELECT id, keywords FROM videos WHERE keywords IS NOT NULL AND keywords != ''`).all()
  const stmt = db.prepare(`UPDATE videos SET keywords = ?, updated_at = datetime('now') WHERE id = ?`)
  const tx = db.transaction(() => {
    for (const r of rows) {
      const parts = r.keywords.split(',').map(k => k.trim()).filter(Boolean)
      if (parts.includes(oldKw)) {
        stmt.run(parts.map(k => k === oldKw ? newKw : k).join(', '), r.id)
      }
    }
  })
  tx()
}

export function deleteKeyword(kw) {
  const db = getDatabase()
  const rows = db.prepare(`SELECT id, keywords FROM videos WHERE keywords IS NOT NULL AND keywords != ''`).all()
  const stmt = db.prepare(`UPDATE videos SET keywords = ?, updated_at = datetime('now') WHERE id = ?`)
  const tx = db.transaction(() => {
    for (const r of rows) {
      const parts = r.keywords.split(',').map(k => k.trim()).filter(Boolean).filter(k => k !== kw)
      stmt.run(parts.length ? parts.join(', ') : null, r.id)
    }
  })
  tx()
}

export function bulkInsert(items) {
  const db = getDatabase()
  
  // Pre-process items to handle duplicate slugs by making them unique
  const processedItems = items.map((item, index) => {
    const data = mapData(item)
    // Preserve performer_ids from original item (not in mapData columns)
    data.performer_ids = Array.isArray(item.performer_ids) ? item.performer_ids : []
    // If slug conflicts exist, append a suffix to make it unique
    if (data.slug) {
      const baseSlug = data.slug
      const existingInBatch = items.slice(0, index).filter(i => mapData(i).slug === baseSlug)
      if (existingInBatch.length > 0) {
        data.slug = `${baseSlug}-${data.id || index}`
      }
    }
    return data
  })

  const stmt = db.prepare(`INSERT INTO videos (${COLS}) VALUES (${VALS})
    ON CONFLICT(id) DO UPDATE SET
      category_id = excluded.category_id,
      studio_id = excluded.studio_id,
      uploaded_by = excluded.uploaded_by,
      title = excluded.title,
      slug = CASE WHEN excluded.slug IS NOT NULL AND excluded.slug != '' THEN excluded.slug ELSE videos.slug END,
      description = excluded.description,
      synopsis = excluded.synopsis,
      video_path = COALESCE(excluded.video_path, video_path),
      local_video_path = COALESCE(local_video_path, excluded.local_video_path),
      thumbnail_path = COALESCE(excluded.thumbnail_path, thumbnail_path),
      local_thumbnail_path = COALESCE(local_thumbnail_path, excluded.local_thumbnail_path),
      file_size = excluded.file_size,
      duration = excluded.duration,
      mime_type = excluded.mime_type,
      views_count = excluded.views_count,
      average_rating = excluded.average_rating,
      ratings_count = excluded.ratings_count,
      is_published = excluded.is_published,
      published_at = excluded.published_at,
      video_type = excluded.video_type,
      parent_video_id = excluded.parent_video_id,
      scene_number = excluded.scene_number,
      topic = excluded.topic,
      location = excluded.location,
      distributor = excluded.distributor,
      cast_scene = excluded.cast_scene,
      is_interracial = excluded.is_interracial,
      is_lesbian = excluded.is_lesbian,
      gender = excluded.gender,
      ethnicity = COALESCE(excluded.ethnicity, ethnicity),
      clothing = COALESCE(clothing, excluded.clothing),
      cumshot_location = COALESCE(cumshot_location, excluded.cumshot_location),
      keywords = COALESCE(keywords, excluded.keywords),
      updated_at = excluded.updated_at`)
  const pivotStmt = db.prepare(
    `INSERT OR IGNORE INTO performer_video (performer_id, video_id) VALUES (?, ?)`
  )
  const transaction = db.transaction((rows) => {
    for (const data of rows) {
      try {
        stmt.run(data)
      } catch (err) {
        if (err.message && err.message.includes('UNIQUE constraint failed: videos.slug')) {
          // Slug already exists with a different local ID — remap local ID to server ID
          const existing = db.prepare('SELECT id FROM videos WHERE slug = ?').get(data.slug)
          if (existing && existing.id !== data.id) {
            db.prepare('UPDATE videos SET id = ? WHERE id = ?').run(data.id, existing.id)
            // Now insert/update with the corrected ID
            try { stmt.run(data) } catch {}
          }
        } else {
          console.warn('Failed to insert video:', err.message)
        }
      }
      const videoId = data.id
      if (videoId && Array.isArray(data.performer_ids) && data.performer_ids.length) {
        for (const performerId of data.performer_ids) {
          pivotStmt.run(performerId, videoId)
        }
      }
    }
  })
  db.pragma('foreign_keys = OFF')
  try {
    transaction(processedItems)
  } finally {
    db.pragma('foreign_keys = ON')
  }
}

export function count(filters = {}) {
  const db = getDatabase()
  let sql = `SELECT COUNT(*) as total FROM videos v
    LEFT JOIN studios s ON v.studio_id = s.id
    WHERE 1=1`
  const params = []
  if (filters.category_id) {
    sql += ' AND v.category_id = ?'
    params.push(filters.category_id)
  }
  if (filters.search) {
    const q = `%${filters.search}%`
    sql += ` AND (
      v.title LIKE ?
      OR s.name LIKE ?
      OR v.keywords LIKE ?
      OR v.cast_scene LIKE ?
      OR EXISTS (
        SELECT 1 FROM performer_video pv2
        JOIN performers p2 ON p2.id = pv2.performer_id
        WHERE pv2.video_id = v.id AND p2.name LIKE ?
      )
    )`
    params.push(q, q, q, q, q)
  }
  if (filters.letter) {
    sql += ' AND v.title LIKE ?'
    params.push(`${filters.letter}%`)
  }
  if (filters.video_type) {
    sql += ' AND v.video_type = ?'
    params.push(filters.video_type)
  }
  if (filters.media_type) {
    sql += ' AND v.video_type = ?'
    params.push(filters.media_type)
  }
  if (filters.studio_id) {
    sql += ' AND v.studio_id = ?'
    params.push(filters.studio_id)
  }
  if (filters.studio) {
    sql += multiLike('s.name', filters.studio, params)
  }
  if (filters.year) {
    const years = String(filters.year).split(',').map(y => y.trim()).filter(Boolean)
    if (years.length === 1) {
      sql += " AND strftime('%Y', v.published_at) = ?"
      params.push(years[0])
    } else if (years.length > 1) {
      const ph = years.map(() => '?').join(', ')
      sql += ` AND strftime('%Y', v.published_at) IN (${ph})`
      params.push(...years)
    }
  }
  if (filters.topic) {
    sql += multiLike('v.topic', filters.topic, params)
  }
  if (filters.ethnicity) {
    sql += multiLike('v.ethnicity', filters.ethnicity, params)
  }
  if (filters.distributor) {
    sql += multiLike('v.distributor', filters.distributor, params)
  }
  if (filters.clothing) {
    sql += multiLike('v.clothing', filters.clothing, params)
  }
  if (filters.location) {
    sql += multiLike('v.location', filters.location, params)
  }
  if (filters.country_of_origin) {
    sql += multiLike('v.country_of_origin', filters.country_of_origin, params)
  }
  if (filters.interracial) {
    sql += ' AND v.is_interracial = 1'
  }
  if (filters.lesbian) {
    sql += ' AND v.is_lesbian = 1'
  }
  if (filters.cast_scene) {
    sql += multiExact('v.cast_scene', filters.cast_scene, params)
  }
  if (filters.cumshot_location) {
    sql += multiLike('v.cumshot_location', filters.cumshot_location, params)
  }
  if (filters.keywords) {
    const kws = String(filters.keywords).split(',').map(k => k.trim()).filter(Boolean)
    if (kws.length) {
      const conds = kws.map(() => 'v.keywords LIKE ?').join(' OR ')
      sql += ` AND (${conds})`
      for (const kw of kws) params.push(`%${kw}%`)
    }
  }
  if (filters.date_added) {
    sql += " AND DATE(v.created_at, 'localtime') = ?"
    params.push(filters.date_added)
  }
  if (filters.gender) {
    const g = filters.gender.toLowerCase()
    if (g === 'customizable') {
      if (filters.gender_custom) {
        sql += ' AND v.gender LIKE ?'
        params.push(`customizable%${filters.gender_custom}%`)
      } else {
        sql += " AND v.gender LIKE 'customizable%'"
      }
    } else {
      sql += ' AND v.gender = ?'
      params.push(g)
    }
  }
  if (filters.ethnicity) {
    const eths = String(filters.ethnicity).split(',').map(e => e.trim()).filter(Boolean)
    if (eths.length) {
      const conds = eths.map(() => 'LOWER(pax.ethnicity) = ?').join(' OR ')
      sql += ` AND v.id IN (
        SELECT pvx.video_id FROM performer_video pvx
        JOIN performer_attributes pax ON pvx.performer_id = pax.performer_id
        WHERE (${conds}))`
      for (const e of eths) params.push(e.toLowerCase())
    }
  }
  return db.prepare(sql).get(...params).total
}
