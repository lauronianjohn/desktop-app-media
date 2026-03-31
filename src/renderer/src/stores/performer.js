import { defineStore } from 'pinia'
import { ref } from 'vue'
import { pushAfterWrite } from '../services/syncOrchestrator.js'

export const usePerformerStore = defineStore('performer', () => {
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
      items.value = await window.db.performers.getAll(filters)
      total.value = await window.db.performers.count(filters)
    } finally {
      loading.value = false
    }
  }

  async function getById(id) {
    return await window.db.performers.getById(id)
  }

  async function create(data) {
    const created = await window.db.performers.create(data)
    items.value.unshift(created)
    await window.db.syncQueue.add('performers', created.id, 'create', data)
    pushAfterWrite()
    return created
  }

  async function update(id, data) {
    await window.db.performers.update(id, data)
    const idx = items.value.findIndex((p) => p.id === id)
    if (idx !== -1) items.value[idx] = { ...items.value[idx], ...data }
    await window.db.syncQueue.add('performers', id, 'update', data)
    pushAfterWrite()
  }

  async function remove(id) {
    await window.db.performers.delete(id)
    items.value = items.value.filter((p) => p.id !== id)
    await window.db.syncQueue.add('performers', id, 'delete', {})
    pushAfterWrite()
  }

  return { items, loading, total, loadAll, getById, create, update, remove, saveFilterState, popFilterState }
})
