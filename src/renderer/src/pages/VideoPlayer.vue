<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useWatchHistoryStore } from '../stores/watchHistory.js'
import { useAuthStore } from '../stores/auth.js'
import { isOnline } from '../services/syncOrchestrator.js'
import { useSettingsStore } from '../stores/settings.js'

const route = useRoute()
const router = useRouter()
const watchHistoryStore = useWatchHistoryStore()
const authStore = useAuthStore()
const settingsStore = useSettingsStore()

const video = ref(null)
const loading = ref(true)
const videoEl = ref(null)
const videoError = ref(false)
const relocating = ref(false)
const resumeAt = ref(0) // seconds to seek to on first load
let progressTimer = null

// Extract just the filename from a URL or path
function getFilename(p) {
  if (!p) return ''
  return p.replace(/\\/g, '/').split('/').filter(Boolean).pop() || ''
}

// Convert local file path to file:// URL for Electron
function toFileUrl(path) {
  if (!path) return ''
  if (path.startsWith('http') || path.startsWith('file://')) return path
  const normalized = path.replace(/\\/g, '/')
  const encoded = normalized.split('/').map(seg =>
    /^[a-zA-Z]:$/.test(seg) ? seg : encodeURIComponent(seg)
  ).join('/')
  return 'file:///' + encoded
}

// 's3' = streaming from network, 'local' = playing from disk
const sourceMode = computed(() => {
  if (isOnline.value && video.value?.video_path?.startsWith('http')) return 's3'
  return 'local'
})

const videoSrc = computed(() => {
  const v = video.value
  if (!v) return ''

  // Online + S3 URL → stream directly
  if (isOnline.value && v.video_path?.startsWith('http')) {
    return v.video_path
  }

  // Offline (or no S3 URL yet) → prefer explicit local copy
  if (v.local_video_path) {
    return toFileUrl(v.local_video_path)
  }

  // Fallback: derive local path from videoDirectory + S3 filename
  if (v.video_path?.startsWith('http')) {
    const filename = getFilename(v.video_path)
    const dir = settingsStore.videoDirectory
    if (!dir || !filename) return ''
    const localPath = dir.replace(/\\/g, '/').replace(/\/$/, '') + '/' + filename
    return toFileUrl(localPath)
  }

  // video_path is already a bare local path (legacy)
  return v.video_path ? toFileUrl(v.video_path) : ''
})

// The human-readable path that was tried (shown in the error message)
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

onMounted(async () => {
  const id = route.params.id
  try {
    video.value = await window.db.videos.getById(Number(id))
  } finally {
    loading.value = false
  }

  // Load saved watch position (for resuming)
  try {
    const userId = authStore.user?.id
    if (userId) {
      const history = await window.db.watchHistory.getByVideoId(userId, Number(id))
      if (history && !history.completed && history.watch_time_seconds > 5) {
        resumeAt.value = history.watch_time_seconds
      }
    }
  } catch { /* not critical */ }

  // Save progress every 5 seconds
  progressTimer = setInterval(async () => {
    const el = videoEl.value
    if (!el || el.paused || !video.value) return
    const pct = el.duration ? Math.round((el.currentTime / el.duration) * 100) : 0
    await watchHistoryStore.updateProgress(video.value.id, Math.round(el.currentTime), pct >= 95)
  }, 5000)
})

onUnmounted(async () => {
  clearInterval(progressTimer)
  // Save final position when navigating away
  const el = videoEl.value
  if (el && video.value && el.currentTime > 1) {
    const pct = el.duration ? Math.round((el.currentTime / el.duration) * 100) : 0
    await watchHistoryStore.updateProgress(video.value.id, Math.round(el.currentTime), pct >= 95)
  }
})

function handleLoadedMetadata() {
  if (resumeAt.value > 0 && videoEl.value) {
    videoEl.value.currentTime = resumeAt.value
    resumeAt.value = 0 // only seek once
  }
}

function handleVideoError() {
  // Only flag error in local mode — S3 errors are connectivity issues
  if (sourceMode.value === 'local') {
    videoError.value = true
  }
}

async function browseForFile() {
  relocating.value = true
  try {
    const filePath = await window.api.selectFile([
      { name: 'Videos', extensions: ['mp4', 'mkv', 'avi', 'mov', 'wmv', 'flv', 'm4v', 'webm'] }
    ])
    if (!filePath) return

    // Save the new path to local DB
    await window.db.videos.update(video.value.id, { local_video_path: filePath })
    // Update reactive record so videoSrc recomputes
    video.value = { ...video.value, local_video_path: filePath }
    videoError.value = false
  } finally {
    relocating.value = false
  }
}

async function handleEnded() {
  if (!video.value) return
  await watchHistoryStore.updateProgress(video.value.id, Math.round(videoEl.value?.duration || 0), true)
}

function goBack() {
  router.back()
}
</script>

<template>
  <div class="fixed inset-0 bg-black flex flex-col">
    <!-- Loading -->
    <div v-if="loading" class="flex-1 flex items-center justify-center">
      <div class="w-10 h-10 border-4 border-indigo-400 border-t-transparent rounded-full animate-spin" />
    </div>

    <!-- No path at all -->
    <div v-else-if="!videoSrc" class="flex-1 flex flex-col items-center justify-center gap-4 text-white">
      <svg class="w-16 h-16 text-indigo-400/40" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" d="M15.75 10.5l4.72-4.72a.75.75 0 011.28.53v11.38a.75.75 0 01-1.28.53l-4.72-4.72M4.5 18.75h9a2.25 2.25 0 002.25-2.25v-9A2.25 2.25 0 0013.5 5.25h-9A2.25 2.25 0 002.25 7.5v9A2.25 2.25 0 004.5 18.75z" />
      </svg>
      <p class="text-lg font-semibold text-white/70">No video file linked to this media.</p>
      <p class="text-sm text-white/40">Add a file path in the media editor.</p>
      <button
        class="mt-4 px-6 py-2.5 bg-indigo-700 hover:bg-indigo-600 text-white font-semibold rounded-lg transition"
        @click="goBack"
      >Go Back</button>
    </div>

    <!-- Player -->
    <template v-else>
      <!-- Top bar — part of flex flow, no overlap -->
      <div class="flex items-center gap-4 px-6 py-3 bg-black/80 shrink-0">
        <button
          class="flex items-center gap-2 text-white/80 hover:text-white transition"
          @click="goBack"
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

      <video
        ref="videoEl"
        :src="videoSrc"
        class="flex-1 w-full min-h-0 object-contain"
        :class="{ 'hidden': videoError }"
        controls
        autoplay
        @loadedmetadata="handleLoadedMetadata"
        @ended="handleEnded"
        @error="handleVideoError"
      />

      <!-- File not found overlay (local mode only) -->
      <div
        v-if="videoError"
        class="flex-1 flex flex-col items-center justify-center gap-5 text-white px-6"
      >
        <!-- Warning icon -->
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

        <!-- Actions -->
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
            class="px-5 py-2.5 bg-white/10 hover:bg-white/20 text-white font-semibold rounded-lg transition"
            @click="goBack"
          >
            Go Back
          </button>
        </div>
      </div>
    </template>
  </div>
</template>
