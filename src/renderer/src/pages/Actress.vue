<script setup>
import { ref, reactive, computed, watch, onMounted } from 'vue'
import { useRouter, useRoute, onBeforeRouteLeave } from 'vue-router'
import Sidebar from '../components/Sidebar.vue'
import TopBar from '../components/TopBar.vue'
import CharacterModal from '../components/CharacterModal.vue'
import VideoModal from '../components/VideoModal.vue'
import { usePerformerStore } from '../stores/performer.js'
import { useFavoritesStore } from '../stores/favorites.js'
import { useWatchHistoryStore } from '../stores/watchHistory.js'
import { useMediaPath } from '../composables/useMediaPath.js'
import { useToastStore } from '../stores/toast.js'

const router = useRouter()
const route = useRoute()
const performerStore = usePerformerStore()
const favoritesStore = useFavoritesStore()
const watchHistoryStore = useWatchHistoryStore()
const { resolveImagePath } = useMediaPath()
const toast = useToastStore()

const osThumbnails = reactive({})
async function loadOsThumbnail(video) {
  const key = video.id ?? video.video_id
  if (osThumbnails[key] !== undefined) return
  if (!video.local_video_path || video.video_type === 'picture') return
  osThumbnails[key] = null
  try { osThumbnails[key] = await window.api.getVideoThumbnail(video.local_video_path) } catch {}
}

// Video modal (for sidebar media items)
const selectedVideo = ref(null)
const showVideoModal = ref(false)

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
}

function isFavorited(videoId) {
  return favoritesStore.favoriteVideos.some((v) => v.video_id === videoId || v.id === videoId)
}

async function toggleFavoriteVideo(video) {
  await favoritesStore.toggleVideoFavorite(video.id || video.video_id)
}

const rightCollapsed = ref(false)

const inProgress = computed(() =>
  watchHistoryStore.items?.filter((h) => h.watch_time_seconds > 0 && !h.completed).slice(0, 5) || []
)

const recentlyViewed = ref([])

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')
const activeLetter = ref('A')
const searchInput = ref('')
const search = ref('')
const currentPage = ref(1)
const viewMode = ref('grid')
const perPage = computed(() => 18)
const totalPages = computed(() => Math.max(1, Math.ceil(performerStore.total / perPage.value)))

const showCharacterModal = ref(false)
const selectedActress = ref(null)
const showActressModal = ref(false)
const activeModalTab = ref('bio')
const actressVideos = ref([])
const videosLoading = ref(false)
const videosPage = ref(1)
const videosPerPage = 5
const videosTotalPages = computed(() => Math.max(1, Math.ceil(actressVideos.value.length / videosPerPage)))
const paginatedVideos = computed(() => {
  const start = (videosPage.value - 1) * videosPerPage
  return actressVideos.value.slice(start, start + videosPerPage)
})
const activeCharacterFilters = reactive({})
const profileImageError = ref(false)
const findingActressCover = ref(false)

function hasActiveFilters() {
  return Object.values(activeCharacterFilters).some(v =>
    Array.isArray(v) ? v.length > 0 : !!v
  )
}

function applyCharacterFilters(filters) {
  Object.assign(activeCharacterFilters, filters)
  if (hasActiveFilters()) activeLetter.value = null
  currentPage.value = 1
  loadPerformers()
}

async function loadPerformers() {
  await performerStore.loadAll({
    letter: (search.value || hasActiveFilters()) ? undefined : (activeLetter.value || undefined),
    search: search.value || undefined,
    ethnicity: Array.isArray(activeCharacterFilters.ethnicity)
      ? (activeCharacterFilters.ethnicity.length ? activeCharacterFilters.ethnicity.join(',') : undefined)
      : (activeCharacterFilters.ethnicity || undefined),
    hair_color: Array.isArray(activeCharacterFilters.hairColor)
      ? (activeCharacterFilters.hairColor.length ? activeCharacterFilters.hairColor.join(',') : undefined)
      : (activeCharacterFilters.hairColor || undefined),
    tattoo: activeCharacterFilters.tattoo || undefined,
    piercing: activeCharacterFilters.piercing || undefined,
    birthday: activeCharacterFilters.birthday || undefined,
    active_year_from: activeCharacterFilters.activeYearFrom || undefined,
    active_year_to: activeCharacterFilters.activeYearTo || undefined,
    breast_sizes: activeCharacterFilters.breastSizes || undefined,
    gender: activeCharacterFilters.gender || undefined,
    limit: perPage.value,
    offset: (currentPage.value - 1) * perPage.value
  })
}

onMounted(async () => {
  const saved = performerStore.popFilterState()
  if (saved) {
    searchInput.value = saved.searchInput
    search.value = saved.search
    Object.assign(activeCharacterFilters, saved.activeCharacterFilters)
    activeLetter.value = saved.activeLetter
    currentPage.value = saved.currentPage
    viewMode.value = saved.viewMode
    await loadPerformers()
    if (saved.openActressId) {
      openActress({ id: saved.openActressId })
    }
  } else {
    if (route.query.gender) {
      activeCharacterFilters.gender = route.query.gender
    }
    if (route.query.q) {
      searchInput.value = route.query.q
      search.value = route.query.q
    }
    await loadPerformers()
    if (route.query.open) {
      openActress({ id: Number(route.query.open) })
    }
  }
  favoritesStore.loadFavoritePerformers()
  favoritesStore.loadFavoriteVideos()
  watchHistoryStore.loadAll('in_progress')
})

onBeforeRouteLeave((to) => {
  if (to.name === 'VideoPlayer') {
    performerStore.saveFilterState({
      searchInput: searchInput.value,
      search: search.value,
      activeCharacterFilters: { ...activeCharacterFilters },
      activeLetter: activeLetter.value,
      currentPage: currentPage.value,
      viewMode: viewMode.value,
      openActressId: showActressModal.value && selectedActress.value?.id ? selectedActress.value.id : null,
    })
  }
})

watch(() => route.query.open, (id) => {
  if (id) openActress({ id: Number(id) })
})

watch(viewMode, () => {
  currentPage.value = 1
  loadPerformers()
})

watch(activeLetter, () => {
  currentPage.value = 1
  loadPerformers()
})

watch(currentPage, () => loadPerformers())

let searchTimer = null
watch(searchInput, (val) => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    search.value = val
    currentPage.value = 1
    loadPerformers()
    router.replace({ query: { ...route.query, q: val || undefined } })
  }, 500)
})

async function findActressCover() {
  findingActressCover.value = true
  try {
    const picked = await window.api.selectFile([
      { name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif'] }
    ])
    if (picked) {
      await window.db.performers.update(selectedActress.value.id, { profile_image_path: picked })
      selectedActress.value = { ...selectedActress.value, profile_image_path: picked }
      profileImageError.value = false
    }
  } finally {
    findingActressCover.value = false
  }
}

const openActress = async (performer) => {
  profileImageError.value = false
  const detail = await performerStore.getById(performer.id)
  selectedActress.value = detail || performer
  showActressModal.value = true

  // Track recently viewed (max 5, no duplicates)
  recentlyViewed.value = [
    performer,
    ...recentlyViewed.value.filter((p) => p.id !== performer.id)
  ].slice(0, 5)
  activeModalTab.value = 'bio'
  actressVideos.value = []
  videosPage.value = 1
  videosLoading.value = true
  try {
    actressVideos.value = await window.db.videos.getByPerformerId(performer.id)
  } finally {
    videosLoading.value = false
  }
}

const closeActress = () => {
  showActressModal.value = false
  selectedActress.value = null
}

function editActress() {
  const id = selectedActress.value?.id
  if (!id) return
  closeActress()
  router.push({ name: 'EditActress', params: { id } })
}

const showDeleteConfirm = ref(false)
const deleting = ref(false)

async function confirmDelete() {
  const id = selectedActress.value?.id
  if (!id) return
  deleting.value = true
  try {
    await performerStore.remove(id)
    toast.add('Performer deleted.', 'success')
    showDeleteConfirm.value = false
    closeActress()
  } catch {
    toast.add('Failed to delete performer.', 'error')
  } finally {
    deleting.value = false
  }
}

const goToPage = (page) => {
  if (page >= 1 && page <= totalPages.value) {
    currentPage.value = page
  }
}

// Pagination helper: show max 7 page buttons
const visiblePages = computed(() => {
  const total = totalPages.value
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1)
  const current = currentPage.value
  const pages = []
  pages.push(1)
  if (current > 3) pages.push('...')
  for (let i = Math.max(2, current - 1); i <= Math.min(total - 1, current + 1); i++) {
    pages.push(i)
  }
  if (current < total - 2) pages.push('...')
  pages.push(total)
  return pages
})
</script>

<template>
  <div class="flex h-screen w-full text-[#111111] overflow-hidden">
    <Sidebar :show-filter="true" filter-label="Performer Filter" @filter="showCharacterModal = true" />

    <div class="flex-1 flex flex-col overflow-hidden">
      <TopBar title="Performers" :show-add="true" add-label="Add Performer" @add="router.push({ name: 'AddActress' })" />

      <div class="flex flex-1 overflow-hidden px-4 pb-4 gap-4">
        <!-- Left Column - Actress Grid -->
        <div class="flex-1 flex flex-col overflow-y-auto pr-2">
          <!-- Search bar + View Toggle -->
          <div class="px-4 pt-3 pb-1 flex items-center gap-2">
            <input
              v-model="searchInput"
              type="text"
              placeholder="Search performers..."
              class="flex-1 bg-white border border-gray-200 rounded-lg px-4 py-2 text-sm text-[#111111] placeholder-gray-400 focus:outline-none focus:border-[#0B3D91]"
            />
            <div class="flex items-center gap-1 bg-gray-100 rounded-lg p-0.5 shrink-0">
              <button
                class="w-7 h-7 rounded-md flex items-center justify-center transition"
                :class="viewMode === 'grid' ? 'bg-white shadow text-[#0B3D91]' : 'text-gray-400 hover:text-[#111111]'"
                title="Grid view"
                @click="viewMode = 'grid'"
              >
                <svg class="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M3 3h7v7H3V3zm0 11h7v7H3v-7zm11-11h7v7h-7V3zm0 11h7v7h-7v-7z"/>
                </svg>
              </button>
              <button
                class="w-7 h-7 rounded-md flex items-center justify-center transition"
                :class="viewMode === 'list' ? 'bg-white shadow text-[#0B3D91]' : 'text-gray-400 hover:text-[#111111]'"
                title="List view"
                @click="viewMode = 'list'"
              >
                <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path stroke-linecap="round" d="M4 6h16M4 12h16M4 18h16"/>
                </svg>
              </button>
            </div>
          </div>

          <!-- Alphabet Filter -->
          <div class="flex items-center gap-3 px-4 py-3 flex-wrap">
            <button
              v-for="letter in alphabet"
              :key="letter"
              class="text-sm font-semibold transition px-1"
              :class="activeLetter === letter ? 'text-[#0B3D91] font-bold' : 'text-gray-400 hover:text-[#0B3D91]'"
              @click="activeLetter = letter"
            >
              {{ letter }}
            </button>
          </div>

          <!-- Loading -->
          <div v-if="performerStore.loading" class="flex items-center justify-center py-20">
            <span class="text-gray-500 text-sm">Loading performers...</span>
          </div>

          <!-- Empty State -->
          <div v-else-if="performerStore.items.length === 0" class="flex items-center justify-center py-20">
            <span class="text-gray-500 text-sm">
              {{ search ? `No performers matching "${search}"` : `No performers found for "${activeLetter}"` }}
            </span>
          </div>

          <!-- Grid View -->
          <div v-else-if="viewMode === 'grid'" class="grid grid-cols-3 gap-4 px-4 py-2">
            <div
              v-for="performer in performerStore.items"
              :key="performer.id"
              class="bg-white rounded-xl border border-gray-200 overflow-hidden cursor-pointer group hover:border-[#0B3D91]/50 transition"
              @click="openActress(performer)"
            >
              <!-- Portrait Image -->
              <div class="relative aspect-video bg-gray-100 overflow-hidden">
                <img
                  v-if="performer.profile_image_path"
                  :src="resolveImagePath(performer.profile_image_path)"
                  :alt="performer.name"
                  class="w-full h-full object-cover group-hover:opacity-80 transition"
                />
                <div v-else class="w-full h-full bg-gray-200 flex items-center justify-center group-hover:opacity-80 transition">
                  <svg class="w-12 h-12 text-gray-400" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" />
                  </svg>
                </div>
              </div>
              <!-- Name & Info -->
              <div class="p-3 flex items-start justify-between">
                <div>
                  <p class="font-semibold text-sm">{{ performer.name }}</p>
                  <p class="text-xs text-gray-500 mt-0.5">{{ performer.videos_count || 0 }} videos</p>
                </div>
                <span v-if="performer.ethnicity" class="text-xs text-gray-500 shrink-0 mt-0.5">
                  {{ performer.ethnicity }}
                </span>
              </div>
            </div>
          </div>

          <!-- List View -->
          <div v-else class="px-4 py-2 overflow-x-auto">
            <table class="w-full text-sm">
              <thead>
                <tr class="border-b border-gray-200 text-gray-400 text-xs uppercase tracking-wide">
                  <th class="text-left pb-3 pr-4 font-semibold">Name</th>
                  <th class="text-center pb-3 pr-4 font-semibold w-10">Fav</th>
                  <th class="text-center pb-3 pr-4 font-semibold">Scenes</th>
                  <th class="text-center pb-3 pr-4 font-semibold">Movies</th>
                  <th class="text-center pb-3 pr-4 font-semibold">Pictures</th>
                  <th class="text-left pb-3 font-semibold">Date Added</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100">
                <tr
                  v-for="performer in performerStore.items"
                  :key="performer.id"
                  class="hover:bg-blue-50 transition cursor-pointer"
                  @click="openActress(performer)"
                >
                  <!-- Name + avatar -->
                  <td class="py-2.5 pr-4">
                    <div class="flex items-center gap-2.5">
                      <div class="w-8 h-8 rounded-full shrink-0 overflow-hidden bg-[#0B3D91] flex items-center justify-center">
                        <img v-if="performer.profile_image_path" :src="resolveImagePath(performer.profile_image_path)" :alt="performer.name" class="w-full h-full object-cover" />
                        <svg v-else class="w-4 h-4 text-white/60" fill="currentColor" viewBox="0 0 24 24">
                          <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" />
                        </svg>
                      </div>
                      <div class="min-w-0">
                        <p class="font-semibold text-sm truncate">{{ performer.name }}</p>
                        <p class="text-xs text-gray-400 truncate">{{ performer.ethnicity || '' }}</p>
                      </div>
                    </div>
                  </td>
                  <!-- Favourite star -->
                  <td class="py-2.5 pr-4 text-center" @click.stop>
                    <button @click="favoritesStore.togglePerformerFavorite(performer.id)">
                      <svg
                        class="w-4 h-4 mx-auto"
                        :class="favoritesStore.favoritePerformers.some(p => p.id === performer.id || p.performer_id === performer.id) ? 'text-amber-400 fill-amber-400' : 'text-gray-300 fill-none'"
                        stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"
                      >
                        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                      </svg>
                    </button>
                  </td>
                  <!-- Counts -->
                  <td class="py-2.5 pr-4 text-center text-sm text-gray-600">{{ performer.scenes_count || 0 }}</td>
                  <td class="py-2.5 pr-4 text-center text-sm text-gray-600">{{ performer.movies_count || 0 }}</td>
                  <td class="py-2.5 pr-4 text-center text-sm text-gray-600">{{ performer.pictures_count || 0 }}</td>
                  <!-- Date added -->
                  <td class="py-2.5 text-xs text-gray-400">{{ performer.created_at ? performer.created_at.slice(0, 10) : '—' }}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <!-- Pagination -->
          <div v-if="totalPages > 1" class="flex items-center justify-center gap-2 py-6">
            <button
              class="w-8 h-8 rounded-lg flex items-center justify-center text-gray-500 hover:text-[#0B3D91] hover:bg-blue-50 transition disabled:opacity-30"
              :disabled="currentPage === 1"
              @click="goToPage(currentPage - 1)"
            >
              <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path d="M15 19l-7-7 7-7" />
              </svg>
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
              <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path d="M9 5l7 7-7 7" />
              </svg>
            </button>
          </div>
        </div>

        <!-- Right Column -->
        <div class="relative flex shrink-0 transition-all duration-300" :class="rightCollapsed ? 'w-8' : 'w-80'">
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
          <aside v-else class="w-80 bg-white rounded-2xl p-5 border border-gray-200 overflow-y-auto flex flex-col gap-6">

          <!-- Continue Watching -->
          <div>
            <h2 class="text-xl font-bold font-serif mb-4">Continue Watching</h2>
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
                  <img v-else-if="entry.local_thumbnail_path || entry.thumbnail_path" :src="resolveImagePath(entry.thumbnail_path, entry.local_thumbnail_path)" class="w-full h-full object-cover" />
                  <div v-else class="w-full h-full bg-gray-200 flex items-center justify-center">
                    <svg class="w-10 h-10 text-gray-400" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
                  </div>
                  <div class="absolute bottom-0 left-0 right-0 h-1 bg-black/40">
                    <div class="h-full bg-[#0B3D91]" :style="{ width: entry.progress + '%' }" />
                  </div>
                  <button class="absolute top-2 right-2" @click.stop="toggleFavoriteVideo({ id: entry.video_id })">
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

          <!-- Favorite Media -->
          <div>
            <h2 class="text-xl font-bold font-serif mb-4">
              Favorite
              <span class="text-sm font-normal text-gray-500 ml-1">({{ favoritesStore.favoriteVideos.length }})</span>
            </h2>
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
                  <img v-else-if="fav.local_thumbnail_path || fav.thumbnail_path" :src="resolveImagePath(fav.thumbnail_path, fav.local_thumbnail_path)" class="w-full h-full object-cover" />
                  <div v-else class="w-full h-full bg-gray-200 flex items-center justify-center">
                    <svg class="w-10 h-10 text-gray-400" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
                  </div>
                  <button class="absolute top-2 right-2" @click.stop="toggleFavoriteVideo(fav)">
                    <svg class="w-4 h-4 text-red-500" fill="currentColor" viewBox="0 0 24 24"><path d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z" /></svg>
                  </button>
                </div>
                <p class="text-sm font-medium truncate">{{ fav.title || 'Video #' + (fav.video_id || fav.id) }}</p>
              </div>
            </div>
          </div>

          </aside>
        </div>
      </div>
    </div>

    <!-- Actress Detail Modal -->
    <Teleport to="body">
      <Transition name="modal">
        <div
          v-if="showActressModal && selectedActress"
          class="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto py-10"
        >
          <div class="fixed inset-0 bg-black/70 backdrop-blur-sm" @click="closeActress" />

          <div class="relative w-[96vw] max-w-[1400px] bg-white rounded-2xl shadow-2xl overflow-hidden">

            <!-- Portrait + Tab Content (side by side, portrait always visible) -->
            <div class="flex">
              <!-- Portrait — always visible regardless of tab -->
              <div class="relative w-[280px] shrink-0 bg-gray-100 flex items-center justify-center overflow-hidden" style="min-height:320px">
                <img
                  v-if="selectedActress.profile_image_path && !profileImageError"
                  :src="resolveImagePath(selectedActress.profile_image_path)"
                  :alt="selectedActress.name"
                  class="w-full h-full object-cover absolute inset-0"
                  @error="profileImageError = true"
                />
                <div v-if="!selectedActress.profile_image_path || profileImageError" class="flex flex-col items-center justify-center gap-2 opacity-60">
                  <svg class="w-28 h-28 text-gray-400" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" />
                  </svg>
                  <span class="text-gray-400 text-xs font-medium">No Photo</span>
                </div>
                <div v-if="!selectedActress.profile_image_path || profileImageError" class="absolute bottom-3 left-0 right-0 flex justify-center">
                  <button
                    class="flex items-center gap-1.5 px-3 py-1.5 bg-[#0B3D91]/80 hover:bg-[#0B3D91] border border-[#0B3D91]/50 text-white text-xs font-semibold rounded-full transition disabled:opacity-50 backdrop-blur-sm"
                    :disabled="findingActressCover"
                    @click.stop="findActressCover"
                  >
                    <svg v-if="findingActressCover" class="w-3 h-3 animate-spin" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M4 12a8 8 0 018-8" /></svg>
                    <svg v-else class="w-3 h-3 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 001.5-1.5V6a1.5 1.5 0 00-1.5-1.5H3.75A1.5 1.5 0 002.25 6v12a1.5 1.5 0 001.5 1.5zm10.5-11.25h.008v.008h-.008V8.25zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0z" /></svg>
                    {{ findingActressCover ? 'Picking...' : 'Find Cover' }}
                  </button>
                </div>
              </div>

              <!-- Tab content panel -->
              <div class="flex-1 flex flex-col overflow-hidden">
                <!-- Tab nav + Edit/Close — inside right column only -->
                <div class="flex items-center border-b border-gray-200 px-6 shrink-0">
                  <button
                    v-for="tab in [
                      { key: 'bio', label: 'Bio' },
                      { key: 'background', label: 'Background info' },
                      { key: 'awards', label: 'Awards' }
                    ]"
                    :key="tab.key"
                    class="px-5 py-3.5 text-sm font-semibold transition border-b-2 -mb-px"
                    :class="activeModalTab === tab.key ? 'text-[#0B3D91] border-[#0B3D91]' : 'text-gray-500 border-transparent hover:text-[#111111]'"
                    @click="activeModalTab = tab.key"
                  >{{ tab.label }}</button>
                  <div class="flex-1" />
                  <button class="px-4 py-1.5 text-sm font-semibold bg-[#0B3D91]/80 hover:bg-[#0B3D91]/90 text-white rounded-lg transition" @click="editActress()">Edit</button>
                  <button class="px-4 py-1.5 text-sm font-semibold bg-red-500 hover:bg-red-600 text-white rounded-lg transition" @click="showDeleteConfirm = true">Delete</button>
                  <button class="ml-3 p-2 rounded-full hover:bg-gray-100 text-gray-500 hover:text-[#111111] transition" @click="closeActress">
                    <svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M6 18L18 6M6 6l12 12" /></svg>
                  </button>
                </div>
                <div class="flex-1 overflow-y-auto">

                <!-- Bio Tab -->
                <div v-if="activeModalTab === 'bio'" class="p-6">
                  <h2 class="text-2xl font-bold text-[#111111] mb-1">{{ selectedActress.name }}</h2>
                  <p class="text-sm text-gray-500 mb-4">{{ selectedActress.videos_count || 0 }} videos</p>
                  <div class="grid grid-cols-2 gap-x-8 gap-y-2 text-sm">
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Gender:</span><span class="text-[#111111]">{{ selectedActress.gender || 'N/A' }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Birthdate:</span><span class="text-[#111111]">{{ selectedActress.birthdate ? new Date(selectedActress.birthdate).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }) : 'N/A' }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Height:</span><span class="text-[#111111]">{{ selectedActress.height_cm ? selectedActress.height_cm + ' cm' : 'N/A' }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Ethnicity:</span><span class="text-[#111111]">{{ selectedActress.ethnicity || 'N/A' }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Breast size:</span><span class="text-[#111111]">{{ selectedActress.breast_size || 'N/A' }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Eye color:</span><span class="text-[#111111]">{{ selectedActress.eye_color || 'N/A' }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Tattoos:</span><span class="text-[#111111]">{{ selectedActress.tattoos_desc || (selectedActress.tattoos ? 'Yes' : 'None') }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Hair color:</span><span class="text-[#111111]">{{ selectedActress.hair_color || 'N/A' }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Piercings:</span><span class="text-[#111111]">{{ selectedActress.piercings_desc || (selectedActress.piercings ? 'Yes' : 'None') }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Body type:</span><span class="text-[#111111]">{{ selectedActress.body_type || 'N/A' }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Status:</span><span class="text-[#111111]">{{ selectedActress.is_active ? 'Active' : 'Inactive' }}</span></div>
                  </div>
                  <div v-if="selectedActress.iafd_url" class="mt-4">
                    <button
                      class="inline-flex items-center gap-1.5 text-sm text-[#0B3D91] hover:underline"
                      @click="window.electron.shell.openExternal(selectedActress.iafd_url)"
                    >
                      <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M13.5 6H5.25A2.25 2.25 0 003 8.25v10.5A2.25 2.25 0 005.25 21h10.5A2.25 2.25 0 0018 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25" />
                      </svg>
                      View on IAFD
                    </button>
                  </div>
                  <div v-if="selectedActress.bio" class="mt-5 pt-4 border-t border-gray-100">
                    <h3 class="text-base font-bold mb-2">Biography</h3>
                    <p class="text-sm text-[#111111] leading-relaxed">{{ selectedActress.bio }}</p>
                  </div>
                </div>

                <!-- Background Info Tab -->
                <div v-else-if="activeModalTab === 'background'" class="p-6">
                  <h3 class="text-lg font-bold mb-4">Background Information</h3>
                  <div class="space-y-4 text-sm text-[#111111]">
                    <div class="grid grid-cols-2 gap-x-8 gap-y-4">
                      <div><h4 class="font-semibold mb-1">Ethnicity</h4><p>{{ selectedActress.ethnicity || 'N/A' }}</p></div>
                      <div><h4 class="font-semibold mb-1">Hair</h4><p>{{ [selectedActress.hair_color, selectedActress.hair_length].filter(Boolean).join(', ') || 'N/A' }}</p></div>
                      <div><h4 class="font-semibold mb-1">Eye Color</h4><p>{{ selectedActress.eye_color || 'N/A' }}</p></div>
                      <div><h4 class="font-semibold mb-1">Body Type</h4><p>{{ selectedActress.body_type || 'N/A' }}</p></div>
                      <div><h4 class="font-semibold mb-1">Height</h4><p>{{ selectedActress.height_cm ? selectedActress.height_cm + ' cm' : 'N/A' }}</p></div>
                      <div><h4 class="font-semibold mb-1">Breast Size</h4><p>{{ selectedActress.breast_size || 'N/A' }}</p></div>
                      <div><h4 class="font-semibold mb-1">Tattoos</h4><p>{{ selectedActress.tattoos_desc || (selectedActress.tattoos ? 'Yes' : 'None') }}</p></div>
                      <div><h4 class="font-semibold mb-1">Piercings</h4><p>{{ selectedActress.piercings_desc || (selectedActress.piercings ? 'Yes' : 'None') }}</p></div>
                    </div>
                    <div v-if="selectedActress.bio" class="pt-2"><h4 class="font-semibold mb-1">Bio</h4><p class="leading-relaxed">{{ selectedActress.bio }}</p></div>
                  </div>
                </div>

                <!-- Awards Tab -->
                <div v-else-if="activeModalTab === 'awards'" class="p-6">
                  <h3 class="text-lg font-bold mb-4">Awards & Nominations</h3>
                  <div v-if="selectedActress.awards && selectedActress.awards.length" class="space-y-3">
                    <div v-for="award in selectedActress.awards" :key="award.id" class="flex items-center gap-4 bg-white rounded-lg border border-gray-200 p-4">
                      <span class="text-gray-500 text-sm font-mono w-12 shrink-0">{{ award.year }}</span>
                      <div class="flex-1 min-w-0">
                        <p class="text-sm text-[#111111] font-semibold">{{ award.title }}</p>
                        <p class="text-xs text-gray-500">{{ award.organization }}</p>
                      </div>
                      <span class="text-xs font-semibold px-2.5 py-1 rounded-full shrink-0" :class="award.result === 'Winner' ? 'bg-amber-500/20 text-amber-400' : 'bg-gray-100 text-gray-500'">{{ award.result }}</span>
                    </div>
                  </div>
                  <p v-else class="text-sm text-gray-500">No awards recorded.</p>
                </div>

                </div><!-- end scrollable tab content -->
              </div><!-- end right column -->
            </div><!-- end flex row -->

            <!-- Videos (always visible at bottom) -->
            <div class="border-t border-gray-200 px-6 py-5">
              <h3 class="text-base font-bold mb-3 flex items-center gap-2">
                Videos
                <span v-if="!videosLoading" class="text-xs font-normal text-gray-500">({{ actressVideos.length }})</span>
              </h3>
              <div v-if="videosLoading" class="flex items-center justify-center py-6 text-gray-500 text-sm">
                Loading videos...
              </div>
              <div v-else-if="actressVideos.length === 0" class="flex items-center justify-center py-6 text-gray-500 text-sm">
                No videos found.
              </div>
              <div v-else class="overflow-x-auto">
                <table class="w-full text-sm">
                  <thead>
                    <tr class="border-b border-gray-200 text-gray-400 text-xs uppercase tracking-wide">
                      <th class="text-left pb-3 pr-4 font-semibold">Type</th>
                      <th class="text-left pb-3 pr-4 font-semibold">Title</th>
                      <th class="text-left pb-3 pr-4 font-semibold">Distributor</th>
                      <th class="text-left pb-3 pr-4 font-semibold">Scene #</th>
                      <th class="text-left pb-3 pr-4 font-semibold">Year</th>
                      <th class="text-left pb-3 font-semibold">Added</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-gray-100">
                    <tr
                      v-for="video in paginatedVideos"
                      :key="video.id"
                      class="hover:bg-blue-50 transition cursor-pointer"
                      @click="openVideo(video)"
                    >
                      <td class="py-2.5 pr-4">
                        <span
                          class="text-[10px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wide"
                          :class="video.video_type === 'scene' ? 'bg-violet-600/80 text-white' : 'bg-[#0B3D91]/80 text-white'"
                        >{{ video.video_type === 'scene' ? 'Scene' : 'Full' }}</span>
                      </td>
                      <td class="py-2.5 pr-4 text-[#111111] font-medium max-w-[260px] truncate">{{ video.title }}</td>
                      <td class="py-2.5 pr-4 text-gray-500">{{ video.location || video.studio_name || '—' }}</td>
                      <td class="py-2.5 pr-4 text-gray-500">{{ video.scene_number || '—' }}</td>
                      <td class="py-2.5 pr-4 text-gray-400 text-xs">{{ video.created_at ? new Date(video.created_at).getFullYear() : '—' }}</td>
                      <td class="py-2.5 text-gray-400 text-xs">{{ video.created_at ? video.created_at.slice(0, 10) : '—' }}</td>
                    </tr>
                  </tbody>
                </table>

                <!-- Pagination -->
                <div v-if="videosTotalPages > 1" class="flex items-center justify-between pt-4 border-t border-gray-100 mt-2">
                  <span class="text-xs text-gray-400">
                    {{ (videosPage - 1) * videosPerPage + 1 }}–{{ Math.min(videosPage * videosPerPage, actressVideos.length) }} of {{ actressVideos.length }}
                  </span>
                  <div class="flex items-center gap-1">
                    <button
                      class="w-7 h-7 rounded flex items-center justify-center text-gray-500 hover:text-[#0B3D91] hover:bg-blue-50 transition disabled:opacity-30"
                      :disabled="videosPage === 1"
                      @click="videosPage--"
                    >
                      <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M15 19l-7-7 7-7" /></svg>
                    </button>
                    <button
                      v-for="p in videosTotalPages"
                      :key="p"
                      class="w-7 h-7 rounded text-xs font-medium transition"
                      :class="videosPage === p ? 'bg-[#0B3D91] text-white' : 'text-gray-500 hover:text-[#0B3D91] hover:bg-blue-50'"
                      @click="videosPage = p"
                    >{{ p }}</button>
                    <button
                      class="w-7 h-7 rounded flex items-center justify-center text-gray-500 hover:text-[#0B3D91] hover:bg-blue-50 transition disabled:opacity-30"
                      :disabled="videosPage === videosTotalPages"
                      @click="videosPage++"
                    >
                      <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" /></svg>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </Transition>

      <!-- Delete Confirmation -->
      <Transition name="modal">
        <div v-if="showDeleteConfirm" class="fixed inset-0 z-[200] flex items-center justify-center">
          <div class="fixed inset-0 bg-black/60" @click="showDeleteConfirm = false" />
          <div class="relative bg-white rounded-2xl shadow-2xl p-6 w-full max-w-sm mx-4">
            <h3 class="text-lg font-bold text-[#111111] mb-2">Delete Performer</h3>
            <p class="text-sm text-gray-500 mb-5">Are you sure you want to delete <span class="font-semibold text-[#111111]">{{ selectedActress?.name }}</span>? This cannot be undone.</p>
            <div class="flex gap-3 justify-end">
              <button
                class="px-4 py-2 text-sm font-semibold text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-lg transition"
                @click="showDeleteConfirm = false"
              >Cancel</button>
              <button
                class="px-4 py-2 text-sm font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg transition disabled:opacity-50"
                :disabled="deleting"
                @click="confirmDelete"
              >{{ deleting ? 'Deleting…' : 'Delete' }}</button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>

  <CharacterModal :show="showCharacterModal" @close="showCharacterModal = false" @submit="applyCharacterFilters" />
  <VideoModal :show="showVideoModal" :video="selectedVideo" @close="closeVideo" @update="onVideoUpdate" />
</template>

<style scoped>
.modal-enter-active,
.modal-leave-active {
  transition: opacity 0.3s ease;
}
.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}
</style>
