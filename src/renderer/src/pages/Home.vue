<script setup>
import { ref, computed, onMounted, reactive } from 'vue'
import { useRouter } from 'vue-router'
import Sidebar from '../components/Sidebar.vue'
import TopBar from '../components/TopBar.vue'
import VideoModal from '../components/VideoModal.vue'
import FavoritesSidebar from '../components/FavoritesSidebar.vue'
import { useMediaStore } from '../stores/media.js'
import { useFavoritesStore } from '../stores/favorites.js'
import { usePerformerStore } from '../stores/performer.js'
import { useSettingsStore } from '../stores/settings.js'
import { useMediaPath } from '../composables/useMediaPath.js'

const router = useRouter()
const mediaStore = useMediaStore()
const favoritesStore = useFavoritesStore()
const performerStore = usePerformerStore()
const settings = useSettingsStore()
const { resolveImagePath } = useMediaPath()

const showVideoModal = ref(false)
const selectedVideo = ref(null)

const stats = ref({
  total: 0, scenes: 0, picture_sets: 0, full_movies: 0,
  female: 0, male: 0, gay_ts: 0, performers: 0
})

onMounted(async () => {
  await Promise.all([
    mediaStore.loadAll({ limit: 4, offset: 0, sort: 'recent' }),
    favoritesStore.loadFavoriteVideos(),
    performerStore.loadAll({ limit: 8 }),
    settings.load()
  ])
  try {
    stats.value = await window.db.stats()
  } catch {}
})

const latestUploads = computed(() => mediaStore.items.slice(0, 4))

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

function openVideo(video) {
  selectedVideo.value = video
  showVideoModal.value = true
}

function closeVideo() {
  showVideoModal.value = false
  selectedVideo.value = null
}

function onVideoUpdate(updated) {
  selectedVideo.value = updated
  const idx = mediaStore.items.findIndex(v => v.id === updated.id)
  if (idx !== -1) mediaStore.items[idx] = { ...mediaStore.items[idx], ...updated }
  favoritesStore.patchVideo(updated)
  // Clear cached OS thumbnail so it reloads if a local path was just set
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
          <div v-if="settings.userName || settings.welcomeMessage" class="px-1">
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
              <div class="flex items-center gap-3">
                <button
                  class="px-4 py-1.5 bg-[#0F7B0F] hover:bg-[#0a6a0a] text-white text-sm font-semibold rounded-full transition"
                  @click="router.push({ name: 'AddMedia' })">
                  + Add Media
                </button>
                <button class="text-sm text-gray-500 hover:text-[#111111] transition"
                  @click="router.push({ name: 'Media' })">
                  See All
                </button>
              </div>
            </div>

            <!-- Loading -->
            <div v-if="mediaStore.loading" class="grid grid-cols-4 gap-4">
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
              <h2 class="text-2xl font-bold font-serif">Featured Performers</h2>
              <button class="text-sm text-gray-500 hover:text-[#111111] transition"
                @click="router.push({ name: 'Actress' })">
                See All
              </button>
            </div>

            <!-- Loading -->
            <div v-if="performerStore.loading" class="flex gap-6">
              <div v-for="i in 8" :key="i" class="flex flex-col items-center gap-2">
                <div class="w-16 h-16 rounded-full bg-gray-200 animate-pulse" />
                <div class="h-3 w-14 bg-gray-200 rounded animate-pulse" />
              </div>
            </div>

            <!-- Empty -->
            <div v-else-if="performerStore.items.length === 0" class="flex items-center justify-center py-6">
              <p class="text-sm text-gray-400">No performers yet.</p>
            </div>

            <!-- Grid -->
            <div v-else class="flex gap-5 flex-wrap">
              <div v-for="performer in performerStore.items" :key="performer.id"
                class="flex flex-col items-center gap-2 cursor-pointer group w-20"
                @click="router.push({ name: 'Actress' })">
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
        <FavoritesSidebar />
      </div>
    </div>

<VideoModal :show="showVideoModal" :video="selectedVideo" @close="closeVideo"
      @update="onVideoUpdate" @toggle-favorite="toggleFavorite($event)" />
  </div>
</template>
