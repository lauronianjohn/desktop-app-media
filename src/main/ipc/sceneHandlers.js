import { ipcMain } from 'electron'
import { detectScenes, getDuration } from '../sceneDetector.js'
import { exportAllScenes } from '../sceneExporter.js'

/**
 * Drop-in registration — call once from your main.js:
 *
 *   import { registerSceneHandlers } from './ipc/sceneHandlers.js'
 *   registerSceneHandlers()
 */
export function registerSceneHandlers() {
  /**
   * Detect scene boundaries in a video file.
   *
   * Invoke:  window.api.scene.detect(filePath, threshold?)
   * Returns: { success, scenes } | { success: false, error }
   *
   * scenes: Array<{ id, title, startSeconds, endSeconds, startTime, endTime }>
   */
  ipcMain.handle('scene:detect', async (_event, { filePath, threshold, minDurationSeconds }) => {
    try {
      const scenes = await detectScenes(filePath, threshold, minDurationSeconds)
      return { success: true, scenes }
    } catch (err) {
      return { success: false, error: err.message }
    }
  })

  /**
   * Cut every scene in the provided list and write files next to the source.
   *
   * Invoke:  window.api.scene.cut(filePath, scenes)
   * Returns: { success, results } | { success: false, error }
   *
   * results: Array<{ id, title, outputPath }>
   *
   * Progress events are sent back on 'scene:cut-progress':
   *   { sceneId: number, pct: number }   (pct = 0–100)
   * Subscribe in the renderer via window.electron.ipcRenderer.on('scene:cut-progress', cb)
   */
  ipcMain.handle('scene:cut', async (event, { filePath, scenes }) => {
    try {
      const results = await exportAllScenes(filePath, scenes, (sceneId, pct) => {
        event.sender.send('scene:cut-progress', { sceneId, pct })
      })
      return { success: true, results }
    } catch (err) {
      return { success: false, error: err.message }
    }
  })

  /**
   * Get video duration in seconds via ffprobe.
   * Invoke: window.api.getVideoDuration(filePath)
   * Returns: number (seconds) or null on failure
   */
  ipcMain.handle('video:get-duration', async (_event, filePath) => {
    try {
      return await getDuration(filePath)
    } catch {
      return null
    }
  })
}
