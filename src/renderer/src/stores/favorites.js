import { defineStore } from 'pinia'
import { ref } from 'vue'
import { useAuthStore } from './auth.js'
import { favoriteApi } from '../services/favoriteApi.js'
import { isOnline } from '../services/syncOrchestrator.js'

// Reads always come from local SQLite (populated during SyncScreen on login).
// Writes: SQLite first, then API directly if online. If offline or API fails, queued for later sync.

export const useFavoritesStore = defineStore('favorites', () => {
  const favoriteVideos = ref([])
  const favoritePerformers = ref([])

  function getUserId() {
    const auth = useAuthStore()
    return auth.user?.id
  }

  // ─── Videos ──────────────────────────────────────────────────────────────

  async function loadFavoriteVideos() {
    const userId = getUserId()
    if (!userId) return
    favoriteVideos.value = await window.db.favorites.getVideos(userId)
  }

  async function toggleVideoFavorite(videoId) {
    const userId = getUserId()
    if (!userId) return

    const isFav = favoriteVideos.value.some((v) => v.id === videoId)

    // 1. Optimistic UI update immediately
    if (isFav) {
      favoriteVideos.value = favoriteVideos.value.filter((v) => v.id !== videoId)
    } else {
      favoriteVideos.value = [...favoriteVideos.value, { id: videoId }]
    }

    try {
      // 2. Write to local SQLite first
      if (isFav) {
        await window.db.favorites.removeVideo(userId, videoId)
      } else {
        await window.db.favorites.addVideo(userId, videoId)
        // Replace stub with full video data from SQLite
        const full = await window.db.videos.getById(videoId)
        if (full) {
          favoriteVideos.value = [
            ...favoriteVideos.value.filter((v) => v.id !== videoId),
            full
          ]
        }
      }

      // 3. Call API directly if online
      if (isOnline.value) {
        try {
          if (isFav) {
            await favoriteApi.removeVideo(videoId)
          } else {
            await favoriteApi.addVideo(videoId)
          }
          return // API succeeded — no need to queue
        } catch {
          // API failed — fall through to queue
        }
      }

      // 4. Queue for sync (offline or API failed)
      await window.db.syncQueue.add(
        'favorite_videos',
        videoId,
        isFav ? 'delete' : 'create',
        { video_id: videoId }
      )
    } catch (err) {
      console.error('[favorites] toggleVideoFavorite failed:', err)
      // Revert optimistic update on error
      if (isFav) {
        favoriteVideos.value = [...favoriteVideos.value, { id: videoId }]
      } else {
        favoriteVideos.value = favoriteVideos.value.filter((v) => v.id !== videoId)
      }
    }
  }

  // ─── Performers ───────────────────────────────────────────────────────────

  async function loadFavoritePerformers() {
    const userId = getUserId()
    if (!userId) return
    favoritePerformers.value = await window.db.favorites.getPerformers(userId)
  }

  async function togglePerformerFavorite(performerId) {
    const userId = getUserId()
    if (!userId) return

    const isFav = favoritePerformers.value.some((p) => p.id === performerId)

    // 1. Optimistic UI update
    if (isFav) {
      favoritePerformers.value = favoritePerformers.value.filter((p) => p.id !== performerId)
    } else {
      favoritePerformers.value = [...favoritePerformers.value, { id: performerId }]
    }

    try {
      // 2. Write to local SQLite first
      if (isFav) {
        await window.db.favorites.removePerformer(userId, performerId)
      } else {
        await window.db.favorites.addPerformer(userId, performerId)
        const full = await window.db.performers.getById(performerId)
        if (full) {
          favoritePerformers.value = [
            ...favoritePerformers.value.filter((p) => p.id !== performerId),
            full
          ]
        }
      }

      // 3. Call API directly if online
      if (isOnline.value) {
        try {
          if (isFav) {
            await favoriteApi.removePerformer(performerId)
          } else {
            await favoriteApi.addPerformer(performerId)
          }
          return
        } catch {
          // API failed — fall through to queue
        }
      }

      // 4. Queue for sync (offline or API failed)
      await window.db.syncQueue.add(
        'favorite_performers',
        performerId,
        isFav ? 'delete' : 'create',
        { performer_id: performerId }
      )
    } catch (err) {
      console.error('[favorites] togglePerformerFavorite failed:', err)
      // Revert optimistic update on error
      if (isFav) {
        favoritePerformers.value = [...favoritePerformers.value, { id: performerId }]
      } else {
        favoritePerformers.value = favoritePerformers.value.filter((p) => p.id !== performerId)
      }
    }
  }

  async function isVideoFavorited(videoId) {
    return favoriteVideos.value.some((v) => v.id === videoId)
  }

  function patchVideo(updated) {
    const idx = favoriteVideos.value.findIndex(v => v.id === updated.id)
    if (idx !== -1) favoriteVideos.value[idx] = { ...favoriteVideos.value[idx], ...updated }
  }

  return {
    favoriteVideos, favoritePerformers,
    loadFavoriteVideos, toggleVideoFavorite, isVideoFavorited, patchVideo,
    loadFavoritePerformers, togglePerformerFavorite
  }
})
