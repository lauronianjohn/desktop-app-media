import Database from 'better-sqlite3'

/**
 * Creates a fresh in-memory SQLite database with the full schema.
 * Used by test files to get an isolated DB without Electron or the filesystem.
 */
export function createTestDb() {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = ON')

  // Base schema (mirrors runMigrations in index.js)
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      firstname TEXT,
      middlename TEXT,
      lastname TEXT,
      email TEXT UNIQUE,
      gender TEXT,
      birthday TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT UNIQUE,
      description TEXT,
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS studios (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT UNIQUE,
      description TEXT,
      logo_path TEXT,
      website_url TEXT,
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS performers (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT UNIQUE,
      bio TEXT,
      birthdate TEXT,
      profile_image_path TEXT,
      is_active INTEGER DEFAULT 1,
      year_active TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS performer_attributes (
      id INTEGER PRIMARY KEY,
      performer_id INTEGER UNIQUE REFERENCES performers(id) ON DELETE CASCADE,
      breast_size TEXT,
      hair_color TEXT,
      hair_length TEXT,
      eye_color TEXT,
      ethnicity TEXT,
      body_type TEXT,
      height_cm INTEGER,
      tattoos INTEGER DEFAULT 0,
      piercings INTEGER DEFAULT 0,
      tattoos_desc TEXT,
      piercings_desc TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS awards (
      id INTEGER PRIMARY KEY,
      performer_id INTEGER REFERENCES performers(id) ON DELETE CASCADE,
      title TEXT,
      category TEXT,
      year INTEGER,
      organization TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS videos (
      id INTEGER PRIMARY KEY,
      category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
      studio_id INTEGER REFERENCES studios(id) ON DELETE SET NULL,
      uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      slug TEXT UNIQUE,
      description TEXT,
      video_path TEXT,
      thumbnail_path TEXT,
      file_size INTEGER,
      duration INTEGER,
      mime_type TEXT,
      views_count INTEGER DEFAULT 0,
      average_rating REAL DEFAULT 0,
      ratings_count INTEGER DEFAULT 0,
      is_published INTEGER DEFAULT 0,
      published_at TEXT,
      video_type TEXT DEFAULT 'full',
      parent_video_id INTEGER,
      scene_number INTEGER,
      topic TEXT,
      location TEXT,
      distributor TEXT,
      cast_scene TEXT,
      clothing TEXT,
      cumshot_location TEXT,
      keywords TEXT,
      is_interracial INTEGER DEFAULT 0,
      is_lesbian INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS performer_video (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      performer_id INTEGER REFERENCES performers(id) ON DELETE CASCADE,
      video_id INTEGER REFERENCES videos(id) ON DELETE CASCADE,
      role TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(performer_id, video_id)
    );

    CREATE TABLE IF NOT EXISTS video_files (
      id INTEGER PRIMARY KEY,
      video_id INTEGER REFERENCES videos(id) ON DELETE CASCADE,
      path TEXT,
      quality TEXT,
      is_primary INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS favorite_videos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      video_id INTEGER REFERENCES videos(id) ON DELETE CASCADE,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(user_id, video_id)
    );

    CREATE TABLE IF NOT EXISTS favorite_performers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      performer_id INTEGER REFERENCES performers(id) ON DELETE CASCADE,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(user_id, performer_id)
    );

    CREATE TABLE IF NOT EXISTS ratings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      video_id INTEGER REFERENCES videos(id) ON DELETE CASCADE,
      rating INTEGER CHECK(rating >= 1 AND rating <= 5),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(user_id, video_id)
    );

    CREATE TABLE IF NOT EXISTS watch_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      video_id INTEGER REFERENCES videos(id) ON DELETE CASCADE,
      watch_time_seconds INTEGER DEFAULT 0,
      completed INTEGER DEFAULT 0,
      last_watched_at TEXT DEFAULT (datetime('now')),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(user_id, video_id)
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );

    CREATE TABLE IF NOT EXISTS sync_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL,
      entity_id INTEGER,
      action TEXT NOT NULL,
      payload TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      synced INTEGER DEFAULT 0
    );
  `)

  return db
}

// ─── Seed helpers ─────────────────────────────────────────────────────────────

export function seedUser(db, overrides = {}) {
  const id = overrides.id || 1
  db.prepare(
    `INSERT OR REPLACE INTO users (id, firstname, email) VALUES (?, ?, ?)`
  ).run(id, overrides.firstname || 'Test User', overrides.email || `user${id}@test.com`)
  return id
}

export function seedPerformer(db, overrides = {}) {
  const slug = overrides.slug || `performer-${Date.now()}-${Math.random().toString(36).slice(2)}`
  const result = db.prepare(
    `INSERT INTO performers (name, slug, is_active) VALUES (?, ?, ?)`
  ).run(
    overrides.name || 'Test Performer',
    slug,
    overrides.is_active !== undefined ? (overrides.is_active ? 1 : 0) : 1
  )
  return result.lastInsertRowid
}

export function seedVideo(db, overrides = {}) {
  const slug = overrides.slug || `video-${Date.now()}-${Math.random().toString(36).slice(2)}`
  const result = db.prepare(
    `INSERT INTO videos (title, slug, is_published, video_type, parent_video_id, scene_number)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    overrides.title || 'Test Video',
    slug,
    overrides.is_published !== undefined ? (overrides.is_published ? 1 : 0) : 1,
    overrides.video_type || 'full',
    overrides.parent_video_id || null,
    overrides.scene_number || null
  )
  return result.lastInsertRowid
}

export function clearTables(db, ...tables) {
  for (const table of tables) {
    db.prepare(`DELETE FROM ${table}`).run()
  }
}
