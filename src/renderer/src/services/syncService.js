import { reactive } from 'vue'
import api from './api.js'
import { videoApi } from './videoApi.js'
import { performerApi } from './performerApi.js'
import { categoryApi } from './categoryApi.js'
import { studioApi } from './studioApi.js'
import { favoriteApi } from './favoriteApi.js'
import { watchHistoryApi } from './watchHistoryApi.js'
import { useAuthStore } from '../stores/auth.js'
import { useSettingsStore } from '../stores/settings.js'
import { useFavoritesStore } from '../stores/favorites.js'
import { useWatchHistoryStore } from '../stores/watchHistory.js'

// Reactive sync progress — can be watched by any component
export const syncProgress = reactive({
  active: false,
  title: 'Syncing Data...',
  step: '',        // e.g. 'categories', 'performers'
  stepIndex: 0,    // current step number (1-based)
  totalSteps: 5,   // total entity types to sync
  itemsSynced: 0,  // items synced in current step
  totalItems: 0,   // total items for current step (if known)
  log: [],         // log messages
  error: null,
  percent: 0       // overall progress 0-100
})

function updateProgress(stepIndex, step, itemsSynced = 0, totalItems = 0) {
  syncProgress.stepIndex = stepIndex
  syncProgress.step = step
  syncProgress.itemsSynced = itemsSynced
  syncProgress.totalItems = totalItems
  // Each step is 25% of total (4 steps)
  const stepPercent = ((stepIndex - 1) / syncProgress.totalSteps) * 100
  const withinStep = totalItems > 0 ? (itemsSynced / totalItems) * 25 : 0
  syncProgress.percent = Math.min(100, Math.round(stepPercent + withinStep))
}

function logMsg(msg) {
  syncProgress.log.push(msg)
}

const apiMap = {
  videos: videoApi,
  performers: performerApi,
  categories: categoryApi,
  studios: studioApi
}

// A path is local if it's not an http/https URL
function isLocalPath(p) {
  return p && !p.startsWith('http')
}

// Upload a local file to the server's media upload endpoint.
// Server stores it to S3 and returns { url: '...' }.
export async function uploadLocalFile(filePath, authToken) {
  const uploadUrl = `${api.defaults.baseURL}/media/upload`
  const res = await window.api.uploadFile(filePath, uploadUrl, authToken)
  if (res?.error) throw new Error(res.error)
  return res?.url || null
}

// Push local offline changes to the server
export async function pushPendingChanges() {
  const pending = await window.db.syncQueue.getPending()
  if (!pending.length) return

  const auth = useAuthStore()
  const synced = []
  const failed = []

  for (const item of pending) {
    try {
      const payload = JSON.parse(item.payload || '{}')

      // Handle favorites separately
      if (item.entity_type === 'favorite_videos') {
        if (item.action === 'create') await favoriteApi.addVideo(item.entity_id)
        else if (item.action === 'delete') await favoriteApi.removeVideo(item.entity_id)
        synced.push(item.id)
        continue
      }

      if (item.entity_type === 'favorite_performers') {
        if (item.action === 'create') await favoriteApi.addPerformer(item.entity_id)
        else if (item.action === 'delete') await favoriteApi.removePerformer(item.entity_id)
        synced.push(item.id)
        continue
      }

      // Handle watch history
      if (item.entity_type === 'watch_history') {
        try {
          if (item.action === 'update') {
            await watchHistoryApi.update(item.entity_id, payload)
          } else if (item.action === 'delete') {
            if (payload.clear_all) await watchHistoryApi.clear()
            else await watchHistoryApi.delete(item.entity_id)
          }
        } catch (whErr) {
          // 404 = video doesn't exist on server (never synced or deleted) — treat as resolved
          if (whErr?.response?.status !== 404) throw whErr
        }
        synced.push(item.id)
        continue
      }

      // Handle standard CRUD entities
      const entityApi = apiMap[item.entity_type]
      if (!entityApi) {
        synced.push(item.id)
        continue
      }

      if (item.action === 'create') {
        // For videos: refresh stale IDs + upload files before sending to server
        if (item.entity_type === 'videos') {
          // Re-read current record from SQLite — studio_id / performer_ids may have been
          // updated by changeId() when those entities were synced earlier in this loop
          const fresh = await window.db.videos.getById(item.entity_id)
          if (fresh) {
            if (fresh.studio_id != null) payload.studio_id = fresh.studio_id
            const freshPerformerIds = await window.db.videos.getPerformerIds(item.entity_id)
            if (freshPerformerIds?.length) payload.performer_ids = freshPerformerIds
          }

          // If studio_id still doesn't exist on the server, auto-create it
          if (payload.studio_id) {
            try {
              await studioApi.getById(payload.studio_id)
            } catch (e) {
              if (e?.response?.status === 404) {
                const studio = await window.db.studios.getById(payload.studio_id)
                if (studio?.name) {
                  try {
                    const res = await studioApi.create({ name: studio.name })
                    const serverId = res.data?.data?.id || res.data?.id
                    if (serverId) {
                      if (serverId !== payload.studio_id) {
                        await window.db.studios.update(payload.studio_id, { id: serverId })
                      }
                      payload.studio_id = serverId
                    }
                  } catch { payload.studio_id = null }
                } else {
                  payload.studio_id = null
                }
              }
            }
          }

          // Upload local video file → get S3 URL → store in video_path (local_video_path stays)
          const localVideo = payload.local_video_path
          if (localVideo && isLocalPath(localVideo) && !payload.video_path) {
            try {
              const s3Url = await uploadLocalFile(localVideo, auth.token)
              if (s3Url) {
                payload.video_path = s3Url
                await window.db.videos.update(item.entity_id, { video_path: s3Url })
              }
            } catch (e) {
              console.warn('Video file upload failed, keeping local path:', e.message)
            }
          }
          // Upload local thumbnail → get S3 URL → store in thumbnail_path
          const localThumb = payload.local_thumbnail_path
          if (localThumb && isLocalPath(localThumb) && !payload.thumbnail_path) {
            try {
              const s3Url = await uploadLocalFile(localThumb, auth.token)
              if (s3Url) {
                payload.thumbnail_path = s3Url
                await window.db.videos.update(item.entity_id, { thumbnail_path: s3Url })
              }
            } catch (e) {
              console.warn('Thumbnail upload failed, keeping local path:', e.message)
            }
          }
        }

        const response = await entityApi.create(payload)
        // Remap local ID to the server-assigned ID
        if (response.data?.id && response.data.id !== item.entity_id) {
          await window.db.changeId(item.entity_type, item.entity_id, response.data.id)
        }
      } else if (item.action === 'update') {
        try {
          await entityApi.update(item.entity_id, payload)
        } catch (updateErr) {
          if (updateErr?.response?.status === 404) {
            // Record doesn't exist on server yet — create it instead
            const response = await entityApi.create({ ...payload, id: item.entity_id })
            if (response.data?.id && response.data.id !== item.entity_id) {
              await window.db.changeId(item.entity_type, item.entity_id, response.data.id)
            }
          } else {
            throw updateErr
          }
        }
      } else if (item.action === 'delete') {
        try {
          await entityApi.delete(item.entity_id)
        } catch (deleteErr) {
          // 404 means it never made it to the server — treat as already deleted
          if (deleteErr?.response?.status !== 404) throw deleteErr
        }
      }

      synced.push(item.id)
    } catch (err) {
      const status = err?.response?.status
      if (status && status >= 400 && status < 500 && status !== 404) {
        // 4xx (except 404) = server rejected the payload — retrying won't help
        console.warn(`Sync marking failed ${status} for ${item.entity_type}:${item.entity_id}`, err?.response?.data)
        failed.push(item.id)
      } else {
        console.error(`Sync push failed for ${item.entity_type}:${item.entity_id}`, err)
        // Network error or 5xx — keep in queue for retry
      }
    }
  }

  if (synced.length) {
    await window.db.syncQueue.markSynced(synced)
  }
  if (failed.length) {
    await window.db.syncQueue.markFailed(failed)
  }
}

// Helper: fetch all pages and report progress per step
async function fetchAllPages(apiFn, params = {}, stepIndex, stepName) {
  const allItems = []
  let page = 1
  let total = 0

  updateProgress(stepIndex, stepName, 0, 0)

  while (true) {
    const res = await apiFn({ ...params, page, per_page: 100 })
    const items = res.data?.data || res.data || []
    const meta = res.data?.meta

    allItems.push(...items)
    total = meta?.total || allItems.length
    updateProgress(stepIndex, stepName, allItems.length, total)

    if (!meta || page >= meta.last_page) break
    page++
  }

  return allItems
}

export async function fixLocalPaths(videoDir, imageDir, logMsg, coverDir) {
  if (!videoDir && !imageDir && !coverDir) {
    logMsg('Local paths fixed: 0 videos updated')
    logMsg('Performer images fixed: 0 performers updated')
    return
  }

  const norm = (p) => (p || '').replace(/\//g, '\\').replace(/\\+$/, '')
  const allVideos = await window.db.videos.getAll({ limit: 99999 })
  const updates = []

  for (const video of allVideos) {
    const u = { id: video.id, local_video_path: null, local_thumbnail_path: null }

    // 1. Video path: {videoDirectory}\Video Media\{fileName}
    if (video.local_video_path && videoDir && video.video_type !== 'picture') {
      const fileName = norm(video.local_video_path).split('\\').pop()
      const newPath = norm(videoDir) + '\\Video Media\\' + fileName
      if (norm(video.local_video_path).toLowerCase() !== newPath.toLowerCase())
        u.local_video_path = newPath
    }

    // 2. Cover photo: {imageDirectory}\Cover Photo\{fileName}
    if (video.local_thumbnail_path && imageDir) {
      const fileName = norm(video.local_thumbnail_path).split('\\').pop()
      const newPath = norm(imageDir) + '\\Cover Photo\\' + fileName
      if (norm(video.local_thumbnail_path).toLowerCase() !== newPath.toLowerCase())
        u.local_thumbnail_path = newPath
    }

    // 3. Picture set folder: {imageDirectory}\Picture Media\{title}
    if (video.video_type === 'picture' && imageDir && video.title) {
      const newPath = norm(imageDir) + '\\Picture Media\\' + video.title
      if (!video.local_video_path || norm(video.local_video_path).toLowerCase() !== newPath.toLowerCase())
        u.local_video_path = newPath
    }

    if (u.local_video_path || u.local_thumbnail_path) updates.push(u)
  }

  if (updates.length) await window.db.videos.bulkUpdateLocalPaths(updates)
  logMsg(`Local paths fixed: ${updates.length} videos updated`)

  // 4. Performer headshots: {coverDirectory}\Cover Photo\{fileName}
  if (coverDir) {
    const allPerformers = await window.db.performers.getAll({ limit: 99999 })
    const perfUpdates = []
    for (const p of allPerformers) {
      if (!p.profile_image_path) continue
      const fileName = norm(p.profile_image_path).split('\\').pop()
      const newPath = norm(coverDir) + '\\Cover Photo\\' + fileName
      if (norm(p.profile_image_path).toLowerCase() !== newPath.toLowerCase())
        perfUpdates.push({ id: p.id, profile_image_path: newPath })
    }
    if (perfUpdates.length) await window.db.performers.bulkUpdateProfileImagePaths(perfUpdates)
    logMsg(`Performer images fixed: ${perfUpdates.length} performers updated`)
  } else {
    logMsg('Performer images fixed: 0 performers updated (no cover directory set)')
  }
}

// Pull latest data from server into local SQLite
export async function pullFromServer() {
  syncProgress.active = true
  syncProgress.log = []
  syncProgress.error = null
  syncProgress.percent = 0

  try {
    // Get last sync timestamp — only pull what changed since then
    const lastSyncMeta = await window.db.syncQueue.getSyncMeta('pull')
    const lastSync = lastSyncMeta?.last_synced_at || null
    const syncParams = lastSync ? { updated_since: lastSync } : {}
    const syncStartedAt = new Date().toISOString()
    const isFirstSync = !lastSync

    logMsg(isFirstSync ? 'Starting initial data install...' : `Checking for updates since ${new Date(lastSync).toLocaleString()}...`)

    // Step 1: Categories
    logMsg('Downloading categories...')
    const categories = await fetchAllPages((p) => categoryApi.getAll(p), syncParams, 1, 'categories')
    if (categories.length) await window.db.categories.bulkInsert(categories)
    logMsg(`Categories: ${categories.length} records`)

    // Step 2: Studios
    logMsg('Downloading studios...')
    const studios = await fetchAllPages((p) => studioApi.getAll(p), syncParams, 2, 'studios')
    if (studios.length) await window.db.studios.bulkInsert(studios)
    logMsg(`Studios: ${studios.length} records`)

    // Step 3: Performers
    logMsg('Downloading performers...')
    const performers = await fetchAllPages((p) => performerApi.getAll(p), syncParams, 3, 'performers')
    if (performers.length) await window.db.performers.bulkInsert(performers)
    logMsg(`Performers: ${performers.length} records`)

    // Step 4: Videos
    logMsg('Downloading videos...')
    const videos = await fetchAllPages((p) => videoApi.getAll(p), syncParams, 4, 'videos')
    if (videos.length) await window.db.videos.bulkInsert(videos)
    logMsg(`Videos: ${videos.length} records`)

    // Step 4b: Download thumbnails to local imageDirectory
    const settingsStore = useSettingsStore()
    await settingsStore.load()
    const imageDir = settingsStore.imageDirectory
    if (imageDir && videos.length) {
      logMsg('Downloading thumbnails to local directory...')
      let thumbCount = 0
      for (const video of videos) {
        if (video.thumbnail_path && video.thumbnail_path.startsWith('http') && !video.local_thumbnail_path) {
          try {
            const localPath = await window.api.downloadUrlToDir(video.thumbnail_path, imageDir)
            await window.db.videos.update(video.id, { local_thumbnail_path: localPath })
            thumbCount++
          } catch {
            // skip failed thumbnails
          }
        }
      }
      logMsg(`Thumbnails saved: ${thumbCount}`)
    }

    // Save sync timestamp
    await window.db.syncQueue.setSyncMeta('pull', syncStartedAt)
    await window.db.syncQueue.setSyncMeta('full', syncStartedAt)
    await window.db.syncQueue.clearSynced()

    syncProgress.percent = 100
    logMsg('Main data sync complete!')
  } catch (err) {
    // Network unreachable / no internet → continue offline silently
    // Use err.request (HTTP request was attempted) to distinguish real network errors
    // from local JS/SQLite errors (which also have !err.response but are NOT network issues)
    const isNetworkError = err.code === 'ERR_NETWORK' ||
      err.code === 'ECONNREFUSED' || err.code === 'ECONNABORTED' ||
      err.message === 'Network Error' ||
      err.message?.toLowerCase().includes('network') ||
      err.message?.toLowerCase().includes('timeout') ||
      (err.request != null && !err.response)
    if (isNetworkError) {
      logMsg('No connection — continuing with local data.')
      syncProgress.percent = 100
    } else {
      logMsg(`Sync error: ${err.message}`)
      syncProgress.percent = 100
      console.error('Pull from server failed:', err)
    }
  }

  // Step 5: Favorites + Watch History — runs ALWAYS (outside main try/catch)
  const auth = useAuthStore()
  const userId = auth.user?.id
  if (userId) {
    try { if (auth.user) await window.db.users.upsert(auth.user) } catch {}
    updateProgress(5, 'favorites', 0, 0)
    logMsg(`Syncing favorites for user #${userId}...`)
    try {
      const favRes = await favoriteApi.getVideos()
      const favItems = favRes.data?.data || []
      const favIds = favItems.map(f => f.video_id || f.id)
      logMsg(`Favorites from server: ${favItems.length} (ids: ${favIds.join(',')})`)
      console.log('[SYNC] Favorites from server:', favItems.length, 'ids:', favIds)
      if (favItems.length) await window.db.favorites.bulkInsertVideos(userId, favItems)
      const favRows = await window.db.favorites.getVideos(userId)
      logMsg(`Favorites in SQLite (after JOIN): ${favRows.length}`)
      console.log('[SYNC] Favorites in SQLite (after JOIN):', favRows.length, favRows)
    } catch (e) {
      logMsg(`Favorites sync error: ${e.message}`)
      console.error('[SYNC] Favorites error:', e)
    }

    try {
      const perfFavRes = await favoriteApi.getPerformers()
      const perfFavItems = perfFavRes.data?.data || []
      if (perfFavItems.length) await window.db.favorites.bulkInsertPerformers(userId, perfFavItems)
      logMsg(`Performer favorites from server: ${perfFavItems.length}`)
    } catch (e) {
      logMsg(`Performer favorites sync error: ${e.message}`)
    }

    logMsg('Syncing watch history...')
    try {
      const histItems = []
      let page = 1
      while (true) {
        const res = await watchHistoryApi.getAll({ per_page: 100, page })
        const items = res.data?.data || []
        histItems.push(...items)
        const meta = res.data?.meta
        if (!meta || page >= meta.last_page) break
        page++
      }
      const histIds = histItems.map(h => h.video_id)
      logMsg(`Watch history from server: ${histItems.length} (ids: ${histIds.join(',')})`)
      console.log('[SYNC] Watch history from server:', histItems.length, 'ids:', histIds)
      if (histItems.length) await window.db.watchHistory.bulkInsert(userId, histItems)
      const histRows = await window.db.watchHistory.getAll(userId, 'all')
      logMsg(`Watch history in SQLite (after JOIN): ${histRows.length}`)
      console.log('[SYNC] Watch history in SQLite (after JOIN):', histRows.length, histRows)
    } catch (e) {
      logMsg(`Watch history sync error: ${e.message}`)
      console.error('[SYNC] Watch history error:', e)
    }

    // Full diagnostic summary
    try {
      const d = await window.db.debug(userId)
      logMsg(`--- DIAGNOSTIC ---`)
      logMsg(`Videos in DB: ${d.videos}`)
      logMsg(`Favorites raw: ${d.favRaw} | with video JOIN: ${d.favJoin}`)
      logMsg(`Watch history raw: ${d.histRaw} | with video JOIN: ${d.histJoin}`)
      console.log('[DIAGNOSTIC] Videos in DB:', d.videos)
      console.log('[DIAGNOSTIC] Favorites raw:', d.favRaw, '| with video JOIN:', d.favJoin)
      console.log('[DIAGNOSTIC] Watch history raw:', d.histRaw, '| with video JOIN:', d.histJoin)
      if (d.favRaw > 0 && d.favJoin === 0) {
        logMsg(`ID MISMATCH! fav video_ids: [${d.favIds}]`)
        logMsg(`Videos table ids sample: [${d.vidSample}]`)
        console.warn('[DIAGNOSTIC] ID MISMATCH! fav video_ids:', d.favIds, '| videos sample:', d.vidSample)
      }
      if (d.histRaw > 0 && d.histJoin === 0) {
        logMsg(`Watch history ID MISMATCH!`)
        console.warn('[DIAGNOSTIC] Watch history ID MISMATCH!')
      }
      logMsg(`------------------`)
    } catch (e) {
      logMsg(`Diagnostic error: ${e.message}`)
      console.error('[DIAGNOSTIC] error:', e)
    }
  } else {
    logMsg('Skipping favorites/watch history — no user ID')
  }

  logMsg('All done!')
  syncProgress.percent = 100

  // Refresh in-memory stores
  try {
    const favoritesStore = useFavoritesStore()
    const watchHistoryStore = useWatchHistoryStore()
    await Promise.all([
      favoritesStore.loadFavoriteVideos(),
      favoritesStore.loadFavoritePerformers(),
      watchHistoryStore.loadAll('in_progress')
    ])
  } catch {
    // Non-critical
  }

  syncProgress.active = false
}

async function isApiReachable() {
  try {
    const origin = new URL(api.defaults.baseURL).origin
    const controller = new AbortController()
    const tid = setTimeout(() => controller.abort(), 3000)
    await fetch(origin, { method: 'HEAD', signal: controller.signal, cache: 'no-store' })
    clearTimeout(tid)
    return true
  } catch {
    return false
  }
}

// Push every local record to the server (metadata only — no file uploads).
// Order: categories → studios → performers → videos (full first, scenes after).
// After uploading, does a full pull so local IDs stay in sync with server.
export async function pushAllLocalToServer() {
  syncProgress.active = true
  syncProgress.title = 'Uploading Local Library...'
  syncProgress.log = []
  syncProgress.error = null
  syncProgress.percent = 0
  syncProgress.totalSteps = 4

  const getServerId = (res) => res.data?.data?.id || res.data?.id || null

  // Try create first. On 409 (already exists), fall back to update so local wins.
  // Returns the server-assigned ID, or null on unrecoverable error.
  const createOrUpdate = async (api, localId, payload) => {
    try {
      const res = await api.create(payload)
      return getServerId(res)
    } catch (e) {
      if (e?.response?.status === 409) {
        // Server already has this record — get its ID from the error body if available,
        // otherwise fall back to the local ID and attempt an update.
        const existingId = e?.response?.data?.data?.id || e?.response?.data?.id || localId
        await api.update(existingId, payload)
        return existingId
      }
      throw e
    }
  }

  try {
    // Step 1: Categories
    updateProgress(1, 'categories', 0, 0)
    logMsg('Uploading categories...')
    const localCategories = await window.db.categories.getAll()
    let catCount = 0
    for (const cat of localCategories) {
      try {
        const serverId = await createOrUpdate(categoryApi, cat.id, { id: cat.id, name: cat.name, slug: cat.slug, description: cat.description })
        if (serverId && serverId !== cat.id) await window.db.changeId('categories', cat.id, serverId)
        catCount++
      } catch (e) {
        logMsg(`Category "${cat.name}" failed: ${e.message}`)
      }
      updateProgress(1, 'categories', catCount, localCategories.length)
    }
    logMsg(`Categories: ${catCount} of ${localCategories.length} uploaded`)

    // Step 2: Studios
    updateProgress(2, 'studios', 0, 0)
    logMsg('Uploading studios...')
    const localStudios = await window.db.studios.getAll({ limit: 99999 })
    let studioCount = 0
    for (const studio of localStudios) {
      try {
        const serverId = await createOrUpdate(studioApi, studio.id, { id: studio.id, name: studio.name, description: studio.description })
        if (serverId && serverId !== studio.id) await window.db.changeId('studios', studio.id, serverId)
        studioCount++
      } catch (e) {
        logMsg(`Studio "${studio.name}" failed: ${e.message}`)
      }
      updateProgress(2, 'studios', studioCount, localStudios.length)
    }
    logMsg(`Studios: ${studioCount} of ${localStudios.length} uploaded`)

    // Step 3: Performers
    updateProgress(3, 'performers', 0, 0)
    logMsg('Uploading performers...')
    const localPerformers = await window.db.performers.getAll({ limit: 99999 })
    let perfCount = 0
    for (const performer of localPerformers) {
      try {
        const payload = {
          id: performer.id,
          name: performer.name,
          is_active: performer.is_active,
          year_active: performer.year_active,
          profile_image_path: isLocalPath(performer.profile_image_path) ? null : (performer.profile_image_path || null),
          // backend expects attributes nested under the 'attributes' key
          attributes: {
            breast_size: performer.breast_size,
            hair_color: performer.hair_color,
            hair_length: performer.hair_length,
            eye_color: performer.eye_color,
            ethnicity: performer.ethnicity,
            body_type: performer.body_type,
            height_cm: performer.height_cm,
            tattoos: performer.tattoos,
            piercings: performer.piercings,
          },
        }
        const serverId = await createOrUpdate(performerApi, performer.id, payload)
        if (serverId && serverId !== performer.id) await window.db.changeId('performers', performer.id, serverId)
        perfCount++
      } catch (e) {
        logMsg(`Performer "${performer.name}" failed: ${e.message}`)
      }
      updateProgress(3, 'performers', perfCount, localPerformers.length)
    }
    logMsg(`Performers: ${perfCount} of ${localPerformers.length} uploaded`)

    // Step 4: Videos — parent/full videos first so parent_video_id refs resolve
    updateProgress(4, 'videos', 0, 0)
    logMsg('Uploading videos...')
    const allLocalVideos = await window.db.videos.getAll({ limit: 99999 })
    const sortedVideos = [
      ...allLocalVideos.filter(v => !v.parent_video_id),
      ...allLocalVideos.filter(v => !!v.parent_video_id),
    ]
    let videoCount = 0
    for (const video of sortedVideos) {
      try {
        const fresh = await window.db.videos.getById(video.id)
        const freshPerformerIds = await window.db.videos.getPerformerIds(video.id)
        const v = fresh || video
        const payload = {
          id: video.id,
          title: v.title,
          alternative_title: v.alternative_title,
          slug: v.slug,
          description: v.description,
          synopsis: v.synopsis,
          category_id: v.category_id,
          studio_id: v.studio_id,
          performer_ids: freshPerformerIds || [],
          video_path: isLocalPath(v.video_path) ? null : (v.video_path || null),
          thumbnail_path: isLocalPath(v.thumbnail_path) ? null : (v.thumbnail_path || null),
          file_size: v.file_size,
          duration: v.duration,
          mime_type: v.mime_type,
          is_published: v.is_published,
          published_at: v.published_at,
          video_type: v.video_type,
          parent_video_id: v.parent_video_id,
          scene_number: v.scene_number,
          topic: v.topic,
          location: v.location,
          distributor: v.distributor,
          cast_scene: v.cast_scene,
          clothing: v.clothing,
          cumshot_location: v.cumshot_location,
          keywords: v.keywords,
          is_interracial: v.is_interracial,
          is_lesbian: v.is_lesbian,
          gender: v.gender,
          ethnicity: v.ethnicity,
          iafd_link: v.iafd_link,
          director: v.director,
          country_of_origin: v.country_of_origin,
          quality: v.quality,
          start_time_seconds: v.start_time_seconds ?? null,
          end_time_seconds: v.end_time_seconds ?? null,
        }
        const serverId = await createOrUpdate(videoApi, video.id, payload)
        if (serverId && serverId !== video.id) await window.db.changeId('videos', video.id, serverId)
        videoCount++
      } catch (e) {
        logMsg(`Video "${video.title}" failed: ${e.message}`)
      }
      updateProgress(4, 'videos', videoCount, sortedVideos.length)
    }
    logMsg(`Videos: ${videoCount} of ${sortedVideos.length} uploaded`)

    logMsg('Upload complete! Pulling back from server to confirm IDs...')
    await window.db.syncQueue.clearSyncMeta()
  } catch (err) {
    logMsg(`Upload error: ${err.message}`)
    syncProgress.error = err.message
    console.error('pushAllLocalToServer failed:', err)
    syncProgress.active = false
    syncProgress.title = 'Syncing Data...'
    return
  }

  // Pull server state back so local IDs are authoritative
  syncProgress.title = 'Syncing Data...'
  await pullFromServer()
}

export async function fullSync() {
  if (await isApiReachable()) {
    await pushPendingChanges()
  }
  await pullFromServer()
}
