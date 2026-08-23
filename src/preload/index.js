import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'

// Custom APIs for renderer
const api = {
  selectDirectory: () => ipcRenderer.invoke('select-directory'),
  selectDirectories: () => ipcRenderer.invoke('select-directories'),
  getVideoThumbnail: (filePath) => ipcRenderer.invoke('get-video-thumbnail', filePath),
  selectFile: (filters) => ipcRenderer.invoke('select-file', filters),
  selectFiles: (filters) => ipcRenderer.invoke('select-files', filters),
  readFileAsDataUrl: (filePath) => ipcRenderer.invoke('read-file-as-dataurl', filePath),
  fileExists: (filePath) => ipcRenderer.invoke('file-exists', filePath),
  findFileInDirectory: (directory, filename) => ipcRenderer.invoke('find-file-in-directory', directory, filename),
  scanDirectoryFlat: (dirPath) => ipcRenderer.invoke('scan-directory-flat', dirPath),
  copyFileToDir: (srcPath, destDir) => ipcRenderer.invoke('copy-file-to-dir', srcPath, destDir),
  downloadUrlToDir: (url, destDir) => ipcRenderer.invoke('download-url-to-dir', url, destDir),
  deleteFile: (filePath) => ipcRenderer.invoke('delete-file', filePath),
  uploadFile: (filePath, uploadUrl, authToken) => ipcRenderer.invoke('upload-file', filePath, uploadUrl, authToken),
  getVideoDuration: (filePath) => ipcRenderer.invoke('video:get-duration', filePath),
  proxyImage: (url) => ipcRenderer.invoke('image:proxy', url),
  quitApp: () => ipcRenderer.invoke('app:quit'),
  openPath: (filePath) => ipcRenderer.invoke('shell:openPath', filePath),
  scene: {
    detect: (filePath, threshold, minDurationSeconds) => ipcRenderer.invoke('scene:detect', { filePath, threshold, minDurationSeconds }),
    cut:    (filePath, scenes)    => ipcRenderer.invoke('scene:cut',    { filePath, scenes })
  }
}

// Database bridge for renderer
const db = {
  users: {
    upsert: (user) => ipcRenderer.invoke('db:users:upsert', user)
  },
  videos: {
    getAll: (filters) => ipcRenderer.invoke('db:videos:getAll', filters),
    getById: (id) => ipcRenderer.invoke('db:videos:getById', id),
    create: (data) => ipcRenderer.invoke('db:videos:create', data),
    update: (id, data) => ipcRenderer.invoke('db:videos:update', id, data),
    delete: (id) => ipcRenderer.invoke('db:videos:delete', id),
    bulkInsert: (items) => ipcRenderer.invoke('db:videos:bulkInsert', items),
    count: (filters) => ipcRenderer.invoke('db:videos:count', filters),
    getByPerformerId: (performerId) => ipcRenderer.invoke('db:videos:getByPerformerId', performerId),
    getScenes: (parentVideoId) => ipcRenderer.invoke('db:videos:getScenes', parentVideoId),
    getPerformerIds: (videoId) => ipcRenderer.invoke('db:videos:getPerformerIds', videoId),
    bulkUpdateLocalPaths: (updates) => ipcRenderer.invoke('db:videos:bulkUpdateLocalPaths', updates),
    getDistinctValues: (column) => ipcRenderer.invoke('db:videos:getDistinctValues', column),
    getDistinctKeywords: () => ipcRenderer.invoke('db:videos:getDistinctKeywords'),
    renameFilterValue: (column, oldValue, newValue) => ipcRenderer.invoke('db:videos:renameFilterValue', column, oldValue, newValue),
    deleteFilterValue: (column, value) => ipcRenderer.invoke('db:videos:deleteFilterValue', column, value),
    getDistinctProductionYears: () => ipcRenderer.invoke('db:videos:getDistinctProductionYears'),
    renameProductionYear: (oldYear, newYear) => ipcRenderer.invoke('db:videos:renameProductionYear', oldYear, newYear),
    deleteProductionYear: (year) => ipcRenderer.invoke('db:videos:deleteProductionYear', year),
    renameKeyword: (oldKw, newKw) => ipcRenderer.invoke('db:videos:renameKeyword', oldKw, newKw),
    deleteKeyword: (kw) => ipcRenderer.invoke('db:videos:deleteKeyword', kw),
    checkPaths: (paths) => ipcRenderer.invoke('db:videos:checkPaths', paths),
    checkTitles: (titles) => ipcRenderer.invoke('db:videos:checkTitles', titles)
  },
  performers: {
    getAll: (filters) => ipcRenderer.invoke('db:performers:getAll', filters),
    getById: (id) => ipcRenderer.invoke('db:performers:getById', id),
    getByVideoId: (videoId) => ipcRenderer.invoke('db:performers:getByVideoId', videoId),
    create: (data) => ipcRenderer.invoke('db:performers:create', data),
    update: (id, data) => ipcRenderer.invoke('db:performers:update', id, data),
    delete: (id) => ipcRenderer.invoke('db:performers:delete', id),
    bulkInsert: (items) => ipcRenderer.invoke('db:performers:bulkInsert', items),
    count: (filters) => ipcRenderer.invoke('db:performers:count', filters),
    setVideoPerformers: (videoId, performerIds) => ipcRenderer.invoke('db:performers:setVideoPerformers', videoId, performerIds),
    bulkUpdateProfileImagePaths: (updates) => ipcRenderer.invoke('db:performers:bulkUpdateProfileImagePaths', updates),
    getDistinctAttributeValues: (column) => ipcRenderer.invoke('db:performers:getDistinctAttributeValues', column),
    renameAttributeValue: (column, oldValue, newValue) => ipcRenderer.invoke('db:performers:renameAttributeValue', column, oldValue, newValue),
    deleteAttributeValue: (column, value) => ipcRenderer.invoke('db:performers:deleteAttributeValue', column, value),
    getDistinctCsvAttributeValues: (column) => ipcRenderer.invoke('db:performers:getDistinctCsvAttributeValues', column),
    renameCsvAttributeValue: (column, oldValue, newValue) => ipcRenderer.invoke('db:performers:renameCsvAttributeValue', column, oldValue, newValue),
    deleteCsvAttributeValue: (column, value) => ipcRenderer.invoke('db:performers:deleteCsvAttributeValue', column, value),
    getDistinctFieldValues: (column) => ipcRenderer.invoke('db:performers:getDistinctFieldValues', column),
    renameFieldValue: (column, oldValue, newValue) => ipcRenderer.invoke('db:performers:renameFieldValue', column, oldValue, newValue),
    deleteFieldValue: (column, value) => ipcRenderer.invoke('db:performers:deleteFieldValue', column, value)
  },
  categories: {
    getAll: () => ipcRenderer.invoke('db:categories:getAll'),
    getById: (id) => ipcRenderer.invoke('db:categories:getById', id),
    create: (data) => ipcRenderer.invoke('db:categories:create', data),
    update: (id, data) => ipcRenderer.invoke('db:categories:update', id, data),
    delete: (id) => ipcRenderer.invoke('db:categories:delete', id),
    bulkInsert: (items) => ipcRenderer.invoke('db:categories:bulkInsert', items)
  },
  studios: {
    getAll: (filters) => ipcRenderer.invoke('db:studios:getAll', filters),
    getById: (id) => ipcRenderer.invoke('db:studios:getById', id),
    create: (data) => ipcRenderer.invoke('db:studios:create', data),
    update: (id, data) => ipcRenderer.invoke('db:studios:update', id, data),
    delete: (id) => ipcRenderer.invoke('db:studios:delete', id),
    bulkInsert: (items) => ipcRenderer.invoke('db:studios:bulkInsert', items),
    getDistinctNames: () => ipcRenderer.invoke('db:studios:getDistinctNames'),
    renameByName: (oldName, newName) => ipcRenderer.invoke('db:studios:renameByName', oldName, newName),
    deleteByName: (name) => ipcRenderer.invoke('db:studios:deleteByName', name)
  },
  favorites: {
    getVideos: (userId) => ipcRenderer.invoke('db:favorites:getVideos', userId),
    addVideo: (userId, videoId) => ipcRenderer.invoke('db:favorites:addVideo', userId, videoId),
    removeVideo: (userId, videoId) => ipcRenderer.invoke('db:favorites:removeVideo', userId, videoId),
    checkVideo: (userId, videoId) => ipcRenderer.invoke('db:favorites:checkVideo', userId, videoId),
    bulkInsertVideos: (userId, items) => ipcRenderer.invoke('db:favorites:bulkInsertVideos', userId, items),
    getPerformers: (userId) => ipcRenderer.invoke('db:favorites:getPerformers', userId),
    addPerformer: (userId, performerId) => ipcRenderer.invoke('db:favorites:addPerformer', userId, performerId),
    removePerformer: (userId, performerId) => ipcRenderer.invoke('db:favorites:removePerformer', userId, performerId),
    checkPerformer: (userId, performerId) => ipcRenderer.invoke('db:favorites:checkPerformer', userId, performerId),
    bulkInsertPerformers: (userId, items) => ipcRenderer.invoke('db:favorites:bulkInsertPerformers', userId, items)
  },
  watchHistory: {
    getAll: (userId, filter) => ipcRenderer.invoke('db:watchHistory:getAll', userId, filter),
    getByVideoId: (userId, videoId) => ipcRenderer.invoke('db:watchHistory:getByVideoId', userId, videoId),
    upsert: (userId, videoId, data) => ipcRenderer.invoke('db:watchHistory:upsert', userId, videoId, data),
    delete: (userId, videoId) => ipcRenderer.invoke('db:watchHistory:delete', userId, videoId),
    clear: (userId) => ipcRenderer.invoke('db:watchHistory:clear', userId),
    bulkInsert: (userId, items) => ipcRenderer.invoke('db:watchHistory:bulkInsert', userId, items)
  },
  ratings: {
    getByVideoId: (videoId) => ipcRenderer.invoke('db:ratings:getByVideoId', videoId),
    getUserRating: (userId, videoId) => ipcRenderer.invoke('db:ratings:getUserRating', userId, videoId),
    upsert: (userId, videoId, rating) => ipcRenderer.invoke('db:ratings:upsert', userId, videoId, rating),
    delete: (userId, videoId) => ipcRenderer.invoke('db:ratings:delete', userId, videoId)
  },
  settings: {
    get: (key) => ipcRenderer.invoke('db:settings:get', key),
    set: (key, value) => ipcRenderer.invoke('db:settings:set', key, value),
    getAll: () => ipcRenderer.invoke('db:settings:getAll'),
    delete: (key) => ipcRenderer.invoke('db:settings:delete', key)
  },
  awards: {
    getByPerformer: (performerId) => ipcRenderer.invoke('db:awards:getByPerformer', performerId),
    create: (data) => ipcRenderer.invoke('db:awards:create', data),
    update: (id, data) => ipcRenderer.invoke('db:awards:update', id, data),
    delete: (id) => ipcRenderer.invoke('db:awards:delete', id)
  },
  videoImages: {
    getByVideoId: (videoId) => ipcRenderer.invoke('db:videoImages:getByVideoId', videoId),
    create: (data) => ipcRenderer.invoke('db:videoImages:create', data),
    delete: (id) => ipcRenderer.invoke('db:videoImages:delete', id),
    setPrimary: (videoId, imageId) => ipcRenderer.invoke('db:videoImages:setPrimary', videoId, imageId),
    setByVideoId: (videoId, images) => ipcRenderer.invoke('db:videoImages:setByVideoId', videoId, images),
  },
  characters: {
    get: () => ipcRenderer.invoke('db:characters:get'),
    save: (data) => ipcRenderer.invoke('db:characters:save', data)
  },
  debug: (userId) => ipcRenderer.invoke('db:debug:counts', userId),
  stats: () => ipcRenderer.invoke('db:stats'),
  changeId: (entityType, oldId, newId) => ipcRenderer.invoke('db:changeId', entityType, oldId, newId),
  syncQueue: {
    add: (entityType, entityId, action, payload) => ipcRenderer.invoke('db:syncQueue:add', entityType, entityId, action, payload),
    getPending: () => ipcRenderer.invoke('db:syncQueue:getPending'),
    markSynced: (ids) => ipcRenderer.invoke('db:syncQueue:markSynced', ids),
    markFailed: (ids) => ipcRenderer.invoke('db:syncQueue:markFailed', ids),
    clearSynced: () => ipcRenderer.invoke('db:syncQueue:clearSynced'),
    getSyncMeta: (entityType) => ipcRenderer.invoke('db:syncQueue:getSyncMeta', entityType),
    setSyncMeta: (entityType, lastSyncedAt) => ipcRenderer.invoke('db:syncQueue:setSyncMeta', entityType, lastSyncedAt),
    clearSyncMeta: () => ipcRenderer.invoke('db:syncQueue:clearSyncMeta')
  }
}

// Use `contextBridge` APIs to expose Electron APIs to
// renderer only if context isolation is enabled, otherwise
// just add to the DOM global.
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
    contextBridge.exposeInMainWorld('db', db)
  } catch (error) {
    console.error(error)
  }
} else {
  window.electron = electronAPI
  window.api = api
  window.db = db
}
