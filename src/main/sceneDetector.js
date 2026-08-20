import { spawn } from 'child_process'
import path from 'path'
import fs from 'fs'
import ffmpegStatic from 'ffmpeg-static'
import ffprobeStatic from 'ffprobe-static'

// If the static path is inside app.asar (packaged), redirect to extraResources copy
function resolvebin(staticPath, exeName) {
  if (staticPath && staticPath.includes('app.asar')) {
    return path.join(process.resourcesPath, exeName)
  }
  return staticPath
}

const FFMPEG = resolvebin(
  typeof ffmpegStatic === 'string' ? ffmpegStatic : ffmpegStatic.path,
  'ffmpeg.exe'
)
const FFPROBE = resolvebin(ffprobeStatic.path, 'ffprobe.exe')

// PySceneDetect standalone exe path
function getPySceneDetectExe() {
  // Packaged: lives in resources/
  const packed = path.join(process.resourcesPath, 'scene_detect.exe')
  if (fs.existsSync(packed)) return packed
  // Dev: built into resources/ folder in project root
  const dev = path.join(process.cwd(), 'resources', 'scene_detect.exe')
  if (fs.existsSync(dev)) return dev
  return null
}

const DEFAULT_THRESHOLD = 0.6 // 0.0–1.0: lower = more sensitive

function toTimeString(totalSeconds) {
  const h = Math.floor(totalSeconds / 3600)
  const m = Math.floor((totalSeconds % 3600) / 60)
  const s = (totalSeconds % 60).toFixed(3).padStart(6, '0')
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${s}`
}

export function getDuration(filePath) {
  return new Promise((resolve, reject) => {
    const proc = spawn(FFPROBE, [
      '-v', 'quiet',
      '-print_format', 'json',
      '-show_format',
      filePath
    ])
    let stdout = ''
    proc.stdout.on('data', (chunk) => { stdout += chunk })
    proc.on('close', (code) => {
      if (code !== 0) return reject(new Error('ffprobe failed to read duration'))
      try {
        const { format } = JSON.parse(stdout)
        resolve(parseFloat(format.duration))
      } catch {
        reject(new Error('ffprobe returned invalid JSON'))
      }
    })
    proc.on('error', reject)
  })
}

/**
 * Detect scenes using PySceneDetect (AI-based, much more accurate).
 * Returns same format as detectScenesFFmpeg.
 */
function detectScenesWithPySceneDetect(filePath, threshold, minDurationSeconds, exePath) {
  return new Promise((resolve, reject) => {
    const proc = spawn(exePath, [
      filePath,
      String(threshold),
      String(minDurationSeconds)
    ])

    let stdout = ''
    let stderr = ''
    proc.stdout.on('data', (chunk) => { stdout += chunk.toString() })
    proc.stderr.on('data', (chunk) => { stderr += chunk.toString() })

    proc.on('close', (code) => {
      try {
        const result = JSON.parse(stdout.trim())
        if (!result.success) return reject(new Error(result.error || 'PySceneDetect failed'))
        resolve(result.scenes)
      } catch {
        reject(new Error(stderr || `PySceneDetect exited with code ${code}`))
      }
    })

    proc.on('error', reject)
  })
}

/**
 * Fallback: detect scenes using FFmpeg pixel-diff method.
 */
async function detectScenesFFmpeg(filePath, threshold, minDurationSeconds) {
  const duration = await getDuration(filePath)

  const sceneBoundaries = await new Promise((resolve, reject) => {
    const proc = spawn(FFMPEG, [
      '-i', filePath,
      '-filter:v', `select='gt(scene,${threshold})',showinfo`,
      '-vsync', 'drop',
      '-an',
      '-f', 'null',
      '-'
    ])

    let stderr = ''
    proc.stderr.on('data', (chunk) => { stderr += chunk.toString() })

    proc.on('close', () => {
      const boundaries = [0]
      const re = /\[Parsed_showinfo[^\]]*\].*?pts_time:([\d.]+)/g
      let match
      while ((match = re.exec(stderr)) !== null) {
        const t = parseFloat(match[1])
        if (t > 0.5) boundaries.push(parseFloat(t.toFixed(3)))
      }
      resolve(boundaries)
    })

    proc.on('error', reject)
  })

  let filteredBoundaries = [0]
  if (minDurationSeconds > 0) {
    for (const b of sceneBoundaries.slice(1)) {
      if (b - filteredBoundaries[filteredBoundaries.length - 1] >= minDurationSeconds) {
        filteredBoundaries.push(b)
      }
    }
  } else {
    filteredBoundaries = sceneBoundaries
  }

  return filteredBoundaries.map((start, i) => {
    const end = i < filteredBoundaries.length - 1
      ? filteredBoundaries[i + 1]
      : parseFloat(duration.toFixed(3))
    return {
      id: i + 1,
      title: `Scene ${i + 1}`,
      startSeconds: start,
      endSeconds: end,
      startTime: toTimeString(start),
      endTime: toTimeString(end)
    }
  })
}

/**
 * Detect scene boundaries. Uses PySceneDetect if available, falls back to FFmpeg.
 *
 * @param {string} filePath  Absolute path to the source video
 * @param {number} threshold Scene change sensitivity (0.0–1.0, default 0.6)
 * @param {number} minDurationSeconds  Minimum scene duration in seconds
 * @returns {Promise<Array<{id, title, startSeconds, endSeconds, startTime, endTime}>>}
 */
export async function detectScenes(filePath, threshold = DEFAULT_THRESHOLD, minDurationSeconds = 0) {
  const pyExe = getPySceneDetectExe()
  if (pyExe) {
    return await detectScenesWithPySceneDetect(filePath, threshold, minDurationSeconds, pyExe)
  }
  throw new Error('scene_detect.exe not found in resources. Run build-scene-detector.bat first.')

  // FFmpeg fallback (disabled — uncomment to re-enable)
  // return detectScenesFFmpeg(filePath, threshold, minDurationSeconds)
}
