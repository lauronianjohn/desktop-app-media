import { ref } from 'vue'

/**
 * useLensSearch
 *
 * Handles file picking, SerpAPI Google Lens IPC call, and result state.
 * No UI assumptions — wire up the returned refs yourself.
 *
 * Prerequisites:
 *   preload must expose window.api.selectFile(filters)
 *   ipcMain must handle 'lens:search' → { success, results } | { success: false, error }
 */
export function useLensSearch() {
  /** @type {import('vue').Ref<Array<{title,link,source,thumbnail}>>} */
  const results = ref([])

  const loading = ref(false)

  /** Last error message, or null */
  const error = ref(null)

  /** Absolute path of the image the user picked */
  const selectedFile = ref(null)

  async function _invoke(filePath, apiKey, imgbbKey) {
    loading.value = true
    error.value = null
    results.value = []
    try {
      const res = await window.electron.ipcRenderer.invoke('lens:search', { filePath, apiKey, imgbbKey })
      if (!res.success) throw new Error(res.error)
      results.value = res.results
    } catch (e) {
      error.value = e.message
    } finally {
      loading.value = false
    }
  }

  /**
   * Open a file picker, then run the lens search.
   *
   * @param {string} apiKey     SerpAPI API key
   * @param {string} imgbbKey   imgbb API key (free at api.imgbb.com)
   */
  async function pickAndSearch(apiKey, imgbbKey) {
    const filePath = await window.api.selectFile([
      { name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'] }
    ])
    if (!filePath) return
    selectedFile.value = filePath
    await _invoke(filePath, apiKey, imgbbKey)
  }

  /**
   * Run the lens search directly on a known file path.
   *
   * @param {string} filePath  Absolute path to the local image
   * @param {string} apiKey    SerpAPI API key
   * @param {string} imgbbKey  imgbb API key
   */
  async function search(filePath, apiKey, imgbbKey) {
    selectedFile.value = filePath
    await _invoke(filePath, apiKey, imgbbKey)
  }

  function reset() {
    results.value = []
    error.value = null
    selectedFile.value = null
  }

  return {
    results,
    loading,
    error,
    selectedFile,
    pickAndSearch,
    search,
    reset
  }
}
