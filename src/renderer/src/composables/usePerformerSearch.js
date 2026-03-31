import { ref } from 'vue'

/**
 * usePerformerSearch
 *
 * Handles performer name input, IPC call to 'performer:search',
 * and exposes result/loading/error state.
 *
 * Returned data shape matches AddActress / EditActress fields:
 *   name, birthdate, bio, height_cm, breast_size, hair_color, hair_length,
 *   eye_color, ethnicity, body_type, tattoos[], piercings[], photo_url,
 *   genre, socials { instagram, twitter, facebook, youtube }
 */
export function usePerformerSearch() {
  /** The name typed by the user */
  const query = ref('')

  /**
   * Structured performer data returned from the scraper.
   * null until a successful search completes.
   * @type {import('vue').Ref<object|null>}
   */
  const result = ref(null)

  const loading = ref(false)

  /** Error message string, or null when no error */
  const error = ref(null)

  /**
   * Run a search. Accepts an optional name override; otherwise uses `query.value`.
   * @param {string} [nameOverride]
   */
  async function search(nameOverride) {
    const name = (nameOverride !== undefined ? nameOverride : query.value).trim()
    if (!name) return

    loading.value = true
    error.value = null
    result.value = null

    try {
      const res = await window.electron.ipcRenderer.invoke('performer:search', name)
      if (!res.success) throw new Error(res.error || 'Search failed')
      result.value = res.data
    } catch (e) {
      error.value = e.message
    } finally {
      loading.value = false
    }
  }

  /** Clear all state */
  function reset() {
    query.value = ''
    result.value = null
    error.value = null
  }

  return {
    query,
    result,
    loading,
    error,
    search,
    reset
  }
}
