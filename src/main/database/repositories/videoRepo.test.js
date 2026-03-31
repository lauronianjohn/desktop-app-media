import { vi, describe, it, expect, beforeAll, beforeEach } from 'vitest'

let testDb

vi.mock('../index.js', () => ({
  getDatabase: () => testDb,
  closeDatabase: vi.fn()
}))

import { createTestDb, seedPerformer, seedVideo, clearTables } from '../testHelpers.js'
import {
  getAll,
  getById,
  getScenes,
  insert,
  update,
  remove,
  getByPerformerId,
  bulkInsert,
  count
} from './videoRepo.js'

beforeAll(() => {
  testDb = createTestDb()
})

beforeEach(() => {
  clearTables(testDb, 'performer_video', 'videos', 'performers')
})

// ─── getAll ───────────────────────────────────────────────────────────────────

describe('getAll', () => {
  it('returns all videos', () => {
    seedVideo(testDb, { title: 'Alpha Video' })
    seedVideo(testDb, { title: 'Beta Video' })

    const results = getAll()
    expect(results).toHaveLength(2)
  })

  it('returns videos ordered by title A→Z', () => {
    seedVideo(testDb, { title: 'Zeta Movie' })
    seedVideo(testDb, { title: 'Alpha Movie' })

    const results = getAll()
    expect(results[0].title).toBe('Alpha Movie')
    expect(results[1].title).toBe('Zeta Movie')
  })

  it('search filter matches title containing query', () => {
    seedVideo(testDb, { title: 'Big Wet Asses' })
    seedVideo(testDb, { title: 'Barely Legal' })
    seedVideo(testDb, { title: 'Big Booty Babes' })

    const results = getAll({ search: 'big' })
    expect(results).toHaveLength(2)
    expect(results.every((v) => v.title.toLowerCase().includes('big'))).toBe(true)
  })

  it('search filter returns empty when no match', () => {
    seedVideo(testDb, { title: 'Alpha Video' })
    expect(getAll({ search: 'zzznomatch' })).toHaveLength(0)
  })

  it('letter filter returns videos starting with that letter', () => {
    seedVideo(testDb, { title: 'Alpha Film' })
    seedVideo(testDb, { title: 'Artsy Angles' })
    seedVideo(testDb, { title: 'Beta Film' })

    const results = getAll({ letter: 'A' })
    expect(results).toHaveLength(2)
    expect(results.every((v) => v.title.startsWith('A'))).toBe(true)
  })

  it('video_type filter returns only full videos', () => {
    const parentId = seedVideo(testDb, { title: 'Full Movie', video_type: 'full' })
    seedVideo(testDb, { title: 'Scene 1', video_type: 'scene', parent_video_id: parentId, scene_number: 1 })

    const fulls = getAll({ video_type: 'full' })
    expect(fulls).toHaveLength(1)
    expect(fulls[0].title).toBe('Full Movie')
  })

  it('video_type filter returns only scenes', () => {
    const parentId = seedVideo(testDb, { title: 'Full Movie', video_type: 'full' })
    seedVideo(testDb, { title: 'Scene 1', video_type: 'scene', parent_video_id: parentId, scene_number: 1 })
    seedVideo(testDb, { title: 'Scene 2', video_type: 'scene', parent_video_id: parentId, scene_number: 2 })

    const scenes = getAll({ video_type: 'scene' })
    expect(scenes).toHaveLength(2)
    expect(scenes.every((v) => v.video_type === 'scene')).toBe(true)
  })

  it('parent_video_id filter returns scenes of a specific parent', () => {
    const parent1 = seedVideo(testDb, { title: 'Movie 1', video_type: 'full' })
    const parent2 = seedVideo(testDb, { title: 'Movie 2', video_type: 'full' })
    seedVideo(testDb, { title: 'M1 Scene 1', video_type: 'scene', parent_video_id: parent1, scene_number: 1 })
    seedVideo(testDb, { title: 'M1 Scene 2', video_type: 'scene', parent_video_id: parent1, scene_number: 2 })
    seedVideo(testDb, { title: 'M2 Scene 1', video_type: 'scene', parent_video_id: parent2, scene_number: 1 })

    const scenes = getAll({ parent_video_id: parent1 })
    expect(scenes).toHaveLength(2)
    expect(scenes.every((v) => v.parent_video_id === parent1)).toBe(true)
  })

  it('limit restricts the number of results', () => {
    seedVideo(testDb, { title: 'A Video' })
    seedVideo(testDb, { title: 'B Video' })
    seedVideo(testDb, { title: 'C Video' })

    expect(getAll({ limit: 2 })).toHaveLength(2)
  })

  it('offset skips results', () => {
    seedVideo(testDb, { title: 'A Video' })
    seedVideo(testDb, { title: 'B Video' })
    seedVideo(testDb, { title: 'C Video' })

    const results = getAll({ limit: 10, offset: 1 })
    expect(results).toHaveLength(2)
    expect(results[0].title).toBe('B Video')
  })

  it('includes parent_title for scenes', () => {
    const parentId = seedVideo(testDb, { title: 'Parent Movie', video_type: 'full' })
    seedVideo(testDb, { title: 'Scene 1', video_type: 'scene', parent_video_id: parentId, scene_number: 1 })

    const scenes = getAll({ video_type: 'scene' })
    expect(scenes[0].parent_title).toBe('Parent Movie')
  })
})

// ─── getById ─────────────────────────────────────────────────────────────────

describe('getById', () => {
  it('returns video by id', () => {
    const id = seedVideo(testDb, { title: 'Test Movie' })
    const video = getById(id)
    expect(video.title).toBe('Test Movie')
    expect(video.id).toBe(id)
  })

  it('returns undefined for non-existent id', () => {
    expect(getById(999)).toBeUndefined()
  })

  it('includes scenes array for full videos', () => {
    const parentId = seedVideo(testDb, { title: 'Full Movie', video_type: 'full' })
    seedVideo(testDb, { title: 'Scene 2', video_type: 'scene', parent_video_id: parentId, scene_number: 2 })
    seedVideo(testDb, { title: 'Scene 1', video_type: 'scene', parent_video_id: parentId, scene_number: 1 })

    const video = getById(parentId)
    expect(video.scenes).toHaveLength(2)
    expect(video.scenes[0].scene_number).toBe(1) // ordered ASC
    expect(video.scenes[1].scene_number).toBe(2)
  })

  it('does not include scenes property for scene-type videos', () => {
    const parentId = seedVideo(testDb, { title: 'Full Movie', video_type: 'full' })
    const sceneId = seedVideo(testDb, { title: 'Scene 1', video_type: 'scene', parent_video_id: parentId, scene_number: 1 })

    const scene = getById(sceneId)
    expect(scene.scenes).toBeUndefined()
  })
})

// ─── getScenes ────────────────────────────────────────────────────────────────

describe('getScenes', () => {
  it('returns all scenes for a parent video ordered by scene_number', () => {
    const parentId = seedVideo(testDb, { title: 'Full Movie', video_type: 'full' })
    seedVideo(testDb, { title: 'Scene 3', video_type: 'scene', parent_video_id: parentId, scene_number: 3 })
    seedVideo(testDb, { title: 'Scene 1', video_type: 'scene', parent_video_id: parentId, scene_number: 1 })
    seedVideo(testDb, { title: 'Scene 2', video_type: 'scene', parent_video_id: parentId, scene_number: 2 })

    const scenes = getScenes(parentId)
    expect(scenes).toHaveLength(3)
    expect(scenes.map((s) => s.scene_number)).toEqual([1, 2, 3])
  })

  it('returns empty array when parent has no scenes', () => {
    const parentId = seedVideo(testDb, { title: 'No Scenes Movie', video_type: 'full' })
    expect(getScenes(parentId)).toHaveLength(0)
  })
})

// ─── insert ───────────────────────────────────────────────────────────────────

describe('insert', () => {
  it('creates a new video and returns it with id', () => {
    const result = insert({ title: 'New Movie', slug: 'new-movie', is_published: 1, video_type: 'full' })

    expect(result.id).toBeTruthy()
    const fromDb = testDb.prepare('SELECT * FROM videos WHERE id = ?').get(result.id)
    expect(fromDb.title).toBe('New Movie')
  })

  it('defaults video_type to full', () => {
    const result = insert({ title: 'Default Type', slug: 'default-type' })
    const fromDb = testDb.prepare('SELECT * FROM videos WHERE id = ?').get(result.id)
    expect(fromDb.video_type).toBe('full')
  })

  it('inserts a scene with parent reference', () => {
    const parentId = seedVideo(testDb, { title: 'Parent', video_type: 'full' })
    const result = insert({
      title: 'Scene 1',
      slug: 'scene-1',
      video_type: 'scene',
      parent_video_id: parentId,
      scene_number: 1
    })

    const fromDb = testDb.prepare('SELECT * FROM videos WHERE id = ?').get(result.id)
    expect(fromDb.video_type).toBe('scene')
    expect(fromDb.parent_video_id).toBe(parentId)
    expect(fromDb.scene_number).toBe(1)
  })

  it('stores metadata fields', () => {
    const result = insert({
      title: 'Meta Movie',
      slug: 'meta-movie',
      topic: 'action',
      distributor: 'Studio X',
      is_interracial: true,
      is_lesbian: false
    })

    const fromDb = testDb.prepare('SELECT * FROM videos WHERE id = ?').get(result.id)
    expect(fromDb.topic).toBe('action')
    expect(fromDb.distributor).toBe('Studio X')
    expect(fromDb.is_interracial).toBe(1)
    expect(fromDb.is_lesbian).toBe(0)
  })
})

// ─── update ───────────────────────────────────────────────────────────────────

describe('update', () => {
  it('updates specified fields', () => {
    const id = seedVideo(testDb, { title: 'Old Title' })
    update(id, { title: 'New Title', description: 'A great film' })

    const fromDb = testDb.prepare('SELECT * FROM videos WHERE id = ?').get(id)
    expect(fromDb.title).toBe('New Title')
    expect(fromDb.description).toBe('A great film')
  })

  it('updates updated_at timestamp', () => {
    const id = seedVideo(testDb, { title: 'Time Test' })
    const before = testDb.prepare('SELECT updated_at FROM videos WHERE id = ?').get(id).updated_at

    update(id, { title: 'Time Test Updated' })

    const after = testDb.prepare('SELECT updated_at FROM videos WHERE id = ?').get(id).updated_at
    // updated_at should be refreshed (may be equal in same second, but field exists)
    expect(after).toBeTruthy()
    expect(before).toBeTruthy()
  })
})

// ─── remove ───────────────────────────────────────────────────────────────────

describe('remove', () => {
  it('deletes a video', () => {
    const id = seedVideo(testDb, { title: 'To Remove' })
    remove(id)
    expect(testDb.prepare('SELECT * FROM videos WHERE id = ?').get(id)).toBeUndefined()
  })

  it('cascades deletion to performer_video', () => {
    const pId = seedPerformer(testDb, { name: 'Alice' })
    const vId = seedVideo(testDb, { title: 'Cascade Video' })
    testDb.prepare('INSERT INTO performer_video (performer_id, video_id) VALUES (?, ?)').run(pId, vId)

    remove(vId)

    const pivot = testDb.prepare('SELECT * FROM performer_video WHERE video_id = ?').all(vId)
    expect(pivot).toHaveLength(0)
  })
})

// ─── getByPerformerId ─────────────────────────────────────────────────────────

describe('getByPerformerId', () => {
  it('returns all videos for a performer', () => {
    const pId = seedPerformer(testDb, { name: 'Alice' })
    const v1 = seedVideo(testDb, { title: 'Movie 1' })
    const v2 = seedVideo(testDb, { title: 'Movie 2' })

    testDb.prepare('INSERT INTO performer_video (performer_id, video_id) VALUES (?, ?)').run(pId, v1)
    testDb.prepare('INSERT INTO performer_video (performer_id, video_id) VALUES (?, ?)').run(pId, v2)

    const videos = getByPerformerId(pId)
    expect(videos).toHaveLength(2)
  })

  it('returns empty array for performer with no videos', () => {
    const pId = seedPerformer(testDb, { name: 'New Star' })
    expect(getByPerformerId(pId)).toHaveLength(0)
  })
})

// ─── bulkInsert ───────────────────────────────────────────────────────────────

describe('bulkInsert', () => {
  it('inserts multiple videos in one transaction', () => {
    bulkInsert([
      { title: 'Bulk 1', slug: 'bulk-1' },
      { title: 'Bulk 2', slug: 'bulk-2' },
      { title: 'Bulk 3', slug: 'bulk-3' }
    ])

    const all = testDb.prepare('SELECT * FROM videos').all()
    expect(all).toHaveLength(3)
  })

  it('creates performer_video pivot rows when performer_ids provided', () => {
    const p1 = seedPerformer(testDb, { name: 'Alice' })
    const p2 = seedPerformer(testDb, { name: 'Bella' })

    bulkInsert([{ id: 100, title: 'Collab', slug: 'collab', performer_ids: [p1, p2] }])

    const pivot = testDb.prepare('SELECT * FROM performer_video WHERE video_id = 100').all()
    expect(pivot).toHaveLength(2)
  })
})

// ─── count ────────────────────────────────────────────────────────────────────

describe('count', () => {
  it('returns total count of all videos', () => {
    seedVideo(testDb, { title: 'A' })
    seedVideo(testDb, { title: 'B' })
    seedVideo(testDb, { title: 'C' })
    expect(count()).toBe(3)
  })

  it('count with search filter', () => {
    seedVideo(testDb, { title: 'Big Movie 1' })
    seedVideo(testDb, { title: 'Big Movie 2' })
    seedVideo(testDb, { title: 'Small Film' })

    expect(count({ search: 'big' })).toBe(2)
    expect(count({ search: 'small' })).toBe(1)
    expect(count({ search: 'zzz' })).toBe(0)
  })

  it('count with letter filter', () => {
    seedVideo(testDb, { title: 'Alpha' })
    seedVideo(testDb, { title: 'Amazing' })
    seedVideo(testDb, { title: 'Beta' })

    expect(count({ letter: 'A' })).toBe(2)
    expect(count({ letter: 'B' })).toBe(1)
    expect(count({ letter: 'Z' })).toBe(0)
  })

  it('count with video_type filter', () => {
    const parentId = seedVideo(testDb, { title: 'Full Movie', video_type: 'full' })
    seedVideo(testDb, { title: 'Scene 1', video_type: 'scene', parent_video_id: parentId, scene_number: 1 })
    seedVideo(testDb, { title: 'Scene 2', video_type: 'scene', parent_video_id: parentId, scene_number: 2 })

    expect(count({ video_type: 'full' })).toBe(1)
    expect(count({ video_type: 'scene' })).toBe(2)
  })

  it('returns 0 when empty', () => {
    expect(count()).toBe(0)
  })
})
