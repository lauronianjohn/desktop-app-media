import { vi, describe, it, expect, beforeAll, beforeEach } from 'vitest'

// Module-level DB — set in beforeAll, captured by closure in the mock factory
let testDb

vi.mock('../index.js', () => ({
  getDatabase: () => testDb,
  closeDatabase: vi.fn()
}))

import { createTestDb, seedPerformer, seedVideo, clearTables } from '../testHelpers.js'
import {
  getAll,
  getById,
  getByVideoId,
  insert,
  update,
  remove,
  count
} from './performerRepo.js'

beforeAll(() => {
  testDb = createTestDb()
})

beforeEach(() => {
  clearTables(testDb, 'performer_video', 'awards', 'performer_attributes', 'performers', 'videos')
})

// ─── getAll ───────────────────────────────────────────────────────────────────

describe('getAll', () => {
  it('returns all active performers', () => {
    seedPerformer(testDb, { name: 'Alice Adams' })
    seedPerformer(testDb, { name: 'Bella Banks' })

    const results = getAll()
    expect(results).toHaveLength(2)
  })

  it('returns performers ordered by name A→Z', () => {
    seedPerformer(testDb, { name: 'Zara Zane' })
    seedPerformer(testDb, { name: 'Alice Adams' })

    const results = getAll()
    expect(results[0].name).toBe('Alice Adams')
    expect(results[1].name).toBe('Zara Zane')
  })

  it('search filter matches name containing query (case-insensitive)', () => {
    seedPerformer(testDb, { name: 'Mia Khalifa' })
    seedPerformer(testDb, { name: 'Riley Reid' })
    seedPerformer(testDb, { name: 'Mia Martinez' })

    const results = getAll({ search: 'mia' })
    expect(results).toHaveLength(2)
    expect(results.every((p) => p.name.toLowerCase().includes('mia'))).toBe(true)
  })

  it('search filter returns empty when no match', () => {
    seedPerformer(testDb, { name: 'Alice Adams' })

    const results = getAll({ search: 'zzznomatch' })
    expect(results).toHaveLength(0)
  })

  it('letter filter returns performers starting with that letter', () => {
    seedPerformer(testDb, { name: 'Alice Adams' })
    seedPerformer(testDb, { name: 'Bella Banks' })
    seedPerformer(testDb, { name: 'Amy Stone' })

    const results = getAll({ letter: 'A' })
    expect(results).toHaveLength(2)
    expect(results.every((p) => p.name.startsWith('A'))).toBe(true)
  })

  it('is_active filter returns only active performers', () => {
    seedPerformer(testDb, { name: 'Active One', is_active: true })
    seedPerformer(testDb, { name: 'Retired One', is_active: false })

    const active = getAll({ is_active: true })
    expect(active).toHaveLength(1)
    expect(active[0].name).toBe('Active One')

    const inactive = getAll({ is_active: false })
    expect(inactive).toHaveLength(1)
    expect(inactive[0].name).toBe('Retired One')
  })

  it('limit restricts the number of results', () => {
    seedPerformer(testDb, { name: 'Alice A' })
    seedPerformer(testDb, { name: 'Bella B' })
    seedPerformer(testDb, { name: 'Chloe C' })

    const results = getAll({ limit: 2 })
    expect(results).toHaveLength(2)
  })

  it('has_tattoos filter returns only performers with tattoo descriptions', () => {
    const p1 = seedPerformer(testDb, { name: 'Tattooed Tina' })
    const p2 = seedPerformer(testDb, { name: 'Clean Kate' })

    testDb.prepare(`INSERT INTO performer_attributes (performer_id, tattoos_desc) VALUES (?, ?)`).run(p1, 'Rose on left arm')
    testDb.prepare(`INSERT INTO performer_attributes (performer_id, tattoos_desc) VALUES (?, ?)`).run(p2, null)

    const results = getAll({ has_tattoos: true })
    expect(results).toHaveLength(1)
    expect(results[0].name).toBe('Tattooed Tina')
  })

  it('tattoo_search filter matches tattoo description', () => {
    const p1 = seedPerformer(testDb, { name: 'Tina Rose' })
    const p2 = seedPerformer(testDb, { name: 'Kate Dragon' })

    testDb.prepare(`INSERT INTO performer_attributes (performer_id, tattoos_desc) VALUES (?, ?)`).run(p1, 'Rose on left arm')
    testDb.prepare(`INSERT INTO performer_attributes (performer_id, tattoos_desc) VALUES (?, ?)`).run(p2, 'Dragon on back')

    const results = getAll({ tattoo_search: 'rose' })
    expect(results).toHaveLength(1)
    expect(results[0].name).toBe('Tina Rose')
  })

  it('includes videos_count for each performer', () => {
    const pId = seedPerformer(testDb, { name: 'Alice Adams' })
    const vId = seedVideo(testDb, { title: 'Video 1' })
    testDb.prepare(`INSERT INTO performer_video (performer_id, video_id) VALUES (?, ?)`).run(pId, vId)

    const results = getAll()
    expect(results[0].videos_count).toBe(1)
  })
})

// ─── getById ─────────────────────────────────────────────────────────────────

describe('getById', () => {
  it('returns performer with awards', () => {
    const pId = seedPerformer(testDb, { name: 'Alice Adams' })
    testDb.prepare(`INSERT INTO awards (performer_id, title, year) VALUES (?, ?, ?)`).run(pId, 'Best Actress', 2022)
    testDb.prepare(`INSERT INTO awards (performer_id, title, year) VALUES (?, ?, ?)`).run(pId, 'Fan Favorite', 2023)

    const performer = getById(pId)
    expect(performer.name).toBe('Alice Adams')
    expect(performer.awards).toHaveLength(2)
    expect(performer.awards[0].year).toBe(2023) // ordered DESC
  })

  it('returns null for non-existent id', () => {
    const result = getById(999)
    expect(result).toBeUndefined()
  })

  it('returns performer with empty awards array when no awards', () => {
    const pId = seedPerformer(testDb, { name: 'No Awards' })
    const performer = getById(pId)
    expect(performer.awards).toEqual([])
  })
})

// ─── getByVideoId ─────────────────────────────────────────────────────────────

describe('getByVideoId', () => {
  it('returns performers for a given video', () => {
    const p1 = seedPerformer(testDb, { name: 'Alice Adams' })
    const p2 = seedPerformer(testDb, { name: 'Bella Banks' })
    const vId = seedVideo(testDb, { title: 'Collab Video' })

    testDb.prepare(`INSERT INTO performer_video (performer_id, video_id) VALUES (?, ?)`).run(p1, vId)
    testDb.prepare(`INSERT INTO performer_video (performer_id, video_id) VALUES (?, ?)`).run(p2, vId)

    const performers = getByVideoId(vId)
    expect(performers).toHaveLength(2)
  })

  it('returns empty array for video with no performers', () => {
    const vId = seedVideo(testDb, { title: 'Solo Video' })
    const performers = getByVideoId(vId)
    expect(performers).toHaveLength(0)
  })
})

// ─── insert ───────────────────────────────────────────────────────────────────

describe('insert', () => {
  it('creates a new performer and returns it with an id', () => {
    const data = { name: 'New Star', slug: 'new-star' }
    const result = insert(data)

    expect(result.id).toBeTruthy()
    expect(result.name).toBe('New Star')

    const fromDb = testDb.prepare('SELECT * FROM performers WHERE id = ?').get(result.id)
    expect(fromDb.name).toBe('New Star')
  })

  it('inserts performer attributes when provided', () => {
    const data = {
      name: 'Tattooed Star',
      slug: 'tattooed-star',
      attributes: {
        hair_color: 'blonde',
        breast_size: '34D',
        tattoos: 1,
        tattoos_desc: 'Star on wrist'
      }
    }
    const result = insert(data)

    const attrs = testDb.prepare('SELECT * FROM performer_attributes WHERE performer_id = ?').get(result.id)
    expect(attrs.hair_color).toBe('blonde')
    expect(attrs.tattoos_desc).toBe('Star on wrist')
  })

  it('uses INSERT OR REPLACE — updating on duplicate slug', () => {
    insert({ name: 'Original', slug: 'same-slug' })
    insert({ name: 'Updated', slug: 'same-slug' })

    const all = testDb.prepare('SELECT * FROM performers WHERE slug = ?').all('same-slug')
    expect(all).toHaveLength(1)
    expect(all[0].name).toBe('Updated')
  })
})

// ─── update ───────────────────────────────────────────────────────────────────

describe('update', () => {
  it('updates performer fields', () => {
    const pId = seedPerformer(testDb, { name: 'Old Name' })
    update(pId, { name: 'New Name', bio: 'Updated bio' })

    const fromDb = testDb.prepare('SELECT * FROM performers WHERE id = ?').get(pId)
    expect(fromDb.name).toBe('New Name')
    expect(fromDb.bio).toBe('Updated bio')
  })

  it('updates performer_attributes when attrs provided', () => {
    const pId = seedPerformer(testDb, { name: 'Alice' })
    testDb.prepare(`INSERT INTO performer_attributes (performer_id, hair_color) VALUES (?, ?)`).run(pId, 'brown')

    update(pId, { attributes: { hair_color: 'blonde', ethnicity: 'Caucasian' } })

    const attrs = testDb.prepare('SELECT * FROM performer_attributes WHERE performer_id = ?').get(pId)
    expect(attrs.hair_color).toBe('blonde')
    expect(attrs.ethnicity).toBe('Caucasian')
  })
})

// ─── remove ───────────────────────────────────────────────────────────────────

describe('remove', () => {
  it('deletes a performer', () => {
    const pId = seedPerformer(testDb, { name: 'To Delete' })
    remove(pId)

    const fromDb = testDb.prepare('SELECT * FROM performers WHERE id = ?').get(pId)
    expect(fromDb).toBeUndefined()
  })

  it('cascades deletion to performer_attributes and awards', () => {
    const pId = seedPerformer(testDb, { name: 'Cascade Delete' })
    testDb.prepare(`INSERT INTO performer_attributes (performer_id) VALUES (?)`).run(pId)
    testDb.prepare(`INSERT INTO awards (performer_id, title) VALUES (?, ?)`).run(pId, 'Award')

    remove(pId)

    const attrs = testDb.prepare('SELECT * FROM performer_attributes WHERE performer_id = ?').get(pId)
    const awards = testDb.prepare('SELECT * FROM awards WHERE performer_id = ?').all(pId)
    expect(attrs).toBeUndefined()
    expect(awards).toHaveLength(0)
  })
})

// ─── count ────────────────────────────────────────────────────────────────────

describe('count', () => {
  it('returns total number of performers', () => {
    seedPerformer(testDb, { name: 'Alice A' })
    seedPerformer(testDb, { name: 'Bella B' })
    seedPerformer(testDb, { name: 'Chloe C' })

    expect(count()).toBe(3)
  })

  it('count with search filter', () => {
    seedPerformer(testDb, { name: 'Mia Khalifa' })
    seedPerformer(testDb, { name: 'Riley Reid' })
    seedPerformer(testDb, { name: 'Mia Martinez' })

    expect(count({ search: 'mia' })).toBe(2)
    expect(count({ search: 'riley' })).toBe(1)
    expect(count({ search: 'zzz' })).toBe(0)
  })

  it('count with letter filter', () => {
    seedPerformer(testDb, { name: 'Alice A' })
    seedPerformer(testDb, { name: 'Amy B' })
    seedPerformer(testDb, { name: 'Bella C' })

    expect(count({ letter: 'A' })).toBe(2)
    expect(count({ letter: 'B' })).toBe(1)
    expect(count({ letter: 'Z' })).toBe(0)
  })

  it('returns 0 when table is empty', () => {
    expect(count()).toBe(0)
  })
})
