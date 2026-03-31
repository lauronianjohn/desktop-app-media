import { ref } from 'vue'

/**
 * useSceneDetector
 *
 * Manages scene detection and cutting via IPC.
 * No UI assumptions — all state is reactive refs you wire up yourself.
 *
 * Prerequisites:
 *   preload/index.js must expose:
 *     window.api.scene.detect(filePath, threshold?)   → { success, scenes } | { success, error }
 *     window.api.scene.cut(filePath, scenes)          → { success, results } | { success, error }
 *   window.electron.ipcRenderer.on is available (provided by @electron-toolkit/preload)
 */
export function useSceneDetector() {
  /** @type {import('vue').Ref<Array<{id,title,startSeconds,endSeconds,startTime,endTime}>>} */
  const scenes = ref([])

  /** @type {import('vue').Ref<Array<{id,title,outputPath}>>} */
  const results = ref([])

  /** Per-scene export progress: { [sceneId]: 0–100 } */
  const progress = ref({})

  const detecting = ref(false)
  const cutting = ref(false)

  /** Last error message, or null */
  const error = ref(null)

  /**
   * Run FFmpeg scene detection on a local video file.
   *
   * @param {string} filePath  Absolute path to the source mp4
   * @param {number} [threshold=0.4]  0.0 (very sensitive) – 1.0 (almost nothing detected)
   */
  async function detect(filePath, threshold = 0.4, minDurationSeconds = 0) {
    detecting.value = true
    error.value = null
    scenes.value = []

    try {
      const res = await window.api.scene.detect(filePath, threshold, minDurationSeconds)
      if (!res.success) throw new Error(res.error)
      scenes.value = res.scenes
    } catch (e) {
      error.value = e.message
    } finally {
      detecting.value = false
    }
  }

  /**
   * Cut all detected scenes (or a custom subset) into separate files.
   * Progress for each scene is updated in `progress` as it runs.
   *
   * @param {string} filePath
   * @param {typeof scenes.value} [scenesToCut]  Defaults to all detected scenes
   */
  async function cut(filePath, scenesToCut = scenes.value) {
    cutting.value = true
    error.value = null
    results.value = []
    progress.value = {}

    // @electron-toolkit/preload wraps ipcRenderer.on to return a disposer
    const stopListening = window.electron.ipcRenderer.on(
      'scene:cut-progress',
      (_event, { sceneId, pct }) => {
        progress.value = { ...progress.value, [sceneId]: pct }
      }
    )

    try {
      // Strip Vue Proxy wrappers — Electron IPC requires plain serializable objects
      const plainScenes = JSON.parse(JSON.stringify(scenesToCut))
      const res = await window.api.scene.cut(filePath, plainScenes)
      if (!res.success) throw new Error(res.error)
      results.value = res.results
    } catch (e) {
      error.value = e.message
    } finally {
      cutting.value = false
      if (typeof stopListening === 'function') stopListening()
    }
  }

  return {
    // state
    scenes,
    results,
    progress,
    detecting,
    cutting,
    error,
    // actions
    detect,
    cut
  }
}
