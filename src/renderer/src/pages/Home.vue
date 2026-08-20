<script setup>
import { ref, computed, onMounted, reactive } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import Sidebar from '../components/Sidebar.vue'
import TopBar from '../components/TopBar.vue'
import VideoModal from '../components/VideoModal.vue'
import VideoPlayerModal from '../components/VideoPlayerModal.vue'
import FavoritesSidebar from '../components/FavoritesSidebar.vue'
import PerformerDetailModal from '../components/PerformerDetailModal.vue'
import { useMediaStore } from '../stores/media.js'
import { useFavoritesStore } from '../stores/favorites.js'
import { usePerformerStore } from '../stores/performer.js'
import { useSettingsStore } from '../stores/settings.js'
import { useWatchHistoryStore } from '../stores/watchHistory.js'
import { useMediaPath } from '../composables/useMediaPath.js'

const router = useRouter()
const route = useRoute()
const mediaStore = useMediaStore()
const favoritesStore = useFavoritesStore()
const performerStore = usePerformerStore()
const settings = useSettingsStore()
const watchHistoryStore = useWatchHistoryStore()
const { resolveImagePath } = useMediaPath()

// Popups
const showFavoritesPopup = ref(false)
const showLastWatchedPopup = ref(false)
const showLatestPopup = ref(false)
const showFavPerformersPopup = ref(false)
const selectedFavPerformerId = ref(null)
const showPerformerDetail = ref(false)

function openFavPerformerDetail(performer) {
  selectedFavPerformerId.value = performer.id
  showPerformerDetail.value = true
}
const allLatestUploads = ref([])
const allLatestLoading = ref(false)

function openFavoritesPopup() {
  showFavoritesPopup.value = true
}

async function openLatestPopup() {
  showLatestPopup.value = true
  if (allLatestUploads.value.length) return
  allLatestLoading.value = true
  try {
    allLatestUploads.value = await window.db.videos.getAll({ limit: 20, offset: 0, sort_by: 'created_at', sort_dir: 'desc' })
    for (const v of allLatestUploads.value) loadOsThumbnail(v)
  } catch {}
  allLatestLoading.value = false
}

async function openLastWatchedPopup() {
  showLastWatchedPopup.value = true
  if (!watchHistoryStore.items?.length) await watchHistoryStore.loadAll('all')
}

const lastWatched20 = computed(() =>
  (watchHistoryStore.items || []).filter(h => h.watch_time_seconds > 0).slice(0, 20)
)

const showVideoModal = ref(false)
const selectedVideo = ref(null)

const stats = ref({
  total: 0, scenes: 0, picture_sets: 0, full_movies: 0,
  female: 0, male: 0, gay_ts: 0, performers: 0
})

const latestUploads = ref([])
const latestLoading = ref(false)

onMounted(async () => {
  latestLoading.value = true
  await Promise.all([
    favoritesStore.loadFavoriteVideos(),
    favoritesStore.loadFavoritePerformers(),
    settings.load()
  ])
  try {
    latestUploads.value = await window.db.videos.getAll({ limit: 4, offset: 0, sort_by: 'created_at', sort_dir: 'desc' })
  } catch {}
  latestLoading.value = false
  try {
    stats.value = await window.db.stats()
  } catch {}
  if (route.query.openVideo) {
    const video = await window.db.videos.getById(Number(route.query.openVideo))
    if (video) openVideo(video)
  }
})

const osThumbnails = reactive({})

async function loadOsThumbnail(video) {
  if (osThumbnails[video.id] !== undefined) return
  if (video.video_type === 'picture') return
  const path = video.local_video_path
  if (!path || path.startsWith('[')) return
  osThumbnails[video.id] = null
  try {
    osThumbnails[video.id] = await window.api.getVideoThumbnail(path)
  } catch {}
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

const showVideoPlayer = ref(false)
const playingVideoId = ref(null)
const playingVideo = ref(null)

function openVideo(video) {
  selectedVideo.value = video
  showVideoModal.value = true
}

function closeVideo() {
  showVideoModal.value = false
  selectedVideo.value = null
}

function onPlayVideo(id, video) {
  playingVideoId.value = id
  playingVideo.value = video
  showVideoModal.value = false
  showVideoPlayer.value = true
}

function onPlayerClose() {
  showVideoPlayer.value = false
  if (selectedVideo.value) {
    showVideoModal.value = true
  }
  playingVideoId.value = null
  playingVideo.value = null
}

async function onEditVideo(id) {
  closeVideo()
  await router.replace({ name: 'Home', query: { openVideo: id } })
  router.push({ name: 'EditMedia', params: { id } })
}

function onVideoUpdate(updated) {
  selectedVideo.value = updated
  const idx = latestUploads.value.findIndex(v => v.id === updated.id)
  if (idx !== -1) latestUploads.value[idx] = { ...latestUploads.value[idx], ...updated }
  favoritesStore.patchVideo(updated)
  delete osThumbnails[updated.id]
  loadOsThumbnail(updated)
}

async function toggleFavorite(video) {
  await favoritesStore.toggleVideoFavorite(video.id)
}
</script>

<template>
  <div class="flex h-screen w-full text-[#111111] overflow-hidden">
    <Sidebar />

    <div class="flex-1 flex flex-col overflow-hidden">
      <TopBar title="Home" :show-filter="true" :search-redirect="true" />

      <!-- Content Area -->
      <div class="flex flex-1 overflow-hidden px-4 pb-4 gap-4">
        <!-- Left Column -->
        <div class="flex-1 flex flex-col gap-4 overflow-y-auto pr-2">

          <!-- Greeting -->
          <div v-if="settings.userName || settings.welcomeMessage" class="px-1 text-center">
            <h2 v-if="settings.userName" class="text-lg font-semibold text-[#111111]">
              Welcome back, <span class="text-[#0B3D91]">{{ settings.userName }}</span>
            </h2>
            <p v-if="settings.welcomeMessage" class="text-sm text-gray-500 mt-0.5">{{ settings.welcomeMessage }}</p>
          </div>

          <!-- Stats: total media + breakdown -->
          <div class="shrink-0 bg-white rounded-2xl border border-gray-200 overflow-hidden">
            <!-- Top row: total + performers -->
            <div class="grid grid-cols-2 divide-x divide-gray-100 border-b border-gray-100">
              <button
                class="px-4 py-3 text-center hover:bg-black/5 transition cursor-pointer"
                @click="router.push({ name: 'Media' })"
              >
                <p class="text-2xl font-bold text-[#0B3D91]">{{ (stats.total || 0).toLocaleString() }}</p>
                <p class="text-xs text-gray-500 mt-0.5 font-medium uppercase tracking-wide">Total Media</p>
              </button>
              <button
                class="px-4 py-3 text-center hover:bg-black/5 transition cursor-pointer"
                @click="router.push({ name: 'Actress' })"
              >
                <p class="text-2xl font-bold text-[#0B3D91]">{{ (stats.performers || 0).toLocaleString() }}</p>
                <p class="text-xs text-gray-500 mt-0.5 font-medium uppercase tracking-wide">Performers</p>
              </button>
            </div>
            <!-- Bottom row: breakdown by gender & type -->
            <div class="grid grid-cols-3 gap-px bg-gray-100">
              <button
                class="bg-white px-2 py-3 text-center hover:bg-black/5 transition cursor-pointer"
                @click="router.push({ name: 'Actress', query: { gender: 'female' } })"
              >
                <p class="text-lg font-bold text-pink-600">{{ (stats.female || 0).toLocaleString() }}</p>
                <p class="text-xs text-gray-400 mt-0.5">Female</p>
              </button>
              <button
                class="bg-white px-2 py-3 text-center hover:bg-black/5 transition cursor-pointer"
                @click="router.push({ name: 'Actress', query: { gender: 'male' } })"
              >
                <p class="text-lg font-bold text-blue-600">{{ (stats.male || 0).toLocaleString() }}</p>
                <p class="text-xs text-gray-400 mt-0.5">Male</p>
              </button>
              <button
                class="bg-white px-2 py-3 text-center hover:bg-black/5 transition cursor-pointer"
                @click="router.push({ name: 'Actress', query: { gender: 'gay_ts' } })"
              >
                <p class="text-lg font-bold text-purple-600">{{ (stats.gay_ts || 0).toLocaleString() }}</p>
                <p class="text-xs text-gray-400 mt-0.5">Gay / TS</p>
              </button>
              <button
                class="bg-white px-2 py-3 text-center hover:bg-black/5 transition cursor-pointer"
                @click="router.push({ name: 'Media', query: { type: 'scene' } })"
              >
                <p class="text-lg font-bold text-violet-600">{{ (stats.scenes || 0).toLocaleString() }}</p>
                <p class="text-xs text-gray-400 mt-0.5">Scenes</p>
              </button>
              <button
                class="bg-white px-2 py-3 text-center hover:bg-black/5 transition cursor-pointer"
                @click="router.push({ name: 'Media', query: { type: 'picture' } })"
              >
                <p class="text-lg font-bold text-pink-500">{{ (stats.picture_sets || 0).toLocaleString() }}</p>
                <p class="text-xs text-gray-400 mt-0.5">Picture Sets</p>
              </button>
              <button
                class="bg-white px-2 py-3 text-center hover:bg-black/5 transition cursor-pointer"
                @click="router.push({ name: 'Media', query: { type: 'full' } })"
              >
                <p class="text-lg font-bold text-[#0B3D91]">{{ (stats.full_movies || 0).toLocaleString() }}</p>
                <p class="text-xs text-gray-400 mt-0.5">Full Movies</p>
              </button>
            </div>
          </div>

          <!-- Latest Uploads Section -->
          <section class="bg-white rounded-2xl p-6 border border-gray-200">
            <div class="flex items-center justify-between mb-5">
              <h2 class="text-2xl font-bold font-serif">Latest Uploads</h2>
              <button class="text-sm text-gray-500 hover:text-[#111111] transition" @click="openLatestPopup">See All</button>
            </div>

            <!-- Loading -->
            <div v-if="latestLoading" class="grid grid-cols-4 gap-4">
              <div v-for="i in 4" :key="i" class="aspect-video bg-gray-200 rounded-2xl animate-pulse" />
            </div>

            <!-- Empty -->
            <div v-else-if="latestUploads.length === 0" class="flex items-center justify-center py-10">
              <p class="text-sm text-gray-400">No videos yet. Add your first video!</p>
            </div>

            <!-- Grid -->
            <div v-else class="grid grid-cols-4 gap-4">
              <div v-for="video in latestUploads" :key="video.id" class="cursor-pointer group"
                @vue:mounted="loadOsThumbnail(video)"
                @click="openVideo(video)">
                <div
                  class="aspect-video bg-gray-100 rounded-2xl overflow-hidden relative group-hover:opacity-80 transition">
                  <img v-if="osThumbnails[video.id]"
                    :src="osThumbnails[video.id]" :alt="video.title"
                    class="w-full h-full object-cover" />
                  <img v-else-if="video.local_thumbnail_path || video.thumbnail_path"
                    :src="resolveImagePath(video.local_thumbnail_path || video.thumbnail_path)" :alt="video.title"
                    class="w-full h-full object-cover" />
                  <div v-else
                    class="w-full h-full bg-gray-200 flex items-center justify-center">
                    <svg class="w-8 h-8 text-gray-400" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M8 5v14l11-7z" />
                    </svg>
                  </div>

                  <!-- Duration -->
                  <span v-if="video.duration"
                    class="absolute bottom-2 right-2 bg-black/70 text-white text-xs px-1.5 py-0.5 rounded font-mono">
                    {{ formatDuration(video.duration) }}
                  </span>

                  <!-- Play overlay -->
                  <div
                    class="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition">
                    <div
                      class="w-9 h-9 bg-white/20 backdrop-blur-sm rounded-full flex items-center justify-center border border-white/30">
                      <svg class="w-4 h-4 text-white ml-0.5" fill="currentColor" viewBox="0 0 24 24">
                        <path d="M8 5v14l11-7z" />
                      </svg>
                    </div>
                  </div>
                </div>
                <p class="text-sm text-center mt-2 text-[#111111] truncate px-1">{{ video.title }}</p>
              </div>
            </div>
          </section>

          <!-- Featured Actresses -->
          <section class="bg-white rounded-2xl p-6 border border-gray-200">
            <div class="flex items-center justify-between mb-5">
              <h2 class="text-2xl font-bold font-serif">Favourite Performers</h2>
              <button class="text-sm text-gray-500 hover:text-[#111111] transition"
                @click="showFavPerformersPopup = true">
                See All
              </button>
            </div>

            <!-- Empty -->
            <div v-if="favoritesStore.favoritePerformers.length === 0" class="flex items-center justify-center py-6">
              <p class="text-sm text-gray-400">No favourite performers yet. Heart a performer to feature them here.</p>
            </div>

            <!-- Grid -->
            <div v-else class="flex gap-5 flex-wrap">
              <div v-for="performer in favoritesStore.favoritePerformers" :key="performer.id"
                class="flex flex-col items-center gap-2 cursor-pointer group w-20"
                @click="openFavPerformerDetail(performer)">
                <!-- Avatar -->
                <div
                  class="w-16 h-16 rounded-full overflow-hidden border-2 border-gray-200 group-hover:border-[#0B3D91] transition shrink-0">
                  <img v-if="performer.profile_image_path" :src="performer.profile_image_path" :alt="performer.name"
                    class="w-full h-full object-cover" />
                  <div v-else
                    class="w-full h-full bg-[#0B3D91] flex items-center justify-center text-lg font-bold text-white">
                    {{ performer.name?.charAt(0).toUpperCase() || '?' }}
                  </div>
                </div>
                <!-- Name -->
                <p class="text-xs text-center text-[#111111] group-hover:text-[#0B3D91] transition truncate w-full px-1">{{
                  performer.name }}</p>
              </div>
            </div>
          </section>

          <!-- Stats Row -->

        </div>

        <!-- Right Column - Favorites Sidebar -->
        <FavoritesSidebar @open-video="openVideo" @see-all-favorites="openFavoritesPopup" @see-all-last-watched="openLastWatchedPopup" />
      </div>
    </div>

<VideoModal :show="showVideoModal" :video="selectedVideo" @close="closeVideo"
      @update="onVideoUpdate" @toggle-favorite="toggleFavorite($event)" @play="onPlayVideo" @edit="onEditVideo" />
<VideoPlayerModal :show="showVideoPlayer" :videoId="playingVideoId" @close="onPlayerClose" />
<PerformerDetailModal :show="showPerformerDetail" :performer-id="selectedFavPerformerId" @close="showPerformerDetail = false; selectedFavPerformerId = null" />

<!-- ── Latest Uploads Popup ── -->
<Teleport to="body">
  <Transition name="modal">
    <div v-if="showLatestPopup" class="fixed inset-0 z-[500] flex items-center justify-center p-6">
      <div class="fixed inset-0 bg-black/60 backdrop-blur-sm" @click="showLatestPopup = false" />
      <div class="relative bg-white rounded-2xl shadow-2xl w-full max-w-5xl max-h-[85vh] flex flex-col overflow-hidden">
        <div class="flex items-center justify-between px-6 py-4 border-b border-gray-100 shrink-0">
          <h2 class="text-xl font-bold font-serif">Latest Uploads</h2>
          <button class="p-1.5 rounded-full hover:bg-gray-100 text-gray-400 hover:text-gray-700 transition" @click="showLatestPopup = false">
            <svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M6 18L18 6M6 6l12 12"/></svg>
          </button>
        </div>
        <div class="overflow-y-auto p-6">
          <div v-if="allLatestLoading" class="grid grid-cols-4 gap-4">
            <div v-for="i in 8" :key="i" class="aspect-video bg-gray-200 rounded-xl animate-pulse" />
          </div>
          <div v-else class="grid grid-cols-4 gap-4">
            <div v-for="video in allLatestUploads" :key="video.id" class="cursor-pointer group" @click="showLatestPopup = false; openVideo(video)">
              <div class="aspect-video bg-gray-100 rounded-xl overflow-hidden relative group-hover:opacity-80 transition">
                <img v-if="osThumbnails[video.id]" :src="osThumbnails[video.id]" :alt="video.title" class="w-full h-full object-cover" />
                <img v-else-if="video.local_thumbnail_path || video.thumbnail_path" :src="resolveImagePath(video.local_thumbnail_path || video.thumbnail_path)" :alt="video.title" class="w-full h-full object-cover" />
                <div v-else class="w-full h-full bg-gray-200 flex items-center justify-center">
                  <svg class="w-8 h-8 text-gray-400" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>
                </div>
                <span v-if="video.duration" class="absolute bottom-2 right-2 bg-black/70 text-white text-xs px-1.5 py-0.5 rounded font-mono">{{ formatDuration(video.duration) }}</span>
              </div>
              <p class="text-sm text-center mt-2 text-[#111111] truncate px-1">{{ video.title }}</p>
              <p class="text-xs text-center text-gray-400 truncate px-1">{{ video.created_at ? video.created_at.slice(0,10) : '' }}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  </Transition>
</Teleport>

<!-- ── Favorites Popup ── -->
<Teleport to="body">
  <Transition name="modal">
    <div v-if="showFavoritesPopup" class="fixed inset-0 z-[500] flex items-center justify-center p-6">
      <div class="fixed inset-0 bg-black/60 backdrop-blur-sm" @click="showFavoritesPopup = false" />
      <div class="relative bg-white rounded-2xl shadow-2xl w-full max-w-5xl max-h-[85vh] flex flex-col overflow-hidden">
        <div class="flex items-center justify-between px-6 py-4 border-b border-gray-100 shrink-0">
          <h2 class="text-xl font-bold font-serif">All Favorites <span class="text-sm font-normal text-gray-400 ml-2">{{ favoritesStore.favoriteVideos.length }} videos</span></h2>
          <button class="p-1.5 rounded-full hover:bg-gray-100 text-gray-400 hover:text-gray-700 transition" @click="showFavoritesPopup = false">
            <svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M6 18L18 6M6 6l12 12"/></svg>
          </button>
        </div>
        <div class="overflow-y-auto p-6">
          <div v-if="favoritesStore.favoriteVideos.length === 0" class="flex items-center justify-center py-16">
            <p class="text-sm text-gray-400">No favorites yet.</p>
          </div>
          <div v-else class="grid grid-cols-4 gap-4">
            <div v-for="video in favoritesStore.favoriteVideos" :key="video.id" class="cursor-pointer group" @click="showFavoritesPopup = false; openVideo(video)">
              <div class="aspect-video bg-gray-100 rounded-xl overflow-hidden relative group-hover:opacity-80 transition">
                <img v-if="video.local_thumbnail_path || video.thumbnail_path" :src="resolveImagePath(video.thumbnail_path, video.local_thumbnail_path)" :alt="video.title" class="w-full h-full object-cover" />
                <div v-else class="w-full h-full bg-gray-200 flex items-center justify-center">
                  <svg class="w-8 h-8 text-gray-400" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>
                </div>
                <span v-if="video.duration" class="absolute bottom-2 right-2 bg-black/70 text-white text-xs px-1.5 py-0.5 rounded font-mono">{{ formatDuration(video.duration) }}</span>
              </div>
              <p class="text-sm font-medium mt-2 truncate px-1">{{ video.title }}</p>
              <p class="text-xs text-gray-400 truncate px-1">{{ video.studio_name || '—' }}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  </Transition>
</Teleport>

<!-- ── Last Watched Popup ── -->
<Teleport to="body">
  <Transition name="modal">
    <div v-if="showLastWatchedPopup" class="fixed inset-0 z-[500] flex items-center justify-center p-6">
      <div class="fixed inset-0 bg-black/60 backdrop-blur-sm" @click="showLastWatchedPopup = false" />
      <div class="relative bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden">
        <div class="flex items-center justify-between px-6 py-4 border-b border-gray-100 shrink-0">
          <h2 class="text-xl font-bold font-serif">Last Watched</h2>
          <button class="p-1.5 rounded-full hover:bg-gray-100 text-gray-400 hover:text-gray-700 transition" @click="showLastWatchedPopup = false">
            <svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M6 18L18 6M6 6l12 12"/></svg>
          </button>
        </div>
        <div class="overflow-y-auto p-6 flex flex-col gap-3">
          <div v-if="lastWatched20.length === 0" class="flex items-center justify-center py-16">
            <p class="text-sm text-gray-400">Nothing watched yet.</p>
          </div>
          <div v-for="entry in lastWatched20" :key="entry.video_id"
            class="flex items-center gap-4 p-3 rounded-xl border border-gray-100 hover:border-[#0B3D91]/30 cursor-pointer group transition"
            @click="showLastWatchedPopup = false; openVideo({ ...entry, id: entry.video_id })">
            <div class="w-24 h-14 rounded-lg overflow-hidden bg-gray-100 shrink-0 relative">
              <img v-if="entry.local_thumbnail_path || entry.thumbnail_path" :src="resolveImagePath(entry.thumbnail_path, entry.local_thumbnail_path)" class="w-full h-full object-cover group-hover:opacity-80 transition" />
              <div v-else class="w-full h-full bg-gray-200 flex items-center justify-center">
                <svg class="w-5 h-5 text-gray-400" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>
              </div>
              <div class="absolute bottom-0 left-0 right-0 h-1 bg-black/20">
                <div class="h-full bg-[#0B3D91]" :style="{ width: (entry.progress || 0) + '%' }" />
              </div>
            </div>
            <div class="flex-1 min-w-0">
              <p class="font-medium text-sm truncate group-hover:text-[#0B3D91] transition">{{ entry.title || 'Video #' + entry.video_id }}</p>
              <p class="text-xs text-gray-400 mt-0.5">{{ entry.completed ? 'Completed' : (entry.progress || 0) + '% watched' }}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  </Transition>
</Teleport>

<!-- ── Favourite Performers Popup ── -->
<Teleport to="body">
  <Transition name="modal">
    <div v-if="showFavPerformersPopup" class="fixed inset-0 z-[500] flex items-center justify-center p-6">
      <div class="fixed inset-0 bg-black/60 backdrop-blur-sm" @click="showFavPerformersPopup = false" />
      <div class="relative bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[85vh] flex flex-col overflow-hidden">
        <div class="flex items-center justify-between px-6 py-4 border-b border-gray-100 shrink-0">
          <h2 class="text-xl font-bold font-serif">Favourite Performers <span class="text-sm font-normal text-gray-400 ml-2">{{ favoritesStore.favoritePerformers.length }}</span></h2>
          <button class="p-1.5 rounded-full hover:bg-gray-100 text-gray-400 hover:text-gray-700 transition" @click="showFavPerformersPopup = false">
            <svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M6 18L18 6M6 6l12 12"/></svg>
          </button>
        </div>
        <div class="overflow-y-auto p-6">
          <div v-if="favoritesStore.favoritePerformers.length === 0" class="flex items-center justify-center py-16">
            <p class="text-sm text-gray-400">No favourite performers yet.</p>
          </div>
          <div v-else class="grid grid-cols-5 gap-5">
            <div v-for="performer in favoritesStore.favoritePerformers" :key="performer.id"
              class="flex flex-col items-center gap-2 cursor-pointer group"
              @click="showFavPerformersPopup = false; openFavPerformerDetail(performer)">
              <div class="w-20 h-20 rounded-full overflow-hidden border-2 border-gray-200 group-hover:border-[#0B3D91] transition shrink-0">
                <img v-if="performer.profile_image_path" :src="performer.profile_image_path" :alt="performer.name" class="w-full h-full object-cover" />
                <div v-else class="w-full h-full bg-[#0B3D91] flex items-center justify-center text-2xl font-bold text-white">
                  {{ performer.name?.charAt(0).toUpperCase() || '?' }}
                </div>
              </div>
              <p class="text-xs text-center text-[#111111] group-hover:text-[#0B3D91] transition truncate w-full px-1">{{ performer.name }}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  </Transition>
</Teleport>

  </div>
</template>
