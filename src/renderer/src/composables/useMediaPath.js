import { isOnline } from '../services/syncOrchestrator.js'
import { useSettingsStore } from '../stores/settings.js'

function getFilename(p) {
  if (!p) return ''
  return p.replace(/\\/g, '/').split('/').filter(Boolean).pop() || ''
}

function toFileUrl(path) {
  if (!path) return ''
  if (path.startsWith('http') || path.startsWith('file://')) return path
  const normalized = path.replace(/\\/g, '/')
  // Encode each segment — preserve drive letter (e.g. "D:"), encode spaces/special chars
  const encoded = normalized.split('/').map(seg =>
    /^[a-zA-Z]:$/.test(seg) ? seg : encodeURIComponent(seg)
  ).join('/')
  return 'file:///' + encoded
}

export function useMediaPath() {
  const settingsStore = useSettingsStore()

  /**
   * Resolve a thumbnail / image path.
   * Accepts (remotePath, localPath) — remotePath = S3/http URL, localPath = local file path.
   * Also accepts a single string for backward compatibility.
   * Online  → prefer S3 URL; Offline → use localPath or imageDirectory lookup
   */
  function resolveImagePath(remotePath, localPath = null) {
    const path = remotePath || localPath
    if (!path) return ''
    if (isOnline.value && path.startsWith('http')) return path
    if (path.startsWith('http')) {
      // Offline: try coverDirectory first, then imageDirectory
      const filename = getFilename(path)
      const coverDir = settingsStore.coverDirectory
      if (coverDir && filename) {
        return toFileUrl(coverDir.replace(/\\/g, '/').replace(/\/$/, '') + '/Cover Photo/' + filename)
      }
      const dir = settingsStore.imageDirectory
      if (dir && filename) {
        return toFileUrl(dir.replace(/\\/g, '/').replace(/\/$/, '') + '/' + filename)
      }
      // Fall back to explicit local path
      return localPath ? toFileUrl(localPath) : ''
    }
    return toFileUrl(path)
  }

  /**
   * Resolve a video file path.
   * Accepts (remotePath, localPath) — remotePath = S3/http URL, localPath = local file path.
   */
  function resolveVideoPath(remotePath, localPath = null) {
    const path = remotePath || localPath
    if (!path) return ''
    if (isOnline.value && path.startsWith('http')) return path
    if (path.startsWith('http')) {
      const filename = getFilename(path)
      const dir = settingsStore.videoDirectory
      if (dir && filename) {
        return toFileUrl(dir.replace(/\\/g, '/').replace(/\/$/, '') + '/' + filename)
      }
      return localPath ? toFileUrl(localPath) : ''
    }
    return toFileUrl(path)
  }

  /**
   * Returns the raw OS path of the local video file (no file:// prefix).
   * Used for fs.existsSync checks via IPC.
   */
  function resolveLocalVideoPath(remotePath, localPath = null) {
    if (localPath) return localPath
    if (!remotePath) return null
    if (remotePath.startsWith('http')) {
      const filename = getFilename(remotePath)
      const dir = settingsStore.videoDirectory
      if (!dir || !filename) return null
      return dir.replace(/\/$/, '').replace(/\\$/, '') + '\\' + filename
    }
    return remotePath
  }

  return { resolveImagePath, resolveVideoPath, resolveLocalVideoPath }
}
