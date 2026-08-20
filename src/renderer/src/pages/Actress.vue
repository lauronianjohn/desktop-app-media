<script setup>
import { ref, reactive, computed, watch, onMounted } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import Sidebar from '../components/Sidebar.vue'
import TopBar from '../components/TopBar.vue'
import CharacterModal from '../components/CharacterModal.vue'
import VideoModal from '../components/VideoModal.vue'
import VideoPlayerModal from '../components/VideoPlayerModal.vue'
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
const brokenCovers = reactive(new Set())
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

async function onEditVideo(id) {
  closeVideo()
  await router.replace({ name: 'Actress', query: { ...route.query, openVideo: id } })
  router.push({ name: 'EditMedia', params: { id } })
}

function isFavorited(videoId) {
  return favoritesStore.favoriteVideos.some((v) => v.video_id === videoId || v.id === videoId)
}

async function toggleFavoriteVideo(video) {
  await favoritesStore.toggleVideoFavorite(video.id || video.video_id)
}

const rightCollapsed = ref(localStorage.getItem('panel-right-collapsed') === 'true')
const showVideoPlayer = ref(false)
const playingVideoId = ref(null)
const playingVideo = ref(null)

function onPlayVideo(id, video) {
  playingVideoId.value = id
  playingVideo.value = video
  showVideoPlayer.value = true
}

function onPlayerClose() {
  showVideoPlayer.value = false
  if (playingVideo.value) {
    selectedVideo.value = playingVideo.value
    showVideoModal.value = true
  }
}

const inProgress = computed(() =>
  watchHistoryStore.items?.filter((h) => h.watch_time_seconds > 0 && !h.completed).slice(0, 5) || []
)

const recentlyViewed = ref([])

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')
const activeLetter = ref(localStorage.getItem('performers-active-letter') || 'A')
const searchInput = ref('')
const search = ref('')
const currentPage = ref(1)
const viewMode = ref('list')
const listSortBy = ref('name')
const listSortDir = ref('asc')
function setListSort(col) {
  if (listSortBy.value === col) {
    listSortDir.value = listSortDir.value === 'asc' ? 'desc' : 'asc'
  } else {
    listSortBy.value = col
    listSortDir.value = col === 'name' ? 'asc' : 'desc'
  }
  currentPage.value = 1
  loadPerformers()
}
const perPage = computed(() => 18)
const totalPages = computed(() => Math.max(1, Math.ceil(performerStore.total / perPage.value)))

const showCharacterModal = ref(false)
const selectedActress = ref(null)
const showActressModal = ref(false)
const activeModalTab = ref('bio')
const actressVideos = ref([])
const videosLoading = ref(false)
const videosVisible = ref(20)
const videosPerPage = 20
const videosSortBy = ref('title')
const videosSortDir = ref('asc')
function setVideoSort(col) {
  if (videosSortBy.value === col) {
    videosSortDir.value = videosSortDir.value === 'asc' ? 'desc' : 'asc'
  } else {
    videosSortBy.value = col
    videosSortDir.value = 'asc'
  }
  videosVisible.value = 20
}
const sortedVideos = computed(() => {
  const arr = [...actressVideos.value].filter(v => v.video_type === mediaTab.value)
  const dir = videosSortDir.value === 'asc' ? 1 : -1
  return arr.sort((a, b) => {
    let va, vb
    if (videosSortBy.value === 'video_type') { va = a.video_type || ''; vb = b.video_type || '' }
    else if (videosSortBy.value === 'title') { va = (a.title || '').toLowerCase(); vb = (b.title || '').toLowerCase() }
    else if (videosSortBy.value === 'distributor') { va = (a.distributor || '').toLowerCase(); vb = (b.distributor || '').toLowerCase() }
    else if (videosSortBy.value === 'scene_number') { va = a.scene_number ?? -1; vb = b.scene_number ?? -1 }
    else if (videosSortBy.value === 'year') { va = a.created_at ? new Date(a.created_at).getFullYear() : 0; vb = b.created_at ? new Date(b.created_at).getFullYear() : 0 }
    else { va = a.created_at || ''; vb = b.created_at || '' }
    if (va < vb) return -dir
    if (va > vb) return dir
    return 0
  })
})
const visibleVideos = computed(() => sortedVideos.value.slice(0, videosVisible.value))
const hasMoreVideos = computed(() => videosVisible.value < actressVideos.value.length)
function loadMoreVideos() { videosVisible.value += 20 }
const mediaTab = ref('full')
const fullMoviesCount = computed(() => actressVideos.value.filter(v => v.video_type === 'full').length)
const scenesCount = computed(() => actressVideos.value.filter(v => v.video_type === 'scene').length)
const pictureSetsCount = computed(() => actressVideos.value.filter(v => v.video_type === 'picture').length)

watch(mediaTab, () => { videosVisible.value = 20 })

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
    active_years: activeCharacterFilters.activeYears?.length ? [...activeCharacterFilters.activeYears] : undefined,
    breast_sizes: activeCharacterFilters.breastSizes || undefined,
    gender: activeCharacterFilters.gender || undefined,
    sort_by: listSortBy.value,
    sort_dir: listSortDir.value,
    limit: perPage.value,
    offset: (currentPage.value - 1) * perPage.value
  })
}

onMounted(async () => {
  if (route.query.gender) {
    activeCharacterFilters.gender = route.query.gender
  }
  if (route.query.q) {
    searchInput.value = route.query.q
    search.value = route.query.q
  }
  if (route.query.page) {
    currentPage.value = Number(route.query.page)
  }
  await loadPerformers()
  if (route.query.open) {
    openActress({ id: Number(route.query.open) })
  }
  if (route.query.openVideo) {
    const video = await window.db.videos.getById(Number(route.query.openVideo))
    if (video) openVideo(video)
  }
  favoritesStore.loadFavoritePerformers()
  favoritesStore.loadFavoriteVideos()
  watchHistoryStore.loadAll('in_progress')
})

watch(() => route.query.open, (id) => {
  if (id) openActress({ id: Number(id) })
})

watch(viewMode, () => {
  currentPage.value = 1
  loadPerformers()
})

watch(rightCollapsed, (val) => {
  localStorage.setItem('panel-right-collapsed', val)
})

watch(activeLetter, (val) => {
  if (val) localStorage.setItem('performers-active-letter', val)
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
  mediaTab.value = 'full'
  actressVideos.value = []
  videosVisible.value = 20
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

async function editActress() {
  const id = selectedActress.value?.id
  if (!id) return
  closeActress()
  // Await the replace so ?open=id is committed to history before pushing
  await router.replace({ name: route.name, params: route.params, query: { ...route.query, open: id, page: currentPage.value } })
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
                <div class="flex items-center gap-2 shrink-0 mt-0.5">
                  <span v-if="performer.ethnicity" class="text-xs text-gray-500">{{ performer.ethnicity }}</span>
                  <button @click.stop="favoritesStore.togglePerformerFavorite(performer.id)">
                    <svg class="w-4 h-4" :class="favoritesStore.favoritePerformers.some(p => p.id === performer.id || p.performer_id === performer.id) ? 'text-amber-400 fill-amber-400' : 'text-gray-300 fill-none'" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                      <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
                    </svg>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <!-- List View -->
          <div v-else class="px-4 py-2 overflow-x-auto">
            <table class="w-full text-sm">
              <thead>
                <tr class="border-b border-gray-200 text-xs uppercase tracking-wide">
                  <th
                    v-for="col in [
                      { key: 'name', label: 'Name', align: 'left' },
                      { key: null, label: 'Fav', align: 'center', w: 'w-10' },
                      { key: 'scenes_count', label: 'Scenes', align: 'center' },
                      { key: 'movies_count', label: 'Movies', align: 'center' },
                      { key: 'pictures_count', label: 'Pictures', align: 'center' },
                      { key: 'created_at', label: 'Date Added', align: 'left' },
                    ]" :key="col.label"
                    class="pb-3 pr-4 last:pr-0 font-semibold whitespace-nowrap select-none transition"
                    :class="[
                      col.align === 'center' ? 'text-center' : 'text-left',
                      col.w || '',
                      col.key ? 'cursor-pointer' : '',
                      col.key && listSortBy === col.key ? 'text-[#0B3D91]' : 'text-gray-400 hover:text-gray-600',
                    ]"
                    @click="col.key && setListSort(col.key)"
                  >
                    <span class="inline-flex items-center gap-1" :class="col.align === 'center' ? 'justify-center w-full' : ''">
                      {{ col.label }}
                      <template v-if="col.key">
                        <span v-if="listSortBy === col.key" class="text-[10px]">{{ listSortDir === 'asc' ? '▲' : '▼' }}</span>
                        <span v-else class="text-[10px] opacity-30">▲</span>
                      </template>
                    </span>
                  </th>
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
        <div class="relative flex shrink-0 transition-all duration-300 h-full" :class="rightCollapsed ? 'w-8' : 'w-80'">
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
          <aside v-else class="w-80 bg-white rounded-2xl border border-gray-200 flex flex-col h-full overflow-hidden">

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
                  <img v-else-if="(entry.local_thumbnail_path || entry.thumbnail_path) && !brokenCovers.has(entry.video_id)" :src="resolveImagePath(entry.thumbnail_path, entry.local_thumbnail_path)" class="w-full h-full object-cover" @error="brokenCovers.add(entry.video_id)" />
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
          </div>

          <!-- Favorite Media -->
          <div class="flex flex-col flex-1 min-h-0 p-5">
            <h2 class="text-xl font-bold font-serif mb-4 shrink-0">
              Favorite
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
                  <img v-else-if="(fav.local_thumbnail_path || fav.thumbnail_path) && !brokenCovers.has(fav.video_id || fav.id)" :src="resolveImagePath(fav.thumbnail_path, fav.local_thumbnail_path)" class="w-full h-full object-cover" @error="brokenCovers.add(fav.video_id || fav.id)" />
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
          class="fixed inset-0 z-[150] flex items-start justify-center overflow-y-auto py-10"
        >
          <div class="fixed inset-0 bg-black/70 backdrop-blur-sm" @click="closeActress" />

          <div class="relative w-[96vw] max-w-[1400px] bg-white rounded-2xl shadow-2xl overflow-hidden">

            <!-- Portrait + Tab Content (side by side, portrait always visible) -->
            <div class="flex">
              <!-- Portrait — always visible regardless of tab -->
              <div class="relative w-[200px] shrink-0 bg-gray-100 flex items-center justify-center overflow-hidden" style="min-height:220px">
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
                <div v-if="activeModalTab === 'bio'" class="p-4 text-sm">
                  <!-- Single unified grid — all rows use identical label+value structure -->
                  <div class="grid grid-cols-2 gap-x-8 gap-y-2">
                    <!-- Row: Name | Status -->
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Name:</span><span class="text-[#111111] font-semibold">{{ selectedActress.name }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Status:</span><span class="text-[#111111]">{{ selectedActress.is_active ? 'Active' : 'Inactive' }}</span></div>
                    <!-- Row: Alias | Years active -->
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Alias:</span><span class="text-[#111111]">{{ selectedActress.alias || 'N/A' }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Years active:</span><span class="text-[#111111]">{{ (selectedActress.career_start || selectedActress.career_end) ? ((selectedActress.career_start || '?') + '–' + (selectedActress.career_end || 'present')) : 'N/A' }}</span></div>
                    <!-- Row: IAFD Link | (empty) -->
                    <div class="flex items-center">
                      <span class="text-gray-400 w-28 shrink-0">IAFD Link:</span>
                      <a v-if="selectedActress.iafd_url" :href="selectedActress.iafd_url" target="_blank" class="inline-flex items-center gap-1 text-[#0B3D91] hover:underline">
                        <svg class="w-3 h-3" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M13.5 6H5.25A2.25 2.25 0 003 8.25v10.5A2.25 2.25 0 005.25 21h10.5A2.25 2.25 0 0018 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25" /></svg>
                        View profile
                      </a>
                      <span v-else class="text-[#111111]">N/A</span>
                    </div>
                    <div />
                    <!-- Row: Real name | (empty) -->
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Real name:</span><span class="text-[#111111]">{{ selectedActress.real_name || 'N/A' }}</span></div>
                    <div />

                    <!-- Divider -->
                    <div class="col-span-2 border-t border-gray-100 my-1" />

                    <!-- Row: Gender | Height -->
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Gender:</span><span class="text-[#111111]">{{ selectedActress.gender || 'N/A' }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Height:</span><span class="text-[#111111]">{{ selectedActress.height_cm ? selectedActress.height_cm + ' cm' : 'N/A' }}</span></div>
                    <!-- Row: Birthday | Tattoo -->
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Birthday:</span><span class="text-[#111111]">{{ selectedActress.birthdate ? new Date(selectedActress.birthdate).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }) : 'N/A' }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Tattoo:</span><span class="text-[#111111]">{{ selectedActress.tattoos_desc || (selectedActress.tattoos ? 'Yes' : 'None') }}</span></div>
                    <!-- Row: Ethnicity (full width) -->
                    <div class="flex col-span-2"><span class="text-gray-400 w-28 shrink-0">Ethnicity:</span><span class="text-[#111111]">{{ selectedActress.ethnicity || 'N/A' }}</span></div>
                    <!-- Row: Breast size | Piercing -->
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Breast size:</span><span class="text-[#111111]">{{ selectedActress.breast_size || 'N/A' }}</span></div>
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Piercing:</span><span class="text-[#111111]">{{ selectedActress.piercings_desc || (selectedActress.piercings ? 'Yes' : 'None') }}</span></div>
                    <!-- Row: Hair color -->
                    <div class="flex"><span class="text-gray-400 w-28 shrink-0">Hair color:</span><span class="text-[#111111]">{{ selectedActress.hair_color || 'N/A' }}</span></div>
                    <div />
                  </div>

                </div>

                <!-- Background Info Tab -->
                <div v-else-if="activeModalTab === 'background'" class="p-6 text-sm text-[#111111]">
                  <div v-if="selectedActress.bio">
                    <p class="leading-relaxed" v-html="selectedActress.bio.replace(/\n/g, '<br>')"></p>
                  </div>
                  <p v-else class="text-gray-400">No biography available.</p>
                </div>

                <!-- Awards Tab -->
                <div v-else-if="activeModalTab === 'awards'" class="flex flex-col p-6 overflow-hidden" style="max-height: 340px;">
                  <h3 class="text-lg font-bold mb-4 shrink-0">Awards & Nominations</h3>
                  <div v-if="selectedActress.awards && selectedActress.awards.length" class="overflow-y-auto space-y-3 pr-1">
                    <div
                      v-for="award in [...selectedActress.awards].sort((a, b) => (b.year || 0) - (a.year || 0))"
                      :key="award.id"
                      class="flex items-center gap-4 bg-white rounded-lg border border-gray-200 p-4"
                    >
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
            <div class="border-t border-gray-200 px-6 pt-4 pb-2 flex flex-col" style="max-height:520px">
              <div class="flex items-center gap-3 mb-3 shrink-0 flex-wrap">
                <h3 class="text-base font-bold">Media</h3>
                <div class="flex gap-1">
                  <button
                    class="px-3 py-1 rounded-full text-xs font-semibold transition border"
                    :class="mediaTab === 'full' ? 'bg-[#0B3D91] border-[#0B3D91] text-white' : 'border-gray-200 text-gray-500 hover:border-[#0B3D91] hover:text-[#0B3D91]'"
                    @click="mediaTab = 'full'"
                  >Full Movies <span class="opacity-70">({{ fullMoviesCount }})</span></button>
                  <button
                    class="px-3 py-1 rounded-full text-xs font-semibold transition border"
                    :class="mediaTab === 'scene' ? 'bg-violet-600 border-violet-600 text-white' : 'border-gray-200 text-gray-500 hover:border-violet-500 hover:text-violet-600'"
                    @click="mediaTab = 'scene'"
                  >Scenes <span class="opacity-70">({{ scenesCount }})</span></button>
                  <button
                    class="px-3 py-1 rounded-full text-xs font-semibold transition border"
                    :class="mediaTab === 'picture' ? 'bg-pink-600 border-pink-600 text-white' : 'border-gray-200 text-gray-500 hover:border-pink-500 hover:text-pink-600'"
                    @click="mediaTab = 'picture'"
                  >Photo Sets <span class="opacity-70">({{ pictureSetsCount }})</span></button>
                </div>
              </div>
              <div v-if="videosLoading" class="flex items-center justify-center py-6 text-gray-500 text-sm shrink-0">
                Loading media...
              </div>
              <div v-else-if="sortedVideos.length === 0 && !videosLoading" class="flex items-center justify-center py-6 text-gray-500 text-sm shrink-0">
                No {{ mediaTab === 'full' ? 'full movies' : mediaTab === 'scene' ? 'scenes' : 'photo sets' }} found.
              </div>
              <div v-else class="flex-1 overflow-y-auto min-h-0">
                <table class="w-full text-sm">
                  <thead class="sticky top-0 bg-white z-10">
                    <tr class="border-b border-gray-200 text-xs uppercase tracking-wide">
                      <th v-for="col in [
                        { key: 'title', label: 'Title' },
                        { key: 'distributor', label: 'Distributor' },
                        ...(mediaTab === 'scene' ? [{ key: 'scene_number', label: 'Scene #' }] : []),
                        { key: 'year', label: 'Year' },
                        { key: 'created_at', label: 'Added' },
                      ]" :key="col.key"
                        class="text-left pb-3 pr-4 last:pr-0 font-semibold cursor-pointer select-none whitespace-nowrap transition"
                        :class="videosSortBy === col.key ? 'text-[#0B3D91]' : 'text-gray-400 hover:text-gray-600'"
                        @click="setVideoSort(col.key)"
                      >
                        <span class="inline-flex items-center gap-1">
                          {{ col.label }}
                          <span v-if="videosSortBy === col.key" class="text-[10px]">{{ videosSortDir === 'asc' ? '▲' : '▼' }}</span>
                          <span v-else class="text-[10px] opacity-30">▲</span>
                        </span>
                      </th>
                      <th class="pb-3 w-6"></th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-gray-100">
                    <tr
                      v-for="video in visibleVideos"
                      :key="video.id"
                      class="hover:bg-blue-50 transition cursor-pointer"
                      @click="openVideo(video)"
                    >
                      <td class="py-2 pr-4 text-[#111111] font-medium max-w-[260px] truncate">{{ video.title }}</td>
                      <td class="py-2 pr-4 text-gray-500">{{ video.distributor || video.studio_name || '—' }}</td>
                      <td v-if="mediaTab === 'scene'" class="py-2 pr-4 text-gray-500">{{ video.scene_number || '—' }}</td>
                      <td class="py-2 pr-4 text-gray-400 text-xs">{{ video.year_of_production || (video.created_at ? new Date(video.created_at).getFullYear() : '—') }}</td>
                      <td class="py-2 pr-4 text-gray-400 text-xs">{{ video.created_at ? video.created_at.slice(0, 10) : '—' }}</td>
                      <td class="py-2 w-6" @click.stop>
                        <button @click="toggleFavoriteVideo(video)" class="transition">
                          <svg class="w-4 h-4" :class="isFavorited(video.id) ? 'text-red-500 fill-red-500' : 'text-gray-300 fill-none'" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                            <path stroke-linecap="round" stroke-linejoin="round" d="M21 8.25c0-2.485-2.099-4.5-4.688-4.5-1.935 0-3.597 1.126-4.312 2.733-.715-1.607-2.377-2.733-4.313-2.733C5.1 3.75 3 5.765 3 8.25c0 7.22 9 12 9 12s9-4.78 9-12z" />
                          </svg>
                        </button>
                      </td>
                    </tr>
                  </tbody>
                </table>

                <!-- Load more -->
                <div v-if="hasMoreVideos" class="py-3 flex items-center justify-center border-t border-gray-100 mt-1">
                  <button
                    class="px-5 py-1.5 text-xs font-semibold text-[#0B3D91] border border-[#0B3D91]/30 rounded-full hover:bg-[#0B3D91]/5 transition"
                    @click="loadMoreVideos"
                  >
                    Load more ({{ actressVideos.length - videosVisible }} remaining)
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </Transition>

      <!-- Delete Confirmation -->
      <Transition name="modal">
        <div v-if="showDeleteConfirm" class="fixed inset-0 z-[250] flex items-center justify-center">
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

  <CharacterModal :show="showCharacterModal" @close="showCharacterModal = false" @submit="applyCharacterFilters" @select="p => openActress(p)" />
  <VideoModal :show="showVideoModal" :video="selectedVideo" @close="closeVideo" @update="onVideoUpdate" @play="onPlayVideo" @edit="onEditVideo" />
  <VideoPlayerModal :videoId="playingVideoId" :show="showVideoPlayer" @close="onPlayerClose" />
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
