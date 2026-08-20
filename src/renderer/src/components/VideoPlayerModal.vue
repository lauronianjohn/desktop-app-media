<script setup>
import { ref, computed, watch, nextTick, onUnmounted } from 'vue'
import { useWatchHistoryStore } from '../stores/watchHistory.js'
import { useAuthStore } from '../stores/auth.js'
import { isOnline } from '../services/syncOrchestrator.js'
import { useSettingsStore } from '../stores/settings.js'

const props = defineProps({
  videoId: { type: Number, default: null },
  show: { type: Boolean, default: false }
})

const emit = defineEmits(['close'])

const watchHistoryStore = useWatchHistoryStore()
const authStore = useAuthStore()
const settingsStore = useSettingsStore()

const video = ref(null)
const loading = ref(false)
const videoEl = ref(null)
const videoError = ref(false)   // file not found / network error
const codecError = ref(false)   // file exists but codec unsupported
const relocating = ref(false)
const resumeAt = ref(0)
let progressTimer = null

function getFilename(p) {
  if (!p) return ''
  return p.replace(/\\/g, '/').split('/').filter(Boolean).pop() || ''
}

function toFileUrl(path) {
  if (!path) return ''
  if (path.startsWith('http') || path.startsWith('file://')) return path
  const normalized = path.replace(/\\/g, '/')
  const encoded = normalized.split('/').map(seg =>
    /^[a-zA-Z]:$/.test(seg) ? seg : encodeURIComponent(seg)
  ).join('/')
  return 'file:///' + encoded
}

const sourceMode = computed(() => {
  if (isOnline.value && video.value?.video_path?.startsWith('http')) return 's3'
  return 'local'
})

// Formats Electron/Chromium cannot reliably decode
const UNSUPPORTED_EXTS = new Set(['wmv', 'mpg', 'mpeg', 'asf', 'rm', 'rmvb'])
const maybeUnsupported = computed(() => {
  const path = video.value?.local_video_path || video.value?.video_path || ''
  const ext = path.split('.').pop()?.toLowerCase()
  return UNSUPPORTED_EXTS.has(ext)
})

const videoSrc = computed(() => {
  const v = video.value
  if (!v) return ''
  if (isOnline.value && v.video_path?.startsWith('http')) return v.video_path
  if (v.local_video_path) return toFileUrl(v.local_video_path)
  if (v.video_path?.startsWith('http')) {
    const filename = getFilename(v.video_path)
    const dir = settingsStore.videoDirectory
    if (!dir || !filename) return ''
    return toFileUrl(dir.replace(/\\/g, '/').replace(/\/$/, '') + '/' + filename)
  }
  return v.video_path ? toFileUrl(v.video_path) : ''
})

const triedPath = computed(() => {
  const v = video.value
  if (!v) return ''
  if (v.local_video_path) return v.local_video_path
  if (v.video_path?.startsWith('http')) {
    const filename = getFilename(v.video_path)
    const dir = settingsStore.videoDirectory
    return dir ? `${dir}\\${filename}` : filename
  }
  return v.video_path || ''
})

async function loadVideo(id) {
  if (!id) return
  loading.value = true
  video.value = null
  videoError.value = false
  codecError.value = false
  resumeAt.value = 0
  try {
    video.value = await window.db.videos.getById(Number(id))
  } finally {
    loading.value = false
  }

  try {
    const userId = authStore.user?.id
    if (userId) {
      const history = await window.db.watchHistory.getByVideoId(userId, Number(id))
      if (history && !history.completed && history.watch_time_seconds > 5) {
        resumeAt.value = history.watch_time_seconds
      }
    }
  } catch { /* not critical */ }
}

function startProgressTimer() {
  clearInterval(progressTimer)
  progressTimer = setInterval(async () => {
    const el = videoEl.value
    if (!el || el.paused || !video.value) return
    const pct = el.duration ? Math.round((el.currentTime / el.duration) * 100) : 0
    await watchHistoryStore.updateProgress(video.value.id, Math.round(el.currentTime), pct >= 95)
  }, 5000)
}

function stopProgressTimer() {
  clearInterval(progressTimer)
  progressTimer = null
}

async function savePosition() {
  const el = videoEl.value
  if (el && video.value && el.currentTime > 1) {
    const pct = el.duration ? Math.round((el.currentTime / el.duration) * 100) : 0
    await watchHistoryStore.updateProgress(video.value.id, Math.round(el.currentTime), pct >= 95)
  }
}

watch(() => props.videoId, (id) => {
  if (id && props.show) loadVideo(id)
})

watch(() => props.show, async (visible) => {
  if (visible && props.videoId) {
    await loadVideo(props.videoId)
    startProgressTimer()
  } else {
    await savePosition()
    stopProgressTimer()
    video.value = null
    videoError.value = false
  }
})

onUnmounted(() => {
  stopProgressTimer()
})

function applySceneStart() {
  const el = videoEl.value
  if (!el) return
  const startAt = video.value?.start_time_seconds
  if (startAt != null && startAt > 0) {
    el.currentTime = startAt
  } else if (resumeAt.value > 0) {
    el.currentTime = resumeAt.value
    resumeAt.value = 0
  }
}

async function handleLoadedMetadata() {
  applySceneStart()
  try { await videoEl.value?.play() } catch { /* autoplay policy */ }
}

function handleTimeUpdate() {
  const el = videoEl.value
  if (!el || !video.value?.end_time_seconds) return
  if (el.currentTime >= video.value.end_time_seconds) {
    el.pause()
    el.currentTime = video.value.start_time_seconds ?? 0
  }
}

// When video record changes but src is the same file (all scenes share the parent path),
// loadedmetadata won't re-fire — seek explicitly and resume play.
watch(video, (v) => {
  if (!v) return
  nextTick(async () => {
    applySceneStart()
    const el = videoEl.value
    if (el && el.readyState >= 1) {
      try { await el.play() } catch { /* autoplay policy */ }
    }
  })
})

function handleVideoError() {
  if (sourceMode.value !== 'local') return
  const code = videoEl.value?.error?.code
  // code 3 = MEDIA_ERR_DECODE, code 4 = MEDIA_ERR_SRC_NOT_SUPPORTED — file exists, codec unsupported
  if (code === 3 || code === 4) {
    codecError.value = true
  } else {
    videoError.value = true
  }
}

async function handleEnded() {
  if (!video.value) return
  await watchHistoryStore.updateProgress(video.value.id, Math.round(videoEl.value?.duration || 0), true)
}

async function browseForFile() {
  relocating.value = true
  try {
    const filePath = await window.api.selectFile([
      { name: 'Videos', extensions: ['mp4', 'mkv', 'avi', 'mov', 'wmv', 'flv', 'm4v', 'webm', 'mpg', 'mpeg'] }
    ])
    if (!filePath) return
    await window.db.videos.update(video.value.id, { local_video_path: filePath })
    video.value = { ...video.value, local_video_path: filePath }
    videoError.value = false
    codecError.value = false
  } finally {
    relocating.value = false
  }
}

async function close() {
  await savePosition()
  stopProgressTimer()
  emit('close')
}

function openInExternalPlayer() {
  const path = video.value?.local_video_path || ''
  if (path) window.api.openPath(path)
}
</script>

<template>
  <Teleport to="body">
    <div v-if="show" class="fixed inset-0 bg-black flex flex-col z-[500]">
      <!-- Loading -->
      <div v-if="loading" class="flex-1 flex items-center justify-center">
        <div class="w-10 h-10 border-4 border-indigo-400 border-t-transparent rounded-full animate-spin" />
      </div>

      <!-- No path at all -->
      <div v-else-if="!videoSrc && !loading" class="flex-1 flex flex-col items-center justify-center gap-4 text-white">
        <svg class="w-16 h-16 text-indigo-400/40" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" d="M15.75 10.5l4.72-4.72a.75.75 0 011.28.53v11.38a.75.75 0 01-1.28.53l-4.72-4.72M4.5 18.75h9a2.25 2.25 0 002.25-2.25v-9A2.25 2.25 0 0013.5 5.25h-9A2.25 2.25 0 002.25 7.5v9A2.25 2.25 0 004.5 18.75z" />
        </svg>
        <p class="text-lg font-semibold text-white/70">No video file linked to this media.</p>
        <p class="text-sm text-white/40">Add a file path in the media editor.</p>
        <button
          class="mt-4 px-6 py-2.5 bg-indigo-700 hover:bg-indigo-600 text-white font-semibold rounded-lg transition"
          @click="close"
        >Go Back</button>
      </div>

      <!-- Player -->
      <template v-else-if="!loading">
        <!-- Top bar -->
        <div class="flex items-center gap-4 px-6 py-3 bg-black/80 shrink-0">
          <button
            class="flex items-center gap-2 text-white/80 hover:text-white transition"
            @click="close"
          >
            <svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" d="M10.5 19.5L3 12m0 0l7.5-7.5M3 12h18" />
            </svg>
            <span class="text-sm font-medium">Back</span>
          </button>
          <h1 class="text-white font-semibold text-base truncate">{{ video?.title }}</h1>
          <span
            v-if="sourceMode === 's3'"
            class="ml-auto shrink-0 text-xs px-2 py-0.5 rounded-full bg-green-500/70 text-white"
          >☁ Streaming</span>
          <span
            v-else
            class="ml-auto shrink-0 text-xs px-2 py-0.5 rounded-full bg-blue-500/70 text-white"
          >⬛ Local</span>
        </div>

        <!-- Codec warning for formats Electron cannot decode -->
        <div v-if="maybeUnsupported && !videoError" class="shrink-0 flex items-center gap-3 px-4 py-2 bg-amber-500/20 border-b border-amber-500/30">
          <svg class="w-4 h-4 text-amber-400 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
          </svg>
          <span class="text-xs text-amber-300 flex-1">This <span class="font-semibold">.{{ (video?.local_video_path || video?.video_path || '').split('.').pop().toUpperCase() }}</span> file uses an older format. If the video appears black or does not play, use "Open in External Player" (e.g. VLC).</span>
          <button
            class="shrink-0 flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-500/30 hover:bg-amber-500/50 text-amber-200 text-xs font-semibold transition"
            @click="openInExternalPlayer"
          >
            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" d="M13.5 6H5.25A2.25 2.25 0 003 8.25v10.5A2.25 2.25 0 005.25 21h10.5A2.25 2.25 0 0018 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25" />
            </svg>
            Open in External Player
          </button>
        </div>

        <video
          ref="videoEl"
          :src="videoSrc"
          class="flex-1 w-full min-h-0 object-contain"
          :class="{ 'hidden': videoError || codecError }"
          controls
          @loadedmetadata="handleLoadedMetadata"
          @timeupdate="handleTimeUpdate"
          @ended="handleEnded"
          @error="handleVideoError"
        />

        <!-- File not found overlay -->
        <div
          v-if="videoError"
          class="flex-1 flex flex-col items-center justify-center gap-5 text-white px-6"
        >
          <div class="w-20 h-20 rounded-full bg-red-500/15 flex items-center justify-center">
            <svg class="w-10 h-10 text-red-400" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
            </svg>
          </div>
          <div class="text-center">
            <p class="text-xl font-semibold text-white">File Not Found</p>
            <p class="text-sm text-white/50 mt-1">Could not load the video at this path:</p>
            <p class="mt-2 text-xs text-white/30 font-mono bg-white/5 rounded-lg px-4 py-2 max-w-lg break-all">
              {{ triedPath || videoSrc }}
            </p>
          </div>
          <div class="flex gap-3 mt-2">
            <button
              class="flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-lg transition disabled:opacity-50"
              :disabled="relocating"
              @click="browseForFile"
            >
              <svg v-if="!relocating" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M3.75 9.776c.112-.017.227-.026.344-.026h15.812c.117 0 .232.009.344.026m-16.5 0a2.25 2.25 0 00-1.883 2.542l.857 6a2.25 2.25 0 002.227 1.932H19.05a2.25 2.25 0 002.227-1.932l.857-6a2.25 2.25 0 00-1.883-2.542m-16.5 0V6A2.25 2.25 0 016 3.75h3.879a1.5 1.5 0 011.06.44l2.122 2.12a1.5 1.5 0 001.06.44H18A2.25 2.25 0 0120.25 9v.776" />
              </svg>
              <svg v-else class="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
                <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"/>
              </svg>
              {{ relocating ? 'Selecting...' : 'Browse for File' }}
            </button>
            <button
              v-if="triedPath || videoSrc"
              class="flex items-center gap-2 px-5 py-2.5 bg-white/10 hover:bg-white/20 text-white font-semibold rounded-lg transition"
              @click="openInExternalPlayer"
            >
              <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M13.5 6H5.25A2.25 2.25 0 003 8.25v10.5A2.25 2.25 0 005.25 21h10.5A2.25 2.25 0 0018 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25" />
              </svg>
              Open External
            </button>
            <button
              class="px-5 py-2.5 bg-white/10 hover:bg-white/20 text-white font-semibold rounded-lg transition"
              @click="close"
            >Go Back</button>
          </div>
        </div>

        <!-- Codec / format not supported overlay -->
        <div
          v-if="codecError"
          class="flex-1 flex flex-col items-center justify-center gap-5 text-white px-6"
        >
          <div class="w-20 h-20 rounded-full bg-amber-500/15 flex items-center justify-center">
            <svg class="w-10 h-10 text-amber-400" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" d="M3.375 19.5h17.25m-17.25 0a1.125 1.125 0 01-1.125-1.125M3.375 19.5h1.5C5.496 19.5 6 18.996 6 18.375m-3.75.125v-1.5A1.125 1.125 0 013.375 15.75m0 0h1.5m-1.5 0V9.75A1.125 1.125 0 014.5 8.625m15 10.875h-1.5c-.621 0-1.125-.504-1.125-1.125M18.75 19.5V9.75A1.125 1.125 0 0117.625 8.625m0 0H4.5m13.125 0V5.625c0-.621-.504-1.125-1.125-1.125H5.625c-.621 0-1.125.504-1.125 1.125v3" />
            </svg>
          </div>
          <div class="text-center max-w-lg">
            <p class="text-xl font-semibold text-white">This video format is not supported</p>
            <p class="text-base text-white/70 mt-3 leading-relaxed">
              The file <span class="text-amber-300 font-semibold">.{{ (video?.local_video_path || '').split('.').pop().toUpperCase() }}</span>
              uses an older video format that the built-in player cannot play.
            </p>
            <p class="text-sm text-white/50 mt-3 leading-relaxed">
              Click <span class="text-white font-semibold">"Open in External Player"</span> to watch it using your installed media player
              (e.g. VLC, Windows Media Player). The file is stored correctly — only the format is incompatible with the built-in viewer.
            </p>
            <p class="text-xs text-white/20 mt-4 font-mono bg-white/5 rounded-lg px-4 py-2 break-all">
              {{ triedPath }}
            </p>
          </div>
          <div class="flex gap-3 mt-2">
            <button
              class="flex items-center gap-2 px-6 py-2.5 bg-amber-500 hover:bg-amber-400 text-black font-semibold rounded-lg transition"
              @click="openInExternalPlayer"
            >
              <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M13.5 6H5.25A2.25 2.25 0 003 8.25v10.5A2.25 2.25 0 005.25 21h10.5A2.25 2.25 0 0018 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25" />
              </svg>
              Open in External Player
            </button>
            <button
              class="px-5 py-2.5 bg-white/10 hover:bg-white/20 text-white font-semibold rounded-lg transition"
              @click="close"
            >Go Back</button>
          </div>
        </div>
      </template>
    </div>
  </Teleport>
</template>
