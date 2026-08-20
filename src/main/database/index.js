import Database from 'better-sqlite3'
import { app } from 'electron'
import path from 'path'

let db = null

export function getDatabase() {
  if (db) return db

  const dbPath = path.join(app.getPath('userData'), 'app.db')
  db = new Database(dbPath)

  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')

  runMigrations(db)
  return db
}

function runVersionedMigrations(db) {
  const currentVersion = db.pragma('user_version', { simple: true })

  if (currentVersion < 2) {
    // v2: Add year_active to performers, add tattoos_desc and piercings_desc to performer_attributes
    const tableInfo = db.prepare("PRAGMA table_info(performers)").all()
    const columnNames = tableInfo.map(c => c.name)

    if (!columnNames.includes('year_active')) {
      db.exec('ALTER TABLE performers ADD COLUMN year_active TEXT')
    }

    const attrInfo = db.prepare("PRAGMA table_info(performer_attributes)").all()
    const attrColumns = attrInfo.map(c => c.name)

    if (!attrColumns.includes('tattoos_desc')) {
      db.exec('ALTER TABLE performer_attributes ADD COLUMN tattoos_desc TEXT')
    }
    if (!attrColumns.includes('piercings_desc')) {
      db.exec('ALTER TABLE performer_attributes ADD COLUMN piercings_desc TEXT')
    }

    db.pragma('user_version = 2')
  }

  if (currentVersion < 3) {
    // v3: Add video_type, parent_video_id, scene_number to videos
    const videoInfo = db.prepare("PRAGMA table_info(videos)").all()
    const videoColumns = videoInfo.map(c => c.name)

    if (!videoColumns.includes('video_type')) {
      db.exec("ALTER TABLE videos ADD COLUMN video_type TEXT DEFAULT 'full'")
    }
    if (!videoColumns.includes('parent_video_id')) {
      db.exec('ALTER TABLE videos ADD COLUMN parent_video_id INTEGER')
    }
    if (!videoColumns.includes('scene_number')) {
      db.exec('ALTER TABLE videos ADD COLUMN scene_number INTEGER')
    }

    db.pragma('user_version = 3')
  }

  if (currentVersion < 4) {
    // v4: Add extra video metadata columns
    const videoInfo2 = db.prepare("PRAGMA table_info(videos)").all()
    const videoColumns2 = videoInfo2.map(c => c.name)

    const newCols = [
      ['topic', 'TEXT'],
      ['location', 'TEXT'],
      ['distributor', 'TEXT'],
      ['cast_scene', 'TEXT'],
      ['clothing', 'TEXT'],
      ['cumshot_location', 'TEXT'],
      ['keywords', 'TEXT'],
      ['is_interracial', 'INTEGER DEFAULT 0'],
      ['is_lesbian', 'INTEGER DEFAULT 0'],
    ]
    for (const [col, type] of newCols) {
      if (!videoColumns2.includes(col)) {
        db.exec(`ALTER TABLE videos ADD COLUMN ${col} ${type}`)
      }
    }

    db.pragma('user_version = 4')
  }

  if (currentVersion < 5) {
    // v5: Add local_video_path and local_thumbnail_path — store local copy alongside S3 URL
    const videoInfo5 = db.prepare("PRAGMA table_info(videos)").all()
    const videoColumns5 = videoInfo5.map(c => c.name)

    if (!videoColumns5.includes('local_video_path')) {
      db.exec('ALTER TABLE videos ADD COLUMN local_video_path TEXT')
    }
    if (!videoColumns5.includes('local_thumbnail_path')) {
      db.exec('ALTER TABLE videos ADD COLUMN local_thumbnail_path TEXT')
    }

    db.pragma('user_version = 5')
  }

  if (currentVersion < 6) {
    // v6: Add gender column to videos
    const videoInfo6 = db.prepare("PRAGMA table_info(videos)").all()
    const videoColumns6 = videoInfo6.map(c => c.name)

    if (!videoColumns6.includes('gender')) {
      db.exec('ALTER TABLE videos ADD COLUMN gender TEXT')
    }

    db.pragma('user_version = 6')
  }

  if (currentVersion < 7) {
    // v7: Add founded column to studios
    const studioInfo = db.prepare("PRAGMA table_info(studios)").all()
    const studioColumns = studioInfo.map(c => c.name)

    if (!studioColumns.includes('founded')) {
      db.exec('ALTER TABLE studios ADD COLUMN founded TEXT')
    }

    db.pragma('user_version = 7')
  }

  if (currentVersion < 8) {
    // v8: Add gender column to performers
    const perfInfo = db.prepare("PRAGMA table_info(performers)").all()
    const perfColumns = perfInfo.map(c => c.name)
    if (!perfColumns.includes('gender')) {
      db.exec('ALTER TABLE performers ADD COLUMN gender TEXT')
    }
    db.pragma('user_version = 8')
  }

  if (currentVersion < 9) {
    // v9: Add result column to awards (Winner/Nominee)
    const awardInfo = db.prepare("PRAGMA table_info(awards)").all()
    const awardColumns = awardInfo.map(c => c.name)
    if (!awardColumns.includes('result')) {
      db.exec('ALTER TABLE awards ADD COLUMN result TEXT')
    }
    db.pragma('user_version = 9')
  }

  if (currentVersion < 10) {
    // v10: Add unique constraint to sync_queue to prevent duplicate entries for the same entity+action
    // SQLite can't ALTER TABLE to add constraints, so we recreate the table
    db.exec(`
      CREATE TABLE IF NOT EXISTS sync_queue_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        entity_type TEXT NOT NULL,
        entity_id INTEGER,
        action TEXT NOT NULL,
        payload TEXT,
        created_at TEXT DEFAULT (datetime('now')),
        synced INTEGER DEFAULT 0,
        UNIQUE(entity_type, entity_id, action)
      );
      INSERT OR IGNORE INTO sync_queue_new (id, entity_type, entity_id, action, payload, created_at, synced)
        SELECT id, entity_type, entity_id, action, payload, created_at, synced FROM sync_queue WHERE synced = 0;
      DROP TABLE sync_queue;
      ALTER TABLE sync_queue_new RENAME TO sync_queue;
      CREATE INDEX IF NOT EXISTS idx_sync_queue_pending ON sync_queue(synced, created_at);
    `)
    db.pragma('user_version = 10')
  }

  if (currentVersion < 11) {
    // v11: Remove UNIQUE constraint from videos.slug — duplicate titles (scenes vs full movies) caused
    // INSERT OR REPLACE to silently delete the conflicting video row.
    // SQLite can't DROP UNIQUE directly, so recreate the table without it.
    db.pragma('foreign_keys = OFF')
    try {
      db.exec(`
        CREATE TABLE videos_new (
          id INTEGER PRIMARY KEY,
          category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
          studio_id INTEGER REFERENCES studios(id) ON DELETE SET NULL,
          uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          title TEXT NOT NULL,
          slug TEXT,
          description TEXT,
          video_path TEXT,
          local_video_path TEXT,
          thumbnail_path TEXT,
          local_thumbnail_path TEXT,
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
          gender TEXT,
          created_at TEXT DEFAULT (datetime('now')),
          updated_at TEXT DEFAULT (datetime('now'))
        );
        INSERT INTO videos_new SELECT
          id, category_id, studio_id, uploaded_by, title, slug, description,
          video_path, local_video_path, thumbnail_path, local_thumbnail_path,
          file_size, duration, mime_type, views_count, average_rating, ratings_count,
          is_published, published_at, video_type, parent_video_id, scene_number,
          topic, location, distributor, cast_scene, clothing, cumshot_location,
          keywords, is_interracial, is_lesbian, gender, created_at, updated_at
        FROM videos;
        DROP TABLE videos;
        ALTER TABLE videos_new RENAME TO videos;
        CREATE INDEX IF NOT EXISTS idx_videos_category ON videos(category_id, is_published);
        CREATE INDEX IF NOT EXISTS idx_videos_studio ON videos(studio_id);
      `)
    } finally {
      db.pragma('foreign_keys = ON')
    }
    db.pragma('user_version = 11')
  }

  if (currentVersion < 12) {
    // v12: Add ethnicity column to videos
    const videoInfo12 = db.prepare("PRAGMA table_info(videos)").all()
    const videoColumns12 = videoInfo12.map(c => c.name)
    if (!videoColumns12.includes('ethnicity')) {
      db.exec('ALTER TABLE videos ADD COLUMN ethnicity TEXT')
    }
    db.pragma('user_version = 12')
  }

  if (currentVersion < 13) {
    // v13: Add alternative_title, iafd_link, director, country_of_origin, quality to videos
    const videoInfo13 = db.prepare("PRAGMA table_info(videos)").all()
    const videoColumns13 = videoInfo13.map(c => c.name)
    const newCols13 = [
      ['alternative_title', 'TEXT'],
      ['iafd_link', 'TEXT'],
      ['director', 'TEXT'],
      ['country_of_origin', 'TEXT'],
      ['quality', 'TEXT'],
    ]
    for (const [col, type] of newCols13) {
      if (!videoColumns13.includes(col)) {
        db.exec(`ALTER TABLE videos ADD COLUMN ${col} ${type}`)
      }
    }
    db.pragma('user_version = 13')
  }

  if (currentVersion < 14) {
    // v14: Add iafd_url to performers
    const perfInfo14 = db.prepare("PRAGMA table_info(performers)").all()
    if (!perfInfo14.some(c => c.name === 'iafd_url')) {
      db.exec('ALTER TABLE performers ADD COLUMN iafd_url TEXT')
    }
    db.pragma('user_version = 14')
  }

  if (currentVersion < 15) {
    // v15: Add alias, real_name, career_start, career_end to performers
    const perfInfo15 = db.prepare("PRAGMA table_info(performers)").all().map(c => c.name)
    if (!perfInfo15.includes('alias'))        db.exec('ALTER TABLE performers ADD COLUMN alias TEXT')
    if (!perfInfo15.includes('real_name'))    db.exec('ALTER TABLE performers ADD COLUMN real_name TEXT')
    if (!perfInfo15.includes('career_start')) db.exec('ALTER TABLE performers ADD COLUMN career_start INTEGER')
    if (!perfInfo15.includes('career_end'))   db.exec('ALTER TABLE performers ADD COLUMN career_end INTEGER')
    db.pragma('user_version = 15')
  }

  if (currentVersion < 16) {
    // v16: Add true_name to performers
    const perfInfo16 = db.prepare("PRAGMA table_info(performers)").all().map(c => c.name)
    if (!perfInfo16.includes('true_name')) db.exec('ALTER TABLE performers ADD COLUMN true_name TEXT')
    db.pragma('user_version = 16')
  }

  if (currentVersion < 17) {
    // v17: Add synopsis to videos
    const videoInfo17 = db.prepare("PRAGMA table_info(videos)").all().map(c => c.name)
    if (!videoInfo17.includes('synopsis')) db.exec('ALTER TABLE videos ADD COLUMN synopsis TEXT')
    db.pragma('user_version = 17')
  }

  if (currentVersion < 18) {
    // v18: Add start_time_seconds / end_time_seconds for timestamp-based scenes
    const videoInfo18 = db.prepare("PRAGMA table_info(videos)").all().map(c => c.name)
    if (!videoInfo18.includes('start_time_seconds')) db.exec('ALTER TABLE videos ADD COLUMN start_time_seconds REAL')
    if (!videoInfo18.includes('end_time_seconds'))   db.exec('ALTER TABLE videos ADD COLUMN end_time_seconds REAL')
    db.pragma('user_version = 18')
  }

  if (currentVersion < 19) {
    // v19: Normalize IAFD hair color "Blond" → "Blonde" for consistency with app options
    db.exec(`UPDATE performer_attributes SET hair_color = 'Blonde' WHERE LOWER(TRIM(hair_color)) = 'blond'`)
    db.pragma('user_version = 19')
  }
}

function runMigrations(db) {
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
      founded TEXT,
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
      gender TEXT,
      is_active INTEGER DEFAULT 1,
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
      result TEXT,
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
      resolution_width INTEGER,
      resolution_height INTEGER,
      mime_type TEXT,
      file_size INTEGER,
      bitrate_kbps INTEGER,
      codec TEXT,
      is_primary INTEGER DEFAULT 0,
      processing_status TEXT DEFAULT 'pending',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS video_images (
      id INTEGER PRIMARY KEY,
      video_id INTEGER REFERENCES videos(id) ON DELETE CASCADE,
      type TEXT,
      path TEXT,
      width INTEGER,
      height INTEGER,
      file_size INTEGER,
      mime_type TEXT,
      is_primary INTEGER DEFAULT 0,
      timestamp_seconds REAL,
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

    CREATE TABLE IF NOT EXISTS characters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT DEFAULT 'default',
      morph_targets TEXT,
      hair_style TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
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

    CREATE TABLE IF NOT EXISTS sync_meta (
      entity_type TEXT PRIMARY KEY,
      last_synced_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_videos_category ON videos(category_id, is_published);
    CREATE INDEX IF NOT EXISTS idx_videos_studio ON videos(studio_id);
    CREATE INDEX IF NOT EXISTS idx_performers_active ON performers(is_active);
    CREATE INDEX IF NOT EXISTS idx_awards_performer ON awards(performer_id);
    CREATE INDEX IF NOT EXISTS idx_watch_history_user ON watch_history(user_id, last_watched_at);
    CREATE INDEX IF NOT EXISTS idx_sync_queue_pending ON sync_queue(synced, created_at);
  `)

  // Run versioned ALTER TABLE migrations after base tables are guaranteed to exist
  runVersionedMigrations(db)
}

export function closeDatabase() {
  if (db) {
    db.close()
    db = null
  }
}
