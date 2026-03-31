import { vi, describe, it, expect, beforeAll, beforeEach } from 'vitest'

let testDb

vi.mock('../index.js', () => ({
  getDatabase: () => testDb,
  closeDatabase: vi.fn()
}))

import { createTestDb, seedUser, seedPerformer, seedVideo, clearTables } from '../testHelpers.js'
import {
  addVideo,
  removeVideo,
  checkVideo,
  getVideos,
  bulkInsertVideos,
  addPerformer,
  removePerformer,
  checkPerformer,
  getPerformers,
  bulkInsertPerformers
} from './favoriteRepo.js'

const USER_ID = 1
const USER_ID_2 = 2

beforeAll(() => {
  testDb = createTestDb()
  seedUser(testDb, { id: USER_ID })
  seedUser(testDb, { id: USER_ID_2, email: 'user2@test.com' })
})

beforeEach(() => {
  clearTables(testDb, 'favorite_performers', 'favorite_videos', 'performer_video', 'videos', 'performers')
})

// ─── Video Favorites ──────────────────────────────────────────────────────────

describe('video favorites', () => {
  it('checkVideo returns false when video is not favorited', () => {
    const vId = seedVideo(testDb, { title: 'Movie 1' })
    expect(checkVideo(USER_ID, vId)).toBe(false)
  })

  it('addVideo marks a video as favorite', () => {
    const vId = seedVideo(testDb, { title: 'Movie 1' })
    addVideo(USER_ID, vId)
    expect(checkVideo(USER_ID, vId)).toBe(true)
  })

  it('removing a favorite sets checkVideo back to false', () => {
    const vId = seedVideo(testDb, { title: 'Movie 1' })
    addVideo(USER_ID, vId)
    removeVideo(USER_ID, vId)
    expect(checkVideo(USER_ID, vId)).toBe(false)
  })

  it('removeVideo only removes for the specified user', () => {
    const vId = seedVideo(testDb, { title: 'Shared Movie' })
    addVideo(USER_ID, vId)
    addVideo(USER_ID_2, vId)

    removeVideo(USER_ID, vId)

    expect(checkVideo(USER_ID, vId)).toBe(false)
    expect(checkVideo(USER_ID_2, vId)).toBe(true)
  })

  it('getVideos returns all favorited videos for a user with video data', () => {
    const v1 = seedVideo(testDb, { title: 'Alpha Movie' })
    const v2 = seedVideo(testDb, { title: 'Beta Movie' })
    addVideo(USER_ID, v1)
    addVideo(USER_ID, v2)

    const favorites = getVideos(USER_ID)
    expect(favorites).toHaveLength(2)
    expect(favorites.every((f) => f.title)).toBe(true) // joined with videos table
  })

  it('getVideos returns empty array when user has no favorites', () => {
    expect(getVideos(USER_ID)).toHaveLength(0)
  })

  it('getVideos is isolated per user', () => {
    const vId = seedVideo(testDb, { title: 'User 1 Only' })
    addVideo(USER_ID, vId)

    expect(getVideos(USER_ID)).toHaveLength(1)
    expect(getVideos(USER_ID_2)).toHaveLength(0)
  })

  it('getVideos orders by favorited_at DESC (most recent first)', () => {
    const v1 = seedVideo(testDb, { title: 'First Fav' })
    const v2 = seedVideo(testDb, { title: 'Second Fav' })
    addVideo(USER_ID, v1)
    addVideo(USER_ID, v2)

    const favorites = getVideos(USER_ID)
    // Last added appears first
    expect(favorites[0].title).toBe('Second Fav')
  })

  it('addVideo with duplicate is silently ignored (INSERT OR IGNORE)', () => {
    const vId = seedVideo(testDb, { title: 'No Duplicate' })
    addVideo(USER_ID, vId)
    addVideo(USER_ID, vId) // duplicate — should not throw

    const favorites = getVideos(USER_ID)
    expect(favorites).toHaveLength(1)
  })

  it('bulkInsertVideos inserts multiple favorites at once', () => {
    const v1 = seedVideo(testDb, { title: 'Bulk 1' })
    const v2 = seedVideo(testDb, { title: 'Bulk 2' })
    const v3 = seedVideo(testDb, { title: 'Bulk 3' })

    bulkInsertVideos(USER_ID, [{ id: v1 }, { id: v2 }, { id: v3 }])

    expect(getVideos(USER_ID)).toHaveLength(3)
  })

  it('bulkInsertVideos is idempotent — duplicates are ignored', () => {
    const vId = seedVideo(testDb, { title: 'Idempotent' })
    bulkInsertVideos(USER_ID, [{ id: vId }])
    bulkInsertVideos(USER_ID, [{ id: vId }]) // second call — no error, no duplicate

    expect(getVideos(USER_ID)).toHaveLength(1)
  })
})

// ─── Performer Favorites ──────────────────────────────────────────────────────

describe('performer favorites', () => {
  it('checkPerformer returns false when performer is not favorited', () => {
    const pId = seedPerformer(testDb, { name: 'Alice' })
    expect(checkPerformer(USER_ID, pId)).toBe(false)
  })

  it('addPerformer marks a performer as favorite', () => {
    const pId = seedPerformer(testDb, { name: 'Alice' })
    addPerformer(USER_ID, pId)
    expect(checkPerformer(USER_ID, pId)).toBe(true)
  })

  it('removePerformer removes the favorite', () => {
    const pId = seedPerformer(testDb, { name: 'Alice' })
    addPerformer(USER_ID, pId)
    removePerformer(USER_ID, pId)
    expect(checkPerformer(USER_ID, pId)).toBe(false)
  })

  it('removePerformer only removes for the specified user', () => {
    const pId = seedPerformer(testDb, { name: 'Shared Star' })
    addPerformer(USER_ID, pId)
    addPerformer(USER_ID_2, pId)

    removePerformer(USER_ID, pId)

    expect(checkPerformer(USER_ID, pId)).toBe(false)
    expect(checkPerformer(USER_ID_2, pId)).toBe(true)
  })

  it('getPerformers returns all favorited performers with performer data', () => {
    const p1 = seedPerformer(testDb, { name: 'Alice Adams' })
    const p2 = seedPerformer(testDb, { name: 'Bella Banks' })
    addPerformer(USER_ID, p1)
    addPerformer(USER_ID, p2)

    const favorites = getPerformers(USER_ID)
    expect(favorites).toHaveLength(2)
    expect(favorites.every((p) => p.name)).toBe(true) // joined with performers table
  })

  it('getPerformers returns empty array when user has no favorites', () => {
    expect(getPerformers(USER_ID)).toHaveLength(0)
  })

  it('getPerformers is isolated per user', () => {
    const pId = seedPerformer(testDb, { name: 'Alice' })
    addPerformer(USER_ID, pId)

    expect(getPerformers(USER_ID)).toHaveLength(1)
    expect(getPerformers(USER_ID_2)).toHaveLength(0)
  })

  it('duplicate addPerformer is silently ignored', () => {
    const pId = seedPerformer(testDb, { name: 'Alice' })
    addPerformer(USER_ID, pId)
    addPerformer(USER_ID, pId) // duplicate

    expect(getPerformers(USER_ID)).toHaveLength(1)
  })

  it('bulkInsertPerformers inserts multiple favorites at once', () => {
    const p1 = seedPerformer(testDb, { name: 'Alice' })
    const p2 = seedPerformer(testDb, { name: 'Bella' })
    const p3 = seedPerformer(testDb, { name: 'Chloe' })

    bulkInsertPerformers(USER_ID, [{ id: p1 }, { id: p2 }, { id: p3 }])

    expect(getPerformers(USER_ID)).toHaveLength(3)
  })

  it('bulkInsertPerformers is idempotent — duplicates are ignored', () => {
    const pId = seedPerformer(testDb, { name: 'Alice' })
    bulkInsertPerformers(USER_ID, [{ id: pId }])
    bulkInsertPerformers(USER_ID, [{ id: pId }]) // second call

    expect(getPerformers(USER_ID)).toHaveLength(1)
  })
})
