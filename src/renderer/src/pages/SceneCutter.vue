<script setup>
import { ref, computed, reactive, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useToastStore } from '../stores/toast.js'
import { useMediaStore } from '../stores/media.js'

const route = useRoute()
const router = useRouter()
const toast = useToastStore()
const mediaStore = useMediaStore()

const video = ref(null)
const loading = ref(true)
const loadError = ref(null)

// Playback
const videoEl = ref(null)
const currentTime = ref(0)
const duration = ref(0)
const isPlaying = ref(false)

// Cut points — sorted array of seconds
const cutPoints = ref([])

// Undo / Redo history stacks
const history = ref([])
const future = ref([])

function saveHistory() {
  history.value.push([...cutPoints.value])
  future.value = []
}

function undo() {
  if (!history.value.length) return
  future.value.push([...cutPoints.value])
  cutPoints.value = history.value.pop()
}

function redo() {
  if (!future.value.length) return
  history.value.push([...cutPoints.value])
  cutPoints.value = future.value.pop()
}

// Per-scene custom titles indexed by scene index
const sceneTitles = reactive({})

// Per-scene performers — { [sceneIndex]: [{id, name}] }
// undefined means "use parent performers"
const scenePerformers = reactive({})
const allPerformers = ref([])
const parentPerformerObjects = ref([])
const perfPickerOpen = reactive({})
const perfSearch = reactive({})

function getScenePerformers(i) {
  return scenePerformers[i] !== undefined ? scenePerformers[i] : [...parentPerformerObjects.value]
}

function addScenePerformer(i, performer) {
  if (scenePerformers[i] === undefined) {
    scenePerformers[i] = [...parentPerformerObjects.value]
  }
  if (!scenePerformers[i].find(p => p.id === performer.id)) {
    scenePerformers[i] = [...scenePerformers[i], { id: performer.id, name: performer.name }]
  }
  perfSearch[i] = ''
  perfPickerOpen[i] = false
}

function removeScenePerformer(i, performerId) {
  if (scenePerformers[i] === undefined) {
    scenePerformers[i] = [...parentPerformerObjects.value]
  }
  scenePerformers[i] = scenePerformers[i].filter(p => p.id !== performerId)
}

function togglePerformerPicker(i) {
  perfPickerOpen[i] = !perfPickerOpen[i]
  if (!perfPickerOpen[i]) perfSearch[i] = ''
}

function filteredPerformers(i) {
  const q = (perfSearch[i] || '').toLowerCase()
  const added = new Set(getScenePerformers(i).map(p => p.id))
  return allPerformers.value.filter(p =>
    !added.has(p.id) && (!q || p.name.toLowerCase().includes(q))
  ).slice(0, 8)
}

// Saving
const cutting = ref(false)
const saveError = ref(null)

// Active / selected scene
const activeSceneIndex = ref(null)

function selectScene(i) {
  activeSceneIndex.value = activeSceneIndex.value === i ? null : i
  seekTo(scenes.value[i]?.startSeconds ?? 0)
}

// Parse "H:MM:SS" or "M:SS" → seconds
function parseTimeToSeconds(str) {
  if (!str) return null
  const parts = str.split(':').map(Number)
  if (parts.some(isNaN)) return null
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  return null
}

function updateSceneStart(sceneIndex, timeStr) {
  if (sceneIndex === 0) return // scene 0 always starts at 0
  const secs = parseTimeToSeconds(timeStr)
  if (secs == null || secs <= 0 || secs >= duration.value) return
  saveHistory()
  const updated = [...cutPoints.value]
  updated[sceneIndex - 1] = Math.round(secs * 10) / 10
  cutPoints.value = [...updated].sort((a, b) => a - b)
}

function updateSceneEnd(sceneIndex, timeStr) {
  if (sceneIndex >= scenes.value.length - 1) return // last scene ends at duration
  const secs = parseTimeToSeconds(timeStr)
  if (secs == null || secs <= 0 || secs >= duration.value) return
  saveHistory()
  const updated = [...cutPoints.value]
  updated[sceneIndex] = Math.round(secs * 10) / 10
  cutPoints.value = [...updated].sort((a, b) => a - b)
}

// Volume / mute
const volume = ref(1)       // 0.0 – 1.0
const muted = ref(false)

function toggleMute() {
  muted.value = !muted.value
  if (videoEl.value) videoEl.value.muted = muted.value
}

function setVolume(val) {
  volume.value = val
  if (videoEl.value) {
    videoEl.value.volume = val
    if (val === 0) {
      muted.value = true
      videoEl.value.muted = true
    } else if (muted.value) {
      muted.value = false
      videoEl.value.muted = false
    }
  }
}

// Drag state
const draggingIndex = ref(null)
const timelineEl = ref(null)

// ─── helpers ─────────────────────────────────────────────────────────────────

function toFileUrl(path) {
  if (!path) return ''
  if (path.startsWith('http') || path.startsWith('file://')) return path
  const normalized = path.replace(/\\/g, '/')
  const encoded = normalized.split('/').map(seg =>
    /^[a-zA-Z]:$/.test(seg) ? seg : encodeURIComponent(seg)
  ).join('/')
  return 'file:///' + encoded
}

function formatTime(seconds) {
  if (seconds == null || isNaN(seconds)) return '--:--'
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${m}:${String(s).padStart(2, '0')}`
}

// ─── scenes ──────────────────────────────────────────────────────────────────

const scenes = computed(() => {
  const pts = [0, ...cutPoints.value, duration.value]
  return pts.slice(0, -1).map((start, i) => ({
    id: i + 1,
    title: sceneTitles[i] || `Scene ${i + 1}`,
    startSeconds: start,
    endSeconds: pts[i + 1],
    startTime: formatTime(start),
    endTime: formatTime(pts[i + 1]),
  }))
})

function markCut() {
  const t = Math.round(currentTime.value * 10) / 10
  if (t <= 0 || t >= duration.value) return
  saveHistory()
  cutPoints.value = [...new Set([...cutPoints.value, t])].sort((a, b) => a - b)
}

function removeCutPoint(idx) {
  saveHistory()
  cutPoints.value = cutPoints.value.filter((_, i) => i !== idx)
}

function deleteScene(sceneIndex) {
  if (scenes.value.length <= 1) {
    toast.add('Cannot delete the only scene.', 'warning')
    return
  }
  if (!confirm(`Delete Scene ${sceneIndex + 1}? It will be merged with the adjacent scene. This can be undone.`)) return
  saveHistory()
  if (sceneIndex === 0) {
    cutPoints.value = cutPoints.value.slice(1)
  } else {
    cutPoints.value = cutPoints.value.filter((_, i) => i !== sceneIndex - 1)
  }
  toast.add(`Scene ${sceneIndex + 1} deleted. Press Undo (Ctrl+Z) to restore it.`, 'info')
}

function goBack() {
  if (cutPoints.value.length > 0) {
    if (!confirm('Go back? Your cut points have not been saved and will be lost.')) return
    toast.add('Left Scene Cutter — cut points were not saved.', 'warning')
  }
  router.push({ name: 'Media', query: { openVideo: route.params.id } })
}

// ─── playback ─────────────────────────────────────────────────────────────────

function togglePlay() {
  if (!videoEl.value) return
  isPlaying.value ? videoEl.value.pause() : videoEl.value.play()
}

function seekBy(delta) {
  if (!videoEl.value) return
  videoEl.value.currentTime = Math.max(0, Math.min(duration.value, videoEl.value.currentTime + delta))
}

function seekTo(seconds) {
  if (!videoEl.value) return
  videoEl.value.currentTime = Math.max(0, Math.min(duration.value, seconds))
}

// ─── video events ─────────────────────────────────────────────────────────────

function onTimeUpdate() { currentTime.value = videoEl.value?.currentTime || 0 }
function onLoadedMetadata() { duration.value = videoEl.value?.duration || 0 }
function onPlay() { isPlaying.value = true }
function onPause() { isPlaying.value = false }

// ─── timeline interaction ─────────────────────────────────────────────────────

function onTimelineClick(e) {
  if (draggingIndex.value !== null) return
  const rect = timelineEl.value.getBoundingClientRect()
  const ratio = (e.clientX - rect.left) / rect.width
  seekTo(ratio * duration.value)
}

function onMarkerMousedown(idx, e) {
  e.stopPropagation()
  draggingIndex.value = idx

  const onMove = (me) => {
    const rect = timelineEl.value.getBoundingClientRect()
    const ratio = Math.max(0.001, Math.min(0.999, (me.clientX - rect.left) / rect.width))
    const t = Math.round(ratio * duration.value * 10) / 10
    const updated = [...cutPoints.value]
    updated[idx] = t
    updated.sort((a, b) => a - b)
    cutPoints.value = updated
    draggingIndex.value = updated.indexOf(t)
  }

  const onUp = () => {
    draggingIndex.value = null
    window.removeEventListener('mousemove', onMove)
    window.removeEventListener('mouseup', onUp)
  }

  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp)
}

// ─── keyboard ─────────────────────────────────────────────────────────────────

function onKeydown(e) {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return
  switch (e.key) {
    case ' ':
      e.preventDefault()
      togglePlay()
      break
    case 'ArrowLeft':
      e.preventDefault()
      seekBy(e.shiftKey ? -0.033 : -5)
      break
    case 'ArrowRight':
      e.preventDefault()
      seekBy(e.shiftKey ? 0.033 : 5)
      break
    case 'c':
    case 'C':
      e.preventDefault()
      markCut()
      break
    case 'z':
    case 'Z':
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); undo() }
      break
    case 'y':
    case 'Y':
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); redo() }
      break
  }
}

// ─── save ─────────────────────────────────────────────────────────────────────

async function saveScenes() {
  if (scenes.value.length < 2) {
    toast.add('Add at least one cut point to create scenes.', 'warning')
    return
  }

  cutting.value = true
  saveError.value = null

  try {
    const parent = video.value
    let saved = 0

    for (let i = 0; i < scenes.value.length; i++) {
      const sceneInfo = scenes.value[i]
      const title = sceneInfo.title || `${parent.title} - Scene ${i + 1}`
      const slug = title.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '') + '-' + (i + 1) + '-' + Date.now()
      const performerIds = getScenePerformers(i).map(p => p.id)
      const dur = Math.round(sceneInfo.endSeconds - sceneInfo.startSeconds)

      try {
        console.log(`[SceneCutter] Saving Scene ${i + 1}: start=${sceneInfo.startSeconds}s end=${sceneInfo.endSeconds}s`)
        const created = await window.db.videos.create({
          title,
          slug,
          video_type: 'scene',
          parent_video_id: parent.id,
          scene_number: i + 1,
          local_video_path: parent.local_video_path,
          start_time_seconds: sceneInfo.startSeconds,
          end_time_seconds: sceneInfo.endSeconds,
          duration: dur,
          studio_id: parent.studio_id || null,
          distributor: parent.distributor || null,
          location: parent.location || null,
          topic: parent.topic || null,
          keywords: parent.keywords || null,
          ethnicity: parent.ethnicity || null,
          clothing: parent.clothing || null,
          cumshot_location: parent.cumshot_location || null,
          cast_scene: parent.cast_scene || null,
          is_interracial: parent.is_interracial || 0,
          is_lesbian: parent.is_lesbian || 0,
          country_of_origin: parent.country_of_origin || null,
          quality: parent.quality || null,
          director: parent.director || null,
          published_at: parent.published_at || null,
          is_published: 1,
        })

        if (performerIds.length) {
          await window.db.performers.setVideoPerformers(created.id, performerIds)
        }

        mediaStore.items.push(created)
        saved++
      } catch (e) {
        console.error('Failed to save scene to DB:', e)
      }
    }

    toast.add(`${saved} scene${saved !== 1 ? 's' : ''} saved!`, 'success')
    router.push({ name: 'Media', query: { openVideo: route.params.id } })
  } catch (e) {
    saveError.value = e.message
    toast.add('Error: ' + e.message, 'error')
  } finally {
    cutting.value = false
  }
}

// ─── lifecycle ────────────────────────────────────────────────────────────────

onMounted(async () => {
  document.addEventListener('keydown', onKeydown)
  try {
    const id = Number(route.params.id)
    const data = await window.db.videos.getById(id)
    if (!data) throw new Error('Video not found')
    video.value = data

    // Load all performers for the picker
    const all = await window.db.performers.getAll({ limit: 99999 })
    allPerformers.value = (all || []).sort((a, b) => a.name.localeCompare(b.name))

    // Load parent video's performers as the default for each scene
    const parentIds = await window.db.videos.getPerformerIds(id) || []
    parentPerformerObjects.value = allPerformers.value.filter(p => parentIds.includes(p.id))
  } catch (e) {
    loadError.value = e.message
  } finally {
    loading.value = false
  }
})

onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div class="flex flex-col h-screen bg-[#0D0D0F] text-white overflow-hidden">
    <!-- Header -->
    <div class="flex items-center gap-4 px-6 py-3 border-b border-gray-800 shrink-0">
      <!-- Back -->
      <button
        class="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 hover:text-white transition text-sm font-medium"
        @click="goBack"
      >
        <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7" />
        </svg>
        Back
      </button>

      <!-- Undo -->
      <button
        class="flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition text-sm font-medium"
        :class="history.length ? 'bg-gray-800 hover:bg-gray-700 text-gray-300 hover:text-white' : 'bg-gray-900 text-gray-600 cursor-not-allowed'"
        :disabled="!history.length"
        title="Undo (Ctrl+Z)"
        @click="undo"
      >
        <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" d="M3 10h10a6 6 0 016 6v1M3 10l4-4M3 10l4 4" />
        </svg>
        Undo
      </button>

      <!-- Redo -->
      <button
        class="flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition text-sm font-medium"
        :class="future.length ? 'bg-gray-800 hover:bg-gray-700 text-gray-300 hover:text-white' : 'bg-gray-900 text-gray-600 cursor-not-allowed'"
        :disabled="!future.length"
        title="Redo (Ctrl+Y)"
        @click="redo"
      >
        <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" d="M21 10H11a6 6 0 00-6 6v1M21 10l-4-4M21 10l-4 4" />
        </svg>
        Redo
      </button>
      <div class="w-px h-4 bg-gray-700" />
      <h1 class="text-sm font-semibold text-gray-200 truncate flex-1">
        Scene Cutter{{ video ? ` — ${video.title}` : '' }}
      </h1>
      <div class="hidden md:flex items-center gap-3 text-xs text-gray-600">
        <span>Space = Play/Pause</span>
        <span>·</span>
        <span>← / → = ±5s</span>
        <span>·</span>
        <span>Shift+←/→ = ±1 frame</span>
        <span>·</span>
        <span>C = Cut here</span>
      </div>
    </div>

    <!-- Loading -->
    <div v-if="loading" class="flex-1 flex items-center justify-center text-gray-400 text-sm">
      Loading video…
    </div>

    <!-- Error -->
    <div v-else-if="loadError" class="flex-1 flex items-center justify-center text-red-400 text-sm">
      {{ loadError }}
    </div>

    <!-- Main -->
    <div v-else class="flex flex-1 min-h-0">

      <!-- ── Left column: player + controls + timeline ── -->
      <div class="flex flex-col flex-1 min-w-0">

        <!-- Video -->
        <div class="flex-1 bg-black flex items-center justify-center min-h-0">
          <video
            ref="videoEl"
            :key="video.local_video_path"
            :src="toFileUrl(video.local_video_path)"
            class="max-h-full max-w-full outline-none"
            preload="metadata"
            @timeupdate="onTimeUpdate"
            @loadedmetadata="onLoadedMetadata"
            @play="onPlay"
            @pause="onPause"
          />
        </div>

        <!-- Controls bar -->
        <div class="shrink-0 bg-[#18181B] border-t border-gray-800 px-5 py-3 flex items-center gap-3">
          <!-- Seek back -->
          <button
            class="flex items-center gap-1 px-2.5 py-1.5 bg-gray-700 hover:bg-gray-600 rounded-lg text-xs font-medium transition"
            title="Back 5 seconds (←)"
            @click="seekBy(-5)"
          >
            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
              <path stroke-linecap="round" d="M11 19l-7-7 7-7M18 19l-7-7 7-7" />
            </svg>
            5s
          </button>

          <!-- Play / Pause -->
          <button
            class="w-9 h-9 flex items-center justify-center bg-white text-black rounded-full hover:bg-gray-200 transition shrink-0"
            :title="isPlaying ? 'Pause (Space)' : 'Play (Space)'"
            @click="togglePlay"
          >
            <svg v-if="!isPlaying" class="w-4 h-4 ml-0.5" fill="currentColor" viewBox="0 0 24 24">
              <path d="M8 5v14l11-7z" />
            </svg>
            <svg v-else class="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
              <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
            </svg>
          </button>

          <!-- Seek forward -->
          <button
            class="flex items-center gap-1 px-2.5 py-1.5 bg-gray-700 hover:bg-gray-600 rounded-lg text-xs font-medium transition"
            title="Forward 5 seconds (→)"
            @click="seekBy(5)"
          >
            5s
            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
              <path stroke-linecap="round" d="M13 5l7 7-7 7M6 5l7 7-7 7" />
            </svg>
          </button>

          <!-- Time display -->
          <span class="text-sm tabular-nums text-gray-300 ml-1">
            {{ formatTime(currentTime) }}
            <span class="text-gray-600"> / </span>
            {{ formatTime(duration) }}
          </span>

          <!-- Volume control -->
          <div class="flex items-center gap-2 ml-2">
            <button
              class="text-gray-400 hover:text-white transition shrink-0"
              :title="muted || volume === 0 ? 'Unmute' : 'Mute'"
              @click="toggleMute"
            >
              <!-- Muted / volume 0 -->
              <svg v-if="muted || volume === 0" class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707A1 1 0 0112 5v14a1 1 0 01-1.707.707L5.586 15z" />
                <path stroke-linecap="round" stroke-linejoin="round" d="M17 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2" />
              </svg>
              <!-- Low volume -->
              <svg v-else-if="volume < 0.5" class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707A1 1 0 0112 5v14a1 1 0 01-1.707.707L5.586 15zM15.536 8.464a5 5 0 010 7.072" />
              </svg>
              <!-- Full volume -->
              <svg v-else class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707A1 1 0 0112 5v14a1 1 0 01-1.707.707L5.586 15zM15.536 8.464a5 5 0 010 7.072M18.364 5.636a9 9 0 010 12.728" />
              </svg>
            </button>
            <input
              type="range"
              min="0" max="1" step="0.05"
              :value="muted ? 0 : volume"
              class="w-20 accent-violet-500 cursor-pointer"
              @input="setVolume(Number($event.target.value))"
            />
          </div>

          <div class="flex-1" />

          <!-- Mark cut button -->
          <button
            class="flex items-center gap-2 px-4 py-2 bg-violet-600 hover:bg-violet-500 active:bg-violet-700 rounded-lg text-sm font-semibold transition"
            title="Mark cut at current position (C)"
            @click="markCut"
          >
            <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" d="M6 6l4.5 4.5M6 18l4.5-4.5m3-3l4.5-4.5M13.5 13.5L18 18" />
              <circle cx="5.5" cy="18.5" r="2" /><circle cx="18.5" cy="5.5" r="2" />
            </svg>
            Cut Here
          </button>
        </div>

        <!-- Timeline -->
        <div
          ref="timelineEl"
          class="shrink-0 bg-[#111113] border-t border-gray-800 relative select-none cursor-crosshair"
          style="height: 64px"
          @click="onTimelineClick"
        >
          <!-- Subtle ruler lines every 10% -->
          <div
            v-for="pct in [10, 20, 30, 40, 50, 60, 70, 80, 90]"
            :key="pct"
            class="absolute top-0 bottom-0 w-px bg-gray-800/70 pointer-events-none"
            :style="{ left: pct + '%' }"
          />

          <!-- Scene color bands -->
          <template v-if="duration > 0">
            <div
              v-for="(scene, i) in scenes"
              :key="'band-' + scene.id"
              class="absolute top-4 bottom-4 rounded-sm pointer-events-none"
              :class="i % 2 === 0 ? 'bg-violet-500/25' : 'bg-blue-500/25'"
              :style="{
                left: (scene.startSeconds / duration * 100) + '%',
                width: ((scene.endSeconds - scene.startSeconds) / duration * 100) + '%'
              }"
            />
          </template>

          <!-- Cut point markers -->
          <template v-if="duration > 0">
            <div
              v-for="(pt, idx) in cutPoints"
              :key="'cut-' + idx"
              class="absolute top-0 bottom-0 flex flex-col items-center z-10 group"
              style="width: 16px; transform: translateX(-50%);"
              :style="{ left: (pt / duration * 100) + '%' }"
              @mousedown.stop="onMarkerMousedown(idx, $event)"
            >
              <!-- The line -->
              <div class="w-0.5 flex-1 bg-yellow-400 cursor-ew-resize" />
              <!-- Top label on hover -->
              <div
                class="absolute -top-6 bg-gray-900 text-yellow-300 text-[10px] px-1.5 py-0.5 rounded whitespace-nowrap opacity-0 group-hover:opacity-100 pointer-events-none transition"
              >
                {{ formatTime(pt) }}
              </div>
              <!-- Remove button -->
              <button
                class="absolute top-1 w-3.5 h-3.5 rounded-full bg-yellow-400 hover:bg-red-500 flex items-center justify-center transition opacity-0 group-hover:opacity-100 cursor-pointer"
                :title="`Remove cut at ${formatTime(pt)}`"
                @mousedown.stop
                @click.stop="removeCutPoint(idx)"
              >
                <svg class="w-2 h-2" fill="none" stroke="currentColor" stroke-width="3" viewBox="0 0 24 24">
                  <path stroke-linecap="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </template>

          <!-- Playhead -->
          <div
            v-if="duration > 0"
            class="absolute top-0 bottom-0 w-0.5 bg-white/80 pointer-events-none z-20"
            :style="{ left: (currentTime / duration * 100) + '%' }"
          >
            <!-- Triangle handle at top -->
            <div class="absolute -top-px left-1/2 -translate-x-1/2 w-0 h-0"
              style="border-left: 5px solid transparent; border-right: 5px solid transparent; border-top: 7px solid rgba(255,255,255,0.8);"
            />
          </div>

          <!-- Time labels at 0 and end -->
          <div class="absolute bottom-1 left-1 text-[9px] text-gray-600 pointer-events-none">0:00</div>
          <div class="absolute bottom-1 right-1 text-[9px] text-gray-600 pointer-events-none">{{ formatTime(duration) }}</div>
        </div>
      </div>

      <!-- ── Right column: scene list + save ── -->
      <div class="w-96 shrink-0 flex flex-col bg-[#18181B] border-l border-gray-800">
        <!-- Header -->
        <div class="px-5 py-4 border-b border-gray-800 flex items-center justify-between">
          <span class="text-base font-bold text-gray-200">Scenes</span>
          <div class="flex items-center gap-2">
            <span class="text-sm text-gray-400">{{ cutPoints.length }} cut{{ cutPoints.length !== 1 ? 's' : '' }}</span>
            <span class="bg-violet-600 text-white text-sm font-bold rounded-full px-2.5 py-0.5">{{ scenes.length }}</span>
          </div>
        </div>

        <!-- Scene list -->
        <div class="flex-1 overflow-y-auto">
          <div
            v-for="(scene, i) in scenes"
            :key="scene.id"
            class="border-b border-gray-800/50 transition-colors"
            :class="activeSceneIndex === i ? 'bg-violet-950/40' : 'hover:bg-gray-800/30'"
          >
            <!-- Clickable header: seeks to scene + expands -->
            <div
              class="px-5 pt-4 pb-2 cursor-pointer select-none flex items-center gap-3"
              @click="selectScene(i)"
            >
              <!-- Scene number + active indicator -->
              <div class="shrink-0 w-7 flex items-center justify-center">
                <span
                  class="text-sm font-bold"
                  :class="activeSceneIndex === i ? 'text-violet-300' : 'text-violet-500'"
                >{{ scene.id }}</span>
              </div>

              <!-- Title + chevron -->
              <div class="flex-1 min-w-0">
                <p class="text-base font-semibold text-gray-200 truncate">
                  {{ sceneTitles[i] || `Scene ${i + 1}` }}
                </p>
                <p class="text-xs text-gray-500 tabular-nums mt-0.5">
                  {{ scene.startTime }} → {{ scene.endTime }}
                  <span class="ml-1 text-gray-700">({{ formatTime(scene.endSeconds - scene.startSeconds) }})</span>
                </p>
              </div>

              <!-- Chevron -->
              <svg
                class="w-4 h-4 text-gray-500 shrink-0 transition-transform"
                :class="activeSceneIndex === i ? 'rotate-180 text-violet-400' : ''"
                fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"
              >
                <path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7" />
              </svg>
            </div>

            <!-- Expanded edit section -->
            <div v-if="activeSceneIndex === i" class="px-5 pb-4 space-y-4" @click.stop>

              <!-- Editable title -->
              <div>
                <label class="text-xs font-semibold text-gray-500 uppercase tracking-wide block mb-1">Title</label>
                <input
                  :value="sceneTitles[i] || ''"
                  :placeholder="`Scene ${i + 1}`"
                  class="w-full bg-gray-800 border border-gray-700 focus:border-violet-500 rounded-lg px-3 py-2 text-sm text-gray-200 outline-none transition placeholder-gray-600"
                  @input="sceneTitles[i] = $event.target.value"
                />
              </div>

              <!-- Editable start / end times -->
              <div class="grid grid-cols-2 gap-3">
                <div>
                  <label class="text-xs font-semibold text-gray-500 uppercase tracking-wide block mb-1">Start</label>
                  <input
                    :value="scene.startTime"
                    :disabled="i === 0"
                    class="w-full bg-gray-800 border border-gray-700 focus:border-violet-500 rounded-lg px-3 py-2 text-sm text-gray-200 outline-none transition tabular-nums disabled:opacity-40 disabled:cursor-not-allowed"
                    placeholder="0:00"
                    @change="updateSceneStart(i, $event.target.value)"
                    @keydown.enter="updateSceneStart(i, $event.target.value); $event.target.blur()"
                  />
                </div>
                <div>
                  <label class="text-xs font-semibold text-gray-500 uppercase tracking-wide block mb-1">End</label>
                  <input
                    :value="scene.endTime"
                    :disabled="i === scenes.length - 1"
                    class="w-full bg-gray-800 border border-gray-700 focus:border-violet-500 rounded-lg px-3 py-2 text-sm text-gray-200 outline-none transition tabular-nums disabled:opacity-40 disabled:cursor-not-allowed"
                    placeholder="0:00"
                    @change="updateSceneEnd(i, $event.target.value)"
                    @keydown.enter="updateSceneEnd(i, $event.target.value); $event.target.blur()"
                  />
                </div>
              </div>
              <p class="text-xs text-gray-600">Scene 1 start and last scene end are fixed. Press Enter or click away to apply time changes.</p>

              <!-- Delete -->
              <button
                class="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-red-900/30 hover:bg-red-600 text-red-400 hover:text-white text-sm font-semibold transition"
                @click="deleteScene(i)"
              >
                <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                </svg>
                Delete Scene {{ i + 1 }}
              </button>
            </div>

            <!-- Performers (always visible, compact) -->
            <div class="px-5 pb-3" @click.stop>
              <div class="flex flex-wrap gap-1.5 items-center">
                <span
                  v-for="p in getScenePerformers(i)"
                  :key="p.id"
                  class="flex items-center gap-1 px-2.5 py-0.5 bg-gray-700 rounded-full text-xs text-gray-300"
                >
                  {{ p.name }}
                  <button class="text-gray-500 hover:text-red-400 transition leading-none" @click.stop="removeScenePerformer(i, p.id)">×</button>
                </span>
                <button
                  class="px-2.5 py-0.5 bg-gray-800 hover:bg-violet-600/30 border border-gray-700 hover:border-violet-500 rounded-full text-xs text-gray-400 hover:text-violet-300 transition"
                  @click.stop="togglePerformerPicker(i)"
                >+ Add</button>
              </div>
              <!-- Performer search picker -->
              <div v-if="perfPickerOpen[i]" class="relative z-20 mt-2">
                <input
                  v-model="perfSearch[i]"
                  placeholder="Search performers…"
                  class="w-full px-3 py-2 bg-gray-800 border border-gray-600 rounded-lg text-sm text-gray-200 placeholder-gray-500 outline-none focus:border-violet-500"
                  @keydown.esc="perfPickerOpen[i] = false"
                />
                <div class="absolute left-0 right-0 bg-gray-900 border border-gray-700 rounded-lg mt-1 max-h-48 overflow-y-auto shadow-xl z-30">
                  <div v-if="filteredPerformers(i).length === 0" class="px-4 py-3 text-sm text-gray-500">No results</div>
                  <button
                    v-for="p in filteredPerformers(i)"
                    :key="p.id"
                    class="w-full text-left px-4 py-2.5 text-sm text-gray-300 hover:bg-violet-600/30 hover:text-violet-200 transition"
                    @click="addScenePerformer(i, p)"
                  >{{ p.name }}</button>
                </div>
              </div>
            </div>

          </div>

          <!-- Empty state -->
          <div v-if="cutPoints.length === 0" class="px-5 py-10 text-center text-gray-500 text-base">
            <div class="mb-3 text-4xl">✂</div>
            <p>Play the video and press <span class="text-gray-300 font-mono font-bold">C</span></p>
            <p class="mt-1">or click <span class="text-violet-400 font-semibold">Cut Here</span> to mark a scene boundary.</p>
          </div>
        </div>

        <!-- Save button -->
        <div class="p-5 border-t border-gray-800 shrink-0">
          <div v-if="saveError" class="text-sm text-red-400 mb-3 break-words">{{ saveError }}</div>

          <button
            class="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-base font-bold transition"
            :class="cutting || scenes.length < 2
              ? 'bg-gray-700 text-gray-500 cursor-not-allowed'
              : 'bg-green-600 hover:bg-green-500 text-white'"
            :disabled="cutting || scenes.length < 2"
            @click="saveScenes"
          >
            <svg v-if="cutting" class="w-5 h-5 animate-spin" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
              <path d="M4 12a8 8 0 018-8" />
            </svg>
            <svg v-else class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" />
            </svg>
            {{ cutting ? 'Saving…' : `Save ${scenes.length} Scene${scenes.length !== 1 ? 's' : ''}` }}
          </button>

          <p v-if="!cutting && scenes.length < 2" class="text-xs text-gray-600 text-center mt-2">
            Add a cut point to create scenes
          </p>
        </div>
      </div>
    </div>
  </div>
</template>
