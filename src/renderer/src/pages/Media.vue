<script setup>
import { ref, computed, watch, onMounted, reactive } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import Sidebar from '../components/Sidebar.vue'
import TopBar from '../components/TopBar.vue'
import VideoModal from '../components/VideoModal.vue'
import VideoPlayerModal from '../components/VideoPlayerModal.vue'
import MediaFilterModal from '../components/MediaFilterModal.vue'
import { useMediaStore } from '../stores/media.js'
import { useFavoritesStore } from '../stores/favorites.js'
import { useWatchHistoryStore } from '../stores/watchHistory.js'
import { useMediaPath } from '../composables/useMediaPath.js'

const { resolveImagePath, resolveLocalVideoPath } = useMediaPath()

// For picture sets: extract first image file from local_video_path JSON array
function getPictureThumbnail(video) {
  if (video.video_type !== 'picture' || !video.local_video_path) return null
  try {
    const parsed = JSON.parse(video.local_video_path)
    if (Array.isArray(parsed)) {
      const imageExts = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp'])
      const first = parsed.find(p => {
        const ext = (p || '').replace(/\\/g, '/').split('/').pop().toLowerCase().match(/\.[^.]+$/)
        return ext && imageExts.has(ext[0])
      })
      if (first) return first.replace(/\\/g, '/')
    }
  } catch {}
  return null
}

// OS-generated video thumbnails cache (video.id → dataURL)
const osThumbnails = reactive({})
const osThumbnailLoading = new Set()
const brokenCovers = reactive(new Set())

// Concurrency queue — max 3 thumbnail IPC calls at a time
const _thumbQueue = []
let _thumbActive = 0
const THUMB_CONCURRENCY = 3

function _drainThumbQueue() {
  while (_thumbActive < THUMB_CONCURRENCY && _thumbQueue.length > 0) {
    const task = _thumbQueue.shift()
    _thumbActive++
    task().finally(() => {
      _thumbActive--
      _drainThumbQueue()
    })
  }
}

async function loadOsThumbnail(video, force = false) {
  const key = video.id ?? video.video_id
  if (!force && osThumbnails[key] !== undefined) return
  if (osThumbnailLoading.has(key)) return
  if (video.video_type === 'picture') return
  const localPath = video.local_video_path
  if (!localPath || localPath.startsWith('[')) return // skip JSON (picture sets)
  osThumbnailLoading.add(key)
  _thumbQueue.push(async () => {
    try {
      const dataUrl = await window.api.getVideoThumbnail(localPath)
      osThumbnails[key] = dataUrl || null
    } catch {
      osThumbnails[key] = null
    } finally {
      osThumbnailLoading.delete(key)
    }
  })
  _drainThumbQueue()
}

function onCoverError(video) {
  brokenCovers.add(video.id)
  loadOsThumbnail(video, true)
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

// videoId -> true (found) / false (missing). Only populated when offline.
const fileStatusMap = reactive({})

async function checkVisibleFiles() {
  await Promise.all(mediaStore.items.map(async (v) => {
    if (v.id in fileStatusMap) return
    if (v.video_type === 'picture') { fileStatusMap[v.id] = true; return }
    // Prefer explicit local_video_path; fall back to deriving from video_path
    const localPath = v.local_video_path || resolveLocalVideoPath(v.video_path)
    if (!localPath) { fileStatusMap[v.id] = false; return }
    fileStatusMap[v.id] = await window.api.fileExists(localPath)
  }))
}
const router = useRouter()
const route = useRoute()
const mediaStore = useMediaStore()
const favoritesStore = useFavoritesStore()
const watchHistoryStore = useWatchHistoryStore()

const selectedVideo = ref(null)
const showVideoModal = ref(false)
const showMediaFilterModal = ref(false)
const filterInitialVideoId = ref(null)
const showVideoPlayer = ref(false)
const playingVideoId = ref(null)

const playingVideo = ref(null)
const returnToVideo = ref(null)

function onPlayVideo(id, video) {
  playingVideoId.value = id
  playingVideo.value = video
  // Save whatever is currently in the modal so we can restore it when the player closes
  returnToVideo.value = selectedVideo.value || null
  showVideoPlayer.value = true
}

function onPlayerClose() {
  showVideoPlayer.value = false
  const restoreVideo = returnToVideo.value || playingVideo.value
  if (restoreVideo) {
    selectedVideo.value = restoreVideo
    showVideoModal.value = true
  }
  returnToVideo.value = null
}
const search = ref('')
const searchInput = ref('')

const activeFilters = reactive({
  mediaType: '',
  years: [],
  studios: [],
  ethnicities: [],
  topics: [],
  distributors: [],
  clothings: [],
  locations: [],
  countries: [],
  interracial: false,
  lesbian: false,
  castScenes: [],
  cumshotLocations: [],
  keywords: [],
})

function applyFilters(filters) {
  Object.assign(activeFilters, filters)
  currentPage.value = 1
  load()
}

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')
const activeLetter = ref(localStorage.getItem('media-active-letter') || null)
const activeType = ref(localStorage.getItem('media-active-type') || null)
const currentPage = ref(Number(localStorage.getItem('media-current-page')) || 1)
const viewMode = ref('grid')   // 'grid' or 'list'
const showRightPanel = ref(true)
const rightCollapsed = ref(localStorage.getItem('panel-right-collapsed') === 'true')
const sortBy = ref('title')
const sortDir = ref('asc')

function setSort(col) {
  if (sortBy.value === col) {
    sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc'
  } else {
    sortBy.value = col
    sortDir.value = 'asc'
  }
  currentPage.value = 1
  load()
}
const perPage = computed(() => viewMode.value === 'list' ? 50 : 48)

const totalPages = computed(() => Math.max(1, Math.ceil(mediaStore.total / perPage.value)))

const visiblePages = computed(() => {
  const total = totalPages.value
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1)
  const current = currentPage.value
  const pages = []
  pages.push(1)
  if (current > 3) pages.push('...')
  for (let i = Math.max(2, current - 1); i <= Math.min(total - 1, current + 1); i++) pages.push(i)
  if (current < total - 2) pages.push('...')
  pages.push(total)
  return pages
})

function buildFilters() {
  return {
    letter: activeLetter.value || undefined,
    search: search.value || undefined,
    video_type: activeType.value || undefined,
    media_type: activeFilters.mediaType || undefined,
    year: activeFilters.years?.length ? activeFilters.years.join(',') : undefined,
    studio: activeFilters.studios?.length ? activeFilters.studios.join(',') : undefined,
    ethnicity: activeFilters.ethnicities?.length ? activeFilters.ethnicities.join(',') : undefined,
    topic: activeFilters.topics?.length ? activeFilters.topics.join(',') : undefined,
    distributor: activeFilters.distributors?.length ? activeFilters.distributors.join(',') : undefined,
    clothing: activeFilters.clothings?.length ? activeFilters.clothings.join(',') : undefined,
    location: activeFilters.locations?.length ? activeFilters.locations.join(',') : undefined,
    country_of_origin: activeFilters.countries?.length ? activeFilters.countries.join(',') : undefined,
    interracial: activeFilters.interracial || undefined,
    lesbian: activeFilters.lesbian || undefined,
    cast_scene: activeFilters.castScenes?.length ? activeFilters.castScenes.join(',') : undefined,
    cumshot_location: activeFilters.cumshotLocations?.length ? activeFilters.cumshotLocations.join(',') : undefined,
    keywords: activeFilters.keywords?.length ? activeFilters.keywords.join(',') : undefined,
    year: activeFilters.years?.length ? activeFilters.years.join(',') : undefined,
    sort_by: sortBy.value,
    sort_dir: sortDir.value,
    limit: perPage.value,
    offset: (currentPage.value - 1) * perPage.value
  }
}

function setType(type) {
  activeType.value = activeType.value === type ? null : type
  localStorage.setItem('media-active-type', activeType.value || '')
  currentPage.value = 1
  localStorage.setItem('media-current-page', '1')
  load()
}

async function load() {
  await mediaStore.loadAll(buildFilters())
  checkVisibleFiles()
}

onMounted(async () => {
  if (route.query.q) {
    searchInput.value = route.query.q
    search.value = route.query.q
  }
  if (route.query.type) {
    activeType.value = route.query.type
  }
  if (route.query.page) {
    currentPage.value = Number(route.query.page)
  }
  await favoritesStore.loadFavoriteVideos()
  await watchHistoryStore.loadAll('in_progress')
  await load()

  // Re-open VideoModal (direct) when returning from EditMedia / SceneCutter
  if (route.query.openVideo) {
    const id = Number(route.query.openVideo)
    const video = await window.db.videos.getById(id)
    if (video) {
      selectedVideo.value = video
      showVideoModal.value = true
    }
    router.replace({ query: { ...route.query, openVideo: undefined } })
  }

  // Re-open Filter modal (with optional VideoModal inside) when returning from EditMedia
  if (route.query.openFilter === 'true') {
    showMediaFilterModal.value = true
    if (route.query.openFilterVideo) {
      filterInitialVideoId.value = Number(route.query.openFilterVideo)
    }
    router.replace({ query: { ...route.query, openFilter: undefined, openFilterVideo: undefined } })
  }
})

watch(viewMode, () => {
  currentPage.value = 1
  load()
})

watch(rightCollapsed, (val) => {
  localStorage.setItem('panel-right-collapsed', val)
})

let searchTimer = null
watch(searchInput, (val) => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    search.value = val
    if (val) { activeLetter.value = null; localStorage.setItem('media-active-letter', '') }
    currentPage.value = 1
    localStorage.setItem('media-current-page', '1')
    load()
    router.replace({ query: { ...route.query, q: val || undefined } })
  }, 500)
})

function setLetter(letter) {
  activeLetter.value = activeLetter.value === letter ? null : letter
  localStorage.setItem('media-active-letter', activeLetter.value || '')
  searchInput.value = ''
  search.value = ''
  currentPage.value = 1
  localStorage.setItem('media-current-page', '1')
  load()
}

function goToPage(page) {
  if (page >= 1 && page <= totalPages.value) {
    currentPage.value = page
    localStorage.setItem('media-current-page', String(page))
    router.replace({ name: 'Media', query: { ...route.query, page: page > 1 ? page : undefined } })
    load()
  }
}

function isFavorited(videoId) {
  return favoritesStore.favoriteVideos.some((v) => v.video_id === videoId || v.id === videoId)
}

async function toggleFavorite(video) {
  await favoritesStore.toggleVideoFavorite(video.id)
}

function openVideo(video) {
  selectedVideo.value = video
  showVideoModal.value = true
}

function closeVideo() {
  showVideoModal.value = false
  selectedVideo.value = null
}

async function onEditVideo(id) {
  closeVideo()
  await router.replace({ name: 'Media', query: { ...route.query, openVideo: id, page: currentPage.value, type: activeType.value || undefined } })
  router.push({ name: 'EditMedia', params: { id } })
}

async function onFilterEditVideo(id) {
  showMediaFilterModal.value = false
  filterInitialVideoId.value = null
  await router.replace({ name: 'Media', query: { ...route.query, openFilter: 'true', openFilterVideo: id, page: currentPage.value, type: activeType.value || undefined } })
  router.push({ name: 'EditMedia', params: { id } })
}

async function goToEdit(id) {
  await router.replace({ name: 'Media', query: { ...route.query, page: currentPage.value, type: activeType.value || undefined } })
  router.push({ name: 'EditMedia', params: { id } })
}

async function onGoToSceneCutter(id) {
  await router.replace({ name: 'Media', query: { ...route.query, openVideo: id, page: currentPage.value } })
  router.push({ name: 'SceneCutter', params: { id } })
}

function onVideoDeleted(id) {
  mediaStore.items = mediaStore.items.filter(v => v.id !== id)
  delete osThumbnails[id]
  showVideoModal.value = false
  selectedVideo.value = null
  load()
}

function onVideoUpdate(updated) {
  selectedVideo.value = updated
  const idx = mediaStore.items.findIndex(v => v.id === updated.id)
  if (idx !== -1) mediaStore.items[idx] = { ...mediaStore.items[idx], ...updated }
  // Clear cached OS thumbnail so it reloads if a local path was just set
  delete osThumbnails[updated.id]
  loadOsThumbnail(updated)
}

function formatDuration(seconds) {
  if (!seconds) return null
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  if (h > 0) return `${h}h ${m}m`
  if (m > 0) return `${m}m ${s}s`
  return `${s}s`
}

function getVideoDuration(video) {
  if (video.start_time_seconds != null && video.end_time_seconds != null) {
    return Math.round(video.end_time_seconds - video.start_time_seconds)
  }
  return video.duration
}

const inProgress = computed(() =>
  watchHistoryStore.items?.filter((h) => h.watch_time_seconds > 0 && !h.completed).slice(0, 5) || []
)
</script>

<template>
  <div class="flex h-screen w-full text-[#111111] overflow-hidden">
    <Sidebar :show-filter="true" filter-label="Media Filter" @filter="showMediaFilterModal = true" />

    <div class="flex-1 flex flex-col overflow-hidden">
      <TopBar title="Media" :show-add="true" @add="router.push({ name: 'AddMedia' })" />

      <div class="flex flex-1 overflow-hidden px-4 pb-4 gap-4">
        <!-- Left Column -->
        <div class="flex-1 flex flex-col overflow-y-auto pr-2">

          <!-- Search bar + View Toggle -->
          <div class="px-4 pt-3 pb-1 flex items-center gap-2">
            <input
              v-model="searchInput"
              type="text"
              placeholder="Search videos..."
              class="flex-1 bg-white border border-gray-200 rounded-lg px-4 py-2 text-sm text-[#111111] placeholder-gray-400 focus:outline-none focus:border-[#0B3D91]"
            />
            <!-- Toggle right panel -->
            <button
              class="w-7 h-7 rounded-lg flex items-center justify-center border border-gray-200 bg-white text-gray-400 hover:text-[#0B3D91] hover:border-[#0B3D91] transition shrink-0"
              :title="showRightPanel ? 'Hide panel' : 'Show panel'"
              @click="showRightPanel = !showRightPanel"
            >
              <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M9 3H5a2 2 0 00-2 2v14a2 2 0 002 2h4M9 3v18M9 3h10a2 2 0 012 2v14a2 2 0 01-2 2H9" />
              </svg>
            </button>
          </div>

          <!-- Type Filter + View Toggle -->
          <div class="flex items-center gap-2 px-4 pt-2 pb-1">
            <button
              class="px-4 py-1 rounded-full text-xs font-semibold transition border"
              :class="activeType === null
                ? 'bg-[#0B3D91] border-[#0B3D91] text-white'
                : 'bg-transparent border-gray-200 text-gray-400 hover:border-[#0B3D91] hover:text-[#0B3D91]'"
              @click="activeType = null; currentPage = 1; load()"
            >All</button>
            <button
              class="px-4 py-1 rounded-full text-xs font-semibold transition border"
              :class="activeType === 'full'
                ? 'bg-[#0B3D91] border-[#0B3D91] text-white'
                : 'bg-transparent border-gray-200 text-gray-400 hover:border-[#0B3D91] hover:text-[#0B3D91]'"
              @click="setType('full')"
            >Full Videos</button>
            <button
              class="px-4 py-1 rounded-full text-xs font-semibold transition border"
              :class="activeType === 'picture'
                ? 'bg-pink-600 border-pink-500 text-white'
                : 'bg-transparent border-gray-200 text-gray-400 hover:border-pink-500 hover:text-pink-600'"
              @click="setType('picture')"
            >Picture Sets</button>
            <button
              class="px-4 py-1 rounded-full text-xs font-semibold transition border"
              :class="activeType === 'scene'
                ? 'bg-violet-600 border-violet-500 text-white'
                : 'bg-transparent border-gray-200 text-gray-400 hover:border-violet-500 hover:text-violet-600'"
              @click="setType('scene')"
            >Scenes</button>
            <div class="flex-1" />
            <!-- View toggle -->
            <div class="flex rounded-lg border border-gray-200 overflow-hidden shrink-0">
              <button
                class="px-2 py-1 transition"
                :class="viewMode === 'grid' ? 'bg-[#0B3D91] text-white' : 'bg-white text-gray-400 hover:text-[#0B3D91]'"
                title="Grid view"
                @click="viewMode = 'grid'"
              >
                <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" />
                </svg>
              </button>
              <button
                class="px-2 py-1 transition border-l border-gray-200"
                :class="viewMode === 'list' ? 'bg-[#0B3D91] text-white' : 'bg-white text-gray-400 hover:text-[#0B3D91]'"
                title="List view"
                @click="viewMode = 'list'"
              >
                <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path stroke-linecap="round" d="M4 6h16M4 12h16M4 18h16" />
                </svg>
              </button>
            </div>
          </div>

          <!-- Alphabet Filter -->
          <div class="flex items-center gap-2 px-4 py-2 flex-wrap">
            <button
              v-for="letter in alphabet"
              :key="letter"
              class="text-sm font-semibold transition px-1"
              :class="activeLetter === letter ? 'text-[#0B3D91] font-bold' : 'text-gray-400 hover:text-[#0B3D91]'"
              @click="setLetter(letter)"
            >
              {{ letter }}
            </button>
          </div>

          <!-- Loading -->
          <div v-if="mediaStore.loading" class="flex items-center justify-center py-20">
            <span class="text-gray-500 text-sm">Loading videos...</span>
          </div>

          <!-- Empty -->
          <div v-else-if="mediaStore.items.length === 0" class="flex items-center justify-center py-20">
            <span class="text-gray-500 text-sm">
              {{ search ? `No videos matching "${search}"` : activeLetter ? `No videos starting with "${activeLetter}"` : 'No media or picture set match.' }}
            </span>
          </div>

          <!-- Grid View -->
          <div v-else-if="viewMode === 'grid'" class="grid grid-cols-3 gap-4 px-4 py-2">
            <div
              v-for="video in mediaStore.items"
              :key="video.id"
              class="bg-white rounded-xl border border-gray-200 overflow-hidden cursor-pointer group hover:border-[#0B3D91]/50 transition"
              @click="openVideo(video)"
            >
              <!-- Thumbnail -->
              <div class="relative aspect-video bg-gray-100 overflow-hidden" @vue:mounted="loadOsThumbnail(video)">
                <img
                  v-if="osThumbnails[video.id]"
                  :src="osThumbnails[video.id]"
                  :alt="video.title"
                  class="w-full h-full object-cover group-hover:opacity-80 transition"
                />
                <img
                  v-else-if="getPictureThumbnail(video)"
                  :src="toFileUrl(getPictureThumbnail(video))"
                  :alt="video.title"
                  class="w-full h-full object-cover group-hover:opacity-80 transition"
                />
                <img
                  v-else-if="(video.local_thumbnail_path || video.thumbnail_path) && !brokenCovers.has(video.id)"
                  :src="resolveImagePath(video.local_thumbnail_path || video.thumbnail_path)"
                  :alt="video.title"
                  class="w-full h-full object-cover group-hover:opacity-80 transition"
                  @error="onCoverError(video)"
                />
                <!-- No cover available — show indicator -->
                <div v-else class="w-full h-full bg-gray-200 flex flex-col items-center justify-center gap-1.5 group-hover:opacity-80 transition">
                  <svg class="w-7 h-7 text-gray-400" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z" />
                    <path stroke-linecap="round" stroke-linejoin="round" d="M16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0zM18.75 10.5h.008v.008h-.008V10.5z" />
                  </svg>
                  <span class="text-[10px] text-gray-400 font-medium">No Cover</span>
                </div>

                <!-- Type badge -->
                <span
                  class="absolute top-2 left-2 text-[10px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wide"
                  :class="video.video_type === 'scene' ? 'bg-violet-600/90 text-white' : video.video_type === 'picture' ? 'bg-pink-600/90 text-white' : 'bg-[#0B3D91]/90 text-white'"
                >{{ video.video_type === 'scene' ? 'Scene' : video.video_type === 'picture' ? 'Pic' : 'Full' }}</span>

                <!-- Missing file badge -->
                <div
                  v-if="fileStatusMap[video.id] === false"
                  class="absolute top-2 right-2 flex items-center gap-1 px-1.5 py-0.5 bg-red-900/85 rounded text-[9px] text-red-300 font-semibold"
                >
                  <svg class="w-2.5 h-2.5 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
                  </svg>
                  Missing
                </div>

                <!-- Duration badge -->
                <span v-if="getVideoDuration(video)" class="absolute bottom-2 right-2 bg-black/70 text-white text-xs px-1.5 py-0.5 rounded font-mono">
                  {{ formatDuration(getVideoDuration(video)) }}
                </span>

                <!-- Play overlay -->
                <div class="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition">
                  <div class="w-11 h-11 bg-white/20 backdrop-blur-sm rounded-full flex items-center justify-center border border-white/30">
                    <svg class="w-5 h-5 text-white ml-0.5" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M8 5v14l11-7z" />
                    </svg>
                  </div>
                </div>
              </div>

              <!-- Info -->
              <div class="p-3 flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <p class="font-semibold text-sm truncate">{{ video.title }}</p>
                  <p class="text-xs text-gray-500 mt-0.5 truncate">
                    {{ video.performers_list || video.studio_name || '—' }}
                  </p>
                  <p v-if="video.created_at" class="text-[10px] text-[#0B3D91]/70 mt-1 font-medium">
                    {{ new Date(video.created_at).toLocaleDateString() }}
                  </p>
                </div>
                <div class="flex items-center gap-1.5 shrink-0 mt-0.5">
                  <button class="transition text-gray-400 hover:text-[#0B3D91]" title="Edit" @click.stop="goToEdit(video.id)">
                    <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931z" />
                    </svg>
                  </button>
                  <button class="transition" @click.stop="toggleFavorite(video)">
                    <svg v-if="isFavorited(video.id)" class="w-5 h-5 text-red-500" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z" />
                    </svg>
                    <svg v-else class="w-5 h-5 text-gray-400 hover:text-red-400" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                      <path d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z" />
                    </svg>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <!-- List View -->
          <div v-else class="flex flex-col gap-1.5 px-4 py-2">

            <!-- Sortable Header Row -->
            <div class="flex items-center gap-3 px-3 py-1 select-none">
              <div class="w-28 shrink-0" />
              <button
                v-for="col in [
                  { key: 'video_type', label: 'TYPE', class: 'w-14 shrink-0 text-left' },
                  { key: 'title', label: 'TITLE', class: 'flex-1 text-left' },
                  { key: 'distributor', label: 'DISTRIBUTOR', class: 'w-28 shrink-0 text-right' },
                  { key: 'year', label: 'YEAR', class: 'w-12 shrink-0 text-center' },
                  { key: 'published_at', label: 'PROD. DATE', class: 'w-24 shrink-0 text-right' },
                  { key: 'duration', label: 'DURATION', class: 'w-14 shrink-0 text-right' },
                ]"
                :key="col.key"
                :class="[col.class, 'flex items-center gap-0.5 text-[10px] font-semibold uppercase tracking-wider transition', sortBy === col.key ? 'text-[#0B3D91]' : 'text-gray-400 hover:text-[#0B3D91]', col.key === 'distributor' || col.key === 'published_at' ? 'justify-end' : col.key === 'scene_number' || col.key === 'year' ? 'justify-center' : '']"
                @click="setSort(col.key)"
              >
                {{ col.label }}
                <svg class="w-3 h-3 shrink-0" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
                  <path v-if="sortBy === col.key && sortDir === 'asc'" stroke-linecap="round" stroke-linejoin="round" d="M5 15l7-7 7 7" />
                  <path v-else-if="sortBy === col.key && sortDir === 'desc'" stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7" />
                  <path v-else stroke-linecap="round" stroke-linejoin="round" d="M8 9l4-4 4 4M8 15l4 4 4-4" class="opacity-30" />
                </svg>
              </button>
              <!-- spacer for edit + fav icons -->
              <div class="w-10 shrink-0" />
            </div>

            <div
              v-for="video in mediaStore.items"
              :key="video.id"
              class="flex items-center gap-3 bg-white rounded-xl border border-gray-200 px-3 py-2.5 cursor-pointer group hover:border-[#0B3D91]/50 transition"
              @click="openVideo(video)"
            >
              <!-- Thumbnail -->
              <div class="relative w-28 h-16 shrink-0 rounded-lg overflow-hidden bg-gray-100" @vue:mounted="loadOsThumbnail(video)">
                <img
                  v-if="osThumbnails[video.id]"
                  :src="osThumbnails[video.id]"
                  :alt="video.title"
                  class="w-full h-full object-cover group-hover:opacity-80 transition"
                />
                <img
                  v-else-if="getPictureThumbnail(video)"
                  :src="toFileUrl(getPictureThumbnail(video))"
                  :alt="video.title"
                  class="w-full h-full object-cover group-hover:opacity-80 transition"
                />
                <img
                  v-else-if="(video.local_thumbnail_path || video.thumbnail_path) && !brokenCovers.has(video.id)"
                  :src="resolveImagePath(video.local_thumbnail_path || video.thumbnail_path)"
                  :alt="video.title"
                  class="w-full h-full object-cover group-hover:opacity-80 transition"
                  @error="onCoverError(video)"
                />
                <div v-else class="w-full h-full bg-gray-200 flex flex-col items-center justify-center gap-0.5">
                  <svg class="w-5 h-5 text-gray-400" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z" />
                    <path stroke-linecap="round" stroke-linejoin="round" d="M16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0zM18.75 10.5h.008v.008h-.008V10.5z" />
                  </svg>
                  <span class="text-[9px] text-gray-400">No Cover</span>
                </div>
                <!-- Play overlay -->
                <div class="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition">
                  <div class="w-7 h-7 bg-white/25 backdrop-blur-sm rounded-full flex items-center justify-center border border-white/30">
                    <svg class="w-3.5 h-3.5 text-white ml-0.5" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
                  </div>
                </div>
              </div>

              <!-- Type badge -->
              <span
                class="shrink-0 w-14 text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wide"
                :class="video.video_type === 'scene' ? 'bg-violet-100 text-violet-700' : video.video_type === 'picture' ? 'bg-pink-100 text-pink-700' : 'bg-blue-100 text-[#0B3D91]'"
              >{{ video.video_type === 'scene' ? 'Scene' : video.video_type === 'picture' ? 'Pic' : 'Full' }}</span>

              <!-- Info -->
              <div class="flex-1 min-w-0">
                <p class="font-semibold text-sm truncate">{{ video.title }}</p>
                <p v-if="video.video_type === 'scene' && video.parent_title" class="text-xs text-violet-400/80 truncate">↳ {{ video.parent_title }}</p>
                <p v-else class="text-xs text-gray-400 truncate">{{ video.studio_name || video.category_name || '—' }}</p>
              </div>

              <!-- Distributor -->
              <span class="shrink-0 w-28 text-xs text-gray-500 truncate text-right">{{ video.distributor || '—' }}</span>

              <!-- Production Year -->
              <span class="shrink-0 w-12 text-xs text-gray-400 text-center">{{ video.published_at ? new Date(video.published_at).getFullYear() : '—' }}</span>

              <!-- Production Date -->
              <span class="shrink-0 w-24 text-xs text-gray-400 text-right">{{ video.published_at ? new Date(video.published_at).toLocaleDateString() : '—' }}</span>

              <!-- Duration -->
              <span class="shrink-0 w-14 text-xs text-gray-400 font-mono text-right">{{ getVideoDuration(video) ? formatDuration(getVideoDuration(video)) : '00:00' }}</span>

              <!-- Missing badge -->
              <div
                v-if="fileStatusMap[video.id] === false"
                class="shrink-0 flex items-center gap-1 px-1.5 py-0.5 bg-red-50 border border-red-200 rounded text-[9px] text-red-500 font-semibold"
              >
                <svg class="w-2.5 h-2.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
                </svg>
                Missing
              </div>

              <!-- Edit -->
              <button class="shrink-0 transition text-gray-300 hover:text-[#0B3D91]" title="Edit" @click.stop="goToEdit(video.id)">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931z" />
                </svg>
              </button>

              <!-- Favorite -->
              <button class="shrink-0 transition" @click.stop="toggleFavorite(video)">
                <svg v-if="isFavorited(video.id)" class="w-4 h-4 text-red-500" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z" />
                </svg>
                <svg v-else class="w-4 h-4 text-gray-300 hover:text-red-400" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z" />
                </svg>
              </button>
            </div>
          </div>

          <!-- Pagination -->
          <div v-if="totalPages > 1" class="flex items-center justify-center gap-2 py-6">
            <button
              class="w-8 h-8 rounded-lg flex items-center justify-center text-gray-500 hover:text-[#0B3D91] hover:bg-blue-50 transition disabled:opacity-30"
              :disabled="currentPage === 1"
              @click="goToPage(currentPage - 1)"
            >
              <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M15 19l-7-7 7-7" /></svg>
            </button>

            <template v-for="page in visiblePages" :key="page">
              <span v-if="page === '...'" class="w-8 h-8 flex items-center justify-center text-gray-400 text-sm">...</span>
              <button
                v-else
                class="w-8 h-8 rounded-lg flex items-center justify-center text-sm font-medium transition"
                :class="currentPage === page ? 'bg-[#0B3D91] text-white' : 'text-gray-500 hover:text-[#0B3D91] hover:bg-blue-50'"
                @click="goToPage(page)"
              >
                {{ page }}
              </button>
            </template>

            <button
              class="w-8 h-8 rounded-lg flex items-center justify-center text-gray-500 hover:text-[#0B3D91] hover:bg-blue-50 transition disabled:opacity-30"
              :disabled="currentPage === totalPages"
              @click="goToPage(currentPage + 1)"
            >
              <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" /></svg>
            </button>
          </div>
        </div>

        <!-- Right Column -->
        <div v-if="showRightPanel" class="relative flex shrink-0 transition-all duration-300 h-full" :class="rightCollapsed ? 'w-8' : 'w-64'">
          <!-- Toggle button -->
          <button
            class="absolute -left-3 top-1/2 -translate-y-1/2 z-10 w-6 h-10 bg-white border border-gray-200 rounded-full flex items-center justify-center shadow-sm hover:bg-gray-50 transition"
            @click="rightCollapsed = !rightCollapsed"
          >
            <svg class="w-3 h-3 text-gray-500 transition-transform duration-300" :class="rightCollapsed ? 'rotate-180' : ''" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
              <path d="M9 18l6-6-6-6" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>
          <!-- Collapsed strip -->
          <div v-if="rightCollapsed" class="w-8 bg-white rounded-2xl border border-gray-200 flex flex-col items-center justify-center gap-6 py-6 overflow-hidden">
            <span class="text-xs font-semibold text-gray-400 tracking-widest" style="writing-mode: vertical-rl; transform: rotate(180deg)">Continue Watching</span>
            <div class="w-4 border-t border-gray-200" />
            <span class="text-xs font-semibold text-gray-400 tracking-widest" style="writing-mode: vertical-rl; transform: rotate(180deg)">Favorites</span>
          </div>
          <aside v-else class="w-64 bg-white rounded-2xl border border-gray-200 flex flex-col h-full overflow-hidden">

          <!-- Continue Watching -->
          <div class="flex flex-col flex-1 min-h-0 p-5 border-b border-gray-200">
            <h2 class="text-xl font-bold font-serif mb-4 shrink-0">Continue Watching</h2>
            <div class="flex-1 min-h-0 overflow-y-auto">
            <div v-if="inProgress.length === 0" class="text-sm text-gray-400 text-center py-4">
              Nothing in progress yet
            </div>
            <div class="flex flex-col gap-4">
              <div
                v-for="entry in inProgress"
                :key="entry.video_id"
                class="cursor-pointer group"
                @click="openVideo({ id: entry.video_id, title: entry.title })"
              >
                <div class="relative aspect-video bg-gray-100 rounded-xl overflow-hidden mb-2 group-hover:opacity-80 transition" @vue:mounted="loadOsThumbnail(entry)">
                  <img v-if="osThumbnails[entry.video_id]" :src="osThumbnails[entry.video_id]" class="w-full h-full object-cover" />
                  <img v-else-if="(entry.local_thumbnail_path || entry.thumbnail_path) && !brokenCovers.has(entry.video_id)" :src="resolveImagePath(entry.local_thumbnail_path || entry.thumbnail_path)" class="w-full h-full object-cover" @error="brokenCovers.add(entry.video_id)" />
                  <div v-else class="w-full h-full bg-gray-200 flex items-center justify-center">
                    <svg class="w-10 h-10 text-gray-400" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
                  </div>
                  <div class="absolute bottom-0 left-0 right-0 h-1 bg-black/40">
                    <div class="h-full bg-[#0B3D91]" :style="{ width: entry.progress + '%' }" />
                  </div>
                  <button class="absolute top-2 right-2" @click.stop="toggleFavorite({ id: entry.video_id })">
                    <svg v-if="isFavorited(entry.video_id)" class="w-4 h-4 text-red-500" fill="currentColor" viewBox="0 0 24 24"><path d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z" /></svg>
                    <svg v-else class="w-4 h-4 text-white/40 hover:text-red-400" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z" /></svg>
                  </button>
                </div>
                <div class="flex items-start justify-between gap-2">
                  <p class="text-sm font-medium truncate">{{ entry.title || 'Video #' + entry.video_id }}</p>
                  <span class="text-xs text-gray-500 shrink-0">{{ entry.progress }}%</span>
                </div>
              </div>
            </div>
            </div>
          </div>

          <!-- Favorites -->
          <div class="flex flex-col flex-1 min-h-0 p-5">
            <h2 class="text-xl font-bold font-serif mb-4 shrink-0">
              Favorites
              <span class="text-sm font-normal text-gray-500 ml-1">({{ favoritesStore.favoriteVideos.length }})</span>
            </h2>
            <div class="flex-1 min-h-0 overflow-y-auto">
            <div v-if="favoritesStore.favoriteVideos.length === 0" class="text-sm text-gray-400 text-center py-4">
              No favorites yet
            </div>
            <div class="flex flex-col gap-4">
              <div
                v-for="fav in favoritesStore.favoriteVideos"
                :key="fav.video_id || fav.id"
                class="cursor-pointer group"
                @click="openVideo(fav)"
              >
                <div class="relative aspect-video bg-gray-100 rounded-xl overflow-hidden mb-2 group-hover:opacity-80 transition" @vue:mounted="loadOsThumbnail(fav)">
                  <img v-if="osThumbnails[fav.video_id || fav.id]" :src="osThumbnails[fav.video_id || fav.id]" class="w-full h-full object-cover" />
                  <img v-else-if="fav.local_thumbnail_path || fav.thumbnail_path" :src="resolveImagePath(fav.local_thumbnail_path || fav.thumbnail_path)" class="w-full h-full object-cover" />
                  <div v-else class="w-full h-full bg-gray-200 flex items-center justify-center">
                    <svg class="w-10 h-10 text-gray-400" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
                  </div>
                  <button class="absolute top-2 right-2" @click.stop="toggleFavorite(fav)">
                    <svg class="w-4 h-4 text-red-500" fill="currentColor" viewBox="0 0 24 24"><path d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z" /></svg>
                  </button>
                </div>
                <p class="text-sm font-medium truncate">{{ fav.title || 'Video #' + (fav.video_id || fav.id) }}</p>
              </div>
            </div>
            </div>
          </div>

          </aside>
        </div>
      </div>
    </div>

    <VideoModal
      :show="showVideoModal"
      :video="selectedVideo"
      @close="closeVideo"
      @update="onVideoUpdate"
      @delete="onVideoDeleted"
      @play="onPlayVideo"
      @edit="onEditVideo"
      @scenecutter="onGoToSceneCutter"
    />

    <VideoPlayerModal
      :videoId="playingVideoId"
      :show="showVideoPlayer"
      @close="onPlayerClose"
    />

    <MediaFilterModal
      :show="showMediaFilterModal"
      :initial-filters="activeFilters"
      :initial-video-id="filterInitialVideoId"
      @close="showMediaFilterModal = false"
      @apply="applyFilters"
      @edit="onFilterEditVideo"
    />
  </div>
</template>
