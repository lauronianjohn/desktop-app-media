import { vi, describe, it, expect, beforeAll, beforeEach } from 'vitest'

let testDb

vi.mock('../index.js', () => ({
  getDatabase: () => testDb,
  closeDatabase: vi.fn()
}))

import { createTestDb, seedUser, seedVideo, clearTables } from '../testHelpers.js'
import {
  upsert,
  getAll,
  getByVideoId,
  remove,
  clear,
  bulkInsert
} from './watchHistoryRepo.js'

const USER_ID = 1
const USER_ID_2 = 2

beforeAll(() => {
  testDb = createTestDb()
  seedUser(testDb, { id: USER_ID })
  seedUser(testDb, { id: USER_ID_2, email: 'user2@test.com' })
})

beforeEach(() => {
  clearTables(testDb, 'watch_history', 'videos')
})

// ─── getByVideoId ─────────────────────────────────────────────────────────────

describe('getByVideoId', () => {
  it('returns undefined when no history exists', () => {
    const vId = seedVideo(testDb, { title: 'Unwatched' })
    expect(getByVideoId(USER_ID, vId)).toBeUndefined()
  })

  it('returns the record after upserting', () => {
    const vId = seedVideo(testDb, { title: 'Watched' })
    upsert(USER_ID, vId, { watch_time_seconds: 120, completed: false })

    const record = getByVideoId(USER_ID, vId)
    expect(record).toBeTruthy()
    expect(record.watch_time_seconds).toBe(120)
    expect(record.completed).toBe(0)
  })
})

// ─── upsert ───────────────────────────────────────────────────────────────────

describe('upsert', () => {
  it('creates a new watch history record', () => {
    const vId = seedVideo(testDb, { title: 'Movie A' })
    upsert(USER_ID, vId, { watch_time_seconds: 300, completed: false })

    const record = getByVideoId(USER_ID, vId)
    expect(record.watch_time_seconds).toBe(300)
    expect(record.completed).toBe(0)
  })

  it('updates an existing record (same user + video)', () => {
    const vId = seedVideo(testDb, { title: 'Movie A' })
    upsert(USER_ID, vId, { watch_time_seconds: 100, completed: false })
    upsert(USER_ID, vId, { watch_time_seconds: 500, completed: false })

    const record = getByVideoId(USER_ID, vId)
    expect(record.watch_time_seconds).toBe(500)

    // Only one record should exist (no duplicates)
    const all = testDb.prepare('SELECT * FROM watch_history WHERE user_id = ? AND video_id = ?').all(USER_ID, vId)
    expect(all).toHaveLength(1)
  })

  it('marks video as completed', () => {
    const vId = seedVideo(testDb, { title: 'Completed Movie' })
    upsert(USER_ID, vId, { watch_time_seconds: 7200, completed: true })

    const record = getByVideoId(USER_ID, vId)
    expect(record.completed).toBe(1)
  })

  it('is isolated per user — same video, different users', () => {
    const vId = seedVideo(testDb, { title: 'Shared Video' })
    upsert(USER_ID, vId, { watch_time_seconds: 200, completed: false })
    upsert(USER_ID_2, vId, { watch_time_seconds: 999, completed: true })

    const r1 = getByVideoId(USER_ID, vId)
    const r2 = getByVideoId(USER_ID_2, vId)

    expect(r1.watch_time_seconds).toBe(200)
    expect(r2.watch_time_seconds).toBe(999)
    expect(r2.completed).toBe(1)
  })
})

// ─── getAll ───────────────────────────────────────────────────────────────────

describe('getAll', () => {
  it('returns all watch history for a user with video data', () => {
    const v1 = seedVideo(testDb, { title: 'Movie 1' })
    const v2 = seedVideo(testDb, { title: 'Movie 2' })
    upsert(USER_ID, v1, { watch_time_seconds: 100, completed: false })
    upsert(USER_ID, v2, { watch_time_seconds: 200, completed: true })

    const history = getAll(USER_ID)
    expect(history).toHaveLength(2)
    expect(history.every((h) => h.title)).toBe(true) // joined with videos
  })

  it('returns empty array when user has no history', () => {
    expect(getAll(USER_ID)).toHaveLength(0)
  })

  it('is isolated per user', () => {
    const vId = seedVideo(testDb, { title: 'Shared' })
    upsert(USER_ID, vId, { watch_time_seconds: 50, completed: false })

    expect(getAll(USER_ID)).toHaveLength(1)
    expect(getAll(USER_ID_2)).toHaveLength(0)
  })

  it('in_progress filter returns only non-completed entries', () => {
    const v1 = seedVideo(testDb, { title: 'In Progress' })
    const v2 = seedVideo(testDb, { title: 'Done' })
    upsert(USER_ID, v1, { watch_time_seconds: 120, completed: false })
    upsert(USER_ID, v2, { watch_time_seconds: 3600, completed: true })

    const inProgress = getAll(USER_ID, 'in_progress')
    expect(inProgress).toHaveLength(1)
    expect(inProgress[0].title).toBe('In Progress')
    expect(inProgress[0].completed).toBe(0)
  })

  it('completed filter returns only completed entries', () => {
    const v1 = seedVideo(testDb, { title: 'In Progress' })
    const v2 = seedVideo(testDb, { title: 'Done' })
    const v3 = seedVideo(testDb, { title: 'Also Done' })
    upsert(USER_ID, v1, { watch_time_seconds: 120, completed: false })
    upsert(USER_ID, v2, { watch_time_seconds: 3600, completed: true })
    upsert(USER_ID, v3, { watch_time_seconds: 5400, completed: true })

    const completed = getAll(USER_ID, 'completed')
    expect(completed).toHaveLength(2)
    expect(completed.every((h) => h.completed === 1)).toBe(true)
  })

  it('default filter "all" returns everything regardless of completed status', () => {
    const v1 = seedVideo(testDb, { title: 'In Progress' })
    const v2 = seedVideo(testDb, { title: 'Finished' })
    upsert(USER_ID, v1, { watch_time_seconds: 60, completed: false })
    upsert(USER_ID, v2, { watch_time_seconds: 3600, completed: true })

    expect(getAll(USER_ID, 'all')).toHaveLength(2)
    expect(getAll(USER_ID)).toHaveLength(2) // default = 'all'
  })

  it('orders by last_watched_at DESC (most recently watched first)', () => {
    const v1 = seedVideo(testDb, { title: 'Old Watch' })
    const v2 = seedVideo(testDb, { title: 'Recent Watch' })
    upsert(USER_ID, v1, { watch_time_seconds: 60, completed: false })
    upsert(USER_ID, v2, { watch_time_seconds: 60, completed: false })

    const history = getAll(USER_ID)
    // v2 was upserted last, should appear first
    expect(history[0].title).toBe('Recent Watch')
  })
})

// ─── remove ───────────────────────────────────────────────────────────────────

describe('remove', () => {
  it('deletes a specific watch history entry', () => {
    const vId = seedVideo(testDb, { title: 'To Remove' })
    upsert(USER_ID, vId, { watch_time_seconds: 100, completed: false })

    remove(USER_ID, vId)

    expect(getByVideoId(USER_ID, vId)).toBeUndefined()
  })

  it('only removes the specified user entry, not others', () => {
    const vId = seedVideo(testDb, { title: 'Shared' })
    upsert(USER_ID, vId, { watch_time_seconds: 100, completed: false })
    upsert(USER_ID_2, vId, { watch_time_seconds: 200, completed: false })

    remove(USER_ID, vId)

    expect(getByVideoId(USER_ID, vId)).toBeUndefined()
    expect(getByVideoId(USER_ID_2, vId)).toBeTruthy()
  })

  it('does nothing when entry does not exist', () => {
    expect(() => remove(USER_ID, 9999)).not.toThrow()
  })
})

// ─── clear ────────────────────────────────────────────────────────────────────

describe('clear', () => {
  it('removes all watch history for a user', () => {
    const v1 = seedVideo(testDb, { title: 'Movie 1' })
    const v2 = seedVideo(testDb, { title: 'Movie 2' })
    upsert(USER_ID, v1, { watch_time_seconds: 100, completed: false })
    upsert(USER_ID, v2, { watch_time_seconds: 200, completed: true })

    clear(USER_ID)

    expect(getAll(USER_ID)).toHaveLength(0)
  })

  it('only clears the specified user — other users unaffected', () => {
    const vId = seedVideo(testDb, { title: 'Shared Video' })
    upsert(USER_ID, vId, { watch_time_seconds: 100, completed: false })
    upsert(USER_ID_2, vId, { watch_time_seconds: 100, completed: false })

    clear(USER_ID)

    expect(getAll(USER_ID)).toHaveLength(0)
    expect(getAll(USER_ID_2)).toHaveLength(1)
  })

  it('does nothing on already-empty history', () => {
    expect(() => clear(USER_ID)).not.toThrow()
    expect(getAll(USER_ID)).toHaveLength(0)
  })
})

// ─── bulkInsert ───────────────────────────────────────────────────────────────

describe('bulkInsert', () => {
  it('inserts multiple watch history entries in one transaction', () => {
    const v1 = seedVideo(testDb, { title: 'Movie 1' })
    const v2 = seedVideo(testDb, { title: 'Movie 2' })
    const v3 = seedVideo(testDb, { title: 'Movie 3' })

    bulkInsert(USER_ID, [
      { video_id: v1, watch_time_seconds: 100, completed: 0, last_watched_at: new Date().toISOString(), created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      { video_id: v2, watch_time_seconds: 200, completed: 1, last_watched_at: new Date().toISOString(), created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      { video_id: v3, watch_time_seconds: 50, completed: 0, last_watched_at: new Date().toISOString(), created_at: new Date().toISOString(), updated_at: new Date().toISOString() }
    ])

    expect(getAll(USER_ID)).toHaveLength(3)
  })

  it('preserves watch_time_seconds and completed values', () => {
    const vId = seedVideo(testDb, { title: 'Precise Values' })

    bulkInsert(USER_ID, [{
      video_id: vId,
      watch_time_seconds: 1234,
      completed: 1,
      last_watched_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    }])

    const record = getByVideoId(USER_ID, vId)
    expect(record.watch_time_seconds).toBe(1234)
    expect(record.completed).toBe(1)
  })

  it('replaces existing entry (INSERT OR REPLACE)', () => {
    const vId = seedVideo(testDb, { title: 'Replace Me' })
    upsert(USER_ID, vId, { watch_time_seconds: 50, completed: false })

    bulkInsert(USER_ID, [{
      video_id: vId,
      watch_time_seconds: 9999,
      completed: 1,
      last_watched_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    }])

    const record = getByVideoId(USER_ID, vId)
    expect(record.watch_time_seconds).toBe(9999)

    // Still only one record
    const all = testDb.prepare('SELECT * FROM watch_history WHERE user_id = ? AND video_id = ?').all(USER_ID, vId)
    expect(all).toHaveLength(1)
  })
})
