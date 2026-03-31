import { defineStore } from 'pinia'
import { ref } from 'vue'
import { pushAfterWrite } from '../services/syncOrchestrator.js'

export const useMediaStore = defineStore('media', () => {
  const items = ref([])
  const loading = ref(false)
  const total = ref(0)
  const savedFilterState = ref(null)

  function saveFilterState(state) {
    savedFilterState.value = state
  }

  function popFilterState() {
    const s = savedFilterState.value
    savedFilterState.value = null
    return s
  }

  async function loadAll(filters = {}) {
    loading.value = true
    try {
      items.value = await window.db.videos.getAll(filters)
      total.value = await window.db.videos.count(filters)
    } finally {
      loading.value = false
    }
  }

  async function getById(id) {
    return await window.db.videos.getById(id)
  }

  async function create(data) {
    const created = await window.db.videos.create(data)
    items.value.unshift(created)
    await window.db.syncQueue.add('videos', created.id, 'create', data)
    pushAfterWrite()
    return created
  }

  async function update(id, data) {
    await window.db.videos.update(id, data)
    const idx = items.value.findIndex((m) => m.id === id)
    if (idx !== -1) items.value[idx] = { ...items.value[idx], ...data }
    await window.db.syncQueue.add('videos', id, 'update', data)
    pushAfterWrite()
  }

  async function remove(id) {
    await window.db.videos.delete(id)
    items.value = items.value.filter((m) => m.id !== id)
    await window.db.syncQueue.add('videos', id, 'delete', {})
    pushAfterWrite()
  }

  return { items, loading, total, loadAll, getById, create, update, remove, saveFilterState, popFilterState }
})
