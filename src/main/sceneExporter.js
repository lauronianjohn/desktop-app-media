import { spawn } from 'child_process'
import path from 'path'
import ffmpegStatic from 'ffmpeg-static'

const _ffmpegRaw = typeof ffmpegStatic === 'string' ? ffmpegStatic : ffmpegStatic.path
const FFMPEG = _ffmpegRaw && _ffmpegRaw.includes('app.asar')
  ? path.join(process.resourcesPath, 'ffmpeg.exe')
  : _ffmpegRaw

/**
 * Cut a single scene from the source file.
 * Video is re-encoded with libx264 ultrafast for frame-accurate cuts (no blur,
 * no keyframe boundary drift). Audio is stream-copied for speed.
 *
 * @param {string} filePath   Absolute path to the source mp4
 * @param {{ id, title, startSeconds, endSeconds }} scene
 * @param {(pct: number) => void} [onProgress]  0–100
 * @returns {Promise<string>}  Absolute path of the written file
 */
export function exportScene(filePath, scene, onProgress) {
  const dir = path.dirname(filePath)
  const base = path.basename(filePath, path.extname(filePath))
  const num = String(scene.id).padStart(3, '0')
  // Always output as .mp4 for maximum compatibility
  const outputPath = path.join(dir, `${base}_scene_${num}.mp4`)
  const duration = scene.endSeconds - scene.startSeconds

  return new Promise((resolve, reject) => {
    const args = [
      // Fast input seek
      '-ss', String(scene.startSeconds),
      '-i', filePath,
      // Duration of the output clip
      '-t', String(duration),
      // Re-encode video for frame-accurate cut (no keyframe drift, no blur)
      '-c:v', 'libx264',
      '-preset', 'ultrafast',
      '-crf', '17',
      // Stream copy audio (fast, no quality loss)
      '-c:a', 'copy',
      // Video + audio only
      '-map', '0:v:0',
      '-map', '0:a?',
      // Carry over global metadata
      '-map_metadata', '0',
      // Override title and type
      '-metadata', `title=${scene.title}`,
      '-metadata', 'media_type=scene',
      // MP4 faststart for playback
      '-movflags', '+faststart',
      // Overwrite without prompting
      '-y',
      outputPath
    ]

    const proc = spawn(FFMPEG, args)

    let stderr = ''
    proc.stderr.on('data', (chunk) => {
      const text = chunk.toString()
      stderr += text

      if (onProgress && duration > 0) {
        const m = text.match(/time=(\d{2}):(\d{2}):(\d{2}[.,]\d+)/)
        if (m) {
          const elapsed = parseInt(m[1]) * 3600 + parseInt(m[2]) * 60 + parseFloat(m[3])
          onProgress(Math.min(100, Math.round((elapsed / duration) * 100)))
        }
      }
    })

    proc.on('close', (code) => {
      if (code !== 0) return reject(new Error(`FFmpeg exited ${code}\n${stderr}`))
      resolve(outputPath)
    })

    proc.on('error', reject)
  })
}

/**
 * Export every scene in sequence, reporting per-scene progress.
 *
 * @param {string} filePath
 * @param {Array<{id, title, startSeconds, endSeconds}>} scenes
 * @param {(sceneId: number, pct: number) => void} [onProgress]
 * @returns {Promise<Array<{id, title, outputPath}>>}
 */
export async function exportAllScenes(filePath, scenes, onProgress) {
  const results = []
  for (const scene of scenes) {
    const outputPath = await exportScene(
      filePath,
      scene,
      onProgress ? (pct) => onProgress(scene.id, pct) : undefined
    )
    results.push({ id: scene.id, title: scene.title, outputPath })
  }
  return results
}
