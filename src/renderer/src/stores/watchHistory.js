import { defineStore } from 'pinia'
import { ref } from 'vue'
import { useAuthStore } from './auth.js'
import { watchHistoryApi } from '../services/watchHistoryApi.js'
import { isOnline } from '../services/syncOrchestrator.js'

export const useWatchHistoryStore = defineStore('watchHistory', () => {
  const items = ref([])

  function getUserId() {
    const auth = useAuthStore()
    return auth.user?.id
  }

  async function loadAll(filter = 'all') {
    const userId = getUserId()
    if (!userId) return
    items.value = await window.db.watchHistory.getAll(userId, filter)
  }

  async function getInProgress() {
    const userId = getUserId()
    if (!userId) return []
    return await window.db.watchHistory.getAll(userId, 'in_progress')
  }

  async function updateProgress(videoId, watchTimeSeconds, completed = false) {
    const userId = getUserId()
    if (!userId) return
    await window.db.watchHistory.upsert(userId, videoId, {
      watch_time_seconds: watchTimeSeconds,
      completed
    })
    if (isOnline.value) {
      try {
        await watchHistoryApi.update(videoId, { video_id: videoId, watch_time_seconds: watchTimeSeconds, completed })
        await loadAll()
        return
      } catch { /* fall through to queue */ }
    }
    await window.db.syncQueue.add('watch_history', videoId, 'update', {
      video_id: videoId,
      watch_time_seconds: watchTimeSeconds,
      completed
    })
    await loadAll()
  }

  async function remove(videoId) {
    const userId = getUserId()
    if (!userId) return
    await window.db.watchHistory.delete(userId, videoId)
    items.value = items.value.filter((h) => h.video_id !== videoId)
    if (isOnline.value) {
      try { await watchHistoryApi.delete(videoId); return } catch { /* fall through */ }
    }
    await window.db.syncQueue.add('watch_history', videoId, 'delete', { video_id: videoId })
  }

  async function clearAll() {
    const userId = getUserId()
    if (!userId) return
    await window.db.watchHistory.clear(userId)
    items.value = []
    if (isOnline.value) {
      try { await watchHistoryApi.clear(); return } catch { /* fall through */ }
    }
    await window.db.syncQueue.add('watch_history', 0, 'delete', { clear_all: true })
  }

  return { items, loadAll, getInProgress, updateProgress, remove, clearAll }
})
