import { getDatabase } from '../index.js'

const HAIR_COLOR_MAP = { 'blond': 'Blonde' }

function normalizeHairColor(val) {
  if (!val) return val
  return HAIR_COLOR_MAP[val.toLowerCase().trim()] ?? val
}

export function getAll(filters = {}) {
  const db = getDatabase()
  let sql = `SELECT p.*, p.year_active,
    pa.breast_size, pa.hair_color, pa.hair_length, pa.eye_color,
    pa.ethnicity, pa.body_type, pa.height_cm,
    pa.tattoos, pa.piercings,
    pa.tattoos_desc, pa.piercings_desc,
    (SELECT COUNT(*) FROM performer_video pv WHERE pv.performer_id = p.id) as videos_count,
    (SELECT COUNT(*) FROM performer_video pv JOIN videos v ON v.id = pv.video_id WHERE pv.performer_id = p.id AND v.video_type = 'scene') as scenes_count,
    (SELECT COUNT(*) FROM performer_video pv JOIN videos v ON v.id = pv.video_id WHERE pv.performer_id = p.id AND v.video_type = 'full') as movies_count,
    (SELECT COUNT(*) FROM performer_video pv JOIN videos v ON v.id = pv.video_id WHERE pv.performer_id = p.id AND v.video_type = 'picture') as pictures_count
    FROM performers p
    LEFT JOIN performer_attributes pa ON p.id = pa.performer_id
    WHERE 1=1`
  const params = []

  if (filters.is_active !== undefined) {
    sql += ' AND p.is_active = ?'
    params.push(filters.is_active ? 1 : 0)
  }
  if (filters.search) {
    sql += ' AND p.name LIKE ?'
    params.push(`%${filters.search}%`)
  }
  if (filters.letter) {
    sql += ' AND p.name LIKE ?'
    params.push(`${filters.letter}%`)
  }
  if (filters.has_tattoos) {
    sql += ' AND pa.tattoos_desc IS NOT NULL'
  }
  if (filters.tattoo_search) {
    sql += ' AND pa.tattoos_desc LIKE ?'
    params.push(`%${filters.tattoo_search}%`)
  }
  if (filters.has_piercings) {
    sql += ' AND pa.piercings_desc IS NOT NULL'
  }
  if (filters.piercing_search) {
    sql += ' AND pa.piercings_desc LIKE ?'
    params.push(`%${filters.piercing_search}%`)
  }
  if (filters.ethnicity) {
    const eths = String(filters.ethnicity).split(',').map(e => e.trim()).filter(Boolean)
    if (eths.length) {
      const conds = eths.map(() => 'LOWER(TRIM(pa.ethnicity)) = LOWER(?)').join(' OR ')
      sql += ` AND (${conds})`
      params.push(...eths)
    }
  }
  if (filters.hair_color) {
    const colors = String(filters.hair_color).split(',').map(c => c.trim()).filter(Boolean)
    if (colors.length) {
      const conds = colors.map(() => 'LOWER(TRIM(pa.hair_color)) = LOWER(?)').join(' OR ')
      sql += ` AND (${conds})`
      params.push(...colors)
    }
  }
  if (filters.tattoo) {
    const locs = String(filters.tattoo).split(',').map(t => t.trim()).filter(Boolean)
    if (locs.length) {
      const conds = locs.map(() => 'pa.tattoos_desc LIKE ?').join(' OR ')
      sql += ` AND (${conds})`
      for (const loc of locs) params.push(`%${loc}%`)
    }
  }
  if (filters.piercing) {
    const locs = String(filters.piercing).split(',').map(p => p.trim()).filter(Boolean)
    if (locs.length) {
      const conds = locs.map(() => 'pa.piercings_desc LIKE ?').join(' OR ')
      sql += ` AND (${conds})`
      for (const loc of locs) params.push(`%${loc}%`)
    }
  }
  if (filters.birthday) {
    // Match by month and day only — finds all performers born on this date regardless of year
    sql += " AND strftime('%m-%d', p.birthdate) = strftime('%m-%d', ?)"
    params.push(filters.birthday)
  }
  if (filters.active_years && filters.active_years.length) {
    // Match performers active in ANY of the selected years
    const yearConds = filters.active_years.map(() => `(
      (p.career_start IS NOT NULL AND p.career_start <= ? AND (p.career_end IS NULL OR p.career_end >= ?)) OR
      (p.career_start IS NULL AND p.year_active IS NOT NULL AND
        CAST(SUBSTR(p.year_active, 1, 4) AS INTEGER) <= ? AND (
          p.year_active LIKE '%-Present' OR p.year_active LIKE '%-present' OR
          (INSTR(p.year_active, '-') > 0 AND CAST(SUBSTR(p.year_active, INSTR(p.year_active, '-') + 1) AS INTEGER) >= ?) OR
          INSTR(p.year_active, '-') = 0
        )
      )
    )`).join(' OR ')
    sql += ` AND (${yearConds})`
    for (const yr of filters.active_years) {
      const y = Number(yr)
      params.push(y, y, y, y)
    }
  }
  if (filters.breast_sizes && filters.breast_sizes.length) {
    const DESCRIPTIVE_MAP = {
      'small':       ['Small','28A','28B','28C','28D','30A','30B','30C','32A','32B','32C','32D','34A','34B','34C','36A','36B'],
      'medium':      ['Medium','30D','30DD','32DD','34D','36C','36D','38A','38B','38C'],
      'large':       ['Large','32DDD','32G','34DD','34DDD','34G','36DD','36DDD','38D','38DD','40A','40B','40C','40D'],
      'extra large': ['Extra Large','34H','36G','36H','38DDD','38G','38H','40DD','40DDD','42C','42D','42DD'],
      'x-large':     ['Extra Large','34H','36G','36H','38DDD','38G','38H','40DD','40DDD','42C','42D','42DD'],
      'x-small':     ['Small','28A','28B','28C','30A','30B','32A'],
    }
    const expanded = []
    for (const s of filters.breast_sizes) {
      const key = s.toLowerCase().trim()
      if (DESCRIPTIVE_MAP[key]) {
        expanded.push(...DESCRIPTIVE_MAP[key])
      } else {
        expanded.push(s)
      }
    }
    const conds = expanded.map(() => 'pa.breast_size LIKE ?').join(' OR ')
    sql += ` AND (${conds})`
    params.push(...expanded.map(s => `%${s}%`))
  }
  if (filters.gender) {
    const genders = filters.gender.split(',').map(g => g.trim().toLowerCase()).filter(Boolean)
    if (genders.length === 1) {
      sql += ' AND LOWER(p.gender) = ?'
      params.push(genders[0])
    } else if (genders.length > 1) {
      sql += ` AND LOWER(p.gender) IN (${genders.map(() => '?').join(', ')})`
      params.push(...genders)
    }
  }

  sql += ' GROUP BY p.id'

  const PERF_SORT_COLS = {
    name: 'p.name',
    scenes_count: 'scenes_count',
    movies_count: 'movies_count',
    pictures_count: 'pictures_count',
    created_at: 'p.created_at',
  }
  const sortCol = PERF_SORT_COLS[filters.sort_by] || 'p.name'
  const sortDir = filters.sort_dir === 'desc' ? 'DESC' : 'ASC'
  sql += ` ORDER BY ${sortCol} ${sortDir}`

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
  const performer = db.prepare(`SELECT p.*, p.year_active,
    pa.breast_size, pa.hair_color, pa.hair_length, pa.eye_color,
    pa.ethnicity, pa.body_type, pa.height_cm,
    pa.tattoos, pa.piercings,
    pa.tattoos_desc, pa.piercings_desc,
    (SELECT COUNT(*) FROM performer_video pv WHERE pv.performer_id = p.id) as videos_count
    FROM performers p
    LEFT JOIN performer_attributes pa ON p.id = pa.performer_id
    WHERE p.id = ?`).get(id)
  if (performer) {
    performer.awards = db.prepare('SELECT * FROM awards WHERE performer_id = ? ORDER BY year DESC').all(id)
  }
  return performer
}

export function getByVideoId(videoId) {
  const db = getDatabase()
  return db.prepare(`
    SELECT p.*, pa.breast_size, pa.hair_color, pa.ethnicity, pa.body_type,
      (SELECT COUNT(*) FROM performer_video pv2 JOIN videos v ON v.id = pv2.video_id WHERE pv2.performer_id = p.id AND v.video_type = 'scene') as scenes_count,
      (SELECT COUNT(*) FROM performer_video pv2 JOIN videos v ON v.id = pv2.video_id WHERE pv2.performer_id = p.id AND v.video_type = 'full') as movies_count,
      (SELECT COUNT(*) FROM performer_video pv2 JOIN videos v ON v.id = pv2.video_id WHERE pv2.performer_id = p.id AND v.video_type = 'picture') as pictures_count
    FROM performers p
    JOIN performer_video pv ON p.id = pv.performer_id
    LEFT JOIN performer_attributes pa ON p.id = pa.performer_id
    WHERE pv.video_id = ?
    ORDER BY p.name
  `).all(videoId)
}

export function insert(data) {
  const db = getDatabase()
  const transaction = db.transaction((d) => {
    const stmt = db.prepare(`INSERT OR IGNORE INTO performers
      (id, name, slug, bio, birthdate, profile_image_path, is_active, year_active, iafd_url,
       alias, real_name, true_name, career_start, career_end, created_at, updated_at)
      VALUES (@id, @name, @slug, @bio, @birthdate, @profile_image_path, @is_active, @year_active, @iafd_url,
       @alias, @real_name, @true_name, @career_start, @career_end, @created_at, @updated_at)`)
    const result = stmt.run({
      id: d.id || null,
      name: d.name,
      slug: d.slug || null,
      bio: d.bio || null,
      birthdate: d.birthdate || null,
      profile_image_path: d.profile_image_path || null,
      is_active: d.is_active !== undefined ? (d.is_active ? 1 : 0) : 1,
      year_active: d.year_active || null,
      iafd_url: d.iafd_url || null,
      alias: d.alias || null,
      real_name: d.real_name || null,
      true_name: d.true_name || null,
      career_start: d.career_start || null,
      career_end: d.career_end || null,
      created_at: d.created_at || new Date().toISOString(),
      updated_at: d.updated_at || new Date().toISOString()
    })
    // If INSERT OR IGNORE skipped due to slug/id conflict, find the existing row
    let performerId = result.lastInsertRowid || null
    if (!performerId && d.slug) {
      const existing = db.prepare('SELECT id FROM performers WHERE slug = ?').get(d.slug)
      if (existing) {
        // Remap local ID to server ID if they differ
        if (d.id && existing.id !== d.id) {
          db.prepare('UPDATE performers SET id = ? WHERE id = ?').run(d.id, existing.id)
          db.prepare('UPDATE performer_video SET performer_id = ? WHERE performer_id = ?').run(d.id, existing.id)
          db.prepare('UPDATE favorite_performers SET performer_id = ? WHERE performer_id = ?').run(d.id, existing.id)
        }
        performerId = d.id || existing.id
      }
    }
    if (!performerId) performerId = d.id

    if (d.attributes) {
      const tattoos = d.attributes.tattoos
      const piercings = d.attributes.piercings

      db.prepare(`INSERT OR REPLACE INTO performer_attributes
        (performer_id, breast_size, hair_color, hair_length, eye_color, ethnicity, body_type, height_cm, tattoos_desc, piercings_desc)
        VALUES (@performer_id, @breast_size, @hair_color, @hair_length, @eye_color, @ethnicity, @body_type, @height_cm, @tattoos_desc, @piercings_desc)`)
        .run({
          performer_id: performerId,
          breast_size: d.attributes.breast_size || null,
          hair_color: normalizeHairColor(d.attributes.hair_color) || null,
          hair_length: d.attributes.hair_length || null,
          eye_color: d.attributes.eye_color || null,
          ethnicity: d.attributes.ethnicity || null,
          body_type: d.attributes.body_type || null,
          height_cm: d.attributes.height_cm || null,
          // Store as text description; booleans (true/1) become null (no description)
          tattoos_desc: typeof tattoos === 'string' && tattoos.trim() ? tattoos.trim() : null,
          piercings_desc: typeof piercings === 'string' && piercings.trim() ? piercings.trim() : null
        })
    }

    return { ...d, id: performerId }
  })
  return transaction(data)
}

export function update(id, data) {
  const db = getDatabase()
  const { attributes, awards, slug, ...rest } = data  // exclude non-column and UNIQUE-constrained fields
  const fields = Object.keys(rest).filter(k => k !== 'id').map(k => `${k} = @${k}`).join(', ')
  if (fields) {
    const params = { ...rest, id }
    if (typeof params.is_active === 'boolean') params.is_active = params.is_active ? 1 : 0
    db.prepare(`UPDATE performers SET ${fields}, updated_at = datetime('now') WHERE id = @id`).run(params)
  }
  if (data.attributes) {
    const tattoos = data.attributes.tattoos
    const piercings = data.attributes.piercings
    db.prepare(`INSERT OR REPLACE INTO performer_attributes
      (performer_id, breast_size, hair_color, hair_length, eye_color, ethnicity, body_type, height_cm, tattoos_desc, piercings_desc)
      VALUES (@performer_id, @breast_size, @hair_color, @hair_length, @eye_color, @ethnicity, @body_type, @height_cm, @tattoos_desc, @piercings_desc)`)
      .run({
        performer_id: id,
        breast_size: data.attributes.breast_size || null,
        hair_color: normalizeHairColor(data.attributes.hair_color) || null,
        hair_length: data.attributes.hair_length || null,
        eye_color: data.attributes.eye_color || null,
        ethnicity: data.attributes.ethnicity || null,
        body_type: data.attributes.body_type || null,
        height_cm: data.attributes.height_cm || null,
        tattoos_desc: typeof tattoos === 'string' && tattoos.trim() ? tattoos.trim() : null,
        piercings_desc: typeof piercings === 'string' && piercings.trim() ? piercings.trim() : null
      })
  }
}

const ALLOWED_ATTR_COLS = new Set(['hair_color', 'hair_length', 'eye_color', 'ethnicity', 'body_type', 'breast_size'])

export function getDistinctAttributeValues(column) {
  if (!ALLOWED_ATTR_COLS.has(column)) return []
  return getDatabase()
    .prepare(`SELECT DISTINCT ${column} FROM performer_attributes WHERE ${column} IS NOT NULL AND ${column} != '' ORDER BY ${column} ASC`)
    .all()
    .map(r => r[column])
}

export function renameAttributeValue(column, oldValue, newValue) {
  if (!ALLOWED_ATTR_COLS.has(column)) throw new Error('Invalid column')
  getDatabase()
    .prepare(`UPDATE performer_attributes SET ${column} = ?, updated_at = datetime('now') WHERE LOWER(TRIM(${column})) = LOWER(TRIM(?))`)
    .run(newValue.trim(), oldValue)
}

export function deleteAttributeValue(column, value) {
  if (!ALLOWED_ATTR_COLS.has(column)) throw new Error('Invalid column')
  getDatabase()
    .prepare(`UPDATE performer_attributes SET ${column} = NULL, updated_at = datetime('now') WHERE LOWER(TRIM(${column})) = LOWER(TRIM(?))`)
    .run(value)
}

// Fields that live directly on the performers table (not performer_attributes)
const ALLOWED_PERFORMER_FIELD_COLS = new Set(['birthdate', 'career_start', 'career_end', 'year_active'])
const NUMERIC_PERFORMER_FIELD_COLS = new Set(['career_start', 'career_end'])

export function getDistinctFieldValues(column) {
  if (!ALLOWED_PERFORMER_FIELD_COLS.has(column)) return []
  const emptyCheck = NUMERIC_PERFORMER_FIELD_COLS.has(column) ? '' : `AND ${column} != ''`
  return getDatabase()
    .prepare(`SELECT DISTINCT ${column} FROM performers WHERE ${column} IS NOT NULL ${emptyCheck} ORDER BY ${column} ASC`)
    .all()
    .map(r => String(r[column]))
}

export function renameFieldValue(column, oldValue, newValue) {
  if (!ALLOWED_PERFORMER_FIELD_COLS.has(column)) throw new Error('Invalid column')
  const db = getDatabase()
  if (NUMERIC_PERFORMER_FIELD_COLS.has(column)) {
    if (!/^\d{4}$/.test(String(newValue).trim())) throw new Error('Invalid year')
    db.prepare(`UPDATE performers SET ${column} = ?, updated_at = datetime('now') WHERE ${column} = ?`)
      .run(Number(newValue), Number(oldValue))
  } else {
    db.prepare(`UPDATE performers SET ${column} = ?, updated_at = datetime('now') WHERE LOWER(TRIM(${column})) = LOWER(TRIM(?))`)
      .run(newValue.trim(), oldValue)
  }
}

export function deleteFieldValue(column, value) {
  if (!ALLOWED_PERFORMER_FIELD_COLS.has(column)) throw new Error('Invalid column')
  const db = getDatabase()
  if (NUMERIC_PERFORMER_FIELD_COLS.has(column)) {
    db.prepare(`UPDATE performers SET ${column} = NULL, updated_at = datetime('now') WHERE ${column} = ?`).run(Number(value))
  } else {
    db.prepare(`UPDATE performers SET ${column} = NULL, updated_at = datetime('now') WHERE LOWER(TRIM(${column})) = LOWER(TRIM(?))`).run(value)
  }
}

const ALLOWED_CSV_ATTR_COLS = new Set(['tattoos_desc', 'piercings_desc'])

export function getDistinctCsvAttributeValues(column) {
  if (!ALLOWED_CSV_ATTR_COLS.has(column)) return []
  const rows = getDatabase()
    .prepare(`SELECT ${column} FROM performer_attributes WHERE ${column} IS NOT NULL AND ${column} != ''`)
    .all()
  const set = new Set()
  for (const r of rows) {
    for (const v of r[column].split(',').map(s => s.trim()).filter(Boolean)) set.add(v)
  }
  return [...set].sort()
}

export function renameCsvAttributeValue(column, oldValue, newValue) {
  if (!ALLOWED_CSV_ATTR_COLS.has(column)) throw new Error('Invalid column')
  const db = getDatabase()
  const rows = db.prepare(`SELECT id, ${column} FROM performer_attributes WHERE ${column} IS NOT NULL AND ${column} != ''`).all()
  const stmt = db.prepare(`UPDATE performer_attributes SET ${column} = ?, updated_at = datetime('now') WHERE id = ?`)
  db.transaction(() => {
    for (const r of rows) {
      const parts = r[column].split(',').map(s => s.trim()).filter(Boolean)
      if (parts.includes(oldValue)) stmt.run(parts.map(p => p === oldValue ? newValue : p).join(', '), r.id)
    }
  })()
}

export function deleteCsvAttributeValue(column, value) {
  if (!ALLOWED_CSV_ATTR_COLS.has(column)) throw new Error('Invalid column')
  const db = getDatabase()
  const rows = db.prepare(`SELECT id, ${column} FROM performer_attributes WHERE ${column} IS NOT NULL AND ${column} != ''`).all()
  const stmt = db.prepare(`UPDATE performer_attributes SET ${column} = ?, updated_at = datetime('now') WHERE id = ?`)
  db.transaction(() => {
    for (const r of rows) {
      const parts = r[column].split(',').map(s => s.trim()).filter(Boolean).filter(p => p !== value)
      stmt.run(parts.length ? parts.join(', ') : null, r.id)
    }
  })()
}

export function bulkUpdateProfileImagePaths(updates) {
  const db = getDatabase()
  const stmt = db.prepare(`UPDATE performers SET profile_image_path = @profile_image_path, updated_at = datetime('now') WHERE id = @id`)
  const tx = db.transaction((rows) => { for (const r of rows) stmt.run(r) })
  tx(updates)
}

export function remove(id) {
  const db = getDatabase()
  db.prepare('DELETE FROM performers WHERE id = ?').run(id)
}

export function setVideoPerformers(videoId, performerIds) {
  const db = getDatabase()
  const transaction = db.transaction(() => {
    db.prepare('DELETE FROM performer_video WHERE video_id = ?').run(videoId)
    const stmt = db.prepare('INSERT OR IGNORE INTO performer_video (performer_id, video_id) VALUES (?, ?)')
    for (const performerId of performerIds) {
      stmt.run(performerId, videoId)
    }
  })
  transaction()
}

export function bulkInsert(items) {
  const db = getDatabase()
  const transaction = db.transaction((rows) => {
    for (const data of rows) {
      insert(data)
    }
  })
  db.pragma('foreign_keys = OFF')
  try {
    transaction(items)
  } finally {
    db.pragma('foreign_keys = ON')
  }
}

export function count(filters = {}) {
  const db = getDatabase()
  let sql = `SELECT COUNT(DISTINCT p.id) as total FROM performers p
    LEFT JOIN performer_attributes pa ON p.id = pa.performer_id
    WHERE 1=1`
  const params = []

  if (filters.letter) {
    sql += ' AND p.name LIKE ?'
    params.push(`${filters.letter}%`)
  }
  if (filters.search) {
    sql += ' AND p.name LIKE ?'
    params.push(`%${filters.search}%`)
  }
  if (filters.is_active !== undefined) {
    sql += ' AND p.is_active = ?'
    params.push(filters.is_active ? 1 : 0)
  }
  if (filters.has_tattoos) {
    sql += ' AND pa.tattoos_desc IS NOT NULL'
  }
  if (filters.tattoo_search) {
    sql += ' AND pa.tattoos_desc LIKE ?'
    params.push(`%${filters.tattoo_search}%`)
  }
  if (filters.has_piercings) {
    sql += ' AND pa.piercings_desc IS NOT NULL'
  }
  if (filters.piercing_search) {
    sql += ' AND pa.piercings_desc LIKE ?'
    params.push(`%${filters.piercing_search}%`)
  }
  if (filters.ethnicity) {
    const eths = String(filters.ethnicity).split(',').map(e => e.trim()).filter(Boolean)
    if (eths.length) {
      const conds = eths.map(() => 'LOWER(TRIM(pa.ethnicity)) = LOWER(?)').join(' OR ')
      sql += ` AND (${conds})`
      params.push(...eths)
    }
  }
  if (filters.hair_color) {
    const colors = String(filters.hair_color).split(',').map(c => c.trim()).filter(Boolean)
    if (colors.length) {
      const conds = colors.map(() => 'LOWER(TRIM(pa.hair_color)) = LOWER(?)').join(' OR ')
      sql += ` AND (${conds})`
      params.push(...colors)
    }
  }
  if (filters.tattoo) {
    const locs = String(filters.tattoo).split(',').map(t => t.trim()).filter(Boolean)
    if (locs.length) {
      const conds = locs.map(() => 'pa.tattoos_desc LIKE ?').join(' OR ')
      sql += ` AND (${conds})`
      for (const loc of locs) params.push(`%${loc}%`)
    }
  }
  if (filters.piercing) {
    const locs = String(filters.piercing).split(',').map(p => p.trim()).filter(Boolean)
    if (locs.length) {
      const conds = locs.map(() => 'pa.piercings_desc LIKE ?').join(' OR ')
      sql += ` AND (${conds})`
      for (const loc of locs) params.push(`%${loc}%`)
    }
  }
  if (filters.birthday) {
    // Match by month and day only — finds all performers born on this date regardless of year
    sql += " AND strftime('%m-%d', p.birthdate) = strftime('%m-%d', ?)"
    params.push(filters.birthday)
  }
  if (filters.active_years && filters.active_years.length) {
    // Match performers active in ANY of the selected years
    const yearConds = filters.active_years.map(() => `(
      (p.career_start IS NOT NULL AND p.career_start <= ? AND (p.career_end IS NULL OR p.career_end >= ?)) OR
      (p.career_start IS NULL AND p.year_active IS NOT NULL AND
        CAST(SUBSTR(p.year_active, 1, 4) AS INTEGER) <= ? AND (
          p.year_active LIKE '%-Present' OR p.year_active LIKE '%-present' OR
          (INSTR(p.year_active, '-') > 0 AND CAST(SUBSTR(p.year_active, INSTR(p.year_active, '-') + 1) AS INTEGER) >= ?) OR
          INSTR(p.year_active, '-') = 0
        )
      )
    )`).join(' OR ')
    sql += ` AND (${yearConds})`
    for (const yr of filters.active_years) {
      const y = Number(yr)
      params.push(y, y, y, y)
    }
  }
  if (filters.breast_sizes && filters.breast_sizes.length) {
    const DESCRIPTIVE_MAP = {
      'small':       ['Small','28A','28B','28C','28D','30A','30B','30C','32A','32B','32C','32D','34A','34B','34C','36A','36B'],
      'medium':      ['Medium','30D','30DD','32DD','34D','36C','36D','38A','38B','38C'],
      'large':       ['Large','32DDD','32G','34DD','34DDD','34G','36DD','36DDD','38D','38DD','40A','40B','40C','40D'],
      'extra large': ['Extra Large','34H','36G','36H','38DDD','38G','38H','40DD','40DDD','42C','42D','42DD'],
      'x-large':     ['Extra Large','34H','36G','36H','38DDD','38G','38H','40DD','40DDD','42C','42D','42DD'],
      'x-small':     ['Small','28A','28B','28C','30A','30B','32A'],
    }
    const expanded = []
    for (const s of filters.breast_sizes) {
      const key = s.toLowerCase().trim()
      if (DESCRIPTIVE_MAP[key]) {
        expanded.push(...DESCRIPTIVE_MAP[key])
      } else {
        expanded.push(s)
      }
    }
    const conds = expanded.map(() => 'pa.breast_size LIKE ?').join(' OR ')
    sql += ` AND (${conds})`
    params.push(...expanded.map(s => `%${s}%`))
  }
  if (filters.gender) {
    const genders = filters.gender.split(',').map(g => g.trim().toLowerCase()).filter(Boolean)
    if (genders.length === 1) {
      sql += ' AND LOWER(p.gender) = ?'
      params.push(genders[0])
    } else if (genders.length > 1) {
      sql += ` AND LOWER(p.gender) IN (${genders.map(() => '?').join(', ')})`
      params.push(...genders)
    }
  }

  return db.prepare(sql).get(...params).total
}
