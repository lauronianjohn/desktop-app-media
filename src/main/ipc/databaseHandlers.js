import { ipcMain } from 'electron'
import { getDatabase } from '../database/index.js'
import * as videoRepo from '../database/repositories/videoRepo.js'
import * as performerRepo from '../database/repositories/performerRepo.js'
import * as categoryRepo from '../database/repositories/categoryRepo.js'
import * as studioRepo from '../database/repositories/studioRepo.js'
import * as favoriteRepo from '../database/repositories/favoriteRepo.js'
import * as watchHistoryRepo from '../database/repositories/watchHistoryRepo.js'
import * as ratingRepo from '../database/repositories/ratingRepo.js'
import * as settingsRepo from '../database/repositories/settingsRepo.js'
import * as characterRepo from '../database/repositories/characterRepo.js'
import * as syncQueueRepo from '../database/repositories/syncQueueRepo.js'
import * as videoImagesRepo from '../database/repositories/videoImagesRepo.js'

export function registerDatabaseHandlers() {
  // Users
  ipcMain.handle('db:users:upsert', (_, user) => {
    if (!user || !user.id) return
    const db = getDatabase()
    db.prepare(`INSERT OR REPLACE INTO users (id, firstname, middlename, lastname, email, gender, birthday, updated_at)
      VALUES (@id, @firstname, @middlename, @lastname, @email, @gender, @birthday, datetime('now'))`)
      .run({
        id: user.id,
        firstname: user.firstname || user.first_name || null,
        middlename: user.middlename || user.middle_name || null,
        lastname: user.lastname || user.last_name || null,
        email: user.email || null,
        gender: user.gender || null,
        birthday: user.birthday || null
      })
  })

  // Videos
  ipcMain.handle('db:videos:getAll', (_, filters) => videoRepo.getAll(filters))
  ipcMain.handle('db:videos:getById', (_, id) => videoRepo.getById(id))
  ipcMain.handle('db:videos:create', (_, data) => videoRepo.insert(data))
  ipcMain.handle('db:videos:update', (_, id, data) => videoRepo.update(id, data))
  ipcMain.handle('db:videos:delete', (_, id) => videoRepo.remove(id))
  ipcMain.handle('db:videos:bulkInsert', (_, items) => videoRepo.bulkInsert(items))
  ipcMain.handle('db:videos:count', (_, filters) => videoRepo.count(filters))
  ipcMain.handle('db:videos:getByPerformerId', (_, performerId) => videoRepo.getByPerformerId(performerId))
  ipcMain.handle('db:videos:getScenes', (_, parentVideoId) => videoRepo.getScenes(parentVideoId))
  ipcMain.handle('db:videos:getPerformerIds', (_, videoId) => videoRepo.getPerformerIds(videoId))
  ipcMain.handle('db:videos:bulkUpdateLocalPaths', (_, updates) => videoRepo.bulkUpdateLocalPaths(updates))
  ipcMain.handle('db:videos:getDistinctValues', (_, column) => videoRepo.getDistinctValues(column))
  ipcMain.handle('db:videos:getDistinctKeywords', () => videoRepo.getDistinctKeywords())
  ipcMain.handle('db:videos:renameFilterValue', (_, column, oldValue, newValue) => videoRepo.renameFilterValue(column, oldValue, newValue))
  ipcMain.handle('db:videos:deleteFilterValue', (_, column, value) => videoRepo.deleteFilterValue(column, value))
  ipcMain.handle('db:videos:getDistinctProductionYears', () => videoRepo.getDistinctProductionYears())
  ipcMain.handle('db:videos:renameProductionYear', (_, oldYear, newYear) => videoRepo.renameProductionYear(oldYear, newYear))
  ipcMain.handle('db:videos:deleteProductionYear', (_, year) => videoRepo.deleteProductionYear(year))
  ipcMain.handle('db:videos:renameKeyword', (_, oldKw, newKw) => videoRepo.renameKeyword(oldKw, newKw))
  ipcMain.handle('db:videos:deleteKeyword', (_, kw) => videoRepo.deleteKeyword(kw))
  ipcMain.handle('db:videos:checkPaths', (_, paths) => videoRepo.checkPaths(paths))
  ipcMain.handle('db:videos:checkTitles', (_, titles) => videoRepo.checkTitles(titles))

  // Performers
  ipcMain.handle('db:performers:getAll', (_, filters) => performerRepo.getAll(filters))
  ipcMain.handle('db:performers:getById', (_, id) => performerRepo.getById(id))
  ipcMain.handle('db:performers:create', (_, data) => performerRepo.insert(data))
  ipcMain.handle('db:performers:update', (_, id, data) => performerRepo.update(id, data))
  ipcMain.handle('db:performers:delete', (_, id) => performerRepo.remove(id))
  ipcMain.handle('db:performers:bulkInsert', (_, items) => performerRepo.bulkInsert(items))
  ipcMain.handle('db:performers:count', (_, filters) => performerRepo.count(filters))
  ipcMain.handle('db:performers:getByVideoId', (_, videoId) => performerRepo.getByVideoId(videoId))
  ipcMain.handle('db:performers:setVideoPerformers', (_, videoId, performerIds) => performerRepo.setVideoPerformers(videoId, performerIds))
  ipcMain.handle('db:performers:bulkUpdateProfileImagePaths', (_, updates) => performerRepo.bulkUpdateProfileImagePaths(updates))
  ipcMain.handle('db:performers:getDistinctAttributeValues', (_, column) => performerRepo.getDistinctAttributeValues(column))
  ipcMain.handle('db:performers:renameAttributeValue', (_, column, oldValue, newValue) => performerRepo.renameAttributeValue(column, oldValue, newValue))
  ipcMain.handle('db:performers:deleteAttributeValue', (_, column, value) => performerRepo.deleteAttributeValue(column, value))
  ipcMain.handle('db:performers:getDistinctCsvAttributeValues', (_, column) => performerRepo.getDistinctCsvAttributeValues(column))
  ipcMain.handle('db:performers:renameCsvAttributeValue', (_, column, oldValue, newValue) => performerRepo.renameCsvAttributeValue(column, oldValue, newValue))
  ipcMain.handle('db:performers:deleteCsvAttributeValue', (_, column, value) => performerRepo.deleteCsvAttributeValue(column, value))
  ipcMain.handle('db:performers:getDistinctFieldValues', (_, column) => performerRepo.getDistinctFieldValues(column))
  ipcMain.handle('db:performers:renameFieldValue', (_, column, oldValue, newValue) => performerRepo.renameFieldValue(column, oldValue, newValue))
  ipcMain.handle('db:performers:deleteFieldValue', (_, column, value) => performerRepo.deleteFieldValue(column, value))

  // Awards
  ipcMain.handle('db:awards:getByPerformer', (_, performerId) => {
    const db = getDatabase()
    return db.prepare('SELECT * FROM awards WHERE performer_id = ? ORDER BY year DESC, id DESC').all(performerId)
  })
  ipcMain.handle('db:awards:create', (_, data) => {
    const db = getDatabase()
    const result = db.prepare(
      'INSERT INTO awards (performer_id, organization, year, result, title) VALUES (@performer_id, @organization, @year, @result, @title)'
    ).run({ performer_id: data.performer_id, organization: data.organization || null, year: data.year || null, result: data.result || null, title: data.title || null })
    return { id: result.lastInsertRowid, ...data }
  })
  ipcMain.handle('db:awards:update', (_, id, data) => {
    const db = getDatabase()
    db.prepare(
      'UPDATE awards SET organization=@organization, year=@year, result=@result, title=@title, updated_at=datetime(\'now\') WHERE id=@id'
    ).run({ id, organization: data.organization || null, year: data.year || null, result: data.result || null, title: data.title || null })
  })
  ipcMain.handle('db:awards:delete', (_, id) => {
    const db = getDatabase()
    db.prepare('DELETE FROM awards WHERE id = ?').run(id)
  })

  // Video Images (multiple covers per media)
  ipcMain.handle('db:videoImages:getByVideoId', (_, videoId) => videoImagesRepo.getByVideoId(videoId))
  ipcMain.handle('db:videoImages:create', (_, data) => videoImagesRepo.create(data))
  ipcMain.handle('db:videoImages:delete', (_, id) => videoImagesRepo.remove(id))
  ipcMain.handle('db:videoImages:setPrimary', (_, videoId, imageId) => videoImagesRepo.setPrimary(videoId, imageId))
  ipcMain.handle('db:videoImages:setByVideoId', (_, videoId, images) => videoImagesRepo.setByVideoId(videoId, images))

  // Home page stats — all counts in a single query
  ipcMain.handle('db:stats', () => {
    const db = getDatabase()
    const videoStats = db.prepare(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN video_type = 'scene'   THEN 1 ELSE 0 END) as scenes,
        SUM(CASE WHEN video_type = 'picture' THEN 1 ELSE 0 END) as picture_sets,
        SUM(CASE WHEN video_type = 'full'    THEN 1 ELSE 0 END) as full_movies
      FROM videos
    `).get()
    const performerStats = db.prepare(`
      SELECT
        COUNT(*) as performers,
        SUM(CASE WHEN LOWER(gender) = 'female'   THEN 1 ELSE 0 END) as female,
        SUM(CASE WHEN LOWER(gender) = 'male'     THEN 1 ELSE 0 END) as male,
        SUM(CASE WHEN LOWER(gender) = 'gay_ts'   THEN 1 ELSE 0 END) as gay_ts
      FROM performers
    `).get()
    return { ...videoStats, ...performerStats }
  })

  // Categories
  ipcMain.handle('db:categories:getAll', () => categoryRepo.getAll())
  ipcMain.handle('db:categories:getById', (_, id) => categoryRepo.getById(id))
  ipcMain.handle('db:categories:create', (_, data) => categoryRepo.insert(data))
  ipcMain.handle('db:categories:update', (_, id, data) => categoryRepo.update(id, data))
  ipcMain.handle('db:categories:delete', (_, id) => categoryRepo.remove(id))
  ipcMain.handle('db:categories:bulkInsert', (_, items) => categoryRepo.bulkInsert(items))

  // Studios
  ipcMain.handle('db:studios:getAll', (_, filters) => studioRepo.getAll(filters))
  ipcMain.handle('db:studios:getById', (_, id) => studioRepo.getById(id))
  ipcMain.handle('db:studios:create', (_, data) => studioRepo.insert(data))
  ipcMain.handle('db:studios:update', (_, id, data) => studioRepo.update(id, data))
  ipcMain.handle('db:studios:delete', (_, id) => studioRepo.remove(id))
  ipcMain.handle('db:studios:bulkInsert', (_, items) => studioRepo.bulkInsert(items))
  ipcMain.handle('db:studios:getDistinctNames', () => studioRepo.getDistinctNames())
  ipcMain.handle('db:studios:renameByName', (_, oldName, newName) => studioRepo.renameByName(oldName, newName))
  ipcMain.handle('db:studios:deleteByName', (_, name) => studioRepo.deleteByName(name))

  // Favorites
  ipcMain.handle('db:favorites:getVideos', (_, userId) => favoriteRepo.getVideos(userId))
  ipcMain.handle('db:favorites:addVideo', (_, userId, videoId) => favoriteRepo.addVideo(userId, videoId))
  ipcMain.handle('db:favorites:removeVideo', (_, userId, videoId) => favoriteRepo.removeVideo(userId, videoId))
  ipcMain.handle('db:favorites:checkVideo', (_, userId, videoId) => favoriteRepo.checkVideo(userId, videoId))
  ipcMain.handle('db:favorites:bulkInsertVideos', (_, userId, items) => favoriteRepo.bulkInsertVideos(userId, items))
  ipcMain.handle('db:favorites:getPerformers', (_, userId) => favoriteRepo.getPerformers(userId))
  ipcMain.handle('db:favorites:addPerformer', (_, userId, performerId) => favoriteRepo.addPerformer(userId, performerId))
  ipcMain.handle('db:favorites:removePerformer', (_, userId, performerId) => favoriteRepo.removePerformer(userId, performerId))
  ipcMain.handle('db:favorites:checkPerformer', (_, userId, performerId) => favoriteRepo.checkPerformer(userId, performerId))
  ipcMain.handle('db:favorites:bulkInsertPerformers', (_, userId, items) => favoriteRepo.bulkInsertPerformers(userId, items))

  // Watch History
  ipcMain.handle('db:watchHistory:getAll', (_, userId, filter) => watchHistoryRepo.getAll(userId, filter))
  ipcMain.handle('db:watchHistory:getByVideoId', (_, userId, videoId) => watchHistoryRepo.getByVideoId(userId, videoId))
  ipcMain.handle('db:watchHistory:upsert', (_, userId, videoId, data) => watchHistoryRepo.upsert(userId, videoId, data))
  ipcMain.handle('db:watchHistory:delete', (_, userId, videoId) => watchHistoryRepo.remove(userId, videoId))
  ipcMain.handle('db:watchHistory:clear', (_, userId) => watchHistoryRepo.clear(userId))
  ipcMain.handle('db:watchHistory:bulkInsert', (_, userId, items) => watchHistoryRepo.bulkInsert(userId, items))

  // Debug diagnostics — raw counts without JOIN
  ipcMain.handle('db:debug:counts', (_, userId) => {
    const db = getDatabase()
    const videos = db.prepare('SELECT COUNT(*) as cnt FROM videos').get().cnt
    const favRaw = db.prepare('SELECT COUNT(*) as cnt FROM favorite_videos WHERE user_id = ?').get(userId).cnt
    const favJoin = db.prepare('SELECT COUNT(*) as cnt FROM favorite_videos fv JOIN videos v ON fv.video_id = v.id WHERE fv.user_id = ?').get(userId).cnt
    const histRaw = db.prepare('SELECT COUNT(*) as cnt FROM watch_history WHERE user_id = ?').get(userId).cnt
    const histJoin = db.prepare('SELECT COUNT(*) as cnt FROM watch_history wh JOIN videos v ON wh.video_id = v.id WHERE wh.user_id = ?').get(userId).cnt
    const favIds = db.prepare('SELECT video_id FROM favorite_videos WHERE user_id = ? LIMIT 5').all(userId).map(r => r.video_id)
    const vidSample = db.prepare('SELECT id FROM videos LIMIT 5').all().map(r => r.id)
    return { videos, favRaw, favJoin, histRaw, histJoin, favIds, vidSample }
  })

  // Ratings
  ipcMain.handle('db:ratings:getByVideoId', (_, videoId) => ratingRepo.getByVideoId(videoId))
  ipcMain.handle('db:ratings:getUserRating', (_, userId, videoId) => ratingRepo.getUserRating(userId, videoId))
  ipcMain.handle('db:ratings:upsert', (_, userId, videoId, rating) => ratingRepo.upsert(userId, videoId, rating))
  ipcMain.handle('db:ratings:delete', (_, userId, videoId) => ratingRepo.remove(userId, videoId))

  // Settings
  ipcMain.handle('db:settings:get', (_, key) => settingsRepo.get(key))
  ipcMain.handle('db:settings:set', (_, key, value) => settingsRepo.set(key, value))
  ipcMain.handle('db:settings:getAll', () => settingsRepo.getAll())
  ipcMain.handle('db:settings:delete', (_, key) => settingsRepo.remove(key))

  // Characters
  ipcMain.handle('db:characters:get', () => characterRepo.getActive())
  ipcMain.handle('db:characters:save', (_, data) => characterRepo.save(data))

  // ID remapping after server assigns a new ID to a locally-created record
  ipcMain.handle('db:changeId', (_, entityType, oldId, newId) => {
    const db = getDatabase()
    const tableMap = { videos: 'videos', performers: 'performers', studios: 'studios', categories: 'categories' }
    const table = tableMap[entityType]
    if (!table) return
    db.pragma('foreign_keys = OFF')
    try {
      db.prepare(`UPDATE ${table} SET id = ? WHERE id = ?`).run(newId, oldId)
      // Update FK references that point to the old ID
      if (entityType === 'videos') {
        // Scenes that reference this video as their parent
        db.prepare('UPDATE videos SET parent_video_id = ? WHERE parent_video_id = ?').run(newId, oldId)
      }
      if (entityType === 'studios') {
        db.prepare('UPDATE videos SET studio_id = ? WHERE studio_id = ?').run(newId, oldId)
      }
      if (entityType === 'categories') {
        db.prepare('UPDATE videos SET category_id = ? WHERE category_id = ?').run(newId, oldId)
      }
      if (entityType === 'performers') {
        db.prepare('UPDATE performer_video SET performer_id = ? WHERE performer_id = ?').run(newId, oldId)
        db.prepare('UPDATE favorite_performers SET performer_id = ? WHERE performer_id = ?').run(newId, oldId)
      }
    } finally {
      db.pragma('foreign_keys = ON')
    }
  })

  // Sync Queue
  ipcMain.handle('db:syncQueue:add', (_, entityType, entityId, action, payload) => syncQueueRepo.add(entityType, entityId, action, payload))
  ipcMain.handle('db:syncQueue:getPending', () => syncQueueRepo.getPending())
  ipcMain.handle('db:syncQueue:markSynced', (_, ids) => syncQueueRepo.markSynced(ids))
  ipcMain.handle('db:syncQueue:markFailed', (_, ids) => syncQueueRepo.markFailed(ids))
  ipcMain.handle('db:syncQueue:clearSynced', () => syncQueueRepo.clearSynced())
  ipcMain.handle('db:syncQueue:getSyncMeta', (_, entityType) => syncQueueRepo.getSyncMeta(entityType))
  ipcMain.handle('db:syncQueue:setSyncMeta', (_, entityType, lastSyncedAt) => syncQueueRepo.setSyncMeta(entityType, lastSyncedAt))
  ipcMain.handle('db:syncQueue:clearSyncMeta', () => syncQueueRepo.clearSyncMeta())
}
